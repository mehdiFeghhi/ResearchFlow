/**
 * ResearchFlow-side client for the internal external-search service.
 *
 * M10-C will call this client from the Tool Gateway. It deliberately exposes
 * only the service contract; it does not expose SearXNG, page content parsing
 * or any model-facing tool. Every request is authenticated with the deployment
 * internal credential and travels through `safeFetchUrl` with redirects
 * rejected, so a compromised internal DNS answer cannot forward the credential
 * to another origin.
 */

import { safeFetchUrl } from "../safe-fetch-url";
import type { ExternalSearchClientConfig } from "./config";
import { ExternalSearchError, type ExternalSearchErrorCode } from "./errors";
import { mapSafeFetchError } from "./safe-fetch-map";
import type {
  ExternalFetchResponse,
  ExternalSearchRequest,
  ExternalSearchResponse,
  ExternalServiceHealth,
  ExternalServiceMetrics,
  ExternalServiceReadiness
} from "./types";

const KNOWN_CODES: ReadonlySet<string> = new Set([
  "invalid_request",
  "unauthorized",
  "rate_limited",
  "busy",
  "provider_unavailable",
  "provider_timeout",
  "invalid_upstream_response",
  "blocked_url",
  "redirect_blocked",
  "unsupported_content",
  "too_large",
  "cancelled",
  "internal_error"
]);

function codeFromStatus(status: number): ExternalSearchErrorCode {
  if (status === 400) return "invalid_request";
  if (status === 401) return "unauthorized";
  if (status === 403) return "blocked_url";
  if (status === 408) return "cancelled";
  if (status === 413) return "too_large";
  if (status === 415) return "unsupported_content";
  if (status === 429) return "rate_limited";
  if (status === 504) return "provider_timeout";
  if (status === 502) return "provider_unavailable";
  return "internal_error";
}

function errorCodeFromBody(status: number, payload: unknown): ExternalSearchErrorCode {
  const fallback = codeFromStatus(status);
  if (typeof payload !== "object" || payload === null) return fallback;
  const error = (payload as { error?: unknown }).error;
  if (typeof error !== "object" || error === null) return fallback;
  const code = (error as { code?: unknown }).code;
  if (typeof code === "string" && KNOWN_CODES.has(code)) return code as ExternalSearchErrorCode;
  return fallback;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export class ExternalSearchClient {
  constructor(private readonly config: ExternalSearchClientConfig) {}

  async health(signal?: AbortSignal): Promise<ExternalServiceHealth> {
    const payload = await this.request("GET", "/healthz", undefined, signal);
    if (!isObject(payload) || payload.status !== "ok" || payload.service !== "external-search") {
      throw new ExternalSearchError("invalid_upstream_response", "invalid health payload");
    }
    return payload as unknown as ExternalServiceHealth;
  }

  async readiness(signal?: AbortSignal): Promise<ExternalServiceReadiness> {
    const payload = await this.request("GET", "/readyz", undefined, signal, true);
    if (!isObject(payload) || typeof payload.providerOk !== "boolean") {
      throw new ExternalSearchError("invalid_upstream_response", "invalid readiness payload");
    }
    return payload as unknown as ExternalServiceReadiness;
  }

  async metrics(signal?: AbortSignal): Promise<ExternalServiceMetrics> {
    const payload = await this.request("GET", "/metrics", undefined, signal);
    if (!isObject(payload) || !isObject(payload.counters)) {
      throw new ExternalSearchError("invalid_upstream_response", "invalid metrics payload");
    }
    return payload as unknown as ExternalServiceMetrics;
  }

  async search(request: ExternalSearchRequest, signal?: AbortSignal): Promise<ExternalSearchResponse> {
    const payload = await this.request("POST", "/v1/search", request, signal);
    if (
      !isObject(payload) ||
      !Array.isArray(payload.results) ||
      payload.untrusted !== true ||
      payload.provider !== "searxng"
    ) {
      throw new ExternalSearchError("invalid_upstream_response", "invalid search payload");
    }
    return payload as unknown as ExternalSearchResponse;
  }

  async fetchPage(
    request: { url: string; maxBytes?: number; timeoutMs?: number; requestId?: string },
    signal?: AbortSignal
  ): Promise<ExternalFetchResponse> {
    const payload = await this.request("POST", "/v1/fetch", request, signal);
    if (!isObject(payload) || !isObject(payload.source) || !isObject(payload.snapshot) || payload.untrusted !== true) {
      throw new ExternalSearchError("invalid_upstream_response", "invalid fetch payload");
    }
    return payload as unknown as ExternalFetchResponse;
  }

  private async request(
    method: "GET" | "POST",
    path: string,
    body: unknown,
    signal?: AbortSignal,
    allowDegraded = false
  ): Promise<unknown> {
    const headers: Record<string, string> = {
      authorization: `Bearer ${this.config.internalToken}`,
      accept: "application/json",
      "accept-encoding": "identity"
    };
    if (body !== undefined) headers["content-type"] = "application/json";

    let response: Response;
    try {
      response = await safeFetchUrl(
        `${this.config.baseUrl}${path}`,
        {
          method,
          headers,
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
          ...(signal ? { signal } : {})
        },
        {
          requireHttps: this.config.requireHttps,
          redirect: "error",
          maxRedirects: 0,
          timeoutMs: this.config.timeoutMs,
          connectTimeoutMs: Math.min(5_000, this.config.timeoutMs),
          maxResponseBytes: this.config.maxResponseBytes,
          allowPrivateNetwork: this.config.allowPrivateNetwork,
          trustedPrivateHosts: this.config.trustedPrivateHosts
        }
      );
    } catch (error) {
      if (signal?.aborted) throw new ExternalSearchError("cancelled", "client request cancelled");
      throw mapSafeFetchError(error);
    }

    const text = await this.readBody(response);
    let payload: unknown = null;
    try {
      payload = text.length > 0 ? (JSON.parse(text) as unknown) : null;
    } catch {
      throw new ExternalSearchError("invalid_upstream_response", "service returned malformed JSON");
    }

    if (response.status === 503 && allowDegraded) {
      return payload;
    }
    if (!response.ok) {
      throw new ExternalSearchError(errorCodeFromBody(response.status, payload));
    }
    return payload;
  }

  private async readBody(response: Response): Promise<string> {
    try {
      return await response.text();
    } catch (error) {
      throw mapSafeFetchError(error);
    }
  }
}

export function createExternalSearchClient(config: ExternalSearchClientConfig): ExternalSearchClient {
  return new ExternalSearchClient(config);
}
