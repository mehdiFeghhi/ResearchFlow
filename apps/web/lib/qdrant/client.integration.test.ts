import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createQdrantClient, type QdrantClient } from "./client";
import type { QdrantRuntimeConfig } from "./config";
import { buildDensePayloadV2 } from "./payload";
import { searchDense } from "../retrieval-v2/dense";

/**
 * Real-Qdrant Level 1 integration evidence (M3).
 *
 * Skipped unless `QDRANT_TEST_URL` points at a disposable local instance. The
 * test creates and removes only its own uniquely named collection.
 */
const rawUrl = (process.env.QDRANT_TEST_URL ?? "").trim();
const describeQdrant = rawUrl ? describe : describe.skip;
const hostname = rawUrl ? new URL(rawUrl).hostname : "";

if (rawUrl && !["127.0.0.1", "localhost", "::1"].includes(hostname) && process.env.QDRANT_TEST_ALLOW_REMOTE !== "true") {
  throw new Error("QDRANT_TEST_URL must point at a local disposable Qdrant instance.");
}

const collectionName = `m3_it_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const dimensions = 4;

function config(): QdrantRuntimeConfig {
  return {
    url: rawUrl.replace(/\/+$/, ""),
    apiKey: process.env.QDRANT_TEST_API_KEY ?? "",
    timeoutMs: 15_000,
    allowPrivateNetwork: true,
    trustedHosts: [hostname]
  };
}

function payload(input: {
  paperId: string;
  chunkId: string;
  generationId: string;
  embeddingId: string;
  pageNumber: number;
  endPage: number;
  blockKind: string;
}) {
  return buildDensePayloadV2({
    workspaceId: "ws-it",
    paperId: input.paperId,
    documentId: "doc-it",
    documentVersionId: "version-it",
    extractionRunId: "run-it",
    chunkSetId: "set-it",
    documentChunkId: input.chunkId,
    embeddingGenerationId: input.generationId,
    embeddingId: input.embeddingId,
    representationType: "chunk",
    provider: "openai-compatible",
    model: "test-embed",
    modelRevision: "rev-it",
    dimensions,
    distanceMetric: "Cosine",
    normalization: "l2",
    configFingerprint: "sha256:it",
    chunkerVersion: "t3-3.1",
    blockKind: input.blockKind,
    pageNumber: input.pageNumber,
    endPage: input.endPage,
    indexedAt: new Date("2026-12-10T12:00:00.000Z")
  });
}

describeQdrant("Qdrant v1.20 integration", () => {
  let client: QdrantClient;

  beforeAll(async () => {
    client = createQdrantClient(config(), { retryDelaysMs: [] });
    await client.createCollection({ name: collectionName, size: dimensions, distance: "Cosine" });
    await client.createPayloadIndexes(collectionName);
    await client.upsert(collectionName, [
      {
        id: "11111111-1111-5111-8111-111111111111",
        vector: [1, 0, 0, 0],
        payload: payload({
          paperId: "paper-a",
          chunkId: "chunk-a1",
          generationId: "gen-a",
          embeddingId: "emb-a1",
          pageNumber: 1,
          endPage: 1,
          blockKind: "PARAGRAPH"
        })
      },
      {
        id: "22222222-2222-5222-8222-222222222222",
        vector: [1, 0, 0, 0],
        payload: payload({
          paperId: "paper-a",
          chunkId: "chunk-a2",
          generationId: "gen-a",
          embeddingId: "emb-a2",
          pageNumber: 4,
          endPage: 5,
          blockKind: "TABLE"
        })
      },
      {
        id: "33333333-3333-5333-8333-333333333333",
        vector: [1, 0, 0, 0],
        payload: payload({
          paperId: "paper-b",
          chunkId: "chunk-b1",
          generationId: "gen-b",
          embeddingId: "emb-b1",
          pageNumber: 2,
          endPage: 2,
          blockKind: "PARAGRAPH"
        })
      },
      {
        // Legacy v1 point that must never be returned by a v2-filtered search.
        id: "44444444-4444-5444-8444-444444444444",
        vector: [1, 0, 0, 0],
        payload: {
          ...payload({
            paperId: "paper-a",
            chunkId: "chunk-a3",
            generationId: "gen-a",
            embeddingId: "emb-a3",
            pageNumber: 1,
            endPage: 1,
            blockKind: "PARAGRAPH"
          }),
          schemaVersion: 1
        }
      }
    ]);
  }, 30_000);

  afterAll(async () => {
    await client?.deleteCollection(collectionName).catch(() => undefined);
  });

  it("creates the collection with the exact vector contract", async () => {
    await expect(client.getCollection(collectionName)).resolves.toEqual({
      exists: true,
      size: dimensions,
      distance: "Cosine"
    });
  });

  it("applies paper, block-kind and inclusive page filters before similarity", async () => {
    const hits = await searchDense(
      {
        collectionName,
        vector: [1, 0, 0, 0],
        workspaceId: "ws-it",
        paperIds: ["paper-a"],
        generationIds: ["gen-a"],
        configFingerprint: "sha256:it",
        dimensions,
        distanceMetric: "Cosine",
        filters: { blockKinds: ["TABLE"], pageRange: { from: 5, to: 9 } },
        limit: 10,
        timeoutMs: 15_000
      },
      client
    );
    expect(hits.map((hit) => hit.id)).toEqual(["22222222-2222-5222-8222-222222222222"]);
  });

  it("excludes legacy v1 points from a v2-filtered search", async () => {
    const hits = await searchDense(
      {
        collectionName,
        vector: [1, 0, 0, 0],
        workspaceId: "ws-it",
        paperIds: ["paper-a"],
        generationIds: ["gen-a"],
        configFingerprint: "sha256:it",
        dimensions,
        distanceMetric: "Cosine",
        limit: 10,
        timeoutMs: 15_000
      },
      client
    );
    expect(hits.map((hit) => hit.id)).not.toContain("44444444-4444-5444-8444-444444444444");
    expect(hits.map((hit) => hit.id)).toEqual([
      "11111111-1111-5111-8111-111111111111",
      "22222222-2222-5222-8222-222222222222"
    ]);
  });

  it("returns an empty list for a valid filter with no matches", async () => {
    const hits = await searchDense(
      {
        collectionName,
        vector: [1, 0, 0, 0],
        workspaceId: "ws-it",
        paperIds: ["paper-b"],
        generationIds: ["gen-b"],
        configFingerprint: "sha256:it",
        dimensions,
        distanceMetric: "Cosine",
        filters: { blockKinds: ["FIGURE"] },
        limit: 10,
        timeoutMs: 15_000
      },
      client
    );
    expect(hits).toEqual([]);
  });

  it("is idempotent for the same deterministic point identity", async () => {
    const countBefore = await client.count({
      name: collectionName,
      filter: { must: [{ key: "workspaceId", match: { value: "ws-it" } }] }
    });
    await client.upsert(collectionName, [
      {
        id: "11111111-1111-5111-8111-111111111111",
        vector: [1, 0, 0, 0],
        payload: payload({
          paperId: "paper-a",
          chunkId: "chunk-a1",
          generationId: "gen-a",
          embeddingId: "emb-a1",
          pageNumber: 1,
          endPage: 1,
          blockKind: "PARAGRAPH"
        })
      }
    ]);
    const countAfter = await client.count({
      name: collectionName,
      filter: { must: [{ key: "workspaceId", match: { value: "ws-it" } }] }
    });
    expect(countAfter).toBe(countBefore);
  });

  it("deletes only the requested point ids", async () => {
    await client.deletePoints(collectionName, ["33333333-3333-5333-8333-333333333333"]);
    const page = await client.scroll({
      name: collectionName,
      filter: { must: [{ key: "workspaceId", match: { value: "ws-it" } }] },
      limit: 10
    });
    expect(page.points.map((point) => point.id)).not.toContain("33333333-3333-5333-8333-333333333333");
    expect(page.points).toHaveLength(3);
  });
});
