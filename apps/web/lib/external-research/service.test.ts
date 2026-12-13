import { afterEach, describe, expect, it } from "vitest";
import { ExternalSearchService } from "./service";
import {
  jsonResponse,
  searchBody,
  serviceConfig,
  startFakeServer,
  type FakeServer
} from "./test-support";

const servers: FakeServer[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

async function searxng(handler: Parameters<typeof startFakeServer>[0]): Promise<FakeServer> {
  const server = await startFakeServer(handler);
  servers.push(server);
  return server;
}

describe("external search service", () => {
  it("normalizes SearXNG candidates and marks them unverified", async () => {
    let seenUrl = "";
    let seenBody = "";
    const fake = await searxng((req, res, body) => {
      seenUrl = req.url ?? "";
      seenBody = body;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        searchBody(
          [
            { title: "A", url: "https://example.org/a", content: "snippet", engine: "duckduckgo", category: "general" },
            { title: "B", url: "https://example.org/b", content: "snippet", engine: "mojeek" }
          ],
          { unresponsive_engines: [["arxiv", "timeout"]] }
        )
      );
    });
    const service = new ExternalSearchService(serviceConfig({ searxngUrl: fake.url }));
    const response = await service.search(
      { query: "external research", language: "en", category: "general", maxResults: 2 },
      { signal: new AbortController().signal }
    );

    expect(response.provider).toBe("searxng");
    expect(response.untrusted).toBe(true);
    expect(response.resultCount).toBe(2);
    expect(response.results[0]).toMatchObject({ rank: 1, title: "A", unverified: true, sourceType: "UNKNOWN" });
    expect(response.degradedEngines).toEqual(["arxiv"]);
    expect(response.warnings).toContain("unverified_external_candidates");
    expect(seenUrl).toBe("/search");
    const form = new URLSearchParams(seenBody);
    expect(form.get("format")).toBe("json");
    expect(form.get("categories")).toBe("general");
    expect(form.get("language")).toBe("en");
    expect(form.get("safesearch")).toBe("1");
    expect(form.get("q")).toBe("external research");
  });

  it("keeps the query out of the URL and passes Persian + science in the body", async () => {
    let seenUrl = "";
    let seenBody = "";
    const fake = await searxng((req, res, body) => {
      seenUrl = req.url ?? "";
      seenBody = body;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(searchBody([{ title: "مقاله", url: "https://example.org/fa", engine: "openalex", category: "science" }]));
    });
    const service = new ExternalSearchService(serviceConfig({ searxngUrl: fake.url }));
    const response = await service.search(
      { query: "بازیابی اطلاعات", language: "fa", category: "science" },
      { signal: new AbortController().signal }
    );

    expect(seenUrl).toBe("/search");
    const form = new URLSearchParams(seenBody);
    expect(form.get("language")).toBe("fa");
    expect(form.get("categories")).toBe("science");
    expect(form.get("q")).toBe("بازیابی اطلاعات");
    expect(response.results[0]!.title).toBe("مقاله");
  });

  it("returns an empty result set with a warning instead of inventing results", async () => {
    const fake = await searxng((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(searchBody([]));
    });
    const service = new ExternalSearchService(serviceConfig({ searxngUrl: fake.url }));
    const response = await service.search({ query: "nothing" }, { signal: new AbortController().signal });
    expect(response.results).toEqual([]);
    expect(response.warnings).toContain("no_results");
  });

  it.each([
    [500, "provider_unavailable"],
    [429, "rate_limited"],
    [400, "invalid_upstream_response"]
  ])("maps upstream HTTP %i to %s", async (status, code) => {
    const fake = await searxng((_req, res) => {
      res.writeHead(status, { "content-type": "text/html" });
      res.end("<html>provider secret</html>");
    });
    const service = new ExternalSearchService(serviceConfig({ searxngUrl: fake.url }));
    await expect(
      service.search({ query: "x" }, { signal: new AbortController().signal })
    ).rejects.toMatchObject({ code });
  });

  it("rejects malformed upstream JSON without leaking the body", async () => {
    const fake = await searxng((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{not-json");
    });
    const service = new ExternalSearchService(serviceConfig({ searxngUrl: fake.url }));
    await expect(
      service.search({ query: "x" }, { signal: new AbortController().signal })
    ).rejects.toMatchObject({ code: "invalid_upstream_response" });
  });

  it("enforces the upstream timeout", async () => {
    const fake = await searxng((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      // Never ends within the test window.
      setTimeout(() => res.end(searchBody([])), 2_000);
    });
    const service = new ExternalSearchService(
      serviceConfig({ searxngUrl: fake.url, searxngTimeoutMs: 200, searchTimeoutMs: 1_000 })
    );
    const started = Date.now();
    await expect(
      service.search({ query: "x" }, { signal: new AbortController().signal })
    ).rejects.toMatchObject({ code: "provider_timeout" });
    expect(Date.now() - started).toBeLessThan(1_500);
  });

  it("propagates caller cancellation as cancelled", async () => {
    const fake = await searxng((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      setTimeout(() => res.end(searchBody([])), 2_000);
    });
    const service = new ExternalSearchService(serviceConfig({ searxngUrl: fake.url }));
    const controller = new AbortController();
    const pending = service.search({ query: "x", timeoutMs: 1_000 }, { signal: controller.signal });
    setTimeout(() => controller.abort(), 50);
    await expect(pending).rejects.toMatchObject({ code: "cancelled" });
  });

  it("rejects a SearXNG URL that resolves to a blocked metadata address", async () => {
    const service = new ExternalSearchService(
      serviceConfig({ searxngUrl: "http://169.254.169.254", searxngTrustedHosts: ["169.254.169.254"] })
    );
    await expect(
      service.search({ query: "x" }, { signal: new AbortController().signal })
    ).rejects.toMatchObject({ code: "blocked_url" });
  });

  it("records bounded metrics without query text", async () => {
    const fake = await searxng((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(searchBody([{ url: "https://example.org/a" }]));
    });
    const service = new ExternalSearchService(serviceConfig({ searxngUrl: fake.url }));
    await service.search({ query: "very secret query" }, { signal: new AbortController().signal });
    const metrics = service.metricsSnapshot();
    expect(metrics.counters.search_total).toBe(1);
    expect(metrics.counters.search_success_total).toBe(1);
    expect(metrics.counters.search_results_total).toBe(1);
    expect(metrics.latencyMs.search?.count).toBe(1);
    expect(JSON.stringify(metrics)).not.toContain("very secret query");
  });
});
