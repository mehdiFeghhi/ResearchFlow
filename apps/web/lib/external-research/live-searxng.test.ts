/**
 * Opt-in live contract test against a real, pinned SearXNG instance.
 *
 *   EXTERNAL_SEARCH_LIVE_URL=http://127.0.0.1:8080 \
 *     pnpm --filter @paper-viewer/web exec vitest run lib/external-research/live-searxng.test.ts
 *
 * It is skipped by default so the normal suite never depends on the public
 * internet or a running search provider.
 */

import { describe, expect, it } from "vitest";
import { ExternalSearchService } from "./service";
import { serviceConfig } from "./test-support";

const liveUrl = process.env.EXTERNAL_SEARCH_LIVE_URL;
const live = liveUrl ? describe : describe.skip;

live("live SearXNG contract", () => {
  const configuredUrl = liveUrl ?? "http://127.0.0.1:1";
  const url = new URL(configuredUrl);
  const service = new ExternalSearchService(
    serviceConfig({
      searxngUrl: configuredUrl,
      searxngTrustedHosts: [url.hostname.replace(/^\[|\]$/g, "").toLowerCase()],
      searxngTimeoutMs: 20_000,
      searchTimeoutMs: 25_000,
      maxResults: 8,
      rateLimitPerMinute: 60
    })
  );

  it("reports readiness", async () => {
    const readiness = await service.readiness(new AbortController().signal);
    expect(readiness.provider).toBe("searxng");
    expect(readiness.providerOk).toBe(true);
  });

  it("returns English general-web candidates", async () => {
    const response = await service.search(
      { query: "retrieval augmented generation", language: "en", category: "general", maxResults: 5 },
      { signal: new AbortController().signal }
    );
    expect(response.untrusted).toBe(true);
    expect(response.results.length).toBeGreaterThan(0);
    expect(response.results.every((row) => row.unverified && row.rank >= 1)).toBe(true);
    expect(response.results.every((row) => /^https?:/.test(row.url))).toBe(true);
  });

  it("accepts a Persian query and preserves language", async () => {
    const response = await service.search(
      { query: "محدودیت‌های تولید مبتنی بر بازیابی", language: "fa", category: "general", maxResults: 5 },
      { signal: new AbortController().signal }
    );
    expect(response.language).toBe("fa");
    expect(response.untrusted).toBe(true);
    // Search quality is engine-dependent; the contract only requires a bounded,
    // normalized, honestly-labelled response.
    expect(Array.isArray(response.results)).toBe(true);
  });

  it("returns science candidates or explicit degraded-engine names", { timeout: 30_000 }, async () => {
    const response = await service.search(
      { query: "retrieval augmented generation scientific literature", language: "en", category: "science", maxResults: 5 },
      { signal: new AbortController().signal }
    );
    expect(response.untrusted).toBe(true);
    expect(response.results.length + response.degradedEngines.length).toBeGreaterThan(0);
    expect(response.warnings).toContain("unverified_external_candidates");
  });
});
