import { describe, expect, it, vi } from "vitest";
import type { QdrantClient, QdrantSearchHit } from "../qdrant/client";
import { buildDenseFilter, parseDensePayload, searchDense, validateDenseHits } from "./dense";
import type { DenseGeneration, RetrievalV2Db } from "./scope";
import type { DensePayloadV2 } from "../qdrant/payload";

const GENERATION: DenseGeneration = {
  id: "gen-1",
  documentVersionId: "version-1",
  chunkSetId: "set-1",
  collectionName: "rf_chunks_abc",
  dimensions: 3,
  distanceMetric: "Cosine",
  normalization: "l2",
  configFingerprint: "sha256:abc"
};

function payload(overrides: Record<string, unknown> = {}): DensePayloadV2 {
  return {
    schemaVersion: 2,
    workspaceId: "ws-1",
    paperId: "paper-1",
    documentId: "doc-1",
    documentVersionId: "version-1",
    extractionRunId: "run-1",
    chunkSetId: "set-1",
    documentChunkId: "chunk-1",
    embeddingGenerationId: "gen-1",
    embeddingId: "embedding-1",
    representationType: "chunk",
    provider: "openai-compatible",
    model: "test-embed",
    modelRevision: "rev-1",
    dimensions: 3,
    distanceMetric: "Cosine",
    normalization: "l2",
    configFingerprint: "sha256:abc",
    chunkerVersion: "t3-3.1",
    blockKind: "PARAGRAPH",
    pageNumber: 3,
    endPage: 4,
    indexedAt: "2026-12-10T12:00:00.000Z",
    ...overrides
  } as DensePayloadV2;
}

function hit(overrides: Partial<QdrantSearchHit> = {}): QdrantSearchHit {
  return { id: "point-1", score: 0.9, payload: { ...payload() }, ...overrides };
}

function embeddingRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "embedding-1",
    qdrantPointId: "point-1",
    embeddingGenerationId: "gen-1",
    documentId: "doc-1",
    documentChunkId: "chunk-1",
    chunkSetId: "set-1",
    documentVersionId: "version-1",
    extractionRunId: "run-1",
    configFingerprint: "sha256:abc",
    collectionName: "rf_chunks_abc",
    dimensions: 3,
    distanceMetric: "Cosine",
    normalization: "l2",
    syncStatus: "UPSERTED",
    ...overrides
  };
}

function fakeDb(rows: unknown[]): RetrievalV2Db {
  return {
    embedding: { findMany: vi.fn(async () => rows) }
  } as unknown as RetrievalV2Db;
}

function validation(overrides: Record<string, unknown> = {}) {
  return {
    workspaceId: "ws-1",
    hits: [hit()],
    generations: [GENERATION],
    authorizedPaperIds: ["paper-1", "paper-2"],
    activeFingerprint: "sha256:abc",
    activeDimensions: 3,
    activeDistanceMetric: "Cosine",
    activeCollectionName: "rf_chunks_abc",
    ...overrides
  };
}

describe("dense retrieval payload and filter contract", () => {
  it("builds the mandatory workspace, paper, active-generation, fingerprint and schema filters", () => {
    expect(
      buildDenseFilter({
        workspaceId: "ws-1",
        paperIds: ["paper-2", "paper-1", "paper-1"],
        generationIds: ["gen-2", "gen-1"],
        configFingerprint: "sha256:abc"
      })
    ).toEqual({
      must: [
        { key: "workspaceId", match: { value: "ws-1" } },
        { key: "paperId", match: { any: ["paper-1", "paper-2"] } },
        { key: "embeddingGenerationId", match: { any: ["gen-1", "gen-2"] } },
        { key: "configFingerprint", match: { value: "sha256:abc" } },
        { key: "schemaVersion", match: { value: 2 } }
      ]
    });
  });

  it("adds block-kind and page-range predicates for filter-aware retrieval", () => {
    expect(
      buildDenseFilter({
        workspaceId: "ws-1",
        paperIds: ["paper-1"],
        generationIds: ["gen-1"],
        configFingerprint: "sha256:abc",
        filters: { blockKinds: ["TABLE", "PARAGRAPH"], pageRange: { from: 2, to: 5 } }
      }).must
    ).toEqual([
      { key: "workspaceId", match: { value: "ws-1" } },
      { key: "paperId", match: { any: ["paper-1"] } },
      { key: "embeddingGenerationId", match: { any: ["gen-1"] } },
      { key: "configFingerprint", match: { value: "sha256:abc" } },
      { key: "schemaVersion", match: { value: 2 } },
      { key: "blockKind", match: { any: ["PARAGRAPH", "TABLE"] } },
      { key: "pageNumber", range: { lte: 5 } },
      { key: "endPage", range: { gte: 2 } }
    ]);
  });

  it("fails closed instead of building a broad search when scope identity is missing", () => {
    const base = {
      workspaceId: "ws-1",
      paperIds: ["paper-1"],
      generationIds: ["gen-1"],
      configFingerprint: "sha256:abc"
    };
    expect(() => buildDenseFilter({ ...base, workspaceId: "" })).toThrow();
    expect(() => buildDenseFilter({ ...base, paperIds: [] })).toThrow();
    expect(() => buildDenseFilter({ ...base, generationIds: [] })).toThrow();
    expect(() => buildDenseFilter({ ...base, configFingerprint: "" })).toThrow();
  });

  it("rejects a filter that exceeds the authorized-scope ceiling", () => {
    const base = {
      workspaceId: "ws-1",
      paperIds: ["paper-1"],
      generationIds: ["gen-1"],
      configFingerprint: "sha256:abc"
    };
    const tooMany = Array.from({ length: 1_001 }, (_, index) => `paper-${index}`);
    expect(() => buildDenseFilter({ ...base, paperIds: tooMany })).toThrowError(
      expect.objectContaining({ code: "invalid-request" })
    );
    expect(() =>
      buildDenseFilter({ ...base, generationIds: tooMany })
    ).toThrowError(expect.objectContaining({ code: "invalid-request" }));

    const atCeiling = Array.from({ length: 1_000 }, (_, index) => `paper-${index}`);
    expect(buildDenseFilter({ ...base, paperIds: atCeiling }).must[1]).toEqual({
      key: "paperId",
      match: { any: atCeiling.sort() }
    });
  });

  it("sends the mandatory filter and orders higher-is-better metrics descending", async () => {
    const search = vi.fn(async () => [hit({ id: "point-2", score: 0.5 }), hit()]);
    const client = { search } as unknown as QdrantClient;
    const hits = await searchDense(
      {
        collectionName: "rf_chunks_abc",
        vector: [1, 0, 0],
        workspaceId: "ws-1",
        paperIds: ["paper-1"],
        generationIds: ["gen-1"],
        configFingerprint: "sha256:abc",
        dimensions: 3,
        distanceMetric: "Cosine",
        limit: 10,
        timeoutMs: 2_000
      },
      client
    );
    expect(search).toHaveBeenCalledWith({
      name: "rf_chunks_abc",
      vector: [1, 0, 0],
      filter: {
        must: [
          { key: "workspaceId", match: { value: "ws-1" } },
          { key: "paperId", match: { any: ["paper-1"] } },
          { key: "embeddingGenerationId", match: { any: ["gen-1"] } },
          { key: "configFingerprint", match: { value: "sha256:abc" } },
          { key: "schemaVersion", match: { value: 2 } }
        ]
      },
      limit: 10,
      timeoutMs: 2_000
    });
    expect(hits.map((entry) => entry.id)).toEqual(["point-1", "point-2"]);
  });

  it("orders lower-is-better metrics ascending", async () => {
    const search = vi.fn(async () => [hit({ id: "point-2", score: 0.5 }), hit()]);
    const client = { search } as unknown as QdrantClient;
    const hits = await searchDense(
      {
        collectionName: "rf_chunks_abc",
        vector: [1, 0, 0],
        workspaceId: "ws-1",
        paperIds: ["paper-1"],
        generationIds: ["gen-1"],
        configFingerprint: "sha256:abc",
        dimensions: 3,
        distanceMetric: "Euclid",
        limit: 10,
        timeoutMs: 2_000
      },
      client
    );
    expect(hits.map((entry) => entry.id)).toEqual(["point-2", "point-1"]);
  });

  it("parses only complete, typed v2 payloads", () => {
    expect(parseDensePayload(payload())).toEqual(payload());
    expect(parseDensePayload(payload({ documentChunkId: undefined }))).toBeNull();
    expect(parseDensePayload(payload({ dimensions: "3" }))).toBeNull();
    expect(parseDensePayload(payload({ schemaVersion: 1 }))).toBeNull();
    expect(parseDensePayload(null)).toBeNull();
  });

  it("drops forged paper metadata, cross-Workspace payloads and legacy v1 points before PostgreSQL", async () => {
    const db = fakeDb([embeddingRow()]);
    const result = await validateDenseHits(
      validation({
        hits: [
          hit({ id: "foreign", payload: payload({ workspaceId: "ws-2" }) }),
          hit({ id: "forged-paper", payload: payload({ paperId: "private-paper" }) }),
          hit({ id: "wrong-generation", payload: payload({ embeddingGenerationId: "gen-old" }) }),
          hit({ id: "wrong-fingerprint", payload: payload({ configFingerprint: "sha256:old" }) }),
          hit({ id: "wrong-dimensions", payload: payload({ dimensions: 4 }) }),
          hit({ id: "legacy", payload: { ...payload(), schemaVersion: 1 } })
        ]
      }),
      db
    );
    expect(result.candidates).toEqual([]);
    expect(result.crossWorkspaceHitsDropped).toBe(1);
    expect(result.scopeViolationsDropped).toBe(1);
    expect(result.staleHitsDropped).toBe(4);
    expect(db.embedding.findMany).not.toHaveBeenCalled();
  });

  it("rejects payload metadata that disagrees with the requested block/page filters", async () => {
    const db = fakeDb([embeddingRow()]);
    const result = await validateDenseHits(
      validation({
        filters: { blockKinds: ["TABLE"], pageRange: { from: 10, to: 20 } },
        hits: [hit()]
      }),
      db
    );
    expect(result.candidates).toEqual([]);
    expect(db.embedding.findMany).not.toHaveBeenCalled();
  });

  it("validates every surviving hit against a UPSERTED canonical embedding row", async () => {
    const db = fakeDb([embeddingRow()]);
    const result = await validateDenseHits(validation(), db);
    expect(result.candidates).toEqual([
      {
        chunkId: "chunk-1",
        pointId: "point-1",
        generationId: "gen-1",
        score: 0.9,
        paperId: "paper-1",
        documentId: "doc-1",
        extractionRunId: "run-1",
        chunkSetId: "set-1",
        documentVersionId: "version-1",
        chunkerVersion: "t3-3.1",
        blockKind: "PARAGRAPH",
        pageNumber: 3,
        endPage: 4
      }
    ]);
    expect(result.scopeViolationsDropped).toBe(0);
  });

  it("drops a point whose outbox row is missing, not UPSERTED or mismatched", async () => {
    const missing = fakeDb([]);
    expect((await validateDenseHits(validation(), missing)).candidates).toEqual([]);

    const notSynced = fakeDb([embeddingRow({ syncStatus: "PENDING" })]);
    expect((await validateDenseHits(validation(), notSynced)).candidates).toEqual([]);

    for (const mismatch of [
      { documentChunkId: "other-chunk" },
      { documentId: "other-doc" },
      { extractionRunId: "other-run" },
      { documentVersionId: "other-version" }
    ]) {
      const db = fakeDb([embeddingRow(mismatch)]);
      expect((await validateDenseHits(validation(), db)).candidates).toEqual([]);
    }
  });

  it("collapses duplicate chunk ids to their best dense occurrence", async () => {
    const db = fakeDb([embeddingRow()]);
    const result = await validateDenseHits(
      validation({
        hits: [hit(), hit({ id: "point-2", score: 0.7 })]
      }),
      db
    );
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]!.pointId).toBe("point-1");
  });
});
