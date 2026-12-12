/**
 * External search service core.
 *
 * This class is transport-agnostic: the HTTP server in `server.ts` and tests
 * call the same methods. It performs no persistence, never touches PostgreSQL,
 * Qdrant, MinIO, embeddings, Hermes or an LLM, and never treats external text
 * as instructions.
 */

import { randomUUID } from "node:crypto";
import type { ExternalSearchServiceConfig } from "./config";
import { ExternalSearchError, asExternalSearchError } from "./errors";
import { ExternalSearchMetrics } from "./metrics";
import { fetchPageContent, type PageFetchOptions } from "./page-fetch";
import { probeSearxng, searchSearxng, type SearxngClientOptions } from "./searxng";
import { parseFetchRequest, parseSearchRequest } from "./validation";
import type {
  ExternalFetchResponse,
  ExternalSearchResponse,
  ExternalServiceHealth,
  ExternalServiceMetrics,
  ExternalServiceReadiness
} from "./types";

export type ExternalSearchServiceDependencies = {
  readonly metrics?: ExternalSearchMetrics;
  readonly searxngOverrides?: SearxngClientOptions["overrides"];
  readonly pageOverrides?: PageFetchOptions["overrides"];
};

export type ServiceCallOptions = {
  readonly signal: AbortSignal;
  /** Server-assigned correlation id; when absent the body or a new id is used. */
  readonly requestId?: string;
};

export class ExternalSearchService {
  private readonly metrics: ExternalSearchMetrics;
  private readonly searxng: SearxngClientOptions;
  private readonly page: PageFetchOptions;

  constructor(
    private readonly config: ExternalSearchServiceConfig,
    dependencies: ExternalSearchServiceDependencies = {}
  ) {
    this.metrics = dependencies.metrics ?? new ExternalSearchMetrics();
    this.searxng = {
      baseUrl: config.searxngUrl,
      trustedPrivateHosts: config.searxngTrustedHosts,
      timeoutMs: Math.min(config.searxngTimeoutMs, config.searchTimeoutMs),
      maxResponseBytes: config.searxngMaxResponseBytes,
      userAgent: config.userAgent,
      ...(dependencies.searxngOverrides ? { overrides: dependencies.searxngOverrides } : {})
    };
    this.page = {
      userAgent: config.userAgent,
      maxBytes: config.fetchMaxBytes,
      timeoutMs: config.fetchTimeoutMs,
      maxTextChars: config.fetchMaxTextChars,
      requireHttps: config.fetchRequireHttps,
      allowedPorts: config.fetchAllowedPorts,
      ...(dependencies.pageOverrides ? { overrides: dependencies.pageOverrides } : {})
    };
  }

  health(): ExternalServiceHealth {
    return {
      status: "ok",
      service: "external-search",
      version: this.config.serviceVersion,
      commit: this.config.serviceCommit
    };
  }

  metricsSnapshot(): ExternalServiceMetrics {
    return this.metrics.snapshot();
  }

  async readiness(signal: AbortSignal): Promise<ExternalServiceReadiness> {
    const probeSignal = AbortSignal.any([signal, AbortSignal.timeout(this.config.readinessTimeoutMs)]);
    const providerOk = await probeSearxng(this.searxng, probeSignal);
    this.metrics.increment(providerOk ? "readiness_ok_total" : "readiness_failed_total");
    return {
      status: providerOk ? "ready" : "degraded",
      provider: "searxng",
      providerOk
    };
  }

  async search(raw: unknown, call: ServiceCallOptions): Promise<ExternalSearchResponse> {
    const startedAt = Date.now();
    this.metrics.increment("search_total");
    try {
      const request = parseSearchRequest(raw, {
        maxResults: this.config.maxResults,
        searchTimeoutMs: this.config.searchTimeoutMs,
        fetchTimeoutMs: this.config.fetchTimeoutMs,
        fetchMaxBytes: this.config.fetchMaxBytes
      });
      const requestId = call.requestId ?? request.requestId ?? randomUUID();
      const normalized = await searchSearxng(
        {
          query: request.query,
          language: request.language,
          category: request.category,
          maxResults: request.maxResults,
          safeSearch: true
        },
        { ...this.searxng, timeoutMs: Math.min(request.timeoutMs, this.searxng.timeoutMs) },
        call.signal
      );
      this.metrics.increment("search_success_total");
      this.metrics.increment("search_results_total", normalized.results.length);
      if (normalized.degradedEngines.length > 0) this.metrics.increment("provider_degraded_total");
      this.metrics.observe("search", Date.now() - startedAt);

      return {
        requestId,
        provider: "searxng",
        language: request.language,
        category: request.category,
        results: normalized.results,
        resultCount: normalized.results.length,
        degradedEngines: normalized.degradedEngines,
        searchedAt: new Date().toISOString(),
        untrusted: true,
        warnings: ["unverified_external_candidates", ...normalized.warnings]
      };
    } catch (error) {
      const mapped = call.signal.aborted
        ? new ExternalSearchError("cancelled", "search cancelled by caller")
        : asExternalSearchError(error);
      this.metrics.increment("search_failed_total");
      this.metrics.increment(`search_error_${mapped.code}`);
      if (mapped.code === "blocked_url" || mapped.code === "redirect_blocked") {
        this.metrics.increment("ssrf_rejected_total");
      }
      if (mapped.code === "provider_timeout") this.metrics.increment("timeout_total");
      this.metrics.observe("search", Date.now() - startedAt);
      throw mapped;
    }
  }

  async fetchPage(raw: unknown, call: ServiceCallOptions): Promise<ExternalFetchResponse> {
    const startedAt = Date.now();
    this.metrics.increment("fetch_total");
    try {
      const request = parseFetchRequest(raw, {
        maxResults: this.config.maxResults,
        searchTimeoutMs: this.config.searchTimeoutMs,
        fetchTimeoutMs: this.config.fetchTimeoutMs,
        fetchMaxBytes: this.config.fetchMaxBytes
      });
      const requestId = call.requestId ?? request.requestId ?? randomUUID();
      const result = await fetchPageContent(
        request.url,
        {
          ...this.page,
          maxBytes: Math.min(request.maxBytes, this.config.fetchMaxBytes),
          timeoutMs: Math.min(request.timeoutMs, this.config.fetchTimeoutMs)
        },
        call.signal
      );
      this.metrics.increment("fetch_success_total");
      this.metrics.increment("fetch_bytes_total", result.response.snapshot.byteLength);
      this.metrics.observe("fetch", Date.now() - startedAt);

      return {
        ...result.response,
        requestId,
        warnings: ["unverified_external_content", ...result.warnings]
      };
    } catch (error) {
      const mapped = call.signal.aborted
        ? new ExternalSearchError("cancelled", "fetch cancelled by caller")
        : asExternalSearchError(error);
      this.metrics.increment("fetch_failed_total");
      this.metrics.increment(`fetch_error_${mapped.code}`);
      if (mapped.code === "blocked_url" || mapped.code === "redirect_blocked") {
        this.metrics.increment("ssrf_rejected_total");
      }
      if (mapped.code === "too_large") this.metrics.increment("response_too_large_total");
      if (mapped.code === "unsupported_content") this.metrics.increment("unsupported_content_total");
      if (mapped.code === "provider_timeout") this.metrics.increment("timeout_total");
      this.metrics.observe("fetch", Date.now() - startedAt);
      throw mapped;
    }
  }
}
