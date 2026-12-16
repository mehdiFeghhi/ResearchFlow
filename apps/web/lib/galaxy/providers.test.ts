import { describe, expect, it, vi } from "vitest";
import type { GalaxyEnv } from "./types";
import { ScholarlyProviderError } from "./errors";
import type { ProviderFetch } from "./http";
import { defaultProviderSleep, parseRetryAfterMs } from "./http";
import { resolveProviderConfig } from "./config";
import type { ResolvedProviderConfig } from "./types";
import { createArxivProvider, parseArxivFeed } from "./adapters/arxiv";
import { createCrossrefProvider } from "./adapters/crossref";
import { createOpenAlexProvider, reconstructOpenAlexAbstract } from "./adapters/openalex";
import { createSemanticScholarProvider } from "./adapters/semantic-scholar";
import { createInternalProvider } from "./adapters/internal";

function configFor(
  id: ResolvedProviderConfig["id"],
  env: GalaxyEnv = {}
): ResolvedProviderConfig {
  return resolveProviderConfig(id, { env });
}

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { "content-type": "application/json", ...(init.headers ?? {}) }
  });
}

function textResponse(body: string, status = 200): Response {
  return new Response(body, { status, headers: { "content-type": "application/atom+xml" } });
}

describe("Semantic Scholar adapter", () => {
  it("is disabled by default and requires explicit license acknowledgement", () => {
    expect(configFor("SEMANTIC_SCHOLAR", {}).enabled).toBe(false);
    expect(configFor("SEMANTIC_SCHOLAR", {}).reason).toBe("disabled_by_environment");
    const enabledWithoutAck = configFor("SEMANTIC_SCHOLAR", {
      GALAXY_SEMANTIC_SCHOLAR_ENABLED: "true"
    });
    expect(enabledWithoutAck.enabled).toBe(false);
    expect(enabledWithoutAck.reason).toBe("license_not_acknowledged");
    const enabled = configFor("SEMANTIC_SCHOLAR", {
      GALAXY_SEMANTIC_SCHOLAR_ENABLED: "true",
      GALAXY_SEMANTIC_SCHOLAR_LICENSE_ACKNOWLEDGED: "true",
      GALAXY_SEMANTIC_SCHOLAR_API_KEY: "s2-key"
    });
    expect(enabled.enabled).toBe(true);
    expect(enabled.persistentCacheAllowed).toBe(false);
  });

  it("searches with fields, operator key header and normalizes metadata", async () => {
    const fetchImpl = vi.fn<ProviderFetch>().mockResolvedValue(
      jsonResponse({
        data: [
          {
            paperId: "abc123",
            title: "Graph Retrieval",
            abstract: "An abstract.",
            authors: [{ name: "Ada Lovelace" }, { name: "Grace Hopper" }],
            year: 2024,
            venue: "NeurIPS",
            externalIds: { DOI: "https://doi.org/10.1000/ABC", ArXiv: "arXiv:2401.00001v2" },
            citationCount: 42,
            url: "https://www.semanticscholar.org/paper/abc123",
            openAccessPdf: { url: "https://example.test/paper.pdf" },
            fieldsOfStudy: ["Computer Science"]
          }
        ]
      })
    );
    const provider = createSemanticScholarProvider({
      config: configFor("SEMANTIC_SCHOLAR", {
        GALAXY_SEMANTIC_SCHOLAR_ENABLED: "true",
        GALAXY_SEMANTIC_SCHOLAR_LICENSE_ACKNOWLEDGED: "true",
        GALAXY_SEMANTIC_SCHOLAR_API_KEY: "s2-secret",
        GALAXY_SEMANTIC_SCHOLAR_MIN_INTERVAL_MS: "0"
      }),
      fetchImpl,
      sleep: async () => undefined
    });
    const results = await provider.search("graph retrieval", { limit: 5 });
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      provider: "SEMANTIC_SCHOLAR",
      externalId: "abc123",
      title: "Graph Retrieval",
      authors: ["Ada Lovelace", "Grace Hopper"],
      year: 2024,
      venue: "NeurIPS",
      doi: "10.1000/abc",
      arxivId: "2401.00001",
      citationCount: 42,
      topics: ["Computer Science"]
    });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toContain("/graph/v1/paper/search");
    expect(url).toContain("fields=");
    expect(url).toContain("limit=5");
    expect(init.headers["x-api-key"]).toBe("s2-secret");
    expect(JSON.stringify(results[0])).not.toContain("s2-secret");
  });

  it("maps references and citations payloads", async () => {
    const fetchImpl = vi
      .fn<ProviderFetch>()
      .mockResolvedValueOnce(
        jsonResponse({
          data: [
            {
              citedPaper: { paperId: "p-ref", title: "Reference", authors: [], year: 2020 }
            }
          ]
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [{ citingPaper: { paperId: "p-cite", title: "Citation", authors: [], year: 2025 } }]
        })
      );
    const provider = createSemanticScholarProvider({
      config: configFor("SEMANTIC_SCHOLAR", {
        GALAXY_SEMANTIC_SCHOLAR_ENABLED: "true",
        GALAXY_SEMANTIC_SCHOLAR_LICENSE_ACKNOWLEDGED: "true",
        GALAXY_SEMANTIC_SCHOLAR_MIN_INTERVAL_MS: "0"
      }),
      fetchImpl,
      sleep: async () => undefined
    });
    const references = await provider.getReferences({ doi: "10.1000/abc" }, { limit: 10 });
    expect(references[0]?.externalId).toBe("p-ref");
    const citations = await provider.getCitations({ externalId: "DOI:10.1000/abc" }, { limit: 10 });
    expect(citations[0]?.externalId).toBe("p-cite");
    expect(fetchImpl.mock.calls[0]![0]).toContain("DOI%3A10.1000%2Fabc");
    expect(fetchImpl.mock.calls[0]![0]).toContain("/references");
  });
});

describe("Provider HTTP behavior", () => {
  it("retries 429 honoring Retry-After and then succeeds", async () => {
    const fetchImpl = vi
      .fn<ProviderFetch>()
      .mockResolvedValueOnce(
        jsonResponse({ error: "slow down" }, { status: 429, headers: { "retry-after": "2" } })
      )
      .mockResolvedValueOnce(jsonResponse({ results: [] }));
    const sleeps: number[] = [];
    const provider = createOpenAlexProvider({
      config: configFor("OPENALEX", {
        GALAXY_OPENALEX_MIN_INTERVAL_MS: "0",
        GALAXY_PROVIDER_MAX_RETRIES: "2"
      }),
      fetchImpl,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      random: () => 0
    });
    await provider.search("test", { limit: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(sleeps).toContain(2000);
  });

  it("bounds hostile Retry-After values to the maximum provider backoff", async () => {
    expect(parseRetryAfterMs("999999999")).toBe(15_000);
    expect(parseRetryAfterMs("999999999999999999999999")).toBe(15_000);
    expect(parseRetryAfterMs("Wed, 01 Jan 2099 00:00:00 GMT", 0)).toBe(15_000);
    expect(parseRetryAfterMs("not-a-date")).toBeNull();

    const fetchImpl = vi
      .fn<ProviderFetch>()
      .mockResolvedValueOnce(
        jsonResponse({ error: "slow down" }, { status: 429, headers: { "retry-after": "999999999" } })
      )
      .mockResolvedValueOnce(jsonResponse({ results: [] }));
    const sleeps: number[] = [];
    const provider = createOpenAlexProvider({
      config: configFor("OPENALEX", {
        GALAXY_OPENALEX_MIN_INTERVAL_MS: "0",
        GALAXY_PROVIDER_MAX_RETRIES: "2"
      }),
      fetchImpl,
      sleep: async (ms) => {
        sleeps.push(ms);
      }
    });
    await provider.search("test", { limit: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(sleeps).toEqual([15_000]);
  });

  it("sleeps in fixed slices regardless of the requested provider delay", async () => {
    vi.useFakeTimers();
    try {
      let resolved = false;
      const pending = defaultProviderSleep(600).then(() => {
        resolved = true;
      });
      await vi.advanceTimersByTimeAsync(250);
      expect(resolved).toBe(false);
      await vi.advanceTimersByTimeAsync(250);
      expect(resolved).toBe(false);
      await vi.advanceTimersByTimeAsync(250);
      expect(resolved).toBe(true);
      await pending;
      await defaultProviderSleep(0);
      await defaultProviderSleep(Number.POSITIVE_INFINITY);
    } finally {
      vi.useRealTimers();
    }
  });

  it("classifies auth failures without retrying", async () => {
    const fetchImpl = vi
      .fn<ProviderFetch>()
      .mockResolvedValue(jsonResponse({ error: "bad key" }, { status: 401 }));
    const provider = createOpenAlexProvider({
      config: configFor("OPENALEX", {
        GALAXY_OPENALEX_MIN_INTERVAL_MS: "0",
        GALAXY_PROVIDER_MAX_RETRIES: "2"
      }),
      fetchImpl,
      sleep: async () => undefined
    });
    await expect(provider.search("test", { limit: 1 })).rejects.toMatchObject({
      code: "AUTH"
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("times out a hung provider request", async () => {
    const fetchImpl: ProviderFetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => reject(new Error("aborted")));
      });
    const config = { ...configFor("OPENALEX"), timeoutMs: 20, maxRetries: 0 };
    const provider = createOpenAlexProvider({
      config,
      fetchImpl,
      sleep: async () => undefined
    });
    await expect(provider.search("test", { limit: 1 })).rejects.toMatchObject({
      code: "TIMEOUT"
    });
  });

  it("recovers after a retryable upstream failure", async () => {
    const fetchImpl = vi
      .fn<ProviderFetch>()
      .mockResolvedValueOnce(jsonResponse({ error: "boom" }, { status: 503 }))
      .mockResolvedValueOnce(jsonResponse({ results: [] }));
    const provider = createOpenAlexProvider({
      config: configFor("OPENALEX", {
        GALAXY_OPENALEX_MIN_INTERVAL_MS: "0",
        GALAXY_PROVIDER_MAX_RETRIES: "1"
      }),
      fetchImpl,
      sleep: async () => undefined,
      random: () => 0
    });
    await expect(provider.search("test", { limit: 1 })).resolves.toEqual([]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe("OpenAlex adapter", () => {
  it("reconstructs abstracts and normalizes a work", async () => {
    expect(
      reconstructOpenAlexAbstract({ graph: [0, 3], retrieval: [1], is: [2] })
    ).toBe("graph retrieval is graph");
    const fetchImpl = vi.fn<ProviderFetch>().mockResolvedValue(
      jsonResponse({
        results: [
          {
            id: "https://openalex.org/W123",
            doi: "https://doi.org/10.5555/XYZ",
            title: "Open Work",
            abstract_inverted_index: { Hello: [0], world: [1] },
            authorships: [{ author: { display_name: "Ada Lovelace" } }],
            publication_year: 2023,
            primary_location: {
              source: { display_name: "ICML" },
              landing_page_url: "https://example.test/work",
              pdf_url: null
            },
            cited_by_count: 7,
            concepts: [{ display_name: "Machine Learning" }]
          }
        ]
      })
    );
    const provider = createOpenAlexProvider({
      config: configFor("OPENALEX", {
        GALAXY_OPENALEX_API_KEY: "oa-key",
        GALAXY_OPENALEX_MAILTO: "ops@example.test",
        GALAXY_OPENALEX_MIN_INTERVAL_MS: "0"
      }),
      fetchImpl,
      sleep: async () => undefined
    });
    const results = await provider.search("open work", { limit: 3 });
    expect(results[0]).toMatchObject({
      externalId: "W123",
      title: "Open Work",
      abstract: "Hello world",
      authors: ["Ada Lovelace"],
      year: 2023,
      venue: "ICML",
      doi: "10.5555/xyz",
      citationCount: 7,
      topics: ["Machine Learning"]
    });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toContain("mailto=ops%40example.test");
    expect(url).toContain("api_key=oa-key");
    expect(init.headers.authorization).toBe("Bearer oa-key");
  });

  it("fetches references through the openalex_id batch filter", async () => {
    const fetchImpl = vi
      .fn<ProviderFetch>()
      .mockResolvedValueOnce(
        jsonResponse({
          id: "https://openalex.org/W1",
          title: "Focal",
          referenced_works: ["https://openalex.org/W2", "https://openalex.org/W3"]
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          results: [
            { id: "https://openalex.org/W2", title: "Ref Two" },
            { id: "https://openalex.org/W3", title: "Ref Three" }
          ]
        })
      );
    const provider = createOpenAlexProvider({
      config: configFor("OPENALEX", { GALAXY_OPENALEX_MIN_INTERVAL_MS: "0" }),
      fetchImpl,
      sleep: async () => undefined
    });
    const refs = await provider.getReferences({ externalId: "W1" }, { limit: 10 });
    expect(refs.map((ref) => ref.title)).toEqual(["Ref Two", "Ref Three"]);
    expect(fetchImpl.mock.calls[1]![0]).toContain("openalex_id%3AW2%7CW3");
  });
});

describe("Crossref adapter", () => {
  it("looks up DOI metadata and parses references", async () => {
    const fetchImpl = vi.fn<ProviderFetch>().mockImplementation(async () =>
      jsonResponse({
        message: {
          DOI: "10.1000/ABC",
          title: ["Crossref Work"],
          abstract: "<jats:p>Clean abstract</jats:p>",
          author: [{ given: "Ada", family: "Lovelace" }],
          issued: { "date-parts": [[2022]] },
          "container-title": ["Journal of Tests"],
          "is-referenced-by-count": 11,
          URL: "https://doi.org/10.1000/abc",
          reference: [
            { DOI: "10.1000/ref", "article-title": "Reference One", author: "Grace Hopper", year: "2020" },
            { "article-title": "Reference Without DOI", year: 2019 }
          ]
        }
      })
    );
    const provider = createCrossrefProvider({
      config: configFor("CROSSREF", {
        GALAXY_CROSSREF_MAILTO: "ops@example.test",
        GALAXY_CROSSREF_MIN_INTERVAL_MS: "0"
      }),
      fetchImpl,
      sleep: async () => undefined
    });
    const record = await provider.getPaper({ doi: "10.1000/ABC" });
    expect(record).toMatchObject({
      provider: "CROSSREF",
      externalId: "10.1000/abc",
      title: "Crossref Work",
      abstract: "Clean abstract",
      authors: ["Ada Lovelace"],
      year: 2022,
      venue: "Journal of Tests",
      citationCount: 11
    });
    const callsBefore = fetchImpl.mock.calls.length;
    const refs = await provider.getReferences({ doi: "10.1000/ABC" }, { limit: 5 });
    expect(refs.map((ref) => ref.externalId)).toEqual([
      "10.1000/ref",
      expect.stringContaining("ref:10.1000/abc:1")
    ]);
    expect(fetchImpl.mock.calls.length).toBe(callsBefore + 1);
    expect(fetchImpl.mock.calls[0]![1].headers["user-agent"]).toContain("mailto:ops@example.test");
    expect(await provider.getCitations()).toEqual([]);
  });
});

describe("arXiv adapter", () => {
  const atom = `<?xml version="1.0" encoding="UTF-8"?>
  <feed xmlns="http://www.w3.org/2005/Atom">
    <entry>
      <id>http://arxiv.org/abs/2401.12345v2</id>
      <published>2024-01-23T00:00:00Z</published>
      <title>Preprint  Title</title>
      <summary>  Summary   text  </summary>
      <author><name>Ada Lovelace</name></author>
      <author><name>Grace Hopper</name></author>
      <category term="cs.DL" />
      <link title="pdf" href="https://arxiv.org/pdf/2401.12345v2" />
    </entry>
  </feed>`;

  it("parses Atom metadata without inventing citation data", () => {
    const records = parseArxivFeed(atom);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      provider: "ARXIV",
      externalId: "2401.12345",
      title: "Preprint Title",
      abstract: "Summary text",
      authors: ["Ada Lovelace", "Grace Hopper"],
      year: 2024,
      arxivId: "2401.12345",
      topics: ["cs.DL"]
    });
  });

  it("decodes XML entities exactly once without double-unescaping", () => {
    const xml = `<feed><entry>
      <id>http://arxiv.org/abs/2401.12345v1</id>
      <published>2024-01-23T00:00:00Z</published>
      <title>Alpha &amp;amp; Beta &amp;lt;tag&amp;gt; &#65;&#x42;</title>
      <summary>Safe &amp; sound</summary>
      <author><name>Ada &amp; Grace</name></author>
    </entry></feed>`;
    const records = parseArxivFeed(xml);
    expect(records).toHaveLength(1);
    expect(records[0]?.title).toBe("Alpha &amp; Beta &lt;tag&gt; AB");
    expect(records[0]?.abstract).toBe("Safe & sound");
    expect(records[0]?.authors).toEqual(["Ada & Grace"]);
  });

  it("searches and looks up by id via XML", async () => {
    const fetchImpl = vi.fn<ProviderFetch>().mockImplementation(async () => textResponse(atom));
    const provider = createArxivProvider({
      config: configFor("ARXIV", { GALAXY_ARXIV_MIN_INTERVAL_MS: "0" }),
      fetchImpl,
      sleep: async () => undefined
    });
    const results = await provider.search("preprint", { limit: 2 });
    expect(results[0]?.externalId).toBe("2401.12345");
    const record = await provider.getPaper({ arxivId: "arXiv:2401.12345v1" });
    expect(record?.externalId).toBe("2401.12345");
    expect(await provider.getReferences({ arxivId: "2401.12345" }, { limit: 5 })).toEqual([]);
    expect(fetchImpl.mock.calls[0]![0]).toContain("search_query=all%3Apreprint");
    expect(fetchImpl.mock.calls[1]![0]).toContain("id_list=2401.12345");
  });
});

describe("Internal Library adapter", () => {
  it("delegates search/lookup and has no fabricated citation list", async () => {
    const internal = createInternalProvider({
      search: async () => [
        {
          provider: "INTERNAL",
          externalId: "paper-1",
          title: "Internal Paper",
          abstract: null,
          authors: ["Ada Lovelace"],
          year: 2024,
          venue: null,
          doi: null,
          arxivId: null,
          citationCount: null,
          url: null,
          pdfUrl: null,
          topics: [],
          provenance: "internal.library"
        }
      ],
      lookup: async () => null
    });
    const results = await internal.search("internal", { limit: 5 });
    expect(results[0]?.externalId).toBe("paper-1");
    expect(await internal.getReferences({ externalId: "paper-1" }, { limit: 5 })).toEqual([]);
    expect(await internal.getCitations()).toEqual([]);
    expect((await internal.health()).ok).toBe(true);
  });
});

describe("error safety", () => {
  it("never includes raw response bodies in provider errors", async () => {
    const fetchImpl = vi
      .fn<ProviderFetch>()
      .mockResolvedValue(
        new Response("secret-upstream-body", { status: 500, headers: { "content-type": "text/plain" } })
      );
    const provider = createOpenAlexProvider({
      config: { ...configFor("OPENALEX"), maxRetries: 0, minIntervalMs: 0 },
      fetchImpl,
      sleep: async () => undefined
    });
    await expect(provider.search("x", { limit: 1 })).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof ScholarlyProviderError &&
        !error.message.includes("secret-upstream-body")
    );
  });
});
