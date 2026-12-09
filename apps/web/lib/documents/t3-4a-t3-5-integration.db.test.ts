import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Prisma, PrismaClient } from "@prisma/client";
import {
  createExtractedPage,
  createExtractionBlock,
  createExtractionRun,
  startExtractionRun,
  succeedExtractionRun
} from "@paper-viewer/db/extraction";
import { buildChunkSetFromExtractionRun } from "@paper-viewer/db/chunking";
import { activateGeneration } from "@paper-viewer/db/generation";
import {
  ensureEmbeddingDeliveryTask,
  planEmbeddingGeneration,
  planEmbeddingGenerationInTransaction,
  setEmbeddingGenerationSyncPending
} from "@paper-viewer/db/embeddings";
import type { TaskHandlerContext } from "@/lib/background/handlers";
import { createDeterministicEmbeddingProvider } from "@/lib/embedding/provider";
import { InMemoryEmbeddingSink } from "@/lib/embedding/sink";
import { createEmbeddingIndexTaskHandler } from "@/lib/embedding/index-task-handler";
import { reconcileWorkspace } from "@/lib/embedding/reconcile";
import type { EmbeddingContract } from "@/lib/embedding/config";
import type { EmbeddingRuntimeConfig } from "@/lib/embedding/types";
import {
  DOCUMENT_CHUNK_TASK_TYPE,
  createDocumentChunkTaskHandler,
  type DocumentTaskDependencies
} from "./document-task-handlers";

/**
 * T3-4a -> T3-5 integration.
 *
 * Verifies that a successful canonical ChunkSet activation plans durable
 * embedding metadata in the SAME PostgreSQL transaction, remains independent of
 * provider/Qdrant availability, and hands off to the existing worker contract.
 *
 * Requires a disposable PostgreSQL database with the full local migration chain
 * (T3-4a + T3-5). A deterministic provider and an in-memory sink stand in for
 * real infrastructure; no real Qdrant or model is claimed.
 */
const databaseUrl = process.env.T3_4A_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!/test|t3_4a|t3_5/i.test(name)) {
    throw new Error(
      `Refusing to run destructive integration tests against "${name}": the database name must contain "test", "t3_4a" or "t3_5".`
    );
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;

const RUN = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const DIMENSIONS = 8;

let db: PrismaClient;
let sequence = 0;

const CONTRACT_REV1: EmbeddingContract = {
  provider: "openai-compatible",
  model: "integration-test-model",
  modelRevision: "rev-1",
  dimensions: DIMENSIONS,
  distanceMetric: "Cosine",
  normalization: "l2",
  representationType: "chunk"
};

const CONTRACT_REV2: EmbeddingContract = { ...CONTRACT_REV1, modelRevision: "rev-2" };

function runtimeFor(contract: EmbeddingContract): EmbeddingRuntimeConfig {
  return {
    provider: "openai-compatible",
    baseUrl: "https://embed.example/v1",
    model: contract.model,
    modelRevision: contract.modelRevision,
    apiKey: "sk-test",
    dimensions: contract.dimensions,
    distanceMetric: contract.distanceMetric,
    normalization: contract.normalization,
    batchSize: 2,
    timeoutMs: 5_000
  };
}

type Seeded = {
  userId: string;
  workspaceId: string;
  paperId: string;
  paperFileId: string;
  documentId: string;
  documentVersionId: string;
  extractionRunId: string;
  blockCount: number;
};

async function seedDocument(): Promise<Seeded> {
  sequence += 1;
  const user = await db.user.create({
    data: { email: `t34a-t35-${RUN}-${sequence}@example.com`, passwordHash: "test" }
  });
  const workspace = await db.workspace.create({
    data: { name: `T3-4a T3-5 ${RUN} ${sequence}`, createdById: user.id }
  });
  await db.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  const paper = await db.paper.create({
    data: {
      title: `Integration paper ${sequence}`,
      authors: [],
      source: "test",
      sourceId: `t34a-t35-${RUN}-${sequence}`
    }
  });
  await db.workspacePaper.create({ data: { workspaceId: workspace.id, paperId: paper.id } });
  const paperFile = await db.paperFile.create({
    data: {
      paperId: paper.id,
      ownerWorkspaceId: workspace.id,
      objectKey: `integration/${RUN}/${sequence}.pdf`,
      fileName: `paper-${sequence}.pdf`,
      contentType: "application/pdf",
      byteLength: 64,
      sha256: `t34a-t35-${RUN}-${sequence}`
    }
  });
  const document = await db.document.create({
    data: { workspaceId: workspace.id, paperId: paper.id }
  });
  const version = await db.documentVersion.create({
    data: {
      workspaceId: workspace.id,
      documentId: document.id,
      paperId: paper.id,
      paperFileId: paperFile.id,
      version: 1,
      sha256: `t34a-t35-${RUN}-${sequence}`
    }
  });

  const run = await createExtractionRun(db, {
    workspaceId: workspace.id,
    documentVersionId: version.id,
    engine: "unpdf",
    engineVersion: "1.6.2"
  });
  await startExtractionRun(db, { workspaceId: workspace.id, extractionRunId: run.id });
  const pages = [
    "integration first page",
    "integration second page",
    "integration third page"
  ];
  let ord = 0;
  for (const [index, text] of pages.entries()) {
    const page = await createExtractedPage(db, {
      workspaceId: workspace.id,
      extractionRunId: run.id,
      pageNumber: index + 1,
      widthPt: 612,
      heightPt: 792,
      text,
      textSha256: `integration-page-${RUN}-${sequence}-${index}`
    });
    await createExtractionBlock(db, {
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
  await succeedExtractionRun(db, { workspaceId: workspace.id, extractionRunId: run.id });

  return {
    userId: user.id,
    workspaceId: workspace.id,
    paperId: paper.id,
    paperFileId: paperFile.id,
    documentId: document.id,
    documentVersionId: version.id,
    extractionRunId: run.id,
    blockCount: pages.length
  };
}

async function configureEmbedding(seeded: Seeded, contract: EmbeddingContract = CONTRACT_REV1) {
  return db.embeddingConfig.create({
    data: {
      workspaceId: seeded.workspaceId,
      provider: contract.provider,
      baseUrl: "https://embed.example/v1",
      model: contract.model,
      modelRevision: contract.modelRevision,
      dimensions: contract.dimensions,
      distanceMetric: contract.distanceMetric,
      normalization: contract.normalization,
      apiKeyEnvelope: "test-envelope",
      apiKeyDestination: "https://embed.example/v1",
      batchSize: 2,
      timeoutMs: 5_000
    }
  });
}

async function createChunkTask(seeded: Seeded) {
  return db.backgroundTask.create({
    data: {
      workspaceId: seeded.workspaceId,
      createdById: seeded.userId,
      type: DOCUMENT_CHUNK_TASK_TYPE,
      payload: {
        paperId: seeded.paperId,
        documentId: seeded.documentId,
        documentVersionId: seeded.documentVersionId,
        extractionRunId: seeded.extractionRunId
      },
      status: "RUNNING",
      attempts: 1
    }
  });
}

function context(task: { id: string; type: string; payload: unknown }, workspaceId: string): TaskHandlerContext {
  return {
    taskId: task.id,
    workspaceId,
    type: task.type,
    payload: task.payload as Record<string, unknown>,
    reportProgress: async () => undefined
  };
}

async function runChunkTask(
  seeded: Seeded,
  overrides: Partial<DocumentTaskDependencies> = {}
) {
  const task = await createChunkTask(seeded);
  const handler = createDocumentChunkTaskHandler({ db, ...overrides });
  return { task, result: await handler(context(task, seeded.workspaceId)) };
}

function indexHandler(
  sink: InMemoryEmbeddingSink,
  contract: EmbeddingContract = CONTRACT_REV1
) {
  return createEmbeddingIndexTaskHandler({
    db,
    resolveContract: async () => contract,
    resolveRuntimeConfig: async () => runtimeFor(contract),
    createProvider: () =>
      createDeterministicEmbeddingProvider({
        dimensions: contract.dimensions,
        normalization: contract.normalization
      }),
    createSink: () => sink,
    batchSize: 2
  });
}

async function runIndex(
  sink: InMemoryEmbeddingSink,
  taskId: string,
  generationId: string,
  seeded: Seeded,
  contract: EmbeddingContract = CONTRACT_REV1
) {
  return indexHandler(sink, contract)({
    taskId,
    workspaceId: seeded.workspaceId,
    type: "embedding.index",
    payload: { embeddingGenerationId: generationId },
    reportProgress: async () => undefined
  });
}

beforeAll(async () => {
  if (!databaseUrl) return;
  db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  await db.$connect();
});

afterAll(async () => {
  if (!databaseUrl) return;
  await db.$disconnect();
});

describeDb("T3-4a activation -> T3-5 embedding planning", () => {
  it("plans durable embedding work atomically with the active ChunkSet and reaches READY through the worker", async () => {
    const seeded = await seedDocument();
    await configureEmbedding(seeded);

    const { result } = await runChunkTask(seeded);
    expect(result.outcome).toBe("CHUNKS_ACTIVATED");
    expect(result.embeddingPlanningState).toBe("planned");
    expect(typeof result.embeddingGenerationId).toBe("string");
    expect(typeof result.embeddingTaskId).toBe("string");

    const version = await db.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(version.activeChunkSetId).toBe(result.chunkSetId);
    expect(version.activeExtractionRunId).toBe(seeded.extractionRunId);

    const generation = await db.embeddingGeneration.findUniqueOrThrow({
      where: {
        workspaceId_id: {
          workspaceId: seeded.workspaceId,
          id: String(result.embeddingGenerationId)
        }
      }
    });
    expect(generation.status).toBe("PENDING");
    expect(generation.workspaceId).toBe(seeded.workspaceId);
    expect(generation.chunkSetId).toBe(result.chunkSetId);
    expect(generation.documentVersionId).toBe(seeded.documentVersionId);
    expect(generation.expectedChunkCount).toBe(result.chunks);
    expect(generation.configFingerprint).toMatch(/^sha256:[0-9a-f]{32}$/);

    const rows = await db.embedding.findMany({
      where: { workspaceId: seeded.workspaceId, embeddingGenerationId: generation.id }
    });
    expect(rows).toHaveLength(Number(result.chunks));
    expect(rows.every((row) => row.syncStatus === "PENDING")).toBe(true);

    const task = await db.backgroundTask.findUniqueOrThrow({
      where: { id: String(result.embeddingTaskId) }
    });
    expect(task.type).toBe("embedding.index");
    expect(task.workspaceId).toBe(seeded.workspaceId);
    expect(task.payload).toMatchObject({ embeddingGenerationId: generation.id });

    const sink = new InMemoryEmbeddingSink();
    const delivered = await runIndex(sink, task.id, generation.id, seeded);
    expect(delivered.outcome).toBe("READY");

    const ready = await db.embeddingGeneration.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: generation.id } }
    });
    expect(ready.status).toBe("READY");
    expect(ready.syncedChunkCount).toBe(ready.expectedChunkCount);
    expect(sink.points.get(ready.collectionName)!.size).toBe(ready.expectedChunkCount);
    for (const point of sink.points.get(ready.collectionName)!.values()) {
      expect(point.payload.workspaceId).toBe(seeded.workspaceId);
      expect(point.payload).not.toHaveProperty("text");
    }
  });

  it("does not block document activation when no embedding configuration exists, and reconciliation plans it later", async () => {
    const seeded = await seedDocument();

    const { result } = await runChunkTask(seeded);
    expect(result.outcome).toBe("CHUNKS_ACTIVATED");
    expect(result.embeddingPlanningState).toBe("not-configured");
    expect(result.embeddingGenerationId).toBeNull();

    const version = await db.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(version.status).toBe("READY");
    expect(version.activeChunkSetId).toBe(result.chunkSetId);
    expect(
      await db.embeddingGeneration.count({ where: { workspaceId: seeded.workspaceId } })
    ).toBe(0);

    await configureEmbedding(seeded);
    const report = await reconcileWorkspace(
      { workspaceId: seeded.workspaceId, createdById: seeded.userId },
      {
        db,
        sink: new InMemoryEmbeddingSink(),
        batchSize: 50,
        resolveContract: async () => CONTRACT_REV1,
        planGeneration: (input) => planEmbeddingGeneration(db, input)
      }
    );
    expect(report.missingActiveGenerations).toBeGreaterThanOrEqual(1);
    expect(report.plannedGenerations).toBeGreaterThanOrEqual(1);
    expect(
      await db.embeddingGeneration.count({ where: { workspaceId: seeded.workspaceId } })
    ).toBeGreaterThanOrEqual(1);
  });

  it("rolls back the activation when durable planning fails, leaving no pointer drift or orphan task", async () => {
    const seeded = await seedDocument();
    await configureEmbedding(seeded);

    await expect(
      runChunkTask(seeded, {
        planEmbeddingGenerationInTransaction: async (tx, input) => {
          // Simulate a failure after the dependent rows/task were written. The
          // surrounding activation transaction must roll all of it back.
          await planEmbeddingGenerationInTransaction(tx, input);
          throw new Error("synthetic planning failure after writes");
        }
      })
    ).rejects.toThrow(/synthetic planning failure after writes/);

    const version = await db.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(version.activeChunkSetId).toBeNull();
    expect(version.activeExtractionRunId).toBeNull();
    expect(
      await db.embeddingGeneration.count({ where: { workspaceId: seeded.workspaceId } })
    ).toBe(0);
    expect(
      await db.backgroundTask.count({
        where: { workspaceId: seeded.workspaceId, type: "embedding.index" }
      })
    ).toBe(0);
  });

  it("is idempotent under concurrent activation of the same generation", async () => {
    const seeded = await seedDocument();
    await configureEmbedding(seeded);
    const built = await buildChunkSetFromExtractionRun(db, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: seeded.extractionRunId,
      activate: false
    });

    const plan = async (tx: Prisma.TransactionClient) => {
      await planEmbeddingGenerationInTransaction(tx, {
        workspaceId: seeded.workspaceId,
        documentVersionId: seeded.documentVersionId,
        chunkSetId: built.chunkSet.id,
        createdById: seeded.userId,
        compatibility: CONTRACT_REV1
      });
    };

    const params = {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: seeded.extractionRunId,
      chunkSetId: built.chunkSet.id
    };
    await Promise.all([
      activateGeneration(db, params, undefined, { afterActivation: plan }),
      activateGeneration(db, params, undefined, { afterActivation: plan })
    ]);

    const generations = await db.embeddingGeneration.findMany({
      where: { workspaceId: seeded.workspaceId, chunkSetId: built.chunkSet.id }
    });
    expect(generations).toHaveLength(1);
    expect(
      await db.embedding.count({
        where: { workspaceId: seeded.workspaceId, embeddingGenerationId: generations[0]!.id }
      })
    ).toBe(built.chunkCount);
    expect(
      await db.backgroundTask.count({
        where: { workspaceId: seeded.workspaceId, type: "embedding.index" }
      })
    ).toBe(1);
  });

  it("retains a READY generation when a new incompatible generation is planned and supersedes it only after readiness", async () => {
    const seeded = await seedDocument();
    await configureEmbedding(seeded, CONTRACT_REV1);
    const first = await runChunkTask(seeded);
    const sink = new InMemoryEmbeddingSink();
    await runIndex(
      sink,
      String(first.result.embeddingTaskId),
      String(first.result.embeddingGenerationId),
      seeded,
      CONTRACT_REV1
    );
    const firstReady = await db.embeddingGeneration.findUniqueOrThrow({
      where: {
        workspaceId_id: {
          workspaceId: seeded.workspaceId,
          id: String(first.result.embeddingGenerationId)
        }
      }
    });
    expect(firstReady.status).toBe("READY");

    const second = await planEmbeddingGeneration(db, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      chunkSetId: String(first.result.chunkSetId),
      createdById: seeded.userId,
      compatibility: CONTRACT_REV2
    });
    expect(second.generation.id).not.toBe(firstReady.id);

    const stillReady = await db.embeddingGeneration.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: firstReady.id } }
    });
    expect(stillReady.status).toBe("READY");

    await runIndex(sink, second.taskId, second.generation.id, seeded, CONTRACT_REV2);

    const superseded = await db.embeddingGeneration.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: firstReady.id } }
    });
    const replacement = await db.embeddingGeneration.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: second.generation.id } }
    });
    expect(superseded.status).toBe("SUPERSEDED");
    expect(superseded.supersededAt).not.toBeNull();
    expect(replacement.status).toBe("READY");
    expect(sink.points.get(firstReady.collectionName)!.size).toBe(firstReady.expectedChunkCount);
  });

  it("keeps the active ChunkSet and canonical content when provider/Qdrant delivery fails", async () => {
    const seeded = await seedDocument();
    await configureEmbedding(seeded);
    const { result } = await runChunkTask(seeded);
    const generationId = String(result.embeddingGenerationId);
    const sink = new InMemoryEmbeddingSink();
    sink.failNextUpsertWith(new Error("qdrant unavailable"));

    await expect(
      runIndex(sink, String(result.embeddingTaskId), generationId, seeded)
    ).rejects.toThrow(/qdrant unavailable/);

    const generation = await db.embeddingGeneration.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: generationId } }
    });
    expect(generation.status).toBe("FAILED");
    const version = await db.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(version.status).toBe("READY");
    expect(version.activeChunkSetId).toBe(result.chunkSetId);
  });

  it("treats an invalid stored embedding configuration as unavailable without blocking activation", async () => {
    const seeded = await seedDocument();
    await db.embeddingConfig.create({
      data: {
        workspaceId: seeded.workspaceId,
        provider: "openai-compatible",
        baseUrl: "https://embed.example/v1",
        // The API validates non-empty; a direct legacy row can still be corrupt.
        model: "",
        modelRevision: "rev-1",
        dimensions: DIMENSIONS,
        distanceMetric: "Cosine",
        normalization: "l2",
        apiKeyEnvelope: "test-envelope",
        apiKeyDestination: "https://embed.example/v1",
        batchSize: 2,
        timeoutMs: 5_000
      }
    });

    const { result } = await runChunkTask(seeded);
    expect(result.outcome).toBe("CHUNKS_ACTIVATED");
    expect(result.embeddingPlanningState).toBe("invalid-config");
    expect(result.embeddingGenerationId).toBeNull();

    const version = await db.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(version.status).toBe("READY");
    expect(version.activeChunkSetId).toBe(result.chunkSetId);
    expect(
      await db.embeddingGeneration.count({ where: { workspaceId: seeded.workspaceId } })
    ).toBe(0);
  });

  it("resets a terminal delivery task for a non-ready generation on re-planning", async () => {
    const seeded = await seedDocument();
    const built = await buildChunkSetFromExtractionRun(db, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: seeded.extractionRunId,
      activate: false
    });
    const input = {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      chunkSetId: built.chunkSet.id,
      createdById: seeded.userId,
      compatibility: CONTRACT_REV1
    };
    const first = await planEmbeddingGeneration(db, input);
    await db.backgroundTask.update({
      where: { id: first.taskId },
      data: { status: "CANCELLED", finishedAt: new Date() }
    });

    const second = await planEmbeddingGeneration(db, input);
    expect(second.generation.id).toBe(first.generation.id);
    const task = await db.backgroundTask.findUniqueOrThrow({ where: { id: first.taskId } });
    expect(task.status).toBe("PENDING");
    expect(
      await db.embedding.count({
        where: { workspaceId: seeded.workspaceId, embeddingGenerationId: first.generation.id }
      })
    ).toBe(built.chunkCount);
  });

  it("rejects a cross-Workspace activation payload before any embedding plan is created", async () => {
    const owner = await seedDocument();
    const intruder = await seedDocument();
    await configureEmbedding(intruder);

    const task = await db.backgroundTask.create({
      data: {
        workspaceId: intruder.workspaceId,
        createdById: intruder.userId,
        type: DOCUMENT_CHUNK_TASK_TYPE,
        payload: {
          paperId: owner.paperId,
          documentId: owner.documentId,
          documentVersionId: owner.documentVersionId,
          extractionRunId: owner.extractionRunId
        },
        status: "RUNNING",
        attempts: 1
      }
    });
    const handler = createDocumentChunkTaskHandler({ db });
    await expect(handler(context(task, intruder.workspaceId))).rejects.toThrow(/Workspace/);

    expect(
      await db.embeddingGeneration.count({ where: { workspaceId: intruder.workspaceId } })
    ).toBe(0);
    expect(
      await db.embeddingGeneration.count({ where: { workspaceId: owner.workspaceId } })
    ).toBe(0);
  });
});
