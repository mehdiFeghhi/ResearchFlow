import { describe, expect, it } from "vitest";
import { ExternalSearchError } from "./errors";
import { normalizeSearxngSearch } from "./normalize";

function payload(results: unknown[], extra: Record<string, unknown> = {}) {
  return { query: "secret query", results, answers: [{ answer: "ignored" }], suggestions: ["x"], ...extra };
}

describe("SearXNG normalization", () => {
  it("returns only supported fields and marks every candidate unverified", () => {
    const normalized = normalizeSearxngSearch(
      payload([
        {
          title: "  A title  ",
          url: "https://example.org/paper#section",
          content: "A snippet",
          engine: "duckduckgo",
          engines: ["duckduckgo", "mojeek"],
          category: "general",
          publishedDate: "2024-01-02T03:04:05Z",
          score: 5,
          doi: "10.1234/fabricated",
          authors: ["Fabricated Author"]
        }
      ]),
      { maxResults: 10 }
    );

    expect(normalized.results).toEqual([
      {
        rank: 1,
        title: "A title",
        url: "https://example.org/paper",
        displayUrl: "example.org/paper",
        snippet: "A snippet",
        engine: "duckduckgo",
        engines: ["duckduckgo", "mojeek"],
        category: "general",
        publishedAt: "2024-01-02T03:04:05.000Z",
        sourceType: "UNKNOWN",
        unverified: true
      }
    ]);
    expect(normalized.warnings).toEqual([]);
  });

  it("keeps missing metadata missing instead of inventing it", () => {
    const normalized = normalizeSearxngSearch(payload([{ url: "https://example.org/x" }]), { maxResults: 10 });
    expect(normalized.results[0]).toMatchObject({
      title: null,
      snippet: null,
      engine: null,
      engines: [],
      category: null,
      publishedAt: null,
      sourceType: "UNKNOWN"
    });
    expect(normalized.results[0]).not.toHaveProperty("doi");
    expect(normalized.results[0]).not.toHaveProperty("authors");
  });

  it("de-duplicates by normalized URL and enforces the result limit", () => {
    const normalized = normalizeSearxngSearch(
      payload([
        { url: "https://example.org/a#one", title: "first" },
        { url: "https://example.org/a#two", title: "duplicate" },
        { url: "https://example.org/b", title: "second" },
        { url: "https://example.org/c", title: "third" }
      ]),
      { maxResults: 2 }
    );
    expect(normalized.results.map((row) => row.title)).toEqual(["first", "second"]);
    expect(normalized.results.map((row) => row.rank)).toEqual([1, 2]);
  });

  it.each([
    ["javascript:alert(1)"],
    ["file:///etc/passwd"],
    ["https://user:pass@example.org/x"],
    ["not a url"]
  ])("drops unsafe result URL %s", (url) => {
    const normalized = normalizeSearxngSearch(payload([{ url, title: "bad" }]), { maxResults: 10 });
    expect(normalized.results).toHaveLength(0);
    expect(normalized.warnings).toContain("no_results");
  });

  it("rejects malformed upstream payloads", () => {
    expect(() => normalizeSearxngSearch(null, { maxResults: 10 })).toThrow(ExternalSearchError);
    try {
      normalizeSearxngSearch({ results: "nope" }, { maxResults: 10 });
      throw new Error("expected a failure");
    } catch (error) {
      expect(error).toBeInstanceOf(ExternalSearchError);
      expect((error as ExternalSearchError).code).toBe("invalid_upstream_response");
      expect((error as ExternalSearchError).detail).toContain("no results array");
    }
  });

  it("returns degraded engine names only, never provider messages", () => {
    const normalized = normalizeSearxngSearch(
      payload([], {
        unresponsive_engines: [
          ["arxiv", "timeout: upstream secret detail"],
          ["crossref", "<html>blocked</html>"],
          ["arxiv", "duplicate"]
        ]
      }),
      { maxResults: 10 }
    );
    expect(normalized.degradedEngines).toEqual(["arxiv", "crossref"]);
    expect(normalized.warnings).toContain("degraded_providers");
    expect(JSON.stringify(normalized)).not.toContain("upstream secret detail");
    expect(JSON.stringify(normalized)).not.toContain("<html>");
  });

  it("never returns answers, suggestions or infoboxes", () => {
    const normalized = normalizeSearxngSearch(
      payload([{ url: "https://example.org/x" }], { infoboxes: [{ content: "unsafe" }] }),
      { maxResults: 10 }
    );
    expect(JSON.stringify(normalized)).not.toContain("unsafe");
    expect(normalized).not.toHaveProperty("answers");
  });

  it("ignores invalid published dates", () => {
    const normalized = normalizeSearxngSearch(
      payload([{ url: "https://example.org/x", publishedDate: "not-a-date" }]),
      { maxResults: 10 }
    );
    expect(normalized.results[0]!.publishedAt).toBeNull();
  });
});
