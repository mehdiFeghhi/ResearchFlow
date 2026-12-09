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
  materializeMissingEmbeddingRows,
  planEmbeddingGeneration,
  planEmbeddingGenerationInTransaction,
  setEmbeddingGenerationSyncPending
} from "@paper-viewer/db/embeddings";
import type { TaskHandlerContext } from "@/lib/background/handlers";
import { createDeterministicEmbeddingProvider } from "@/lib/embedding/provider";
import { InMemoryEmbeddingSink } from "@/lib/embedding/sink";
import { createEmbeddingIndexTaskHandler } from "@/lib/embedding/index-task-handler";
import { reconcileWorkspace } from "@/lib/embedding/reconcile";
import {
  resolveEmbeddingConfig,
  resolveEmbeddingContract,
  type EmbeddingContract,
  type EmbeddingConfigDb
} from "@/lib/embedding/config";
import type { EmbeddingRuntimeConfig } from "@/lib/embedding/types";
import {
  DOCUMENT_CHUNK_TASK_TYPE,
  createDocumentChunkTaskHandler,
  type DocumentTaskDependencies
} from "./document-task-handlers";

/**
 * Independent adversarial audit of the T3-4a -> T3-5 integration.
 *
 * These tests deliberately try to break the transactional/idempotency/recovery
 * claims. They run against a disposable PostgreSQL database with the real local
 * migration chain. External provider/Qdrant are deterministic stand-ins.
 */
const databaseUrl = process.env.T3_4A_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!/test|t3_4a|t3_5|audit/i.test(name)) {
    throw new Error(`Refusing to run destructive audit tests against "${name}".`);
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const RUN = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const DIMENSIONS = 8;

let db: PrismaClient;
let observerDb: PrismaClient;
let sequence = 0;

const CONTRACT_REV1: EmbeddingContract = {
  provider: "openai-compatible",
  model: "audit-test-model",
  modelRevision: "rev-1",
  dimensions: DIMENSIONS,
  distanceMetric: "Cosine",
  normalization: "l2",
  representationType: "chunk"
};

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
};

async function seedDocument(): Promise<Seeded> {
  sequence += 1;
  const user = await db.user.create({
    data: { email: `audit-t34a-${RUN}-${sequence}@example.com`, passwordHash: "test" }
  });
  const workspace = await db.workspace.create({
    data: { name: `Audit T3-4a ${RUN} ${sequence}`, createdById: user.id }
  });
  await db.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  const paper = await db.paper.create({
    data: {
      title: `Audit paper ${sequence}`,
      authors: [],
      source: "test",
      sourceId: `audit-t34a-${RUN}-${sequence}`
    }
  });
  await db.workspacePaper.create({ data: { workspaceId: workspace.id, paperId: paper.id } });
  const paperFile = await db.paperFile.create({
    data: {
      paperId: paper.id,
      ownerWorkspaceId: workspace.id,
      objectKey: `audit/${RUN}/${sequence}.pdf`,
      fileName: `paper-${sequence}.pdf`,
      contentType: "application/pdf",
      byteLength: 64,
      sha256: `audit-t34a-${RUN}-${sequence}`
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
      sha256: `audit-t34a-${RUN}-${sequence}`
    }
  });
  const run = await createExtractionRun(db, {
    workspaceId: workspace.id,
    documentVersionId: version.id,
    engine: "unpdf",
    engineVersion: "1.6.2"
  });
  await startExtractionRun(db, { workspaceId: workspace.id, extractionRunId: run.id });
  const pages = ["audit first page", "audit second page", "audit third page"];
  let ord = 0;
  for (const [index, text] of pages.entries()) {
    const page = await createExtractedPage(db, {
      workspaceId: workspace.id,
      extractionRunId: run.id,
      pageNumber: index + 1,
      widthPt: 612,
      heightPt: 792,
      text,
      textSha256: `audit-page-${RUN}-${sequence}-${index}`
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
    extractionRunId: run.id
  };
}

async function configureEmbedding(
  seeded: Seeded,
  overrides: { apiKeyEnvelope?: string } = {}
): Promise<void> {
  await db.embeddingConfig.create({
    data: {
      workspaceId: seeded.workspaceId,
      provider: CONTRACT_REV1.provider,
      baseUrl: "https://embed.example/v1",
      model: CONTRACT_REV1.model,
      modelRevision: CONTRACT_REV1.modelRevision,
      dimensions: CONTRACT_REV1.dimensions,
      distanceMetric: CONTRACT_REV1.distanceMetric,
      normalization: CONTRACT_REV1.normalization,
      apiKeyEnvelope: overrides.apiKeyEnvelope ?? "test-envelope",
      apiKeyDestination: "https://embed.example/v1",
      batchSize: 2,
      timeoutMs: 5_000
    }
  });
}

function context(
  task: { id: string; type: string; payload: unknown },
  workspaceId: string
): TaskHandlerContext {
  return {
    taskId: task.id,
    workspaceId,
    type: task.type,
    payload: task.payload as Record<string, unknown>,
    reportProgress: async () => undefined
  };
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

function requeueFor(seeded: Seeded) {
  return async (input: { workspaceId: string; generationId: string; createdById: string }) => {
    await setEmbeddingGenerationSyncPending(db, input);
    await ensureEmbeddingDeliveryTask(db, input);
  };
}

beforeAll(async () => {
  if (!databaseUrl) return;
  db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  observerDb = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  await db.$connect();
  await observerDb.$connect();
});

afterAll(async () => {
  if (!databaseUrl) return;
  await db.$disconnect();
  await observerDb.$disconnect();
});

describeDb("independent integration audit", () => {
  it("proves planning shares the activation transaction: uncommitted rows are invisible to another connection", async () => {
    const seeded = await seedDocument();
    await configureEmbedding(seeded);

    let insideGenerationCount = -1;
    let insidePointer: string | null = "unset";
    let outsideGenerationCount = -1;
    let outsidePointer: string | null = "unset";

    const { result } = await runChunkTask(seeded, {
      planEmbeddingGenerationInTransaction: async (tx, input) => {
        const planned = await planEmbeddingGenerationInTransaction(tx, input);
        insideGenerationCount = await tx.embeddingGeneration.count({
          where: { workspaceId: seeded.workspaceId }
        });
        insidePointer = (
          await tx.documentVersion.findUniqueOrThrow({
            where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: seeded.documentVersionId } },
            select: { activeChunkSetId: true }
          })
        ).activeChunkSetId;
        outsideGenerationCount = await observerDb.embeddingGeneration.count({
          where: { workspaceId: seeded.workspaceId }
        });
        outsidePointer = (
          await observerDb.documentVersion.findUniqueOrThrow({
            where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: seeded.documentVersionId } },
            select: { activeChunkSetId: true }
          })
        ).activeChunkSetId;
        return planned;
      }
    });

    // Inside the transaction both the generation and the pointer exist.
    expect(insideGenerationCount).toBe(1);
    expect(insidePointer).toBe(result.chunkSetId);
    // A separate connection cannot see the uncommitted transaction.
    expect(outsideGenerationCount).toBe(0);
    expect(outsidePointer).toBeNull();
    // After commit the same connection sees them.
    expect(
      await observerDb.embeddingGeneration.count({ where: { workspaceId: seeded.workspaceId } })
    ).toBe(1);
    expect(
      (
        await observerDb.documentVersion.findUniqueOrThrow({
          where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: seeded.documentVersionId } },
          select: { activeChunkSetId: true }
        })
      ).activeChunkSetId
    ).toBe(result.chunkSetId);
  });

  it("is idempotent when the document chunk task is delivered twice", async () => {
    const seeded = await seedDocument();
    await configureEmbedding(seeded);

    const first = await runChunkTask(seeded);
    const second = await runChunkTask(seeded);

    expect(second.result.outcome).toBe("CHUNKS_ACTIVATED");
    expect(second.result.chunkSetId).toBe(first.result.chunkSetId);
    expect(second.result.embeddingGenerationId).toBe(first.result.embeddingGenerationId);
    expect(
      await db.embeddingGeneration.count({ where: { workspaceId: seeded.workspaceId } })
    ).toBe(1);
    expect(
      await db.backgroundTask.count({
        where: { workspaceId: seeded.workspaceId, type: "embedding.index" }
      })
    ).toBe(1);
    expect(
      await db.embedding.count({ where: { workspaceId: seeded.workspaceId } })
    ).toBe(Number(second.result.chunks));
  });

  it("does not reindex a READY generation on repeated activation", async () => {
    const seeded = await seedDocument();
    await configureEmbedding(seeded);
    const first = await runChunkTask(seeded);
    const sink = new InMemoryEmbeddingSink();
    await runIndex(
      sink,
      String(first.result.embeddingTaskId),
      String(first.result.embeddingGenerationId),
      seeded
    );
    const before = await db.embeddingGeneration.findUniqueOrThrow({
      where: {
        workspaceId_id: {
          workspaceId: seeded.workspaceId,
          id: String(first.result.embeddingGenerationId)
        }
      }
    });
    expect(before.status).toBe("READY");
    // Simulate the worker harness finishing the delivery task; a direct handler
    // invocation does not update the BackgroundTask row itself.
    await db.backgroundTask.update({
      where: { id: String(first.result.embeddingTaskId) },
      data: { status: "COMPLETED", finishedAt: new Date() }
    });

    const second = await runChunkTask(seeded);
    expect(second.result.embeddingPlanningState).toBe("planned");
    const after = await db.embeddingGeneration.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: before.id } }
    });
    expect(after.status).toBe("READY");
    expect(
      await db.embedding.count({
        where: { workspaceId: seeded.workspaceId, embeddingGenerationId: before.id, syncStatus: "UPSERTED" }
      })
    ).toBe(before.expectedChunkCount);
    const task = await db.backgroundTask.findUniqueOrThrow({ where: { id: String(first.result.embeddingTaskId) } });
    expect(task.status).toBe("COMPLETED");
  });

  it("re-plans a FAILED generation into a runnable PENDING task", async () => {
    const seeded = await seedDocument();
    await configureEmbedding(seeded);
    const first = await runChunkTask(seeded);
    const generationId = String(first.result.embeddingGenerationId);
    const taskId = String(first.result.embeddingTaskId);
    const sink = new InMemoryEmbeddingSink();
    sink.failNextUpsertWith(new Error("qdrant down"));
    await expect(runIndex(sink, taskId, generationId, seeded)).rejects.toThrow(/qdrant down/);
    expect(
      (
        await db.embeddingGeneration.findUniqueOrThrow({
          where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: generationId } }
        })
      ).status
    ).toBe("FAILED");

    const second = await runChunkTask(seeded);
    expect(second.result.embeddingGenerationId).toBe(generationId);
    expect(
      (
        await db.embeddingGeneration.findUniqueOrThrow({
          where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: generationId } }
        })
      ).status
    ).toBe("PENDING");
    expect((await db.backgroundTask.findUniqueOrThrow({ where: { id: taskId } })).status).toBe("PENDING");
  });

  it("keeps a single generation when two planning attempts race for the same fingerprint", async () => {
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
    const results = await Promise.allSettled([
      planEmbeddingGeneration(db, input),
      planEmbeddingGeneration(db, input)
    ]);
    const rejected = results.filter((r) => r.status === "rejected");
    expect(
      rejected.map((r) => (r.status === "rejected" ? String((r.reason as Error)?.message) : ""))
    ).toEqual([]);
    expect(
      await db.embeddingGeneration.count({
        where: { workspaceId: seeded.workspaceId, chunkSetId: built.chunkSet.id }
      })
    ).toBe(1);
    expect(
      await db.backgroundTask.count({
        where: { workspaceId: seeded.workspaceId, type: "embedding.index" }
      })
    ).toBe(1);
  });

  it("recovers a generation whose outbox rows were partially lost", async () => {
    const seeded = await seedDocument();
    await configureEmbedding(seeded);
    const first = await runChunkTask(seeded);
    const generationId = String(first.result.embeddingGenerationId);
    const taskId = String(first.result.embeddingTaskId);

    const victim = await db.embedding.findFirstOrThrow({
      where: { workspaceId: seeded.workspaceId, embeddingGenerationId: generationId }
    });
    await db.embedding.delete({ where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: victim.id } } });
    expect(
      await db.embedding.count({
        where: { workspaceId: seeded.workspaceId, embeddingGenerationId: generationId }
      })
    ).toBe(Number(first.result.chunks) - 1);

    const sink = new InMemoryEmbeddingSink();
    const report = await reconcileWorkspace(
      { workspaceId: seeded.workspaceId, createdById: seeded.userId },
      {
        db,
        sink,
        batchSize: 50,
        resolveContract: (workspaceId) => resolveEmbeddingContract(workspaceId, db as unknown as EmbeddingConfigDb),
        planGeneration: (plan) => planEmbeddingGeneration(db, plan),
        ensureRows: (input) => materializeMissingEmbeddingRows(db, input),
        requeue: requeueFor(seeded)
      }
    );

    expect(
      await db.embedding.count({
        where: { workspaceId: seeded.workspaceId, embeddingGenerationId: generationId }
      })
    ).toBe(Number(first.result.chunks));

    const outcome = await runIndex(sink, taskId, generationId, seeded);
    expect(outcome.outcome).toBe("READY");
    expect(report.errors).toEqual([]);
  });

  it("keeps activation independent of a corrupt encrypted credential", async () => {
    const seeded = await seedDocument();
    // A malformed envelope cannot be decrypted by the worker, but planning only
    // reads non-secret metadata and must not be blocked by it.
    await configureEmbedding(seeded, { apiKeyEnvelope: "not-a-valid-envelope" });

    const { result } = await runChunkTask(seeded);
    expect(result.outcome).toBe("CHUNKS_ACTIVATED");
    expect(result.embeddingPlanningState).toBe("planned");

    const generationId = String(result.embeddingGenerationId);
    const sink = new InMemoryEmbeddingSink();
    const handler = createEmbeddingIndexTaskHandler({
      db,
      resolveContract: (workspaceId) =>
        resolveEmbeddingContract(workspaceId, db as unknown as EmbeddingConfigDb),
      resolveRuntimeConfig: (workspaceId) =>
        resolveEmbeddingConfig(workspaceId, db as unknown as EmbeddingConfigDb),
      createProvider: () =>
        createDeterministicEmbeddingProvider({
          dimensions: DIMENSIONS,
          normalization: CONTRACT_REV1.normalization
        }),
      createSink: () => sink,
      batchSize: 2
    });
    await expect(
      handler({
        taskId: String(result.embeddingTaskId),
        workspaceId: seeded.workspaceId,
        type: "embedding.index",
        payload: { embeddingGenerationId: generationId },
        reportProgress: async () => undefined
      })
    ).rejects.toBeTruthy();

    const generation = await db.embeddingGeneration.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: generationId } }
    });
    expect(generation.status).toBe("FAILED");
    // No key material is persisted in the diagnostic.
    expect(generation.error ?? "").not.toContain("not-a-valid-envelope");
    const version = await db.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(version.status).toBe("READY");
    expect(version.activeChunkSetId).toBe(result.chunkSetId);
  });

  it("recovers a READY generation after an outbox row is lost", async () => {
    const seeded = await seedDocument();
    await configureEmbedding(seeded);
    const first = await runChunkTask(seeded);
    const generationId = String(first.result.embeddingGenerationId);
    const taskId = String(first.result.embeddingTaskId);
    const sink = new InMemoryEmbeddingSink();
    await runIndex(sink, taskId, generationId, seeded);
    expect(
      (
        await db.embeddingGeneration.findUniqueOrThrow({
          where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: generationId } }
        })
      ).status
    ).toBe("READY");

    const victim = await db.embedding.findFirstOrThrow({
      where: { workspaceId: seeded.workspaceId, embeddingGenerationId: generationId }
    });
    await db.embedding.delete({
      where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: victim.id } }
    });

    const report = await reconcileWorkspace(
      { workspaceId: seeded.workspaceId, createdById: seeded.userId },
      {
        db,
        sink,
        batchSize: 50,
        resolveContract: (workspaceId) =>
          resolveEmbeddingContract(workspaceId, db as unknown as EmbeddingConfigDb),
        planGeneration: (plan) => planEmbeddingGeneration(db, plan),
        ensureRows: (input) => materializeMissingEmbeddingRows(db, input),
        requeue: requeueFor(seeded)
      }
    );
    expect(report.errors).toEqual([]);
    expect(
      await db.embedding.count({
        where: { workspaceId: seeded.workspaceId, embeddingGenerationId: generationId }
      })
    ).toBe(Number(first.result.chunks));

    const outcome = await runIndex(sink, taskId, generationId, seeded);
    expect(outcome.outcome).toBe("READY");
    const ready = await db.embeddingGeneration.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: generationId } }
    });
    expect(ready.status).toBe("READY");
    expect(ready.syncedChunkCount).toBe(ready.expectedChunkCount);
  });

  it("does not duplicate work when reconciliation and direct activation run together", async () => {
    const seeded = await seedDocument();
    await configureEmbedding(seeded);

    const [chunk, reconcile] = await Promise.allSettled([
      runChunkTask(seeded),
      reconcileWorkspace(
        { workspaceId: seeded.workspaceId, createdById: seeded.userId },
        {
          db,
          sink: new InMemoryEmbeddingSink(),
          batchSize: 50,
          resolveContract: (workspaceId) =>
            resolveEmbeddingContract(workspaceId, db as unknown as EmbeddingConfigDb),
          planGeneration: (plan) => planEmbeddingGeneration(db, plan),
          ensureRows: (input) => materializeMissingEmbeddingRows(db, input),
          requeue: requeueFor(seeded)
        }
      )
    ]);
    expect(chunk.status).toBe("fulfilled");
    if (reconcile.status === "fulfilled") {
      expect(reconcile.value.errors).toEqual([]);
    }
    expect(
      await db.embeddingGeneration.count({ where: { workspaceId: seeded.workspaceId } })
    ).toBe(1);
    expect(
      await db.backgroundTask.count({
        where: { workspaceId: seeded.workspaceId, type: "embedding.index" }
      })
    ).toBe(1);
    expect(
      await db.embedding.count({ where: { workspaceId: seeded.workspaceId } })
    ).toBe(
      await db.documentChunk.count({
        where: {
          workspaceId: seeded.workspaceId,
          chunkSetId: (
            await db.documentVersion.findUniqueOrThrow({
              where: { id: seeded.documentVersionId },
              select: { activeChunkSetId: true }
            })
          ).activeChunkSetId!
        }
      })
    );
  });
});
