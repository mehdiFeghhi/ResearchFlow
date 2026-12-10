import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  createExtractedPage,
  createExtractionBlock,
  createExtractionRun,
  startExtractionRun,
  succeedExtractionRun
} from "@paper-viewer/db/extraction";
import { buildChunkSetFromExtractionRun } from "@paper-viewer/db/chunking";
import {
  ensureEmbeddingDeliveryTask,
  planEmbeddingGeneration,
  setEmbeddingGenerationSyncPending
} from "@paper-viewer/db/embeddings";
import { createDeterministicEmbeddingProvider } from "./provider";
import type { EmbeddingProviderAdapter } from "./provider";
import { InMemoryEmbeddingSink } from "./sink";
import { createEmbeddingIndexTaskHandler } from "./index-task-handler";
import { reconcileWorkspace } from "./reconcile";
import type { EmbeddingContract } from "./config";
import type { EmbeddingRuntimeConfig } from "./types";

/**
 * T3-5 end-to-end: canonical chunks -> embedding rows -> provider -> sink ->
 * READY -> reconciliation. Uses a real disposable PostgreSQL database, a
 * deterministic provider and an in-memory sink. It does NOT claim real Qdrant or
 * real-model verification.
 */
const databaseUrl = process.env.T3_5_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|t3_5/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive T3-5 tests against "${databaseName}": the database name must contain "test" or "t3_5".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("T3_5_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;

const RUN = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
let prisma: PrismaClient;
let sequence = 0;

const DIMENSIONS = 8;

const CONTRACT: EmbeddingContract = {
  provider: "openai-compatible",
  model: "test-model",
  modelRevision: "rev-1",
  dimensions: DIMENSIONS,
  distanceMetric: "Cosine",
  normalization: "l2",
  representationType: "chunk"
};

const RUNTIME: EmbeddingRuntimeConfig = {
  provider: "openai-compatible",
  baseUrl: "https://embed.example/v1",
  model: CONTRACT.model,
  modelRevision: CONTRACT.modelRevision,
  apiKey: "sk-test",
  dimensions: DIMENSIONS,
  distanceMetric: CONTRACT.distanceMetric,
  normalization: CONTRACT.normalization,
  batchSize: 2,
  timeoutMs: 5_000
};

type Seeded = {
  userId: string;
  workspaceId: string;
  documentId: string;
  documentVersionId: string;
  extractionRunId: string;
  chunkSetId: string;
  chunkCount: number;
};

async function seed(): Promise<Seeded> {
  sequence += 1;
  const user = await prisma.user.create({
    data: { email: `t35-e2e-${RUN}-${sequence}@example.com`, passwordHash: "test" }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `T3-5 e2e ${RUN} ${sequence}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  const paper = await prisma.paper.create({
    data: {
      title: `T3-5 e2e paper ${sequence}`,
      authors: [],
      source: "test",
      sourceId: `t35-e2e-${RUN}-${sequence}`
    }
  });
  await prisma.workspacePaper.create({ data: { workspaceId: workspace.id, paperId: paper.id } });
  const paperFile = await prisma.paperFile.create({
    data: {
      paperId: paper.id,
      ownerWorkspaceId: workspace.id,
      objectKey: `t35/${RUN}/${sequence}.pdf`,
      fileName: `paper-${sequence}.pdf`,
      contentType: "application/pdf",
      byteLength: 64,
      sha256: `t35-e2e-${RUN}-${sequence}`
    }
  });
  const document = await prisma.document.create({
    data: { workspaceId: workspace.id, paperId: paper.id }
  });
  const version = await prisma.documentVersion.create({
    data: {
      workspaceId: workspace.id,
      documentId: document.id,
      paperId: paper.id,
      paperFileId: paperFile.id,
      version: 1,
      sha256: `t35-e2e-${RUN}-${sequence}`
    }
  });

  const run = await createExtractionRun(prisma, {
    workspaceId: workspace.id,
    documentVersionId: version.id,
    engine: "unpdf",
    engineVersion: "1.6.2"
  });
  await startExtractionRun(prisma, { workspaceId: workspace.id, extractionRunId: run.id });
  const pages = ["first page text", "second page text", "third page text"];
  let ord = 0;
  for (const [index, text] of pages.entries()) {
    const page = await createExtractedPage(prisma, {
      workspaceId: workspace.id,
      extractionRunId: run.id,
      pageNumber: index + 1,
      widthPt: 612,
      heightPt: 792,
      text,
      textSha256: `t35-e2e-page-${RUN}-${sequence}-${index}`
    });
    await createExtractionBlock(prisma, {
      workspaceId: workspace.id,
      extractionRunId: run.id,
      pageId: page.id,
      ord: ord++,
      kind: "PARAGRAPH",
      text,
      charStart: 0,
      charEnd: Array.from(text).length
    });
  }
  await succeedExtractionRun(prisma, { workspaceId: workspace.id, extractionRunId: run.id });

  const built = await buildChunkSetFromExtractionRun(prisma, {
    workspaceId: workspace.id,
    documentVersionId: version.id,
    extractionRunId: run.id,
    activate: false
  });

  return {
    userId: user.id,
    workspaceId: workspace.id,
    documentId: document.id,
    documentVersionId: version.id,
    extractionRunId: run.id,
    chunkSetId: built.chunkSet.id,
    chunkCount: built.chunkCount
  };
}

async function plan(seeded: Seeded, contract: EmbeddingContract = CONTRACT) {
  return planEmbeddingGeneration(prisma, {
    workspaceId: seeded.workspaceId,
    documentVersionId: seeded.documentVersionId,
    chunkSetId: seeded.chunkSetId,
    createdById: seeded.userId,
    compatibility: contract
  });
}

function handlerWith(sink: InMemoryEmbeddingSink, contract: EmbeddingContract = CONTRACT, provider?: EmbeddingProviderAdapter) {
  return createEmbeddingIndexTaskHandler({
    db: prisma,
    resolveContract: async () => contract,
    resolveRuntimeConfig: async () => ({ ...RUNTIME, ...contract }),
    createProvider: () =>
      provider ?? createDeterministicEmbeddingProvider({ dimensions: DIMENSIONS, normalization: "l2" }),
    createSink: () => sink,
    batchSize: 2
  });
}

function context(seeded: Seeded, taskId: string) {
  return {
    taskId,
    workspaceId: seeded.workspaceId,
    type: "embedding.index",
    payload: {},
    reportProgress: async () => undefined
  };
}

beforeAll(async () => {
  if (!databaseUrl) return;
  prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  await prisma.$connect();
});

afterAll(async () => {
  if (!databaseUrl) return;
  await prisma.$disconnect();
});

describeDb("embedding.index handler", () => {
  it("delivers every chunk to the sink and marks the generation READY", async () => {
    const seeded = await seed();
    const planned = await plan(seeded);
    const sink = new InMemoryEmbeddingSink();

    const result = await handlerWith(sink)({
      ...context(seeded, planned.taskId),
      payload: { embeddingGenerationId: planned.generation.id }
    });

    expect(result.outcome).toBe("READY");
    expect(result.chunks).toBe(seeded.chunkCount);

    const generation = await prisma.embeddingGeneration.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: planned.generation.id } }
    });
    expect(generation.status).toBe("READY");
    expect(generation.syncedChunkCount).toBe(generation.expectedChunkCount);
    expect(generation.qdrantSyncedAt).not.toBeNull();

    const rows = await prisma.embedding.findMany({
      where: { workspaceId: seeded.workspaceId, embeddingGenerationId: generation.id }
    });
    expect(rows.every((row) => row.syncStatus === "UPSERTED")).toBe(true);

    const points = [...sink.points.get(generation.collectionName)!.values()];
    expect(points).toHaveLength(seeded.chunkCount);
    const chunkSet = await prisma.chunkSet.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: seeded.chunkSetId } },
      select: {
        chunkerVersion: true,
        documentVersion: { select: { paperId: true } }
      }
    });
    const canonicalChunks = await prisma.documentChunk.findMany({
      where: { workspaceId: seeded.workspaceId, chunkSetId: seeded.chunkSetId },
      select: {
        id: true,
        blockKind: true,
        pageNumber: true,
        endPage: true,
        extractionRunId: true
      }
    });
    const chunkById = new Map(canonicalChunks.map((row) => [row.id, row]));
    for (const point of points) {
      const payload = point.payload;
      const chunk = chunkById.get(String(payload.documentChunkId));
      expect(chunk).toBeDefined();
      expect(payload.schemaVersion).toBe(2);
      expect(payload.workspaceId).toBe(seeded.workspaceId);
      expect(payload.paperId).toBe(chunkSet.documentVersion.paperId);
      expect(payload.documentId).toBe(seeded.documentId);
      expect(payload.documentVersionId).toBe(seeded.documentVersionId);
      expect(payload.extractionRunId).toBe(seeded.extractionRunId);
      expect(payload.chunkSetId).toBe(seeded.chunkSetId);
      expect(payload.embeddingGenerationId).toBe(generation.id);
      expect(payload.configFingerprint).toBe(generation.configFingerprint);
      expect(payload.chunkerVersion).toBe(chunkSet.chunkerVersion);
      expect(payload.blockKind).toBe(chunk!.blockKind);
      expect(payload.pageNumber).toBe(chunk!.pageNumber);
      expect(payload.endPage).toBe(chunk!.endPage);
      expect(typeof payload.indexedAt).toBe("string");
      expect(Number.isNaN(Date.parse(String(payload.indexedAt)))).toBe(false);
      expect(payload).not.toHaveProperty("text");
      expect(point.vector).toHaveLength(DIMENSIONS);
    }
  });

  it("is idempotent: a second execution skips a READY generation", async () => {
    const seeded = await seed();
    const planned = await plan(seeded);
    const sink = new InMemoryEmbeddingSink();
    const handler = handlerWith(sink);
    const payload = { embeddingGenerationId: planned.generation.id };

    await handler({ ...context(seeded, planned.taskId), payload });
    const second = await handler({ ...context(seeded, planned.taskId), payload });
    expect(second.outcome).toBe("SKIPPED");
    expect(sink.points.get(planned.generation.collectionName)!.size).toBe(seeded.chunkCount);
  });

  it("fails truthfully when the sink is unavailable and keeps rows recoverable", async () => {
    const seeded = await seed();
    const planned = await plan(seeded);
    const sink = new InMemoryEmbeddingSink();
    sink.failNextUpsertWith(new Error("qdrant down"));
    const handler = handlerWith(sink);

    await expect(
      handler({
        ...context(seeded, planned.taskId),
        payload: { embeddingGenerationId: planned.generation.id }
      })
    ).rejects.toThrow(/qdrant down/);

    const generation = await prisma.embeddingGeneration.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: planned.generation.id } }
    });
    expect(generation.status).toBe("FAILED");
    expect(generation.error).toContain("qdrant down");
    expect(sink.points.get(generation.collectionName)?.size ?? 0).toBe(0);

    // A retry recovers the same generation.
    const retried = await handler({
      ...context(seeded, planned.taskId),
      payload: { embeddingGenerationId: planned.generation.id }
    });
    expect(retried.outcome).toBe("READY");
  });

  it("refuses to deliver under a changed compatibility contract", async () => {
    const seeded = await seed();
    const planned = await plan(seeded);
    const sink = new InMemoryEmbeddingSink();
    const handler = handlerWith(sink, { ...CONTRACT, modelRevision: "rev-2" });

    await expect(
      handler({
        ...context(seeded, planned.taskId),
        payload: { embeddingGenerationId: planned.generation.id }
      })
    ).rejects.toMatchObject({ code: "EMBEDDING_CONFIG_CHANGED" });

    const generation = await prisma.embeddingGeneration.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: planned.generation.id } }
    });
    expect(generation.status).toBe("FAILED");
    expect(sink.points.size).toBe(0);
  });

  it("never processes a generation from another Workspace", async () => {
    const a = await seed();
    const b = await seed();
    const planned = await plan(a);
    const sink = new InMemoryEmbeddingSink();
    const handler = handlerWith(sink);

    await expect(
      handler({
        ...context(b, planned.taskId),
        payload: { embeddingGenerationId: planned.generation.id }
      })
    ).rejects.toMatchObject({ code: "EMBEDDING_GENERATION_NOT_FOUND" });
  });

  it("repairs missing points and deletes orphans during reconciliation", async () => {
    const seeded = await seed();
    const planned = await plan(seeded);
    const sink = new InMemoryEmbeddingSink();
    const handler = handlerWith(sink);
    const payload = { embeddingGenerationId: planned.generation.id };
    await handler({ ...context(seeded, planned.taskId), payload });

    const generation = await prisma.embeddingGeneration.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: planned.generation.id } }
    });
    const collection = sink.points.get(generation.collectionName)!;
    const rows = await prisma.embedding.findMany({
      where: { workspaceId: seeded.workspaceId, embeddingGenerationId: generation.id },
      orderBy: { id: "asc" }
    });
    const missing = rows[0]!;
    collection.delete(missing.qdrantPointId);

    // Orphan point that belongs to this Workspace but no canonical generation.
    collection.set("99999999-9999-5999-8999-999999999999", {
      id: "99999999-9999-5999-8999-999999999999",
      vector: Array.from({ length: DIMENSIONS }, () => 0.1),
      payload: {
        workspaceId: seeded.workspaceId,
        embeddingGenerationId: "ghost",
        embeddingId: "ghost",
        documentChunkId: "ghost",
        configFingerprint: generation.configFingerprint,
        dimensions: DIMENSIONS,
        modelRevision: generation.modelRevision
      }
    });

    const requeue = async (input: { workspaceId: string; generationId: string; createdById: string }) => {
      await setEmbeddingGenerationSyncPending(prisma, input);
      await ensureEmbeddingDeliveryTask(prisma, input);
    };

    const report = await reconcileWorkspace(
      { workspaceId: seeded.workspaceId, createdById: seeded.userId },
      { db: prisma, sink, batchSize: 50, requeue }
    );
    expect(report.missingPoints).toBeGreaterThanOrEqual(1);
    expect(report.orphanPoints).toBeGreaterThanOrEqual(1);
    expect(report.deletedOrphanPoints).toBeGreaterThanOrEqual(1);
    expect(collection.has("99999999-9999-5999-8999-999999999999")).toBe(false);

    const repaired = await handler({ ...context(seeded, planned.taskId), payload });
    expect(repaired.outcome).toBe("READY");
    expect(collection.has(missing.qdrantPointId)).toBe(true);
  });

  it("rebuilds a lost derived collection from canonical outbox rows", async () => {
    const seeded = await seed();
    const planned = await plan(seeded);
    const sink = new InMemoryEmbeddingSink();
    const handler = handlerWith(sink);
    const payload = { embeddingGenerationId: planned.generation.id };
    await handler({ ...context(seeded, planned.taskId), payload });

    const generation = await prisma.embeddingGeneration.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: planned.generation.id } }
    });
    sink.points.delete(generation.collectionName);
    sink.collections.delete(generation.collectionName);

    const requeue = async (input: { workspaceId: string; generationId: string; createdById: string }) => {
      await setEmbeddingGenerationSyncPending(prisma, input);
      await ensureEmbeddingDeliveryTask(prisma, input);
    };
    const report = await reconcileWorkspace(
      { workspaceId: seeded.workspaceId, createdById: seeded.userId },
      { db: prisma, sink, batchSize: 50, requeue }
    );
    expect(report.missingPoints).toBeGreaterThanOrEqual(seeded.chunkCount);
    expect(report.requeuedGenerations).toBeGreaterThanOrEqual(1);

    const rebuilt = await handler({ ...context(seeded, planned.taskId), payload });
    expect(rebuilt.outcome).toBe("READY");
    expect(sink.points.get(generation.collectionName)?.size).toBe(seeded.chunkCount);
  });

  it("detects a legacy v1 payload, requeues only that row and rewrites it as v2", async () => {
    const seeded = await seed();
    const planned = await plan(seeded);
    const sink = new InMemoryEmbeddingSink();
    const handler = handlerWith(sink);
    const payload = { embeddingGenerationId: planned.generation.id };
    await handler({ ...context(seeded, planned.taskId), payload });

    const generation = await prisma.embeddingGeneration.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: planned.generation.id } }
    });
    const collection = sink.points.get(generation.collectionName)!;
    const rows = await prisma.embedding.findMany({
      where: { workspaceId: seeded.workspaceId, embeddingGenerationId: generation.id },
      orderBy: { id: "asc" }
    });
    const legacy = collection.get(rows[0]!.qdrantPointId)!;
    const { paperId: _paperId, blockKind: _blockKind, endPage: _endPage, chunkerVersion: _chunkerVersion, indexedAt: _indexedAt, ...v1 } =
      legacy.payload;
    collection.set(legacy.id, { ...legacy, payload: { ...v1, schemaVersion: 1 } });

    const requeue = async (input: { workspaceId: string; generationId: string; createdById: string }) => {
      await setEmbeddingGenerationSyncPending(prisma, input);
      await ensureEmbeddingDeliveryTask(prisma, input);
    };
    const report = await reconcileWorkspace(
      { workspaceId: seeded.workspaceId, createdById: seeded.userId },
      { db: prisma, sink, batchSize: 50, requeue }
    );
    expect(report.payloadMismatches).toBeGreaterThanOrEqual(1);
    expect(report.requeuedGenerations).toBeGreaterThanOrEqual(1);

    const repaired = await handler({ ...context(seeded, planned.taskId), payload });
    expect(repaired.outcome).toBe("READY");
    expect(collection.get(legacy.id)!.payload.schemaVersion).toBe(2);
    expect(collection.get(legacy.id)!.payload.paperId).toBeDefined();
  });

  it("never deletes retained points of a superseded generation", async () => {
    const seeded = await seed();
    const first = await plan(seeded);
    const sink = new InMemoryEmbeddingSink();
    await handlerWith(sink)({
      ...context(seeded, first.taskId),
      payload: { embeddingGenerationId: first.generation.id }
    });

    const second = await plan(seeded, { ...CONTRACT, modelRevision: "rev-2" });
    await handlerWith(sink, { ...CONTRACT, modelRevision: "rev-2" })({
      ...context(seeded, second.taskId),
      payload: { embeddingGenerationId: second.generation.id }
    });

    const firstRow = await prisma.embeddingGeneration.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: first.generation.id } }
    });
    expect(firstRow.status).toBe("SUPERSEDED");
    const firstCollection = sink.points.get(firstRow.collectionName)!;
    expect(firstCollection.size).toBe(seeded.chunkCount);

    await reconcileWorkspace(
      { workspaceId: seeded.workspaceId, createdById: seeded.userId },
      {
        db: prisma,
        sink,
        batchSize: 50,
        resolveContract: async () => CONTRACT,
        planGeneration: async () => ({ created: false })
      }
    );

    expect(firstCollection.size).toBe(seeded.chunkCount);
  });

  it("plans a missing generation for an activated chunk set during reconciliation", async () => {
    const seeded = await seed();
    // Activate the READY chunk set through the existing T3-3 pointer columns.
    // (The T3-4a combined-activation service is intentionally not a dependency
    // of T3-5 tests; the database triggers still enforce the invariant.)
    await prisma.documentVersion.update({
      where: {
        workspaceId_id: { workspaceId: seeded.workspaceId, id: seeded.documentVersionId }
      },
      data: {
        activeExtractionRunId: seeded.extractionRunId,
        activeChunkSetId: seeded.chunkSetId,
        status: "READY"
      }
    });
    const before = await prisma.embeddingGeneration.count({
      where: { workspaceId: seeded.workspaceId, chunkSetId: seeded.chunkSetId }
    });
    expect(before).toBe(0);

    const report = await reconcileWorkspace(
      { workspaceId: seeded.workspaceId, createdById: seeded.userId },
      {
        db: prisma,
        sink: new InMemoryEmbeddingSink(),
        batchSize: 50,
        resolveContract: async () => CONTRACT,
        planGeneration: (plan) => planEmbeddingGeneration(prisma, plan)
      }
    );
    expect(report.missingActiveGenerations).toBeGreaterThanOrEqual(1);
    expect(report.plannedGenerations).toBeGreaterThanOrEqual(1);
    const after = await prisma.embeddingGeneration.count({
      where: { workspaceId: seeded.workspaceId, chunkSetId: seeded.chunkSetId }
    });
    expect(after).toBeGreaterThanOrEqual(1);
  });

  it("does not touch another Workspace's points", async () => {
    const a = await seed();
    const b = await seed();
    const plannedA = await plan(a);
    const plannedB = await plan(b);
    const sink = new InMemoryEmbeddingSink();
    const handler = handlerWith(sink);
    await handler({ ...context(a, plannedA.taskId), payload: { embeddingGenerationId: plannedA.generation.id } });
    await handler({ ...context(b, plannedB.taskId), payload: { embeddingGenerationId: plannedB.generation.id } });

    const requeue = async (input: { workspaceId: string; generationId: string; createdById: string }) => {
      await setEmbeddingGenerationSyncPending(prisma, input);
      await ensureEmbeddingDeliveryTask(prisma, input);
    };
    await reconcileWorkspace(
      { workspaceId: a.workspaceId, createdById: a.userId },
      { db: prisma, sink, batchSize: 50, requeue }
    );

    const genB = await prisma.embeddingGeneration.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: b.workspaceId, id: plannedB.generation.id } }
    });
    const workspaceBPoints = [...sink.points.get(genB.collectionName)!.values()].filter(
      (point) => point.payload.workspaceId === b.workspaceId
    );
    expect(workspaceBPoints).toHaveLength(b.chunkCount);
  });
});
