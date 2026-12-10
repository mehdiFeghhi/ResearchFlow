import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { planEmbeddingGeneration } from "@paper-viewer/db/embeddings";
import { createQdrantClient, type QdrantClient } from "../qdrant/client";
import type { QdrantRuntimeConfig } from "../qdrant/config";
import { createQdrantEmbeddingSink } from "./sink";
import { createEmbeddingIndexTaskHandler } from "./index-task-handler";
import { resolveEmbeddingConfig, resolveEmbeddingContract } from "./config";
import { clearEmbeddingServiceMetadataCache } from "./service-metadata";
import { seedM5Document } from "../test-support/m5-embedding-fixtures";
import { retrieveCanonicalV2 } from "../retrieval-v2/service";

/**
 * M5 real integration: local BGE-M3 service + real PostgreSQL + real Qdrant.
 *
 * Skipped unless all of the following are set:
 *   T3_5_TEST_DATABASE_URL   disposable PostgreSQL database
 *   EMBEDDING_SERVICE_TEST_URL  running independent BGE-M3 service
 *   QDRANT_TEST_URL          disposable local Qdrant
 *
 * The test creates only uniquely named collections and removes them.
 */
const databaseUrl = process.env.T3_5_TEST_DATABASE_URL;
const serviceUrl = (process.env.EMBEDDING_SERVICE_TEST_URL ?? "").trim();
const qdrantUrl = (process.env.QDRANT_TEST_URL ?? "").trim();
const qdrantApiKey = process.env.QDRANT_TEST_API_KEY ?? "";
const runIntegration = Boolean(databaseUrl && serviceUrl && qdrantUrl);
const describeIntegration = runIntegration ? describe : describe.skip;

const RUN = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const IDENTITY = {
  model: "BAAI/bge-m3",
  modelRevision: "5617a9f61b028005a4858fdac845db406aefb181",
  dimensions: 1024,
  distanceMetric: "Cosine",
  normalization: "l2",
  batchSize: 8,
  timeoutMs: 30_000
} as const;

let prisma: PrismaClient;
let qdrant: QdrantClient;
const createdCollections = new Set<string>();
const savedEnv = new Map<string, string | undefined>();
const ENV_KEYS = [
  "EMBEDDING_SERVICE_URL",
  "EMBEDDING_SERVICE_API_KEY",
  "EMBEDDING_SERVICE_TIMEOUT_MS",
  "EMBEDDING_SERVICE_API_VERSION",
  "EMBEDDING_SERVICE_ALLOW_PRIVATE_NETWORK",
  "EMBEDDING_SERVICE_TRUSTED_HOSTS",
  "EMBEDDING_SERVICE_MODEL",
  "EMBEDDING_SERVICE_MODEL_REVISION",
  "EMBEDDING_SERVICE_DIMENSIONS",
  "EMBEDDING_SERVICE_DISTANCE_METRIC",
  "EMBEDDING_SERVICE_NORMALIZATION"
];

function qdrantConfig(): QdrantRuntimeConfig {
  const hostname = new URL(qdrantUrl).hostname;
  return {
    url: qdrantUrl.replace(/\/+$/, ""),
    apiKey: qdrantApiKey,
    timeoutMs: 20_000,
    allowPrivateNetwork: true,
    trustedHosts: [hostname]
  };
}

beforeAll(async () => {
  if (!runIntegration) return;
  for (const key of ENV_KEYS) savedEnv.set(key, process.env[key]);
  const hostname = new URL(serviceUrl).hostname;
  process.env.EMBEDDING_SERVICE_URL = serviceUrl;
  process.env.EMBEDDING_SERVICE_API_KEY = process.env.EMBEDDING_SERVICE_TEST_API_KEY ?? "";
  process.env.EMBEDDING_SERVICE_TIMEOUT_MS = "30000";
  process.env.EMBEDDING_SERVICE_API_VERSION = "m5-v1";
  process.env.EMBEDDING_SERVICE_ALLOW_PRIVATE_NETWORK = "true";
  process.env.EMBEDDING_SERVICE_TRUSTED_HOSTS = hostname;
  process.env.EMBEDDING_SERVICE_MODEL = IDENTITY.model;
  process.env.EMBEDDING_SERVICE_MODEL_REVISION = IDENTITY.modelRevision;
  process.env.EMBEDDING_SERVICE_DIMENSIONS = String(IDENTITY.dimensions);
  process.env.EMBEDDING_SERVICE_DISTANCE_METRIC = IDENTITY.distanceMetric;
  process.env.EMBEDDING_SERVICE_NORMALIZATION = IDENTITY.normalization;
  clearEmbeddingServiceMetadataCache();

  prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
  await prisma.$connect();
  qdrant = createQdrantClient(qdrantConfig(), { retryDelaysMs: [] });
});

afterAll(async () => {
  if (!runIntegration) return;
  for (const collection of createdCollections) {
    await qdrant.deleteCollection(collection).catch(() => undefined);
  }
  await prisma?.$disconnect();
  for (const key of ENV_KEYS) {
    const value = savedEnv.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describeIntegration("M5 real BGE-M3 + Qdrant integration", () => {
  it("runs document embedding, Qdrant indexing, query embedding and dense retrieval", async () => {
    const seeded = await seedM5Document({
      prisma,
      run: RUN,
      sequence: 1,
      identity: IDENTITY
    });
    const contract = await resolveEmbeddingContract(seeded.workspaceId, prisma);
    if (!contract) throw new Error("embedding contract missing");
    const planned = await planEmbeddingGeneration(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      chunkSetId: seeded.chunkSetId,
      createdById: seeded.userId,
      compatibility: contract
    });
    createdCollections.add(planned.generation.collectionName);

    const result = await createEmbeddingIndexTaskHandler({
      db: prisma,
      resolveContract: (workspaceId) => resolveEmbeddingContract(workspaceId, prisma),
      resolveRuntimeConfig: (workspaceId) => resolveEmbeddingConfig(workspaceId, prisma),
      createSink: () => createQdrantEmbeddingSink(qdrant),
      batchSize: 8
    })({
      taskId: planned.taskId,
      workspaceId: seeded.workspaceId,
      type: "embedding.index",
      payload: { embeddingGenerationId: planned.generation.id },
      reportProgress: async () => undefined
    });
    expect(result).toMatchObject({ outcome: "READY", chunks: seeded.chunkCount });

    const generation = await prisma.embeddingGeneration.findUniqueOrThrow({
      where: {
        workspaceId_id: { workspaceId: seeded.workspaceId, id: planned.generation.id }
      }
    });
    expect(generation.status).toBe("READY");
    expect(generation.dimensions).toBe(1024);
    expect(generation.distanceMetric).toBe("Cosine");
    expect(generation.normalization).toBe("l2");
    expect(generation.collectionName).toBe(planned.generation.collectionName);

    const count = await qdrant.count({
      name: generation.collectionName,
      filter: {
        must: [
          { key: "workspaceId", match: { value: seeded.workspaceId } },
          { key: "embeddingGenerationId", match: { value: generation.id } }
        ]
      }
    });
    expect(count).toBe(seeded.chunkCount);

    const retrieval = await retrieveCanonicalV2(
      {
        workspaceId: seeded.workspaceId,
        viewerId: seeded.userId,
        scope: "paper",
        scopeId: seeded.paperId,
        query: "graph retrieval",
        limit: 10
      },
      prisma,
      {
        getQdrantClient: () => ({ client: qdrant, configurationError: false })
      }
    );
    expect(retrieval.retrieval.mode === "hybrid" || retrieval.retrieval.mode === "dense").toBe(true);
    expect(retrieval.items.length).toBeGreaterThan(0);
    const item = retrieval.items[0]!;
    expect(seeded.chunkIds).toContain(item.chunkId);
    expect(item.retrieval === "both" || item.retrieval === "dense").toBe(true);
    expect(item.citation.chunkId).toBe(item.chunkId);
    expect(item.citation.documentVersion.id).toBe(seeded.documentVersionId);
    expect(item.citation.extraction.runId).toBe(seeded.extractionRunId);
    expect(item.citation.locator.pageNumber).toBeGreaterThanOrEqual(1);
    expect(item.citation.geometry.coordinateSystem).toBe("pdf-points-top-left-unrotated");
    expect(item.citation.documentVersion.sha256).toBeTruthy();
    expect(JSON.stringify(retrieval)).not.toContain("qdrant");
    expect(JSON.stringify(retrieval)).not.toContain("embeddingGenerationId");
  }, 120_000);

  it("keeps the real dense path isolated across Workspaces", async () => {
    const first = await seedM5Document({
      prisma,
      run: RUN,
      sequence: 2,
      identity: IDENTITY
    });
    const second = await seedM5Document({
      prisma,
      run: RUN,
      sequence: 3,
      identity: IDENTITY
    });
    const contract = await resolveEmbeddingContract(first.workspaceId, prisma);
    if (!contract) throw new Error("embedding contract missing");
    const planned = await planEmbeddingGeneration(prisma, {
      workspaceId: first.workspaceId,
      documentVersionId: first.documentVersionId,
      chunkSetId: first.chunkSetId,
      createdById: first.userId,
      compatibility: contract
    });
    createdCollections.add(planned.generation.collectionName);
    await createEmbeddingIndexTaskHandler({
      db: prisma,
      resolveContract: (workspaceId) => resolveEmbeddingContract(workspaceId, prisma),
      resolveRuntimeConfig: (workspaceId) => resolveEmbeddingConfig(workspaceId, prisma),
      createSink: () => createQdrantEmbeddingSink(qdrant),
      batchSize: 8
    })({
      taskId: planned.taskId,
      workspaceId: first.workspaceId,
      type: "embedding.index",
      payload: { embeddingGenerationId: planned.generation.id },
      reportProgress: async () => undefined
    });

    // The second Workspace has its own paper; asking for the first paper through
    // the second Workspace must be a uniform 404, not a dense leak.
    await expect(
      retrieveCanonicalV2(
        {
          workspaceId: second.workspaceId,
          viewerId: second.userId,
          scope: "paper",
          scopeId: first.paperId,
          query: "graph retrieval",
          limit: 10
        },
        prisma,
        { getQdrantClient: () => ({ client: qdrant, configurationError: false }) }
      )
    ).rejects.toMatchObject({ code: "PAPER_NOT_FOUND", status: 404 });
  }, 120_000);
});
