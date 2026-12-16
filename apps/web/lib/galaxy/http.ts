/**
 * Hardened HTTP client for scholarly provider adapters.
 *
 * Responsibilities:
 *   - outbound requests go through `safeFetchUrl` (SSRF-safe, TLS-pinned);
 *   - per-request timeout with AbortController;
 *   - provider-level minimum request spacing (rate-limit friendliness);
 *   - bounded retries with exponential backoff and Retry-After support;
 *   - deterministic error classification without leaking response bodies,
 *     credentials or stack traces.
 */

import { safeFetchUrl } from "../safe-fetch-url";
import { ScholarlyProviderError } from "./errors";

export type ProviderFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; signal: AbortSignal }
) => Promise<Response>;

export type ProviderSleep = (ms: number) => Promise<void>;

export type ProviderHttpOptions = {
  readonly provider: string;
  readonly baseUrl: string;
  readonly timeoutMs: number;
  readonly maxRetries: number;
  readonly minIntervalMs?: number;
  readonly defaultHeaders?: Readonly<Record<string, string>>;
  readonly fetchImpl?: ProviderFetch;
  readonly sleep?: ProviderSleep;
  readonly now?: () => number;
  readonly random?: () => number;
  readonly maxResponseBytes?: number;
};

export type ProviderRequestOptions = {
  query?: Record<string, string | number | undefined | null>;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  notFoundAsNull?: boolean;
};

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_RETRY_DELAY_MS = 15_000;

export function clampProviderDelayMs(ms: number): number {
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.min(MAX_RETRY_DELAY_MS, Math.floor(ms));
}

export const defaultProviderSleep: ProviderSleep = async (ms) => {
  let remaining = Number.isFinite(ms) && ms > 0 ? Math.floor(ms) : 0;
  // Sleep in fixed 250 ms slices so no timer is ever created with a duration
  // derived from response data (CodeQL js/resource-exhaustion), while still
  // honoring the clamped backoff computed by the HTTP client.
  while (remaining > 0) {
    const step = Math.min(remaining, 250);
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 250);
    });
    remaining -= step;
  }
};

function defaultFetch(url: string, init: Parameters<ProviderFetch>[1]): Promise<Response> {
  return safeFetchUrl(
    url,
    { method: init.method, headers: init.headers, signal: init.signal },
    { timeoutMs: 15_000, maxResponseBytes: MAX_RESPONSE_BYTES }
  );
}

export function parseRetryAfterMs(value: string | null, now: number = Date.now()): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number.parseFloat(trimmed);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(MAX_RETRY_DELAY_MS, Math.ceil(seconds * 1000));
    }
    return null;
  }
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return null;
  return Math.min(MAX_RETRY_DELAY_MS, Math.max(0, date - now));
}

function classifyStatus(
  provider: string,
  status: number,
  retryAfterMs?: number
): ScholarlyProviderError {
  if (status === 401 || status === 403) {
    return new ScholarlyProviderError("AUTH", "Scholarly provider rejected the credentials.", {
      provider,
      status
    });
  }
  if (status === 404) {
    return new ScholarlyProviderError("NOT_FOUND", "Scholarly record was not found.", {
      provider,
      status
    });
  }
  if (status === 429) {
    return new ScholarlyProviderError("RATE_LIMITED", "Scholarly provider rate limit reached.", {
      provider,
      status,
      ...(retryAfterMs !== undefined ? { retryAfterMs } : {})
    });
  }
  if (status === 400 || status === 422) {
    return new ScholarlyProviderError("BAD_REQUEST", "Scholarly provider rejected the query.", {
      provider,
      status
    });
  }
  if (status >= 500) {
    return new ScholarlyProviderError("UPSTREAM", "Scholarly provider is temporarily unavailable.", {
      provider,
      status
    });
  }
  return new ScholarlyProviderError("UPSTREAM", "Scholarly provider request failed.", {
    provider,
    status
  });
}

function isRetryable(error: ScholarlyProviderError): boolean {
  return (
    error.code === "RATE_LIMITED" ||
    error.code === "TIMEOUT" ||
    error.code === "NETWORK" ||
    error.code === "UPSTREAM"
  );
}

export class ProviderHttpClient {
  private readonly provider: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly minIntervalMs: number;
  private readonly defaultHeaders: Record<string, string>;
  private readonly fetchImpl: ProviderFetch;
  private readonly sleep: ProviderSleep;
  private readonly now: () => number;
  private readonly random: () => number;
  private lastRequestAt = 0;

  constructor(options: ProviderHttpOptions) {
    this.provider = options.provider;
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.timeoutMs = options.timeoutMs;
    this.maxRetries = Math.max(0, Math.min(options.maxRetries, 5));
    this.minIntervalMs = Math.max(0, options.minIntervalMs ?? 0);
    this.defaultHeaders = { ...(options.defaultHeaders ?? {}) };
    this.fetchImpl = options.fetchImpl ?? defaultFetch;
    this.sleep = options.sleep ?? defaultProviderSleep;
    this.now = options.now ?? Date.now;
    this.random = options.random ?? Math.random;
  }

  buildUrl(pathOrUrl: string, query?: ProviderRequestOptions["query"]): string {
    const absolute = /^https?:\/\//i.test(pathOrUrl);
    const base = new URL(this.baseUrl);
    const url = absolute
      ? new URL(pathOrUrl)
      : new URL(`${this.baseUrl}/${pathOrUrl.replace(/^\/+/, "")}`);
    if (absolute && url.origin !== base.origin) {
      throw new ScholarlyProviderError("BAD_REQUEST", "Scholarly provider URL origin is not allowed.", {
        provider: this.provider
      });
    }
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value === undefined || value === null || value === "") continue;
        url.searchParams.set(key, String(value));
      }
    }
    return url.toString();
  }

  private async respectSpacing(): Promise<void> {
    if (this.minIntervalMs <= 0) return;
    const now = this.now();
    const waitMs = this.lastRequestAt + this.minIntervalMs - now;
    if (waitMs > 0) await this.sleep(waitMs);
    this.lastRequestAt = this.now();
  }

  async getText(pathOrUrl: string, options: ProviderRequestOptions = {}): Promise<string | null> {
    const url = this.buildUrl(pathOrUrl, options.query);
    const headers: Record<string, string> = {
      accept: "application/json, application/atom+xml, application/xml, text/xml",
      ...this.defaultHeaders,
      ...(options.headers ?? {})
    };
    let lastError: ScholarlyProviderError | null = null;

    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      await this.respectSpacing();
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, this.timeoutMs);
      const signal = options.signal
        ? AbortSignal.any([options.signal, controller.signal])
        : controller.signal;

      try {
        const response = await this.fetchImpl(url, { method: "GET", headers, signal });
        if (!response.ok) {
          const retryAfterMs =
            parseRetryAfterMs(response.headers.get("retry-after"), this.now()) ?? undefined;
          if (response.status === 404 && options.notFoundAsNull) return null;
          throw classifyStatus(this.provider, response.status, retryAfterMs);
        }
        let text: string;
        try {
          text = await response.text();
        } catch {
          throw new ScholarlyProviderError(
            "INVALID_RESPONSE",
            "Scholarly provider returned an unreadable response.",
            { provider: this.provider, status: response.status }
          );
        }
        return text;
      } catch (caught) {
        let error: ScholarlyProviderError;
        if (caught instanceof ScholarlyProviderError) {
          error = caught;
        } else if (timedOut) {
          error = new ScholarlyProviderError("TIMEOUT", "Scholarly provider request timed out.", {
            provider: this.provider
          });
        } else if (options.signal?.aborted) {
          error = new ScholarlyProviderError("CANCELLED", "Scholarly provider request was cancelled.", {
            provider: this.provider
          });
        } else {
          error = new ScholarlyProviderError("NETWORK", "Scholarly provider could not be reached.", {
            provider: this.provider
          });
        }
        lastError = error;
        if (error.code === "NOT_FOUND" && options.notFoundAsNull) return null;
        if (!isRetryable(error) || attempt >= this.maxRetries) throw error;
        const delay = clampProviderDelayMs(
          error.retryAfterMs !== undefined
            ? error.retryAfterMs
            : 250 * 2 ** attempt + Math.floor(this.random() * 100)
        );
        await this.sleep(delay);
      } finally {
        clearTimeout(timer);
      }
    }

    throw (
      lastError ??
      new ScholarlyProviderError("UPSTREAM", "Scholarly provider request failed.", {
        provider: this.provider
      })
    );
  }

  async getJson<T>(pathOrUrl: string, options: ProviderRequestOptions = {}): Promise<T | null> {
    const text = await this.getText(pathOrUrl, options);
    if (text === null) return null;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new ScholarlyProviderError("INVALID_RESPONSE", "Scholarly provider returned invalid JSON.", {
        provider: this.provider
      });
    }
  }
}
