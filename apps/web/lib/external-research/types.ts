/**
 * M10-B — external search and page retrieval contracts.
 *
 * Everything in this module describes *unverified external material*. A search
 * result is a candidate, not a source, not evidence and not a citation.
 * ResearchFlow remains authoritative for identity, workspace access, canonical
 * data, evidence, citations and approvals; this service only discovers public
 * material and returns bounded, attribution-preserving snapshots.
 *
 * The contracts are deliberately narrower than SearXNG's JSON response: fields
 * the upstream did not actually provide stay `null`, and no bibliographic or
 * credibility metadata is invented.
 */

export const EXTERNAL_SEARCH_CATEGORIES = ["general", "science", "news"] as const;
export type ExternalSearchCategory = (typeof EXTERNAL_SEARCH_CATEGORIES)[number];

/** Search results are always candidates; never a verified canonical source. */
export const EXTERNAL_UNVERIFIED = true as const;

export type ExternalSearchRequest = {
  /** Optional caller correlation id. The service generates one when absent. */
  requestId?: string;
  query: string;
  /** BCP-47-ish language code such as `en`, `fa`, `en-US`, or `auto`. */
  language?: string;
  category?: ExternalSearchCategory;
  maxResults?: number;
  /** Defaults to true; false is rejected by the service policy. */
  safeSearch?: boolean;
  timeoutMs?: number;
};

export type ExternalSearchResult = {
  /** 1-based rank after URL de-duplication and result limiting. */
  rank: number;
  title: string | null;
  url: string;
  /** Host and path only, for display. Never a rewritten destination. */
  displayUrl: string;
  snippet: string | null;
  /** Primary upstream engine, when it identified itself. */
  engine: string | null;
  /** All upstream engines that produced the result, when provided. */
  engines: string[];
  /** Upstream SearXNG category, when provided. */
  category: string | null;
  /** ISO-8601 only when the upstream supplied a parseable date. */
  publishedAt: string | null;
  /**
   * Always `UNKNOWN` in M10-B. The service does not infer paper/dataset/
   * documentation types from a URL or title.
   */
  sourceType: "UNKNOWN";
  unverified: true;
};

export type ExternalSearchResponse = {
  requestId: string;
  provider: "searxng";
  language: string;
  category: ExternalSearchCategory;
  results: ExternalSearchResult[];
  resultCount: number;
  /**
   * Engines that failed or were rate-limited upstream. Names only; provider
   * messages are never forwarded.
   */
  degradedEngines: string[];
  searchedAt: string;
  untrusted: true;
  warnings: string[];
};

export type ExternalFetchRequest = {
  requestId?: string;
  url: string;
  maxBytes?: number;
  timeoutMs?: number;
};

export type ExternalFetchRedirect = {
  from: string;
  to: string;
  status: number;
};

export type ExternalFetchSource = {
  requestedUrl: string;
  finalUrl: string;
  /** Fragment-free final URL. No declared canonical is trusted or invented. */
  canonicalUrl: string;
  redirects: ExternalFetchRedirect[];
  httpStatus: number;
  contentType: string;
  title: string | null;
  /** Only when an upstream response actually declared it. */
  language: string | null;
  fetchedAt: string;
};

export type ExternalFetchDocumentKind = "HTML" | "TEXT" | "PDF";

export type ExternalFetchSnapshot = {
  /** `sha256:<hex>` over the extracted text, or over the raw bytes for PDFs. */
  contentHash: string;
  fetchedAt: string;
  text: string | null;
  textFormat: "text/plain" | "none";
  truncated: boolean;
  extractor: "basic-html-text-v1" | "plain-text-v1" | "none";
  extractorVersion: string;
  byteLength: number;
  documentKind: ExternalFetchDocumentKind;
};

export type ExternalFetchResponse = {
  requestId: string;
  provider: "direct";
  source: ExternalFetchSource;
  snapshot: ExternalFetchSnapshot;
  untrusted: true;
  warnings: string[];
};

export type ExternalServiceHealth = {
  status: "ok";
  service: "external-search";
  version: string;
  commit: string;
};

export type ExternalServiceReadiness = {
  status: "ready" | "degraded";
  provider: "searxng";
  providerOk: boolean;
};

export type ExternalServiceMetrics = {
  counters: Record<string, number>;
  latencyMs: Record<string, { count: number; sum: number; max: number }>;
};

export type ExternalServiceErrorBody = {
  error: {
    code: string;
    message: string;
    requestId: string;
    retryable: boolean;
  };
};

/** Conservative service-side defaults. Every value can be tightened by env. */
export const EXTERNAL_SEARCH_DEFAULTS = {
  maxResults: 10,
  maxResultsCap: 20,
  searchTimeoutMs: 12_000,
  fetchTimeoutMs: 15_000,
  fetchMaxBytes: 1 * 1024 * 1024,
  fetchMaxBytesCap: 2 * 1024 * 1024,
  fetchMaxTextChars: 200_000,
  maxRequestBytes: 64 * 1024,
  rateLimitPerMinute: 120,
  maxConcurrency: 4,
  searxngTimeoutMs: 12_000,
  searxngMaxResponseBytes: 2 * 1024 * 1024,
  clientTimeoutMs: 20_000,
  clientMaxResponseBytes: 4 * 1024 * 1024
} as const;
