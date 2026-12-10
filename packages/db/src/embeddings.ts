/**
 * T3-5/D-38 — canonical embedding metadata and durable synchronization work.
 *
 * PostgreSQL is authoritative. This module owns:
 *   - planning one immutable `EmbeddingGeneration` for a READY `ChunkSet`;
 *   - materializing one `Embedding` outbox row per canonical `DocumentChunk`;
 *   - creating the single `BackgroundTask` that triggers delivery;
 *   - the generation lifecycle (`PENDING` -> ... -> `READY`/`FAILED`);
 *   - safe supersession of a previous READY generation.
 *
 * It never stores a vector value. Qdrant is the only vector store and is
 * rebuildable from these rows plus the immutable `DocumentChunk` text.
 *
 * The `Embedding.syncStatus` rows are the transactional outbox. A
 * `BackgroundTask` is only a wake-up signal; losing a task can be repaired by
 * requeueing it, and losing Qdrant can be repaired by re-delivering these rows.
 */

import type {
  Embedding,
  EmbeddingGeneration,
  Prisma,
  PrismaClient
} from "@prisma/client";
import {
  collectionNameForFingerprint,
  computeConfigFingerprint,
  computeEmbeddingPointId,
  computeInputFingerprint,
  normalizeCompatibility,
  type EmbeddingCompatibility,
  type EmbeddingCompatibilityInput
} from "./embedding-identity";

export const EMBEDDING_REPRESENTATION_TYPE = "chunk";
export const EMBEDDING_INDEX_TASK_TYPE = "embedding.index";
export const EMBEDDING_RECONCILE_TASK_TYPE = "embedding.reconcile";

/** Number of Embedding rows inserted per statement while planning. */
const DEFAULT_PLAN_BATCH_SIZE = 500;
const MAX_ERROR_CHARS = 300;

export type EmbeddingDatabase = PrismaClient;
export type EmbeddingTransaction = Prisma.TransactionClient;
type Tx = EmbeddingTransaction;

export type EmbeddingPlanningErrorCode =
  | "CHUNK_SET_NOT_FOUND"
  | "CHUNK_SET_NOT_READY"
  | "VERSION_NOT_FOUND"
  | "VERSION_MISMATCH"
  | "EMPTY_CHUNK_SET"
  | "GENERATION_INCOMPLETE"
  | "GENERATION_NOT_FOUND"
  | "GENERATION_BUSY";

export class EmbeddingPlanningError extends Error {
  readonly code: EmbeddingPlanningErrorCode;

  constructor(code: EmbeddingPlanningErrorCode, message: string) {
    super(message);
    this.name = "EmbeddingPlanningError";
    this.code = code;
  }
}

/** Bounded, redacted diagnostic. Never a stack, text or credential. */
export function sanitizeEmbeddingError(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "embedding operation failed";
  const redacted = raw
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
    .replace(/api[_-]?key\s*[=:]\s*\S+/gi, "api_key=[redacted]")
    .replace(/\s+/g, " ")
    .trim();
  return (redacted.length > 0 ? redacted : "embedding operation failed").slice(0, MAX_ERROR_CHARS);
}

export type PlanEmbeddingGenerationInput = {
  workspaceId: string;
  documentVersionId: string;
  chunkSetId: string;
  /** Attribution for the background task. Must be a live Workspace member. */
  createdById: string;
  compatibility: EmbeddingCompatibilityInput;
  configHash?: string | null;
  batchSize?: number;
  now?: Date;
};

export type PlanEmbeddingGenerationResult = {
  generation: EmbeddingGeneration;
  created: boolean;
  taskId: string;
};

function taskIdempotencyKey(generationId: string): string {
  return `t3-5:embed:${generationId}`;
}

async function findOrCreateIndexTask(
  tx: Tx,
  input: {
    workspaceId: string;
    generationId: string;
    createdById: string;
    maxAttempts?: number;
    now: Date;
    resetTerminal?: boolean;
  }
) {
  const idempotencyKey = taskIdempotencyKey(input.generationId);
  const existing = await tx.backgroundTask.findUnique({
    where: { workspaceId_idempotencyKey: { workspaceId: input.workspaceId, idempotencyKey } }
  });
  if (existing) {
    if (
      input.resetTerminal &&
      (existing.status === "COMPLETED" || existing.status === "FAILED" || existing.status === "CANCELLED")
    ) {
      return tx.backgroundTask.update({
        where: { id: existing.id },
        data: {
          status: "PENDING",
          runAfter: input.now,
          attempts: 0,
          lockedAt: null,
          lockedBy: null,
          startedAt: null,
          finishedAt: null,
          progress: 0,
          progressMessage: null,
          lastError: null
        }
      });
    }
    return existing;
  }
  return tx.backgroundTask.create({
    data: {
      workspaceId: input.workspaceId,
      createdById: input.createdById,
      type: EMBEDDING_INDEX_TASK_TYPE,
      payload: { embeddingGenerationId: input.generationId } satisfies Prisma.InputJsonObject,
      status: "PENDING",
      idempotencyKey,
      runAfter: input.now,
      maxAttempts: input.maxAttempts ?? 5
    }
  });
}

async function insertEmbeddingRows(
  tx: Tx,
  input: {
    workspaceId: string;
    generationId: string;
    documentId: string;
    documentVersionId: string;
    extractionRunId: string;
    chunkSetId: string;
    chunkerVersion: string;
    compatibility: EmbeddingCompatibility;
    configFingerprint: string;
    collectionName: string;
    batchSize: number;
  }
): Promise<void> {
  let lastOrd = -1;
  for (;;) {
    const chunks = await tx.documentChunk.findMany({
      where: { workspaceId: input.workspaceId, chunkSetId: input.chunkSetId, ord: { gt: lastOrd } },
      orderBy: { ord: "asc" },
      take: input.batchSize,
      select: { id: true, text: true, ord: true }
    });
    if (chunks.length === 0) return;

    const data: Prisma.EmbeddingCreateManyInput[] = chunks.map((chunk) => ({
      workspaceId: input.workspaceId,
      embeddingGenerationId: input.generationId,
      documentId: input.documentId,
      documentVersionId: input.documentVersionId,
      extractionRunId: input.extractionRunId,
      chunkSetId: input.chunkSetId,
      documentChunkId: chunk.id,
      representationType: input.compatibility.representationType,
      inputFingerprint: computeInputFingerprint({
        representationType: input.compatibility.representationType,
        chunkerVersion: input.chunkerVersion,
        text: chunk.text
      }),
      provider: input.compatibility.provider,
      model: input.compatibility.model,
      modelRevision: input.compatibility.modelRevision,
      dimensions: input.compatibility.dimensions,
      distanceMetric: input.compatibility.distanceMetric,
      normalization: input.compatibility.normalization,
      configFingerprint: input.configFingerprint,
      collectionName: input.collectionName,
      qdrantPointId: computeEmbeddingPointId({
        workspaceId: input.workspaceId,
        embeddingGenerationId: input.generationId,
        documentChunkId: chunk.id
      }),
      syncStatus: "PENDING"
    }));

    await tx.embedding.createMany({ data, skipDuplicates: true });
    lastOrd = chunks[chunks.length - 1]!.ord;
  }
}

/**
 * Idempotently plan a generation for a READY chunk set and one compatibility
 * fingerprint. The generation, all outbox rows and the delivery task commit in a
 * single PostgreSQL transaction: a crash cannot lose synchronization work.
 */
type PreparedPlan = {
  now: Date;
  compatibility: EmbeddingCompatibility;
  configFingerprint: string;
  collectionName: string;
  batchSize: number;
};

function preparePlan(input: PlanEmbeddingGenerationInput): PreparedPlan {
  const now = input.now ?? new Date();
  const compatibility = normalizeCompatibility({
    ...input.compatibility,
    representationType: input.compatibility.representationType ?? EMBEDDING_REPRESENTATION_TYPE
  });
  const configFingerprint = computeConfigFingerprint(compatibility);
  return {
    now,
    compatibility,
    configFingerprint,
    collectionName: collectionNameForFingerprint(configFingerprint),
    batchSize: Math.max(1, Math.min(input.batchSize ?? DEFAULT_PLAN_BATCH_SIZE, 5_000))
  };
}

/**
 * Core planning body. It never opens a transaction: the caller supplies one so
 * canonical activation and durable embedding work can share the same atomic
 * PostgreSQL commit.
 */
async function planEmbeddingGenerationTx(
  tx: Tx,
  input: PlanEmbeddingGenerationInput,
  prepared: PreparedPlan
): Promise<PlanEmbeddingGenerationResult> {
  const { now, compatibility, configFingerprint, collectionName, batchSize } = prepared;

  // Serialize planning for one (Workspace, ChunkSet, fingerprint) inside the
  // caller's transaction. Without this, two concurrent transactions can both
  // miss the existing row and one aborts on the unique constraint — which would
  // roll back a caller such as canonical activation. The lock is transaction
  // scoped and released on commit/rollback; hash collisions only over-serialize.
  const planLockKey = `${input.workspaceId}:${input.chunkSetId}:${configFingerprint}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${planLockKey}))`;

  const chunkSet = await tx.chunkSet.findFirst({
      where: {
        workspaceId: input.workspaceId,
        documentVersionId: input.documentVersionId,
        id: input.chunkSetId
      },
      select: {
        id: true,
        status: true,
        extractionRunId: true,
        chunkerVersion: true,
        documentVersionId: true
      }
    });
    if (!chunkSet) {
      throw new EmbeddingPlanningError("CHUNK_SET_NOT_FOUND", "Chunk set was not found in this Workspace.");
    }
    if (chunkSet.status !== "READY") {
      throw new EmbeddingPlanningError("CHUNK_SET_NOT_READY", "Only a READY chunk set can be embedded.");
    }

    const version = await tx.documentVersion.findFirst({
      where: { workspaceId: input.workspaceId, id: input.documentVersionId },
      select: { id: true, documentId: true }
    });
    if (!version) {
      throw new EmbeddingPlanningError("VERSION_NOT_FOUND", "Document version was not found in this Workspace.");
    }

    const expectedChunkCount = await tx.documentChunk.count({
      where: { workspaceId: input.workspaceId, chunkSetId: input.chunkSetId }
    });
    if (expectedChunkCount === 0) {
      throw new EmbeddingPlanningError("EMPTY_CHUNK_SET", "A READY chunk set must contain chunks.");
    }

    const existing = await tx.embeddingGeneration.findUnique({
      where: {
        workspaceId_chunkSetId_configFingerprint: {
          workspaceId: input.workspaceId,
          chunkSetId: input.chunkSetId,
          configFingerprint
        }
      }
    });
    if (existing) {
      if (existing.documentVersionId !== input.documentVersionId) {
        throw new EmbeddingPlanningError(
          "VERSION_MISMATCH",
          "Existing generation belongs to a different DocumentVersion."
        );
      }
      let generation = existing;
      if (existing.status === "FAILED") {
        generation = await tx.embeddingGeneration.update({
          where: { workspaceId_id: { workspaceId: input.workspaceId, id: existing.id } },
          data: { status: "PENDING", error: null }
        });
      }
      const task = await findOrCreateIndexTask(tx, {
        workspaceId: input.workspaceId,
        generationId: existing.id,
        createdById: input.createdById,
        now,
        // A non-ready generation needs a runnable wake-up task. This also
        // repairs a terminal task left behind by a cancelled/exhausted attempt.
        resetTerminal: existing.status !== "READY" && existing.status !== "SUPERSEDED"
      });
      return { generation, created: false, taskId: task.id };
    }

    const generation = await tx.embeddingGeneration.create({
      data: {
        workspaceId: input.workspaceId,
        documentId: version.documentId,
        documentVersionId: input.documentVersionId,
        extractionRunId: chunkSet.extractionRunId,
        chunkSetId: input.chunkSetId,
        provider: compatibility.provider,
        model: compatibility.model,
        modelRevision: compatibility.modelRevision,
        dimensions: compatibility.dimensions,
        distanceMetric: compatibility.distanceMetric,
        normalization: compatibility.normalization,
        representationType: compatibility.representationType,
        configFingerprint,
        configHash: input.configHash ?? null,
        collectionName,
        status: "PENDING",
        expectedChunkCount
      }
    });

    await insertEmbeddingRows(tx, {
      workspaceId: input.workspaceId,
      generationId: generation.id,
      documentId: version.documentId,
      documentVersionId: input.documentVersionId,
      extractionRunId: chunkSet.extractionRunId,
      chunkSetId: input.chunkSetId,
      chunkerVersion: chunkSet.chunkerVersion,
      compatibility,
      configFingerprint,
      collectionName,
      batchSize
    });

    const task = await findOrCreateIndexTask(tx, {
      workspaceId: input.workspaceId,
      generationId: generation.id,
      createdById: input.createdById,
      now
    });

    return { generation, created: true, taskId: task.id };
}

/**
 * Transaction-aware planning. Callers that already own a PostgreSQL transaction
 * (for example canonical generation activation) can include generation, outbox
 * rows and the delivery task atomically without opening a nested transaction.
 */
export async function planEmbeddingGenerationInTransaction(
  tx: EmbeddingTransaction,
  input: PlanEmbeddingGenerationInput
): Promise<PlanEmbeddingGenerationResult> {
  return planEmbeddingGenerationTx(tx, input, preparePlan(input));
}

/**
 * Idempotently plan a generation for a READY chunk set and one compatibility
 * fingerprint in its own transaction. Used by reconciliation and direct callers
 * that do not already own a transaction.
 */
export async function planEmbeddingGeneration(
  db: EmbeddingDatabase,
  input: PlanEmbeddingGenerationInput
): Promise<PlanEmbeddingGenerationResult> {
  return db.$transaction((tx) => planEmbeddingGenerationInTransaction(tx, input), {
    maxWait: 10_000,
    timeout: 30_000
  });
}

/**
 * Materialize any canonical outbox rows that are missing for an existing
 * generation. The initial planning transaction already creates every row, so
 * this is a repair path for external drift (for example an accidentally removed
 * row). It never invents rows for a superseded generation and relies on the
 * per-row unique key, so it is safe to run repeatedly or concurrently.
 */
export async function materializeMissingEmbeddingRows(
  db: EmbeddingDatabase,
  input: { workspaceId: string; generationId: string }
): Promise<{ expectedChunkCount: number; rowCount: number; created: number }> {
  return db.$transaction(
    async (tx) => {
      const generation = await tx.embeddingGeneration.findFirst({
        where: { workspaceId: input.workspaceId, id: input.generationId },
        select: {
          id: true,
          documentId: true,
          documentVersionId: true,
          extractionRunId: true,
          chunkSetId: true,
          configFingerprint: true,
          collectionName: true,
          expectedChunkCount: true,
          status: true,
          provider: true,
          model: true,
          modelRevision: true,
          dimensions: true,
          distanceMetric: true,
          normalization: true,
          representationType: true
        }
      });
      if (!generation) {
        throw new EmbeddingPlanningError(
          "GENERATION_NOT_FOUND",
          "Embedding generation was not found in this Workspace."
        );
      }
      if (generation.status === "SUPERSEDED") {
        const rowCount = await tx.embedding.count({
          where: { workspaceId: input.workspaceId, embeddingGenerationId: generation.id }
        });
        return { expectedChunkCount: generation.expectedChunkCount, rowCount, created: 0 };
      }

      const chunkSet = await tx.chunkSet.findFirst({
        where: {
          workspaceId: input.workspaceId,
          documentVersionId: generation.documentVersionId,
          id: generation.chunkSetId
        },
        select: { chunkerVersion: true }
      });
      if (!chunkSet) {
        throw new EmbeddingPlanningError(
          "CHUNK_SET_NOT_FOUND",
          "Chunk set was not found in this Workspace."
        );
      }

      const before = await tx.embedding.count({
        where: { workspaceId: input.workspaceId, embeddingGenerationId: generation.id }
      });
      if (before >= generation.expectedChunkCount) {
        return { expectedChunkCount: generation.expectedChunkCount, rowCount: before, created: 0 };
      }

      await insertEmbeddingRows(tx, {
        workspaceId: input.workspaceId,
        generationId: generation.id,
        documentId: generation.documentId,
        documentVersionId: generation.documentVersionId,
        extractionRunId: generation.extractionRunId,
        chunkSetId: generation.chunkSetId,
        chunkerVersion: chunkSet.chunkerVersion,
        compatibility: {
          provider: generation.provider,
          model: generation.model,
          modelRevision: generation.modelRevision,
          dimensions: generation.dimensions,
          distanceMetric: generation.distanceMetric,
          normalization: generation.normalization,
          representationType: generation.representationType
        } as EmbeddingCompatibility,
        configFingerprint: generation.configFingerprint,
        collectionName: generation.collectionName,
        batchSize: DEFAULT_PLAN_BATCH_SIZE
      });

      const rowCount = await tx.embedding.count({
        where: { workspaceId: input.workspaceId, embeddingGenerationId: generation.id }
      });
      return {
        expectedChunkCount: generation.expectedChunkCount,
        rowCount,
        created: rowCount - before
      };
    },
    { maxWait: 10_000, timeout: 30_000 }
  );
}

export function getEmbeddingGeneration(
  db: EmbeddingDatabase,
  input: { workspaceId: string; generationId: string }
): Promise<EmbeddingGeneration | null> {
  return db.embeddingGeneration.findFirst({
    where: { workspaceId: input.workspaceId, id: input.generationId }
  });
}

/**
 * Claim delivery for one generation. Returns false when another worker is
 * already in `EMBEDDING`/`SYNCING`, or the generation is terminal.
 */
export async function beginEmbeddingDelivery(
  db: EmbeddingDatabase,
  input: { workspaceId: string; generationId: string; staleBefore?: Date }
): Promise<boolean> {
  const claimable: Prisma.EmbeddingGenerationWhereInput[] = [
    { status: { in: ["PENDING", "FAILED", "SYNC_PENDING"] } }
  ];
  if (input.staleBefore) {
    claimable.push({ status: { in: ["EMBEDDING", "SYNCING"] }, updatedAt: { lt: input.staleBefore } });
  }
  const result = await db.embeddingGeneration.updateMany({
    where: {
      workspaceId: input.workspaceId,
      id: input.generationId,
      OR: claimable
    },
    data: { status: "EMBEDDING", error: null }
  });
  return result.count === 1;
}

export type PendingEmbeddingRow = Pick<
  Embedding,
  | "id"
  | "documentChunkId"
  | "qdrantPointId"
  | "inputFingerprint"
  | "provider"
  | "model"
  | "modelRevision"
  | "dimensions"
  | "distanceMetric"
  | "normalization"
  | "configFingerprint"
  | "collectionName"
  | "createdAt"
> & {
  documentChunk: {
    text: string;
    pageNumber: number;
    endPage: number;
    blockKind: string;
    sectionPath: string | null;
    chunkKey: string;
    chunkSet: {
      chunkerVersion: string;
      documentVersion: { paperId: string };
    };
  };
};

export function listPendingEmbeddings(
  db: EmbeddingDatabase,
  input: { workspaceId: string; generationId: string; take: number }
): Promise<PendingEmbeddingRow[]> {
  return db.embedding.findMany({
    where: {
      workspaceId: input.workspaceId,
      embeddingGenerationId: input.generationId,
      syncStatus: { in: ["PENDING", "FAILED"] }
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: Math.max(1, Math.min(input.take, 512)),
    select: {
      id: true,
      documentChunkId: true,
      qdrantPointId: true,
      inputFingerprint: true,
      provider: true,
      model: true,
      modelRevision: true,
      dimensions: true,
      distanceMetric: true,
      normalization: true,
      configFingerprint: true,
      collectionName: true,
      createdAt: true,
      documentChunk: {
        select: {
          text: true,
          pageNumber: true,
          endPage: true,
          blockKind: true,
          sectionPath: true,
          chunkKey: true,
          chunkSet: {
            select: {
              chunkerVersion: true,
              documentVersion: { select: { paperId: true } }
            }
          }
        }
      }
    }
  });
}

export async function markEmbeddingsEmbedded(
  db: EmbeddingDatabase,
  input: { workspaceId: string; ids: readonly string[]; now: Date }
): Promise<number> {
  if (input.ids.length === 0) return 0;
  const result = await db.embedding.updateMany({
    where: {
      workspaceId: input.workspaceId,
      id: { in: [...input.ids] },
      syncStatus: { in: ["PENDING", "FAILED"] }
    },
    data: { embeddedAt: input.now }
  });
  return result.count;
}

export async function markEmbeddingsUpserted(
  db: EmbeddingDatabase,
  input: { workspaceId: string; ids: readonly string[]; now: Date }
): Promise<number> {
  if (input.ids.length === 0) return 0;
  const result = await db.embedding.updateMany({
    where: {
      workspaceId: input.workspaceId,
      id: { in: [...input.ids] },
      syncStatus: { in: ["PENDING", "FAILED"] }
    },
    data: { syncStatus: "UPSERTED", syncedAt: input.now }
  });
  return result.count;
}

export async function markEmbeddingsFailed(
  db: EmbeddingDatabase,
  input: { workspaceId: string; ids: readonly string[] }
): Promise<number> {
  if (input.ids.length === 0) return 0;
  const result = await db.embedding.updateMany({
    where: {
      workspaceId: input.workspaceId,
      id: { in: [...input.ids] },
      syncStatus: { in: ["PENDING", "FAILED"] }
    },
    data: { syncStatus: "FAILED" }
  });
  return result.count;
}

export async function markEmbeddingGenerationSyncing(
  db: EmbeddingDatabase,
  input: { workspaceId: string; generationId: string }
): Promise<void> {
  await db.embeddingGeneration.updateMany({
    where: {
      workspaceId: input.workspaceId,
      id: input.generationId,
      status: { in: ["EMBEDDING", "SYNC_PENDING"] }
    },
    data: { status: "SYNCING" }
  });
}

export type EmbeddingGenerationCounts = {
  expectedChunkCount: number;
  embeddedChunkCount: number;
  syncedChunkCount: number;
  pendingChunkCount: number;
  failedChunkCount: number;
};

export async function refreshEmbeddingGenerationCounts(
  db: EmbeddingDatabase,
  input: { workspaceId: string; generationId: string }
): Promise<EmbeddingGenerationCounts> {
  const where = { workspaceId: input.workspaceId, embeddingGenerationId: input.generationId };
  const [generation, embedded, synced, pending, failed] = await Promise.all([
    db.embeddingGeneration.findFirstOrThrow({
      where: { workspaceId: input.workspaceId, id: input.generationId },
      select: { expectedChunkCount: true }
    }),
    db.embedding.count({ where: { ...where, embeddedAt: { not: null } } }),
    db.embedding.count({ where: { ...where, syncStatus: "UPSERTED" } }),
    db.embedding.count({ where: { ...where, syncStatus: "PENDING" } }),
    db.embedding.count({ where: { ...where, syncStatus: "FAILED" } })
  ]);
  await db.embeddingGeneration.updateMany({
    where: {
      workspaceId: input.workspaceId,
      id: input.generationId,
      status: { in: ["EMBEDDING", "SYNCING", "SYNC_PENDING"] }
    },
    data: { embeddedChunkCount: embedded, syncedChunkCount: synced }
  });
  return {
    expectedChunkCount: generation.expectedChunkCount,
    embeddedChunkCount: embedded,
    syncedChunkCount: synced,
    pendingChunkCount: pending,
    failedChunkCount: failed
  };
}

/**
 * Promote a generation to READY only when every expected row is UPSERTED. The
 * previous READY generation for the same DocumentVersion is then marked
 * SUPERSEDED (retained for rollback), never deleted.
 */
export async function finalizeEmbeddingGeneration(
  db: EmbeddingDatabase,
  input: { workspaceId: string; generationId: string; now?: Date }
): Promise<EmbeddingGeneration> {
  const now = input.now ?? new Date();
  return db.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<
      Array<{ status: string; expectedChunkCount: number; documentVersionId: string; representationType: string }>
    >`
      SELECT "status", "expectedChunkCount", "documentVersionId", "representationType"
      FROM "EmbeddingGeneration"
      WHERE "workspaceId" = ${input.workspaceId} AND "id" = ${input.generationId}
      FOR UPDATE
    `;
    const generation = locked[0];
    if (!generation) {
      throw new EmbeddingPlanningError("GENERATION_NOT_FOUND", "Embedding generation was not found.");
    }
    if (generation.status === "READY" || generation.status === "SUPERSEDED") {
      return tx.embeddingGeneration.findFirstOrThrow({
        where: { workspaceId: input.workspaceId, id: input.generationId }
      });
    }

    const where = { workspaceId: input.workspaceId, embeddingGenerationId: input.generationId };
    const [synced, total] = await Promise.all([
      tx.embedding.count({ where: { ...where, syncStatus: "UPSERTED" } }),
      tx.embedding.count({ where })
    ]);
    if (
      generation.expectedChunkCount <= 0 ||
      total !== generation.expectedChunkCount ||
      synced !== generation.expectedChunkCount
    ) {
      throw new EmbeddingPlanningError(
        "GENERATION_INCOMPLETE",
        `Generation is incomplete (${synced}/${generation.expectedChunkCount} synchronized, ${total} rows).`
      );
    }

    // Normalize the intermediate state so a direct finalize (reconciliation or
    // test) follows an allowed transition. EMBEDDING/SYNCING/SYNC_PENDING all
    // already have a legal path to READY.
    if (generation.status === "PENDING" || generation.status === "FAILED") {
      await tx.embeddingGeneration.update({
        where: { workspaceId_id: { workspaceId: input.workspaceId, id: input.generationId } },
        data: { status: "SYNC_PENDING" }
      });
    }

    const updated = await tx.embeddingGeneration.update({
      where: { workspaceId_id: { workspaceId: input.workspaceId, id: input.generationId } },
      data: {
        status: "READY",
        syncedChunkCount: synced,
        embeddedChunkCount: synced,
        qdrantSyncedAt: now,
        error: null
      }
    });

    await tx.embeddingGeneration.updateMany({
      where: {
        workspaceId: input.workspaceId,
        documentVersionId: generation.documentVersionId,
        representationType: generation.representationType,
        status: "READY",
        id: { not: input.generationId }
      },
      data: { status: "SUPERSEDED", supersededAt: now }
    });

    return updated;
  });
}

export async function failEmbeddingGeneration(
  db: EmbeddingDatabase,
  input: { workspaceId: string; generationId: string; error: unknown }
): Promise<void> {
  await db.embeddingGeneration.updateMany({
    where: {
      workspaceId: input.workspaceId,
      id: input.generationId,
      status: { in: ["PENDING", "EMBEDDING", "SYNC_PENDING", "SYNCING"] }
    },
    data: { status: "FAILED", error: sanitizeEmbeddingError(input.error) }
  });
}

export type EmbeddingTask = {
  id: string;
  status: string;
};

/**
 * Ensure the delivery task exists and is runnable. Used by reconciliation when
 * the original task was lost or exhausted.
 */
export async function ensureEmbeddingDeliveryTask(
  db: EmbeddingDatabase,
  input: { workspaceId: string; generationId: string; createdById: string; now?: Date }
): Promise<EmbeddingTask> {
  const now = input.now ?? new Date();
  const task = await findOrCreateIndexTask(db as unknown as Tx, {
    workspaceId: input.workspaceId,
    generationId: input.generationId,
    createdById: input.createdById,
    now,
    resetTerminal: true
  });
  return { id: task.id, status: task.status };
}

/**
 * Requeue a FAILED generation for another delivery attempt. The previous READY
 * generation is untouched, so retrieval keeps working.
 */
export async function requeueEmbeddingGeneration(
  db: EmbeddingDatabase,
  input: { workspaceId: string; generationId: string; createdById: string; now?: Date }
): Promise<EmbeddingTask> {
  const now = input.now ?? new Date();
  await db.embeddingGeneration.updateMany({
    where: {
      workspaceId: input.workspaceId,
      id: input.generationId,
      status: "FAILED"
    },
    data: { status: "PENDING", error: null }
  });
  return ensureEmbeddingDeliveryTask(db, { ...input, now });
}

/**
 * The generation that retrieval may treat as current: READY, built from the
 * DocumentVersion's active chunk set, and matching the active compatibility
 * fingerprint. There is deliberately no second activation pointer.
 */
export function getCurrentEmbeddingGeneration(
  db: EmbeddingDatabase,
  input: { workspaceId: string; documentVersionId: string; configFingerprint: string }
): Promise<EmbeddingGeneration | null> {
  return db.embeddingGeneration.findFirst({
    where: {
      workspaceId: input.workspaceId,
      documentVersionId: input.documentVersionId,
      configFingerprint: input.configFingerprint,
      representationType: EMBEDDING_REPRESENTATION_TYPE,
      status: "READY",
      documentVersion: { activeChunkSetId: { not: null } }
    },
    orderBy: { qdrantSyncedAt: "desc" }
  }).then((generation) => {
    if (!generation) return null;
    // Filter on the active chunk set in a follow-up read so the predicate is
    // explicit and testable rather than hidden in a relation filter.
    return db.documentVersion
      .findFirst({
        where: { workspaceId: input.workspaceId, id: input.documentVersionId },
        select: { activeChunkSetId: true }
      })
      .then((version) =>
        version && version.activeChunkSetId === generation.chunkSetId ? generation : null
      );
  });
}

export function listGenerationsForReconciliation(
  db: EmbeddingDatabase,
  input: { workspaceId: string; take?: number; afterId?: string }
): Promise<EmbeddingGeneration[]> {
  return db.embeddingGeneration.findMany({
    where: {
      workspaceId: input.workspaceId,
      // SUPERSEDED generations are retained for rollback/retention, so their
      // points must be accounted for and never classified as orphans.
      status: { in: ["READY", "FAILED", "PENDING", "SYNC_PENDING", "SUPERSEDED"] },
      ...(input.afterId ? { id: { gt: input.afterId } } : {})
    },
    orderBy: { id: "asc" },
    take: Math.max(1, Math.min(input.take ?? 50, 200))
  });
}

export type EmbeddingReconcileRow = {
  id: string;
  qdrantPointId: string;
  inputFingerprint: string;
  syncStatus: string;
  documentChunkId: string;
  documentChunk: {
    text: string;
    pageNumber: number;
    endPage: number;
    blockKind: string;
    chunkSet: {
      chunkerVersion: string;
      documentVersion: { paperId: string };
    };
  };
};

export function listGenerationOutboxRows(
  db: EmbeddingDatabase,
  input: { workspaceId: string; generationId: string; take: number; afterId?: string }
): Promise<EmbeddingReconcileRow[]> {
  return db.embedding.findMany({
    where: {
      workspaceId: input.workspaceId,
      embeddingGenerationId: input.generationId,
      ...(input.afterId ? { id: { gt: input.afterId } } : {})
    },
    orderBy: { id: "asc" },
    take: Math.max(1, Math.min(input.take, 500)),
    select: {
      id: true,
      qdrantPointId: true,
      inputFingerprint: true,
      syncStatus: true,
      documentChunkId: true,
      documentChunk: {
        select: {
          text: true,
          pageNumber: true,
          endPage: true,
          blockKind: true,
          chunkSet: {
            select: {
              chunkerVersion: true,
              documentVersion: { select: { paperId: true } }
            }
          }
        }
      }
    }
  });
}

/** Mark specific outbox rows for re-delivery after a reconciliation repair. */
export async function resetEmbeddingsForRedelivery(
  db: EmbeddingDatabase,
  input: { workspaceId: string; ids: readonly string[] }
): Promise<number> {
  if (input.ids.length === 0) return 0;
  const result = await db.embedding.updateMany({
    where: {
      workspaceId: input.workspaceId,
      id: { in: [...input.ids] },
      syncStatus: { in: ["UPSERTED", "FAILED"] }
    },
    data: { syncStatus: "PENDING", syncedAt: null }
  });
  return result.count;
}

export async function markEmbeddingsDeleted(
  db: EmbeddingDatabase,
  input: { workspaceId: string; ids: readonly string[] }
): Promise<number> {
  if (input.ids.length === 0) return 0;
  const result = await db.embedding.updateMany({
    where: {
      workspaceId: input.workspaceId,
      id: { in: [...input.ids] },
      syncStatus: { in: ["PENDING", "UPSERTED", "FAILED"] }
    },
    data: { syncStatus: "DELETED", syncedAt: null }
  });
  return result.count;
}

export async function setEmbeddingGenerationSyncPending(
  db: EmbeddingDatabase,
  input: { workspaceId: string; generationId: string }
): Promise<number> {
  const result = await db.embeddingGeneration.updateMany({
    where: {
      workspaceId: input.workspaceId,
      id: input.generationId,
      status: { in: ["READY", "FAILED", "SYNC_PENDING"] }
    },
    data: { status: "SYNC_PENDING", error: null }
  });
  return result.count;
}

export type { EmbeddingCompatibility, EmbeddingCompatibilityInput };
