import { afterEach, describe, expect, it, vi } from "vitest";
import type { QdrantClient } from "../qdrant/client";
import { QdrantError } from "../qdrant/client";
import type { CanonicalChunk } from "./canonical";
import { retrieveCanonicalV2 } from "./service";
import type { DenseGeneration, RetrievalEligibility } from "./scope";
import type { RetrievalV2Db } from "./scope";
import type { EmbeddingContract } from "../embedding/config";
import type { LexicalCandidate } from "./lexical";

const CONTRACT: EmbeddingContract = {
  provider: "openai-compatible",
  model: "test-embed",
  modelRevision: "rev-1",
  dimensions: 4,
  distanceMetric: "Cosine",
  normalization: "l2",
  representationType: "chunk"
};

const GENERATION: DenseGeneration = {
  id: "gen-1",
  documentVersionId: "version-1",
  chunkSetId: "set-1",
  collectionName: "rf_chunks_abc",
  dimensions: 4,
  distanceMetric: "Cosine",
  normalization: "l2",
  configFingerprint: "sha256:abc"
};

function eligibility(overrides: Partial<RetrievalEligibility> = {}): RetrievalEligibility {
  return {
    workspaceId: "ws-1",
    viewerId: "user-1",
    scope: { kind: "workspace", id: null },
    membership: {
      id: "m-1",
      workspaceId: "ws-1",
      userId: "user-1",
      role: "member",
      status: "ACTIVE"
    },
    workspace: { id: "ws-1", status: "ACTIVE", deletedAt: null },
    papers: [
      { id: "paper-a", title: "Paper A" },
      { id: "paper-b", title: "Paper B" }
    ],
    scopeComplete: true,
    eligibleDocuments: [
      {
        paperId: "paper-a",
        paperTitle: "Paper A",
        documentId: "doc-a",
        documentVersionId: "version-1",
        documentVersion: 1,
        chunkSetId: "set-1",
        generation: GENERATION
      },
      {
        paperId: "paper-b",
        paperTitle: "Paper B",
        documentId: "doc-b",
        documentVersionId: "version-2",
        documentVersion: 2,
        chunkSetId: "set-2",
        generation: null
      }
    ],
    activeContract: CONTRACT,
    activeFingerprint: "sha256:abc",
    collectionName: "rf_chunks_abc",
    embeddingConfigurationError: false,
    chunkSetIds: ["set-1", "set-2"],
    generations: [GENERATION],
    ...overrides
  };
}

function chunk(overrides: Partial<CanonicalChunk> & Pick<CanonicalChunk, "id">): CanonicalChunk {
  return {
    id: overrides.id,
    paperId: overrides.paperId ?? "paper-a",
    documentId: overrides.documentId ?? "doc-a",
    documentVersionId: overrides.documentVersionId ?? "version-1",
    documentVersion: overrides.documentVersion ?? 1,
    chunkSetId: overrides.chunkSetId ?? "set-1",
    extractionRunId: overrides.extractionRunId ?? "run-1",
    ord: overrides.ord ?? 0,
    text: overrides.text ?? `${overrides.id} body`,
    blockKind: overrides.blockKind ?? "PARAGRAPH",
    pageNumber: overrides.pageNumber ?? 1,
    endPage: overrides.endPage ?? 1,
    sectionPath: overrides.sectionPath ?? "1 Introduction",
    bbox: overrides.bbox ?? null,
    charStart: overrides.charStart ?? 0,
    charEnd: overrides.charEnd ?? 10
  };
}

function qdrantClient(): QdrantClient {
  return {
    getCollection: vi.fn(async () => ({ exists: true, size: 4, distance: "Cosine" }))
  } as unknown as QdrantClient;
}

function lexical(ids: readonly string[]): LexicalCandidate[] {
  return ids.map((chunkId, index) => ({ chunkId, score: 1 - index / 100 }));
}

function denseCandidate(
  chunkId: string,
  overrides: Partial<{
    pointId: string;
    generationId: string;
    score: number;
    paperId: string;
    documentId: string;
    extractionRunId: string;
    chunkSetId: string;
    documentVersionId: string;
    chunkerVersion: string;
    blockKind: "PARAGRAPH" | "HEADING" | "TABLE" | "FIGURE" | "LIST" | "CODE";
    pageNumber: number;
    endPage: number;
  }> = {}
) {
  return {
    chunkId,
    pointId: `point-${chunkId}`,
    generationId: "gen-1",
    score: 0.9,
    paperId: "paper-a",
    documentId: "doc-a",
    extractionRunId: "run-1",
    chunkSetId: "set-1",
    documentVersionId: "version-1",
    chunkerVersion: "t3-3.1",
    blockKind: "PARAGRAPH" as const,
    pageNumber: 1,
    endPage: 1,
    ...overrides
  };
}

const BASE = {
  workspaceId: "ws-1",
  viewerId: "user-1",
  scope: "workspace" as const,
  scopeId: null,
  query: "graph retrieval",
  limit: 10
};

const DB = {} as RetrievalV2Db;

const GENERATION_B: DenseGeneration = {
  ...GENERATION,
  id: "gen-2",
  documentVersionId: "version-2",
  chunkSetId: "set-2"
};

afterEach(() => {
  vi.useRealTimers();
});

describe("canonical hybrid retrieval service", () => {
  it("returns a bounded lexical-only result when no dense generation exists", async () => {
    const chunks = new Map([["c1", chunk({ id: "c1" })]]);
    const result = await retrieveCanonicalV2(BASE, DB, {
      resolveEligibility: async () => eligibility({ generations: [], eligibleDocuments: [] }),
      lexicalSearch: async () => lexical(["c1"]),
      loadChunks: async () => chunks,
      revalidatePapers: async () => new Set(["paper-a"])
    });
    expect(result.retrieval.mode).toBe("lexical");
    expect(result.retrieval.degraded).toEqual([{ code: "dense-not-ready", retriever: "dense" }]);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      chunkId: "c1",
      lexicalRank: 1,
      denseRank: null,
      retrieval: "lexical",
      documentVersion: { id: "version-1", version: 1, current: true }
    });
  });

  it("fuses independent lexical and dense lists with deterministic RRF ordering", async () => {
    const chunks = new Map([
      ["c1", chunk({ id: "c1", paperId: "paper-a", pageNumber: 1 })],
      ["c2", chunk({ id: "c2", paperId: "paper-a", pageNumber: 2 })],
      ["c3", chunk({ id: "c3", paperId: "paper-b", pageNumber: 1 })]
    ]);
    const result = await retrieveCanonicalV2(BASE, DB, {
      resolveEligibility: async () => eligibility(),
      lexicalSearch: async () => lexical(["c1", "c2"]),
      embedQuery: async () => [1, 0, 0, 0],
      denseSearch: async () => [
        { id: "p2", score: 0.9, payload: {} },
        { id: "p3", score: 0.8, payload: {} }
      ],
      validateDense: async () => ({
        candidates: [
          denseCandidate("c2", { pointId: "p2", score: 0.9 }),
          denseCandidate("c3", { pointId: "p3", score: 0.8 })
        ],
        staleHitsDropped: 0,
        crossWorkspaceHitsDropped: 0,
        scopeViolationsDropped: 0
      }),
      getQdrantClient: () => ({ client: qdrantClient(), configurationError: false }),
      loadChunks: async () => chunks,
      revalidatePapers: async () => new Set(["paper-a", "paper-b"])
    });
    expect(result.retrieval.mode).toBe("hybrid");
    expect(result.retrieval.degraded).toEqual([
      { code: "dense-partial", retriever: "dense" }
    ]);
    expect(result.retrieval.coverage.dense).toEqual({
      eligibleDocuments: 2,
      coveredDocuments: 1,
      status: "partial"
    });
    expect(result.items.map((item) => item.chunkId)).toEqual(["c2", "c1", "c3"]);
    expect(result.items[0]).toMatchObject({
      retrieval: "both",
      lexicalRank: 2,
      denseRank: 1
    });
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("gen-1");
    expect(serialized).not.toContain("rf_chunks_abc");
    expect(serialized).not.toContain("pointId");
    expect(serialized).not.toContain("embeddingId");
  });

  it("forwards scope-derived paper ids and filters to Qdrant and canonical validation", async () => {
    let denseInput: unknown;
    let validationInput: unknown;
    const chunks = new Map([["c1", chunk({ id: "c1", blockKind: "PARAGRAPH", pageNumber: 1, endPage: 1 })]]);
    await retrieveCanonicalV2(
      {
        ...BASE,
        scope: "paper",
        scopeId: "paper-a",
        filters: { blockKinds: ["PARAGRAPH"], pageRange: { from: 1, to: 2 } }
      },
      DB,
      {
        resolveEligibility: async () =>
          eligibility({
            scope: { kind: "paper", id: "paper-a" },
            papers: [{ id: "paper-a", title: "Paper A" }],
            eligibleDocuments: [eligibility().eligibleDocuments[0]!],
            generations: [GENERATION]
          }),
        lexicalSearch: async () => lexical([]),
        embedQuery: async () => [1, 0, 0, 0],
        denseSearch: async (input) => {
          denseInput = input;
          return [{ id: "p1", score: 0.9, payload: {} }];
        },
        validateDense: async (input) => {
          validationInput = input;
          return {
            candidates: [denseCandidate("c1", { pointId: "p1", score: 0.9 })],
            staleHitsDropped: 0,
            crossWorkspaceHitsDropped: 0,
            scopeViolationsDropped: 0
          };
        },
        getQdrantClient: () => ({ client: qdrantClient(), configurationError: false }),
        loadChunks: async () => chunks,
        revalidatePapers: async () => new Set(["paper-a"])
      }
    );
    expect(denseInput).toMatchObject({
      paperIds: ["paper-a"],
      filters: { blockKinds: ["PARAGRAPH"], pageRange: { from: 1, to: 2 } }
    });
    expect(validationInput).toMatchObject({
      authorizedPaperIds: ["paper-a"],
      filters: { blockKinds: ["PARAGRAPH"], pageRange: { from: 1, to: 2 } }
    });
  });

  it("degrades to lexical results when Qdrant times out", async () => {
    const chunks = new Map([["c1", chunk({ id: "c1" })]]);
    const result = await retrieveCanonicalV2(BASE, DB, {
      resolveEligibility: async () => eligibility(),
      lexicalSearch: async () => lexical(["c1"]),
      embedQuery: async () => [1, 0, 0, 0],
      denseSearch: async () => {
        throw new QdrantError("timeout", "timed out");
      },
      getQdrantClient: () => ({ client: qdrantClient(), configurationError: false }),
      loadChunks: async () => chunks,
      revalidatePapers: async () => new Set(["paper-a"])
    });
    expect(result.retrieval.mode).toBe("lexical");
    expect(result.retrieval.degraded).toContainEqual({
      code: "dense-timeout",
      retriever: "dense"
    });
    expect(result.items.map((item) => item.chunkId)).toEqual(["c1"]);
  });

  it("fails closed with 503 when both retrieval channels are unavailable", async () => {
    await expect(
      retrieveCanonicalV2(BASE, DB, {
        resolveEligibility: async () =>
          eligibility({ activeContract: null, activeFingerprint: null, collectionName: null, generations: [] }),
        lexicalSearch: async () => {
          throw new Error("lexical down");
        },
        loadChunks: async () => new Map(),
        revalidatePapers: async () => new Set()
      })
    ).rejects.toMatchObject({ status: 503, code: "RETRIEVAL_UNAVAILABLE" });
  });

  it("drops candidates that fail canonical currentness or resource revalidation", async () => {
    const result = await retrieveCanonicalV2(BASE, DB, {
      resolveEligibility: async () => eligibility({ generations: [] }),
      lexicalSearch: async () => lexical(["stale", "private"]),
      loadChunks: async () => new Map([["private", chunk({ id: "private", paperId: "paper-b" })]]),
      revalidatePapers: async () => new Set(["paper-a"])
    });
    expect(result.items).toEqual([]);
    expect(result.retrieval.counts.invalidCandidatesDropped).toBe(2);
  });

  it("applies page and block-kind filters as a post-filter", async () => {
    const chunks = new Map([
      ["keep", chunk({ id: "keep", pageNumber: 3, endPage: 3, blockKind: "PARAGRAPH" })],
      ["page", chunk({ id: "page", pageNumber: 9, endPage: 9, blockKind: "PARAGRAPH" })],
      ["kind", chunk({ id: "kind", pageNumber: 3, endPage: 3, blockKind: "TABLE" })]
    ]);
    const result = await retrieveCanonicalV2(
      {
        ...BASE,
        filters: { pageRange: { from: 2, to: 5 }, blockKinds: ["PARAGRAPH"] }
      },
      DB,
      {
        resolveEligibility: async () => eligibility({ generations: [] }),
        lexicalSearch: async () => lexical(["keep", "page", "kind"]),
        loadChunks: async () => chunks,
        revalidatePapers: async () => new Set(["paper-a"])
      }
    );
    expect(result.items.map((item) => item.chunkId)).toEqual(["keep"]);
  });

  it("rejects empty and oversized queries before touching the database", async () => {
    const resolveEligibility = vi.fn();
    await expect(
      retrieveCanonicalV2({ ...BASE, query: "   " }, DB, { resolveEligibility })
    ).rejects.toMatchObject({ code: "INVALID_QUERY" });
    await expect(
      retrieveCanonicalV2({ ...BASE, query: "x".repeat(2_001) }, DB, { resolveEligibility })
    ).rejects.toMatchObject({ code: "QUERY_TOO_LONG" });
    expect(resolveEligibility).not.toHaveBeenCalled();
  });

  it("validates scope and filters in the service layer, not only at the route", async () => {
    const resolveEligibility = vi.fn();
    await expect(
      retrieveCanonicalV2({ ...BASE, scope: "universe" as never }, DB, { resolveEligibility })
    ).rejects.toMatchObject({ code: "INVALID_SCOPE" });
    await expect(
      retrieveCanonicalV2({ ...BASE, scopeId: 42 as never }, DB, { resolveEligibility })
    ).rejects.toMatchObject({ code: "INVALID_SCOPE" });
    await expect(
      retrieveCanonicalV2(
        { ...BASE, filters: { paperIds: [42 as never] } },
        DB,
        { resolveEligibility }
      )
    ).rejects.toMatchObject({ code: "INVALID_FILTER" });
    await expect(
      retrieveCanonicalV2(
        { ...BASE, filters: { blockKinds: ["UNKNOWN" as never] } },
        DB,
        { resolveEligibility }
      )
    ).rejects.toMatchObject({ code: "INVALID_FILTER" });
    expect(resolveEligibility).not.toHaveBeenCalled();
  });

  it("reports full, partial, none and empty dense coverage consistently", async () => {
    const chunks = new Map([["c1", chunk({ id: "c1" })]]);
    const common = {
      lexicalSearch: async () => lexical(["c1"]),
      loadChunks: async () => chunks,
      revalidatePapers: async () => new Set(["paper-a"])
    };

    const full = await retrieveCanonicalV2(BASE, DB, {
      ...common,
      resolveEligibility: async () =>
        eligibility({
          eligibleDocuments: eligibility().eligibleDocuments.map((document) => ({
            ...document,
            generation: document.chunkSetId === "set-1" ? GENERATION : GENERATION_B
          })),
          generations: [GENERATION, GENERATION_B],
          activeContract: null,
          activeFingerprint: null,
          collectionName: null
        })
    });
    expect(full.retrieval.coverage.dense).toEqual({
      eligibleDocuments: 2,
      coveredDocuments: 2,
      status: "full"
    });

    const partial = await retrieveCanonicalV2(BASE, DB, {
      ...common,
      resolveEligibility: async () => eligibility({ activeContract: null, activeFingerprint: null, collectionName: null, generations: [] })
    });
    expect(partial.retrieval.coverage.dense.status).toBe("partial");

    const none = await retrieveCanonicalV2(BASE, DB, {
      ...common,
      resolveEligibility: async () =>
        eligibility({
          activeContract: null,
          activeFingerprint: null,
          collectionName: null,
          generations: [],
          eligibleDocuments: eligibility().eligibleDocuments.map((document) => ({
            ...document,
            generation: null
          }))
        })
    });
    expect(none.retrieval.coverage.dense).toEqual({
      eligibleDocuments: 2,
      coveredDocuments: 0,
      status: "none"
    });

    const empty = await retrieveCanonicalV2(BASE, DB, {
      ...common,
      resolveEligibility: async () =>
        eligibility({
          papers: [],
          eligibleDocuments: [],
          generations: [],
          chunkSetIds: []
        })
    });
    expect(empty.retrieval.coverage.dense.status).toBe("empty");
    expect(empty.retrieval.degraded).toContainEqual({
      code: "dense-not-ready",
      retriever: "dense"
    });
  });

  it("reports an explicit scope-truncated degradation when the operational ceiling is reached", async () => {
    const result = await retrieveCanonicalV2(BASE, DB, {
      resolveEligibility: async () =>
        eligibility({ scopeComplete: false, generations: [], eligibleDocuments: [] }),
      lexicalSearch: async () => lexical([]),
      loadChunks: async () => new Map(),
      revalidatePapers: async () => new Set()
    });
    expect(result.retrieval.coverage.scope.complete).toBe(false);
    expect(result.retrieval.degraded).toContainEqual({
      code: "scope-truncated",
      retriever: "scope"
    });
  });

  it("computes dense coverage over eligible authorized documents only", async () => {
    const result = await retrieveCanonicalV2(BASE, DB, {
      resolveEligibility: async () =>
        eligibility({
          papers: [
            { id: "paper-a", title: "Paper A" },
            { id: "paper-b", title: "Paper B" },
            { id: "paper-private", title: "Private" }
          ],
          eligibleDocuments: [eligibility().eligibleDocuments[0]!],
          generations: [GENERATION],
          activeContract: null,
          activeFingerprint: null,
          collectionName: null
        }),
      lexicalSearch: async () => lexical([]),
      loadChunks: async () => new Map(),
      revalidatePapers: async () => new Set()
    });
    expect(result.retrieval.counts.authorizedPapers).toBe(3);
    expect(result.retrieval.coverage).toEqual({
      scope: { authorizedPapers: 3, complete: true },
      dense: { eligibleDocuments: 1, coveredDocuments: 1, status: "full" }
    });
  });

  it("returns a dense-only result when lexical retrieval fails", async () => {
    const chunks = new Map([["c1", chunk({ id: "c1" })]]);
    const result = await retrieveCanonicalV2(BASE, DB, {
      resolveEligibility: async () => eligibility(),
      lexicalSearch: async () => {
        throw new Error("lexical down");
      },
      embedQuery: async () => [1, 0, 0, 0],
      denseSearch: async () => [{ id: "p1", score: 0.9, payload: {} }],
      validateDense: async () => ({
        candidates: [denseCandidate("c1", { pointId: "p1", score: 0.9 })],
        staleHitsDropped: 0,
        crossWorkspaceHitsDropped: 0,
        scopeViolationsDropped: 0
      }),
      getQdrantClient: () => ({ client: qdrantClient(), configurationError: false }),
      loadChunks: async () => chunks,
      revalidatePapers: async () => new Set(["paper-a"])
    });
    expect(result.retrieval.mode).toBe("dense");
    expect(result.retrieval.degraded).toContainEqual({
      code: "lexical-unavailable",
      retriever: "lexical"
    });
    expect(result.items[0]).toMatchObject({ chunkId: "c1", retrieval: "dense", lexicalRank: null });
  });

  it("emits dense-stale-hits-dropped when canonical validation rejects a dense candidate", async () => {
    const result = await retrieveCanonicalV2(BASE, DB, {
      resolveEligibility: async () => eligibility(),
      lexicalSearch: async () => lexical(["c1"]),
      embedQuery: async () => [1, 0, 0, 0],
      denseSearch: async () => [
        { id: "p1", score: 0.9, payload: {} },
        { id: "p2", score: 0.8, payload: {} }
      ],
      validateDense: async () => ({
        candidates: [
          denseCandidate("c1", { pointId: "p1", score: 0.9 }),
          denseCandidate("stale", { pointId: "p2", score: 0.8 })
        ],
        staleHitsDropped: 1,
        crossWorkspaceHitsDropped: 0,
        scopeViolationsDropped: 0
      }),
      getQdrantClient: () => ({ client: qdrantClient(), configurationError: false }),
      loadChunks: async () => new Map([["c1", chunk({ id: "c1" })]]),
      revalidatePapers: async () => new Set(["paper-a"])
    });
    expect(result.retrieval.degraded).toContainEqual({
      code: "dense-stale-hits-dropped",
      retriever: "dense"
    });
    expect(result.retrieval.counts.staleDenseHitsDropped).toBe(2);
  });

  it("fails with 504 when eligibility exceeds the overall deadline", async () => {
    let clock = 0;
    await expect(
      retrieveCanonicalV2(BASE, DB, {
        now: () => clock,
        resolveEligibility: async () => {
          clock = 9_000;
          return eligibility();
        }
      })
    ).rejects.toMatchObject({ code: "RETRIEVAL_TIMEOUT", status: 504 });
  });

  it("does not materialize a success when canonical validation exceeds the deadline", async () => {
    let clock = 0;
    await expect(
      retrieveCanonicalV2(BASE, DB, {
        now: () => clock,
        resolveEligibility: async () => eligibility({ generations: [] }),
        lexicalSearch: async () => lexical(["c1"]),
        loadChunks: async () => {
          clock = 9_000;
          return new Map([["c1", chunk({ id: "c1" })]]);
        },
        revalidatePapers: async () => new Set(["paper-a"])
      })
    ).rejects.toMatchObject({ code: "RETRIEVAL_TIMEOUT", status: 504 });
  });

  it("degrades only the dense channel when its own budget expires", async () => {
    vi.useFakeTimers();
    const chunks = new Map([["c1", chunk({ id: "c1" })]]);
    const promise = retrieveCanonicalV2(BASE, DB, {
      resolveEligibility: async () => eligibility(),
      lexicalSearch: async () => lexical(["c1"]),
      embedQuery: async () => [1, 0, 0, 0],
      denseSearch: () => new Promise(() => undefined),
      getQdrantClient: () => ({ client: qdrantClient(), configurationError: false }),
      loadChunks: async () => chunks,
      revalidatePapers: async () => new Set(["paper-a"])
    });
    await vi.advanceTimersByTimeAsync(3_100);
    const result = await promise;
    expect(result.retrieval.mode).toBe("lexical");
    expect(result.retrieval.degraded).toContainEqual({
      code: "dense-timeout",
      retriever: "dense"
    });
  });

  it("fails with 503, not 504, when both channel budgets expire before the overall deadline", async () => {
    vi.useFakeTimers();
    const promise = retrieveCanonicalV2(BASE, DB, {
      resolveEligibility: async () => eligibility(),
      lexicalSearch: () => new Promise(() => undefined),
      embedQuery: async () => [1, 0, 0, 0],
      denseSearch: async () => {
        throw new QdrantError("timeout", "timed out");
      },
      getQdrantClient: () => ({ client: qdrantClient(), configurationError: false })
    });
    const expectation = expect(promise).rejects.toMatchObject({
      code: "RETRIEVAL_UNAVAILABLE",
      status: 503
    });
    await vi.advanceTimersByTimeAsync(3_100);
    await expectation;
  });

  it("returns more than five chunks for paper scope when the limit permits", async () => {
    const chunks = new Map(
      Array.from({ length: 7 }, (_, index) => {
        const id = `paper-chunk-${index}`;
        return [id, chunk({ id, paperId: "paper-a", ord: index })] as const;
      })
    );
    const result = await retrieveCanonicalV2(
      { ...BASE, scope: "paper", scopeId: "paper-a", limit: 10 },
      DB,
      {
        resolveEligibility: async () =>
          eligibility({
            scope: { kind: "paper", id: "paper-a" },
            papers: [{ id: "paper-a", title: "Paper A" }],
            eligibleDocuments: [eligibility().eligibleDocuments[0]!],
            generations: []
          }),
        lexicalSearch: async () => lexical([...chunks.keys()]),
        loadChunks: async () => chunks,
        revalidatePapers: async () => new Set(["paper-a"])
      }
    );
    expect(result.items).toHaveLength(7);
  });

  it("keeps the five-chunk per-paper cap for workspace scope", async () => {
    const chunks = new Map(
      Array.from({ length: 7 }, (_, index) => {
        const id = `workspace-chunk-${index}`;
        return [id, chunk({ id, paperId: "paper-a", ord: index })] as const;
      })
    );
    const result = await retrieveCanonicalV2(BASE, DB, {
      resolveEligibility: async () => eligibility({ generations: [] }),
      lexicalSearch: async () => lexical([...chunks.keys()]),
      loadChunks: async () => chunks,
      revalidatePapers: async () => new Set(["paper-a", "paper-b"])
    });
    expect(result.items).toHaveLength(5);
  });

  it("passes a bounded timeout to dense canonical validation", async () => {
    let observedTimeoutMs = 0;
    await retrieveCanonicalV2(BASE, DB, {
      overallBudgetMs: 5_000,
      resolveEligibility: async () => eligibility(),
      lexicalSearch: async () => lexical([]),
      embedQuery: async () => [1, 0, 0, 0],
      denseSearch: async () => [{ id: "p1", score: 0.9, payload: {} }],
      validateDense: async (input) => {
        observedTimeoutMs = input.timeoutMs ?? 0;
        return {
          candidates: [denseCandidate("c1", { pointId: "p1", score: 0.9 })],
          staleHitsDropped: 0,
          crossWorkspaceHitsDropped: 0,
          scopeViolationsDropped: 0
        };
      },
      getQdrantClient: () => ({ client: qdrantClient(), configurationError: false }),
      loadChunks: async () => new Map([["c1", chunk({ id: "c1" })]]),
      revalidatePapers: async () => new Set(["paper-a"])
    });
    expect(observedTimeoutMs).toBeGreaterThan(0);
    expect(observedTimeoutMs).toBeLessThanOrEqual(5_000);
  });

  it("does not return a success response when the deadline expires during DTO serialization", async () => {
    let clock = 0;
    const lateChunk = chunk({ id: "c1" });
    Object.defineProperty(lateChunk, "text", {
      get() {
        clock = 9_000;
        return "late text";
      }
    });
    await expect(
      retrieveCanonicalV2(BASE, DB, {
        now: () => clock,
        resolveEligibility: async () => eligibility({ generations: [] }),
        lexicalSearch: async () => lexical(["c1"]),
        loadChunks: async () => new Map([["c1", lateChunk]]),
        revalidatePapers: async () => new Set(["paper-a"])
      })
    ).rejects.toMatchObject({ code: "RETRIEVAL_TIMEOUT", status: 504 });
  });
});
