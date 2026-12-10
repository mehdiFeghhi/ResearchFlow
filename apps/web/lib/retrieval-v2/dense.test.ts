import { describe, expect, it, vi } from "vitest";
import type { QdrantClient, QdrantSearchHit } from "../qdrant/client";
import {
  buildDenseFilter,
  parseDensePayload,
  searchDense,
  validateDenseHits
} from "./dense";
import type { DenseGeneration, RetrievalV2Db } from "./scope";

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

function payload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    workspaceId: "ws-1",
    documentChunkId: "chunk-1",
    embeddingGenerationId: "gen-1",
    embeddingId: "embedding-1",
    chunkSetId: "set-1",
    documentVersionId: "version-1",
    configFingerprint: "sha256:abc",
    dimensions: 3,
    representationType: "chunk",
    ...overrides
  };
}

function hit(overrides: Partial<QdrantSearchHit> = {}): QdrantSearchHit {
  return { id: "point-1", score: 0.9, payload: payload(), ...overrides };
}

function embeddingRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "embedding-1",
    qdrantPointId: "point-1",
    embeddingGenerationId: "gen-1",
    documentChunkId: "chunk-1",
    chunkSetId: "set-1",
    documentVersionId: "version-1",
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

describe("dense retrieval contract", () => {
  it("builds the mandatory workspace, active-generation and fingerprint filter", () => {
    expect(
      buildDenseFilter({
        workspaceId: "ws-1",
        generationIds: ["gen-2", "gen-1"],
        configFingerprint: "sha256:abc"
      })
    ).toEqual({
      must: [
        { key: "workspaceId", match: { value: "ws-1" } },
        { key: "embeddingGenerationId", match: { any: ["gen-1", "gen-2"] } },
        { key: "configFingerprint", match: { value: "sha256:abc" } }
      ]
    });
  });

  it("parses only complete, typed payloads", () => {
    expect(parseDensePayload(payload())).toEqual({
      workspaceId: "ws-1",
      documentChunkId: "chunk-1",
      embeddingGenerationId: "gen-1",
      embeddingId: "embedding-1",
      chunkSetId: "set-1",
      documentVersionId: "version-1",
      configFingerprint: "sha256:abc",
      dimensions: 3,
      representationType: "chunk"
    });
    expect(parseDensePayload(payload({ documentChunkId: undefined }))).toBeNull();
    expect(parseDensePayload(payload({ dimensions: "3" }))).toBeNull();
    expect(parseDensePayload(null)).toBeNull();
  });

  it("sends the mandatory filter and orders higher-is-better metrics descending", async () => {
    const search = vi.fn(async () => [hit({ id: "point-2", score: 0.5 }), hit()]);
    const client = { search } as unknown as QdrantClient;
    const hits = await searchDense(
      {
        collectionName: "rf_chunks_abc",
        vector: [1, 0, 0],
        workspaceId: "ws-1",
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
          { key: "embeddingGenerationId", match: { any: ["gen-1"] } },
          { key: "configFingerprint", match: { value: "sha256:abc" } }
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

  it("drops cross-Workspace and incompatible payloads without querying PostgreSQL", async () => {
    const db = fakeDb([embeddingRow()]);
    const result = await validateDenseHits(
      {
        workspaceId: "ws-1",
        hits: [
          hit({ id: "foreign", payload: payload({ workspaceId: "ws-2" }) }),
          hit({ id: "wrong-generation", payload: payload({ embeddingGenerationId: "gen-old" }) }),
          hit({ id: "wrong-fingerprint", payload: payload({ configFingerprint: "sha256:old" }) }),
          hit({ id: "wrong-dimensions", payload: payload({ dimensions: 4 }) })
        ],
        generations: [GENERATION],
        activeFingerprint: "sha256:abc",
        activeDimensions: 3,
        activeDistanceMetric: "Cosine",
        activeCollectionName: "rf_chunks_abc"
      },
      db
    );
    expect(result.candidates).toEqual([]);
    expect(result.crossWorkspaceHitsDropped).toBe(1);
    expect(result.staleHitsDropped).toBe(3);
    expect(db.embedding.findMany).not.toHaveBeenCalled();
  });

  it("validates every surviving hit against a UPSERTED canonical embedding row", async () => {
    const db = fakeDb([embeddingRow()]);
    const result = await validateDenseHits(
      {
        workspaceId: "ws-1",
        hits: [hit()],
        generations: [GENERATION],
        activeFingerprint: "sha256:abc",
        activeDimensions: 3,
        activeDistanceMetric: "Cosine",
        activeCollectionName: "rf_chunks_abc"
      },
      db
    );
    expect(result.candidates).toEqual([
      { chunkId: "chunk-1", pointId: "point-1", generationId: "gen-1", score: 0.9 }
    ]);
  });

  it("drops a point whose outbox row is missing, not UPSERTED or mismatched", async () => {
    const missing = fakeDb([]);
    const base = {
      workspaceId: "ws-1",
      hits: [hit()],
      generations: [GENERATION],
      activeFingerprint: "sha256:abc",
      activeDimensions: 3,
      activeDistanceMetric: "Cosine",
      activeCollectionName: "rf_chunks_abc"
    };
    expect((await validateDenseHits(base, missing)).candidates).toEqual([]);

    const notSynced = fakeDb([embeddingRow({ syncStatus: "PENDING" })]);
    expect((await validateDenseHits(base, notSynced)).candidates).toEqual([]);

    const mismatched = fakeDb([embeddingRow({ documentChunkId: "other-chunk" })]);
    expect((await validateDenseHits(base, mismatched)).candidates).toEqual([]);
  });

  it("collapses duplicate chunk ids to their best dense occurrence", async () => {
    const db = fakeDb([embeddingRow()]);
    const result = await validateDenseHits(
      {
        workspaceId: "ws-1",
        hits: [hit(), hit({ id: "point-2", score: 0.7 })],
        generations: [GENERATION],
        activeFingerprint: "sha256:abc",
        activeDimensions: 3,
        activeDistanceMetric: "Cosine",
        activeCollectionName: "rf_chunks_abc"
      },
      db
    );
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]!.pointId).toBe("point-1");
  });
});
