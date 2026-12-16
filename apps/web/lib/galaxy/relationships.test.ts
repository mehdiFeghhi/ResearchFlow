import { describe, expect, it } from "vitest";
import {
  canonicalRelationshipPair,
  cosineSimilarity,
  deriveBibliographicCoupling,
  deriveCoCitation,
  deriveSharedAuthors,
  deriveSharedTopics,
  deriveSharedVenue,
  lexicalCosineSimilarity,
  normalizeVenue,
  roundScore
} from "./relationships";
import { evaluateFallbackMatch, hasIdentifierConflict, normalizedAuthorSet } from "./identity";
import {
  buildGalaxyHref,
  buildJourneyGalaxyOrigin,
  buildPaperGalaxyOrigin,
  galaxyReturnLabelKey,
  parseGalaxyRouteState,
  resolveGalaxyReturnHref,
  sanitizeLibraryQuery
} from "./navigation";
import {
  ALL_RELATIONSHIP_TYPES,
  computeGalaxyLayout,
  defaultNodeFilters,
  explainRelationship,
  filterGalaxyGraph,
  formatSimilarityScore,
  mergeNeighborhood,
  nodeRadius
} from "./model";
import type { GalaxyEdgeDto, GalaxyNeighborhoodDto, GalaxyPaperDto } from "./dto";

describe("relationship derivations", () => {
  it("derives shared authors, venue and topics from exact normalized metadata", () => {
    expect(deriveSharedAuthors(["Ada Lovelace", "Grace Hopper"], ["ada  lovelace", "Alan Turing"])).toEqual([
      "Ada Lovelace"
    ]);
    expect(deriveSharedVenue("NeurIPS", "neurips")).toBe("NeurIPS");
    expect(deriveSharedVenue("NeurIPS", "ICML")).toBeNull();
    expect(deriveSharedVenue(null, "ICML")).toBeNull();
    expect(normalizeVenue("  International   Conference ")).toBe("international conference");
    expect(deriveSharedTopics(["Graphs", "Retrieval"], ["retrieval", "Systems"])).toEqual(["Retrieval"]);
  });

  it("computes bibliographic coupling from actual shared reference counts", () => {
    const refs = new Map<string, Set<string>>([
      ["a", new Set(["r1", "r2", "r3"])],
      ["b", new Set(["r2", "r3", "r4"])],
      ["c", new Set(["r9"])]
    ]);
    const coupling = deriveBibliographicCoupling(refs);
    expect(coupling).toEqual([
      { sourcePaperId: "a", targetPaperId: "b", count: 2, sharedReferences: ["r2", "r3"] }
    ]);
  });

  it("computes co-citation from citing papers that cite both works", () => {
    const citations = new Map<string, Set<string>>([
      ["c1", new Set(["a", "b", "c"])],
      ["c2", new Set(["a", "b"])],
      ["c3", new Set(["b", "c"])]
    ]);
    const co = deriveCoCitation(citations);
    expect(co).toEqual(
      expect.arrayContaining([
        { sourcePaperId: "a", targetPaperId: "b", count: 2, citingPaperIds: ["c1", "c2"] },
        { sourcePaperId: "a", targetPaperId: "c", count: 1, citingPaperIds: ["c1"] },
        { sourcePaperId: "b", targetPaperId: "c", count: 2, citingPaperIds: ["c1", "c3"] }
      ])
    );
  });

  it("orders symmetric relationship endpoints canonically and keeps citations directed", () => {
    expect(canonicalRelationshipPair("z", "a", "SEMANTIC_SIMILARITY")).toEqual({
      sourcePaperId: "a",
      targetPaperId: "z"
    });
    expect(canonicalRelationshipPair("z", "a", "CITES")).toEqual({
      sourcePaperId: "z",
      targetPaperId: "a"
    });
  });

  it("computes real cosine and lexical similarity without inventing scores", () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBe(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBe(0);
    expect(cosineSimilarity([1, 0], [1])).toBe(0);
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
    expect(lexicalCosineSimilarity("graph retrieval systems", "graph retrieval methods")).toBeGreaterThan(0.4);
    expect(lexicalCosineSimilarity("", "graph retrieval")).toBe(0);
    expect(roundScore(0.123456)).toBe(0.1235);
  });
});

describe("identity fallback safety", () => {
  const record = {
    title: "Attention Is All You Need!",
    year: 2017,
    authors: ["Ashish Vaswani", "Noam Shazeer"],
    doi: "10.1000/abc",
    arxivId: null
  };

  it("accepts exact normalized title + year + author overlap", () => {
    const result = evaluateFallbackMatch(record, {
      title: "attention is all you need",
      authors: ["ashish vaswani"],
      publishedAt: new Date("2017-06-01"),
      doi: null,
      arxivId: null
    });
    expect(result.matched).toBe(true);
  });

  it("refuses title-only, year-mismatched, author-mismatched and identifier-conflicting matches", () => {
    expect(
      evaluateFallbackMatch(record, {
        title: "Attention Is All You Need",
        authors: [],
        publishedAt: new Date("2017-01-01"),
        doi: null,
        arxivId: null
      }).reasons
    ).toContain("author_mismatch");
    expect(
      evaluateFallbackMatch(record, {
        title: "Attention Is All You Need",
        authors: ["Ashish Vaswani"],
        publishedAt: new Date("2020-01-01"),
        doi: null,
        arxivId: null
      }).reasons
    ).toContain("year_mismatch");
    expect(
      evaluateFallbackMatch(record, {
        title: "A Different Title",
        authors: ["Ashish Vaswani"],
        publishedAt: new Date("2017-01-01"),
        doi: null,
        arxivId: null
      }).reasons
    ).toContain("title_mismatch");
    expect(
      evaluateFallbackMatch(record, {
        title: "Attention Is All You Need",
        authors: ["Ashish Vaswani"],
        publishedAt: new Date("2017-01-01"),
        doi: "10.1000/other",
        arxivId: null
      }).matched
    ).toBe(false);
    expect(hasIdentifierConflict(record, { doi: "10.1000/other", arxivId: null })).toBe(true);
    expect(normalizedAuthorSet(["  Ada   Lovelace "])).toEqual(new Set(["ada lovelace"]));
  });
});

describe("Galaxy navigation validation", () => {
  it("sanitizes library query strings to allowlisted keys only", () => {
    expect(
      sanitizeLibraryQuery(
        "?time=month&state=reading&redirect=https://evil.test&q=graph&label=x"
      )
    ).toBe("time=month&q=graph&label=x&state=reading");
    expect(sanitizeLibraryQuery("?tag=&topic=")).toBe("");
  });

  it("builds and parses workspace-scoped links preserving origin context", () => {
    const href = buildGalaxyHref({
      workspaceId: "ws-1",
      paperId: "paper-1",
      origin: {
        source: "journey",
        journeyId: "journey-1",
        layout: "personal",
        entityType: "PAPER",
        entityId: "paper-1"
      },
      portal: true,
      expand: true
    });
    expect(href).toContain("/w/ws-1/galaxy?");
    const url = new URL(`https://example.test${href}`);
    const state = parseGalaxyRouteState(url.searchParams, "ws-1");
    expect(state).toMatchObject({
      workspaceId: "ws-1",
      focalPaperId: "paper-1",
      autoExpand: true,
      enteredFromPortal: true,
      origin: {
        source: "journey",
        journeyId: "journey-1",
        layout: "personal",
        entityType: "PAPER",
        entityId: "paper-1"
      }
    });
    expect(resolveGalaxyReturnHref(state.origin, "ws-1")).toBe(
      "/w/ws-1/journey?journeyId=journey-1&layout=personal&entityType=PAPER&entityId=paper-1"
    );
    expect(galaxyReturnLabelKey(state.origin)).toBe("returnToJourney");
  });

  it("rebuilds library and paper returns without trusting arbitrary URLs", () => {
    const state = parseGalaxyRouteState(
      {
        origin: "library",
        returnQuery: "?time=week&next=https://evil.test&q=graph",
        paperId: "paper-1"
      },
      "ws-1"
    );
    expect(state.origin).toEqual({ source: "library", query: "time=week&q=graph" });
    expect(resolveGalaxyReturnHref(state.origin, "ws-1")).toBe("/library?time=week&q=graph");

    const paperOrigin = buildPaperGalaxyOrigin({ paperId: "paper-1", from: "today" });
    expect(paperOrigin).toEqual({ source: "paper", paperId: "paper-1", from: "today" });
    expect(resolveGalaxyReturnHref(paperOrigin, "ws-1")).toBe(
      "/papers/paper-1?from=today"
    );
    const unsafePaper = parseGalaxyRouteState(
      { origin: "paper", originPaperId: "javascript:alert(1)", from: "evil" },
      "ws-1"
    );
    expect(unsafePaper.origin).toEqual({ source: "direct" });
  });

  it("rejects malformed paper ids and sanitizes journey origin fields", () => {
    const state = parseGalaxyRouteState(
      {
        paperId: "../../etc/passwd",
        origin: "journey",
        journeyId: "good-1",
        layout: "weird",
        entityType: "INVALID",
        entityId: "bad id"
      },
      "ws-1"
    );
    expect(state.focalPaperId).toBeNull();
    expect(state.origin).toEqual({
      source: "journey",
      journeyId: "good-1",
      layout: undefined,
      entityType: undefined,
      entityId: undefined
    });
    const built = buildJourneyGalaxyOrigin({
      journeyId: "j1",
      layout: "personal",
      entityType: "PAPER",
      entityId: "p-1"
    });
    expect(built).toEqual({
      source: "journey",
      journeyId: "j1",
      layout: "personal",
      entityType: "PAPER",
      entityId: "p-1"
    });
  });
});

function paper(id: string, overrides: Partial<GalaxyPaperDto> = {}): GalaxyPaperDto {
  return {
    id,
    title: `Paper ${id}`,
    authors: [`Author ${id}`],
    year: 2024,
    venue: "Venue",
    citationCount: 10,
    citationCountSource: "openalex",
    abstract: "Graph retrieval abstract",
    doi: null,
    arxivId: null,
    source: "openalex",
    externalUrl: null,
    pdfUrl: null,
    inLibrary: true,
    providers: ["openalex"],
    identities: [],
    topics: [],
    ...overrides
  };
}

function edge(
  id: string,
  sourcePaperId: string,
  targetPaperId: string,
  type: GalaxyEdgeDto["type"],
  overrides: Partial<GalaxyEdgeDto> = {}
): GalaxyEdgeDto {
  return {
    id,
    sourcePaperId,
    targetPaperId,
    type,
    score: null,
    sourceProvider: "internal",
    derivationMethod: "test",
    evidence: {},
    lastUpdatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides
  };
}

describe("Galaxy layout, filtering and explainability", () => {
  const nodes = [
    paper("focal", { year: 2024 }),
    paper("ref", { year: 2020, authors: ["Ada Lovelace"], venue: "NeurIPS" }),
    paper("cite", { year: 2025, authors: ["Grace Hopper"], venue: "ICML", providers: ["crossref"] }),
    paper("sim", { year: 2023 })
  ];
  const edges = [
    edge("e1", "focal", "ref", "CITES"),
    edge("e2", "cite", "focal", "CITES"),
    edge("e3", "focal", "sim", "SEMANTIC_SIMILARITY", {
      score: 0.82,
      evidence: { method: "embedding_cosine", score: 0.82 }
    })
  ];

  it("places the focal paper at the origin and returns deterministic positions", () => {
    const first = computeGalaxyLayout(nodes, edges, "focal");
    const second = computeGalaxyLayout([...nodes].reverse(), [...edges].reverse(), "focal");
    expect(first.get("focal")).toEqual({ x: 0, y: 0, z: 0 });
    expect(first.get("ref")).toEqual(second.get("ref"));
    expect(first.get("ref")!.x).toBeGreaterThan(0);
    for (const position of first.values()) {
      expect(Number.isFinite(position.x)).toBe(true);
      expect(Number.isFinite(position.y)).toBe(true);
      expect(Number.isFinite(position.z)).toBe(true);
    }
  });

  it("filters by relationship type, year, author, venue and provider while keeping focal visible", () => {
    const filters = {
      ...defaultNodeFilters(),
      types: new Set(["CITES"] as const)
    };
    const citesOnly = filterGalaxyGraph(nodes, edges, filters, "focal");
    expect(citesOnly.visibleNodes.map((node) => node.id).sort()).toEqual(["cite", "focal", "ref"]);
    expect(citesOnly.visibleEdges).toHaveLength(2);

    const byAuthor = filterGalaxyGraph(
      nodes,
      edges,
      { ...defaultNodeFilters(), author: "lovelace" },
      "focal"
    );
    expect(byAuthor.visibleNodes.map((node) => node.id).sort()).toEqual(["focal", "ref"]);

    const byYear = filterGalaxyGraph(
      nodes,
      edges,
      { ...defaultNodeFilters(), minYear: 2024 },
      "focal"
    );
    expect(byYear.visibleNodes.map((node) => node.id).sort()).toEqual(["cite", "focal"]);

    const byProvider = filterGalaxyGraph(
      nodes,
      edges,
      { ...defaultNodeFilters(), provider: "crossref" },
      "focal"
    );
    expect(byProvider.visibleNodes.map((node) => node.id).sort()).toEqual(["cite", "focal"]);
    expect(ALL_RELATIONSHIP_TYPES).toContain("RELATED");
  });

  it("merges neighborhoods without duplicating nodes or edges", () => {
    const incoming: GalaxyNeighborhoodDto = {
      workspaceId: "ws-1",
      focalPaperId: "focal",
      nodes: nodes.slice(0, 2),
      edges: edges.slice(0, 1),
      providers: [],
      pendingTasks: [],
      recentTasks: [],
      derivedAt: "2026-01-01T00:00:00.000Z"
    };
    const merged = mergeNeighborhood(
      {
        nodes: new Map(nodes.map((node) => [node.id, node])),
        edges: new Map(edges.map((item) => [`${item.sourcePaperId}:${item.targetPaperId}:${item.type}`, item]))
      },
      incoming
    );
    expect(merged.nodes.size).toBe(nodes.length);
    expect(merged.edges.size).toBe(edges.length);
  });

  it("explains relationships with actual evidence and direction", () => {
    expect(explainRelationship(edges[0]!, "focal")).toEqual({
      key: "relationCitedByThisPaper",
      values: {}
    });
    expect(explainRelationship(edges[0]!, "ref")).toEqual({
      key: "relationCitesThisPaper",
      values: {}
    });
    expect(
      explainRelationship(
        edge("c", "a", "b", "BIBLIOGRAPHIC_COUPLING", {
          score: 14,
          evidence: { sharedReferences: 14 }
        }),
        "a"
      )
    ).toEqual({ key: "relationSharesReferences", values: { count: 14 } });
    expect(
      explainRelationship(
        edge("cc", "a", "b", "CO_CITATION", { score: 3, evidence: { coCitedBy: 3 } }),
        "a"
      )
    ).toEqual({ key: "relationCoCited", values: { count: 3 } });
    expect(explainRelationship(edges[2]!, "focal")).toEqual({
      key: "relationSemanticEmbedding",
      values: { score: "0.82" }
    });
    expect(
      explainRelationship(
        edge("lex", "a", "b", "SEMANTIC_SIMILARITY", {
          score: 0.31,
          evidence: { method: "lexical_term_cosine" }
        }),
        "a"
      )
    ).toEqual({ key: "relationSemanticLexical", values: { score: "0.31" } });
    expect(
      explainRelationship(
        edge("sa", "a", "b", "SHARED_AUTHOR", { evidence: { sharedAuthors: ["Ada Lovelace"] } }),
        "a"
      )
    ).toEqual({ key: "relationSharedAuthors", values: { names: "Ada Lovelace" } });
    expect(
      explainRelationship(
        edge("st", "a", "b", "SHARED_TOPIC", { evidence: { sharedTopics: ["Graphs"] } }),
        "a"
      )
    ).toEqual({ key: "relationSharedTopics", values: { topics: "Graphs" } });
    expect(
      explainRelationship(
        edge("sv", "a", "b", "SHARED_VENUE", { evidence: { venue: "NeurIPS" } }),
        "a"
      )
    ).toEqual({ key: "relationSameVenue", values: { venue: "NeurIPS" } });
    expect(formatSimilarityScore(0.826)).toBe("0.83");
    expect(nodeRadius(nodes[1]!, false, 2)).toBeGreaterThan(0.28);
    expect(nodeRadius(nodes[0]!, true, 3)).toBe(0.72);
  });
});
