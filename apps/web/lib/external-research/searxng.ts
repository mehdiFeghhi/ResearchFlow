/**
 * SearXNG transport.
 *
 * SearXNG is treated as an untrusted, replaceable search backend. Every request
 * goes through ResearchFlow's `safeFetchUrl`, even though the deployment places
 * SearXNG on a private network: the same validated transport rejects a
 * misconfigured or hijacked destination, pins the socket to a validated IP and
 * refuses redirects. Only the JSON search contract is used; HTML, config,
 * autocomplete, image and administrative routes are never called.
 */

import { SafeFetchError, safeFetchUrl, type DnsLookup, type SafeFetchTransport } from "../safe-fetch-url";
import { ExternalSearchError } from "./errors";
import { normalizeSearxngSearch, type NormalizedSearxng } from "./normalize";
import { mapSafeFetchError } from "./safe-fetch-map";
import type { ExternalSearchCategory } from "./types";

export type SearxngTransportOverrides = {
  readonly dnsLookup?: DnsLookup;
  readonly requestImpl?: SafeFetchTransport;
};

export type SearxngClientOptions = {
  readonly baseUrl: string;
  readonly trustedPrivateHosts: readonly string[];
  readonly timeoutMs: number;
  readonly maxResponseBytes: number;
  readonly userAgent: string;
  readonly overrides?: SearxngTransportOverrides;
};

export type SearxngQuery = {
  readonly query: string;
  readonly language: string;
  readonly category: ExternalSearchCategory;
  readonly maxResults: number;
  readonly safeSearch: true;
};

function searchEndpoint(baseUrl: string): URL {
  const url = new URL(baseUrl);
  const basePath = url.pathname.replace(/\/+$/, "");
  url.pathname = `${basePath}/search`.replace(/\/{2,}/g, "/");
  url.search = "";
  url.hash = "";
  return url;
}

/**
 * Send the query in a POST body, not the URL. SearXNG accepts the same form
 * fields on POST; keeping the query out of the request line prevents it from
 * appearing in proxy/access logs on either side of the internal boundary.
 */
function searchForm(query: SearxngQuery): string {
  return new URLSearchParams({
    q: query.query,
    format: "json",
    language: query.language,
    categories: query.category,
    safesearch: "1",
    pageno: "1"
  }).toString();
}

function contentTypeIsJson(value: string | null): boolean {
  if (!value) return false;
  return value.split(";")[0]!.trim().toLowerCase() === "application/json";
}

function baseOptions(options: SearxngClientOptions): {
  requireHttps: boolean;
  redirect: "error";
  maxRedirects: number;
  timeoutMs: number;
  connectTimeoutMs: number;
  maxResponseBytes: number;
  allowPrivateNetwork: true;
  trustedPrivateHosts: readonly string[];
  dnsLookup?: DnsLookup;
  requestImpl?: SafeFetchTransport;
} {
  const base = new URL(options.baseUrl);
  return {
    requireHttps: base.protocol === "https:",
    redirect: "error",
    maxRedirects: 0,
    timeoutMs: options.timeoutMs,
    connectTimeoutMs: Math.min(5_000, options.timeoutMs),
    maxResponseBytes: options.maxResponseBytes,
    allowPrivateNetwork: true,
    trustedPrivateHosts: options.trustedPrivateHosts,
    ...(options.overrides?.dnsLookup ? { dnsLookup: options.overrides.dnsLookup } : {}),
    ...(options.overrides?.requestImpl ? { requestImpl: options.overrides.requestImpl } : {})
  };
}

export async function searchSearxng(
  query: SearxngQuery,
  options: SearxngClientOptions,
  signal: AbortSignal
): Promise<NormalizedSearxng> {
  const endpoint = searchEndpoint(options.baseUrl);
  const bodyController = new AbortController();
  const bodyTimer = setTimeout(() => bodyController.abort(), options.timeoutMs);
  const combined = AbortSignal.any([signal, bodyController.signal]);

  try {
    const response = await safeFetchUrl(
      endpoint.toString(),
      {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/x-www-form-urlencoded",
          "user-agent": options.userAgent,
          // Never negotiate compression: a decompression bomb is impossible
          // when no compressed body is requested or decoded.
          "accept-encoding": "identity"
        },
        body: searchForm(query),
        signal: combined
      },
      baseOptions(options)
    );

    if (response.status === 429) {
      await response.body?.cancel();
      throw new ExternalSearchError("rate_limited", "searxng returned 429");
    }
    if (response.status >= 500) {
      await response.body?.cancel();
      throw new ExternalSearchError("provider_unavailable", `searxng returned ${response.status}`);
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new ExternalSearchError("invalid_upstream_response", `searxng returned ${response.status}`);
    }
    if (!contentTypeIsJson(response.headers.get("content-type"))) {
      await response.body?.cancel();
      throw new ExternalSearchError("invalid_upstream_response", "searxng did not return JSON");
    }

    let text: string;
    try {
      text = await response.text();
    } catch (error) {
      if (signal.aborted) throw new ExternalSearchError("cancelled", "search cancelled");
      if (bodyController.signal.aborted) {
        throw new ExternalSearchError("provider_timeout", "searxng body deadline exceeded");
      }
      throw mapSafeFetchError(error);
    }

    let payload: unknown;
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      throw new ExternalSearchError("invalid_upstream_response", "searxng returned malformed JSON");
    }

    if (
      typeof payload === "object" &&
      payload !== null &&
      typeof (payload as { error?: unknown }).error === "string" &&
      !Array.isArray((payload as { results?: unknown }).results)
    ) {
      throw new ExternalSearchError("provider_unavailable", "searxng reported a search error");
    }

    return normalizeSearxngSearch(payload, { maxResults: query.maxResults });
  } catch (error) {
    if (signal.aborted) throw new ExternalSearchError("cancelled", "search cancelled");
    throw mapSafeFetchError(error);
  } finally {
    clearTimeout(bodyTimer);
  }
}

/** Readiness probe against SearXNG's own `/healthz`. Never returns its body. */
export async function probeSearxng(options: SearxngClientOptions, signal: AbortSignal): Promise<boolean> {
  const url = new URL(options.baseUrl);
  const basePath = url.pathname.replace(/\/+$/, "");
  url.pathname = `${basePath}/healthz`.replace(/\/{2,}/g, "/");
  url.search = "";
  url.hash = "";
  try {
    const response = await safeFetchUrl(
      url.toString(),
      { method: "GET", headers: { accept: "text/plain", "user-agent": options.userAgent }, signal },
      { ...baseOptions(options), maxResponseBytes: 64 * 1024, connectTimeoutMs: Math.min(3_000, options.timeoutMs) }
    );
    const ok = response.ok;
    await response.body?.cancel();
    return ok;
  } catch (error) {
    if (error instanceof SafeFetchError || error instanceof ExternalSearchError) return false;
    return false;
  }
}
