import { randomUUID } from "node:crypto";
import type { BackgroundTask, PrismaClient } from "@prisma/client";
import { prisma } from "@paper-viewer/db";
import {
  createDocumentVersionForFile,
  ensureDocument,
  type ActivateDocumentVersionEligibleResult
} from "@paper-viewer/db/document-lifecycle";
import { createTask } from "@/lib/background/store";
import { getS3Config } from "@/lib/env";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { DOCUMENT_EXTRACT_TASK_TYPE } from "@/lib/documents/document-task-types";
import {
  resolveExtractionConfigIdentity,
  type ExtractionConfigIdentity
} from "@/lib/documents/extraction-config";
import { extractionRuntime } from "@/lib/documents/extraction-runtime";

/**
 * T3-6/D-T36-01/02/03 — canonical document processing orchestration.
 *
 * Every ingestion, reprocess and backfill path calls this module. It owns the
 * only production path that:
 *
 *   1. resolves the canonical Document identity;
 *   2. resolves/reuses the immutable source PaperFile;
 *   3. creates or reuses the immutable DocumentVersion;
 *   4. enqueues exactly one existing `BackgroundTask` for extraction;
 *   5. settles a READY generation into `Document.currentVersionId` through the
 *      monotonic, success-only activation primitive.
 *
 * It deliberately does not create a second queue, a second extraction engine or
 * a second status enum. `activateGeneration` remains the generation-pointer
 * operation; `activateDocumentVersionIfEligible` remains the current-pointer
 * operation.
 */

const log = createLogger({ category: "DOCUMENT_EXTRACTION", subsystem: "EXTRACTION" });

export type DocumentProcessingEnqueueState =
  | "QUEUED"
  | "EXISTING"
  | "STORAGE_UNSUPPORTED"
  | "NO_SOURCE";

export type DocumentProcessingResult = {
  state: DocumentProcessingEnqueueState;
  documentId: string | null;
  documentVersionId: string | null;
  paperFileId: string | null;
  sha256: string | null;
  taskId: string | null;
  taskStatus: string | null;
  versionCreated: boolean;
  deduplicated: boolean;
};

export type ReprocessState = "QUEUED" | "NOOP" | "IN_PROGRESS" | "STORAGE_UNSUPPORTED";

export type ReprocessResult = {
  state: ReprocessState;
  documentId: string | null;
  documentVersionId: string | null;
  paperFileId: string | null;
  sha256: string | null;
  taskId: string | null;
  taskStatus: string | null;
  extractionRunId: string | null;
  configHash: string | null;
  versionCreated: boolean;
};

function baseExtractionKey(input: {
  workspaceId: string;
  documentVersionId: string;
  sha256: string;
  configHash: string;
}): string {
  return `t3-6:extract:${input.workspaceId}:${input.documentVersionId}:${input.sha256}:${input.configHash}`;
}

/**
 * R-01 — logical uniqueness boundary for one extraction operation.
 *
 * The key is the Workspace + Document + DocumentVersion triple, so every
 * ingestion, backfill recovery and reprocess path for the same version contends
 * on the same transaction-scoped advisory lock. It is deliberately finer than
 * the Document lock used by version allocation: version allocation completes and
 * releases its lock before enqueue starts, so the two locks are never nested and
 * the acquisition order is always document-version allocation then extraction.
 */
function extractionLockKey(input: {
  workspaceId: string;
  documentId: string;
  documentVersionId: string;
}): string {
  return `t3-6:extract:${input.workspaceId}:${input.documentId}:${input.documentVersionId}`;
}

type ActiveTaskLookup = {
  workspaceId: string;
  documentVersionId: string;
};

type BackgroundTaskReader = Pick<PrismaClient, "backgroundTask">;

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002";
}

async function findActiveExtractionTask(
  db: BackgroundTaskReader,
  input: ActiveTaskLookup
): Promise<BackgroundTask | null> {
  return db.backgroundTask.findFirst({
    where: {
      workspaceId: input.workspaceId,
      type: DOCUMENT_EXTRACT_TASK_TYPE,
      status: { in: ["PENDING", "QUEUED", "RUNNING"] },
      payload: { path: ["documentVersionId"], equals: input.documentVersionId }
    },
    orderBy: [{ createdAt: "desc" }]
  });
}

export type EnqueueExtractionInput = {
  workspaceId: string;
  paperId: string;
  documentId: string;
  documentVersionId: string;
  sha256: string;
  createdById: string;
  /** Present only for an explicit forced reprocess. */
  forceNonce?: string;
  /** Deterministic retry token for a recovery reprocess. */
  retryToken?: string;
};

export type EnqueueExtractionResult = {
  task: BackgroundTask;
  idempotencyKey: string;
  deduplicated: boolean;
  /**
   * True only when the reused task carries the exact idempotency key this call
   * requested. A duplicate submission of the same request (same forced
   * `requestId`) therefore stays `QUEUED`, while a different active operation
   * for the same version is reported as `IN_PROGRESS`.
   */
  sameOperation: boolean;
  config: ExtractionConfigIdentity;
};

/**
 * Enqueue exactly one `document.extract` task for one DocumentVersion.
 *
 * R-01 — the active-task lookup and the insert are serialized by a transaction-
 * scoped advisory lock on `(workspaceId, documentId, documentVersionId)`. A
 * forced reprocess, a non-forced reprocess and a backfill orphan recovery that
 * target the same version therefore contend on one logical operation: the first
 * commits a task and every racing caller observes it as active and reuses it.
 * Matching idempotency keys alone are not the boundary because a forced request
 * intentionally carries a distinct `:force:<nonce>` key.
 *
 * The `(workspaceId, idempotencyKey)` unique index remains the durable
 * de-duplication boundary for a settled (completed, failed or cancelled)
 * attempt. The bounded retry handles a conflict raised by an external writer
 * that bypassed the advisory lock: the next pass observes the committed row.
 */
export async function enqueueExtractionTask(
  db: PrismaClient,
  input: EnqueueExtractionInput
): Promise<EnqueueExtractionResult> {
  const config = resolveExtractionConfigIdentity();
  const baseKey = baseExtractionKey({ ...input, configHash: config.configHash });
  const suffix = input.forceNonce
    ? `:force:${input.forceNonce}`
    : input.retryToken
      ? `:${input.retryToken}`
      : "";
  const idempotencyKey = `${baseKey}${suffix}`;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await db.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${extractionLockKey(input)}))`;

          const active = await findActiveExtractionTask(tx, input);
          if (active) {
            return {
              task: active,
              idempotencyKey: active.idempotencyKey ?? baseKey,
              deduplicated: true,
              sameOperation: active.idempotencyKey === idempotencyKey,
              config
            };
          }

          const existing = await tx.backgroundTask.findUnique({
            where: {
              workspaceId_idempotencyKey: {
                workspaceId: input.workspaceId,
                idempotencyKey
              }
            }
          });
          if (existing) {
            return {
              task: existing,
              idempotencyKey,
              deduplicated: true,
              sameOperation: true,
              config
            };
          }

          const task = await createTask(tx, {
            workspaceId: input.workspaceId,
            createdById: input.createdById,
            type: DOCUMENT_EXTRACT_TASK_TYPE,
            payload: {
              paperId: input.paperId,
              documentId: input.documentId,
              documentVersionId: input.documentVersionId
            },
            idempotencyKey,
            maxAttempts: 3,
            // The advisory lock makes a unique conflict unreachable for this
            // path. If an external writer still races us, rethrow so the whole
            // transaction retries and reads the committed row instead of
            // attempting a read-back inside an aborted transaction.
            throwOnConflict: true
          });

          log.info(LOG_EVENTS.DOCUMENT_PROCESSING_ENQUEUED, {
            workspaceId: input.workspaceId,
            resourceType: "BackgroundTask",
            resourceId: task.id,
            operation: "document.extract",
            metadata: {
              documentId: input.documentId,
              documentVersionId: input.documentVersionId,
              configHash: config.configHash,
              strategy: config.strategy,
              forced: Boolean(input.forceNonce),
              retry: Boolean(input.retryToken)
            }
          });

          return {
            task,
            idempotencyKey,
            deduplicated: false,
            sameOperation: false,
            config
          };
        },
        { maxWait: 10_000, timeout: 30_000 }
      );
    } catch (error) {
      if (isUniqueViolation(error) && attempt === 0) {
        continue;
      }
      throw error;
    }
  }

  throw new Error("Could not enqueue an extraction task after a unique conflict retry");
}

/**
 * Resolve one canonical PaperFile and idempotently create/reuse its version and
 * extraction task. Used by upload, replacement, first-download and snapshot
 * ingestion paths.
 */
export async function enqueuePaperFileProcessing(
  db: PrismaClient,
  input: {
    workspaceId: string;
    paperId: string;
    paperFileId: string;
    createdById: string;
  }
): Promise<DocumentProcessingResult> {
  if (!getS3Config()) {
    return {
      state: "STORAGE_UNSUPPORTED",
      documentId: null,
      documentVersionId: null,
      paperFileId: input.paperFileId,
      sha256: null,
      taskId: null,
      taskStatus: null,
      versionCreated: false,
      deduplicated: false
    };
  }

  const paperFile = await db.paperFile.findFirst({
    where: {
      id: input.paperFileId,
      ownerWorkspaceId: input.workspaceId,
      paperId: input.paperId
    },
    select: { id: true, sha256: true }
  });
  if (!paperFile) {
    return {
      state: "NO_SOURCE",
      documentId: null,
      documentVersionId: null,
      paperFileId: input.paperFileId,
      sha256: null,
      taskId: null,
      taskStatus: null,
      versionCreated: false,
      deduplicated: false
    };
  }

  const ensured = await ensureDocument(db, {
    workspaceId: input.workspaceId,
    paperId: input.paperId
  });
  if (ensured.created) {
    log.info(LOG_EVENTS.DOCUMENT_CREATED, {
      workspaceId: input.workspaceId,
      resourceType: "Document",
      resourceId: ensured.document.id,
      operation: "ensureDocument",
      metadata: { documentId: ensured.document.id, paperId: input.paperId }
    });
  }

  const version = await createDocumentVersionForFile(db, {
    workspaceId: input.workspaceId,
    documentId: ensured.document.id,
    paperId: input.paperId,
    paperFileId: paperFile.id,
    sha256: paperFile.sha256
  });
  if (version.created) {
    log.info(LOG_EVENTS.DOCUMENT_VERSION_CREATED, {
      workspaceId: input.workspaceId,
      resourceType: "DocumentVersion",
      resourceId: version.version.id,
      operation: "createDocumentVersion",
      metadata: {
        documentId: ensured.document.id,
        documentVersionId: version.version.id,
        paperFileId: paperFile.id,
        version: version.version.version
      }
    });
  }

  const enqueued = await enqueueExtractionTask(db, {
    workspaceId: input.workspaceId,
    paperId: input.paperId,
    documentId: ensured.document.id,
    documentVersionId: version.version.id,
    sha256: paperFile.sha256,
    createdById: input.createdById
  });

  return {
    state: enqueued.deduplicated ? "EXISTING" : "QUEUED",
    documentId: ensured.document.id,
    documentVersionId: version.version.id,
    paperFileId: paperFile.id,
    sha256: paperFile.sha256,
    taskId: enqueued.task.id,
    taskStatus: enqueued.task.status,
    versionCreated: version.created,
    deduplicated: enqueued.deduplicated
  };
}

/**
 * T3-6/D-T36-02 — explicit reprocessing.
 *
 * Same bytes stay on the same immutable DocumentVersion; a forced request or a
 * changed extraction configuration creates a new ExtractionRun/ChunkSet on
 * that version. New bytes (a newer PaperFile) create a new version. A READY
 * version with the same configuration and a successful prior run is an
 * idempotent no-op unless forced.
 */
export async function reprocessDocument(
  db: PrismaClient,
  input: {
    workspaceId: string;
    paperId: string;
    userId: string;
    force: boolean;
    requestId?: string;
  }
): Promise<ReprocessResult> {
  if (!getS3Config()) {
    return {
      state: "STORAGE_UNSUPPORTED",
      documentId: null,
      documentVersionId: null,
      paperFileId: null,
      sha256: null,
      taskId: null,
      taskStatus: null,
      extractionRunId: null,
      configHash: null,
      versionCreated: false
    };
  }

  const paperFile = await db.paperFile.findFirst({
    where: {
      ownerWorkspaceId: input.workspaceId,
      paperId: input.paperId
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, sha256: true }
  });
  if (!paperFile) {
    return {
      state: "STORAGE_UNSUPPORTED",
      documentId: null,
      documentVersionId: null,
      paperFileId: null,
      sha256: null,
      taskId: null,
      taskStatus: null,
      extractionRunId: null,
      configHash: null,
      versionCreated: false
    };
  }

  const ensured = await ensureDocument(db, {
    workspaceId: input.workspaceId,
    paperId: input.paperId
  });

  const existingVersion = await db.documentVersion.findFirst({
    where: {
      workspaceId: input.workspaceId,
      documentId: ensured.document.id,
      sha256: paperFile.sha256
    },
    orderBy: { version: "desc" }
  });

  const version = existingVersion
    ? { version: existingVersion, created: false }
    : await createDocumentVersionForFile(db, {
        workspaceId: input.workspaceId,
        documentId: ensured.document.id,
        paperId: input.paperId,
        paperFileId: paperFile.id,
        sha256: paperFile.sha256
      });

  if (version.created) {
    log.info(LOG_EVENTS.DOCUMENT_VERSION_CREATED, {
      workspaceId: input.workspaceId,
      resourceType: "DocumentVersion",
      resourceId: version.version.id,
      operation: "reprocessDocument",
      metadata: {
        documentId: ensured.document.id,
        documentVersionId: version.version.id,
        paperFileId: paperFile.id,
        version: version.version.version
      }
    });
  }

  const config = resolveExtractionConfigIdentity();
  log.info(LOG_EVENTS.DOCUMENT_REPROCESS_REQUESTED, {
    workspaceId: input.workspaceId,
    resourceType: "DocumentVersion",
    resourceId: version.version.id,
    operation: "reprocess",
    metadata: {
      documentId: ensured.document.id,
      documentVersionId: version.version.id,
      forced: input.force,
      configHash: config.configHash,
      strategy: config.strategy
    }
  });

  const active = await findActiveExtractionTask(db, {
    workspaceId: input.workspaceId,
    documentVersionId: version.version.id
  });
  if (active) {
    log.info(LOG_EVENTS.DOCUMENT_REPROCESS_DEDUPLICATED, {
      workspaceId: input.workspaceId,
      resourceType: "BackgroundTask",
      resourceId: active.id,
      operation: "reprocess",
      metadata: {
        documentId: ensured.document.id,
        documentVersionId: version.version.id,
        reason: "IN_PROGRESS"
      }
    });
    return {
      state: "IN_PROGRESS",
      documentId: ensured.document.id,
      documentVersionId: version.version.id,
      paperFileId: paperFile.id,
      sha256: paperFile.sha256,
      taskId: active.id,
      taskStatus: active.status,
      extractionRunId: null,
      configHash: config.configHash,
      versionCreated: version.created
    };
  }

  const successfulRun = await db.extractionRun.findFirst({
    where: {
      workspaceId: input.workspaceId,
      documentVersionId: version.version.id,
      status: "SUCCEEDED",
      configHash: config.configHash
    },
    orderBy: [{ createdAt: "desc" }]
  });

  if (!input.force && version.version.status === "READY" && successfulRun) {
    log.info(LOG_EVENTS.DOCUMENT_REPROCESS_DEDUPLICATED, {
      workspaceId: input.workspaceId,
      resourceType: "DocumentVersion",
      resourceId: version.version.id,
      operation: "reprocess",
      metadata: {
        documentId: ensured.document.id,
        documentVersionId: version.version.id,
        reason: "ALREADY_SUCCESSFUL",
        extractionRunId: successfulRun.id
      }
    });
    return {
      state: "NOOP",
      documentId: ensured.document.id,
      documentVersionId: version.version.id,
      paperFileId: paperFile.id,
      sha256: paperFile.sha256,
      taskId: null,
      taskStatus: null,
      extractionRunId: successfulRun.id,
      configHash: config.configHash,
      versionCreated: version.created
    };
  }

  // F-02 — the first non-forced enqueue for a version uses the same base
  // idempotency key as ingestion and backfill. A user reprocess racing with
  // orphan recovery therefore converges on one task through the unique
  // constraint instead of creating a second active task. A version that already
  // has a task keeps a distinct retry identity; an explicit force keeps its
  // nonce. An active task was already returned above, so this cannot create an
  // unbounded queue for one version.
  let reprocessToken: { forceNonce?: string; retryToken?: string } = {};
  if (input.force) {
    reprocessToken = { forceNonce: input.requestId ?? randomUUID() };
  } else {
    const taskCount = await db.backgroundTask.count({
      where: {
        workspaceId: input.workspaceId,
        type: DOCUMENT_EXTRACT_TASK_TYPE,
        payload: { path: ["documentVersionId"], equals: version.version.id }
      }
    });
    if (taskCount > 0) {
      reprocessToken = { retryToken: `retry:${taskCount + 1}` };
    }
  }

  const enqueued = await enqueueExtractionTask(db, {
    workspaceId: input.workspaceId,
    paperId: input.paperId,
    documentId: ensured.document.id,
    documentVersionId: version.version.id,
    sha256: paperFile.sha256,
    createdById: input.userId,
    ...reprocessToken
  });

  // R-01 — a duplicate submission of the same request (same forced requestId
  // or same base key) reuses its own active task and stays QUEUED. A different
  // operation already active for this version is reported as IN_PROGRESS.
  // A settled task reused through the exact idempotency key keeps the existing
  // IN_PROGRESS response and is never mistaken for new work.
  const reusedSameActiveOperation =
    enqueued.deduplicated &&
    enqueued.sameOperation &&
    (enqueued.task.status === "PENDING" ||
      enqueued.task.status === "QUEUED" ||
      enqueued.task.status === "RUNNING");

  return {
    state: enqueued.deduplicated && !reusedSameActiveOperation ? "IN_PROGRESS" : "QUEUED",
    documentId: ensured.document.id,
    documentVersionId: version.version.id,
    paperFileId: paperFile.id,
    sha256: paperFile.sha256,
    taskId: enqueued.task.id,
    taskStatus: enqueued.task.status,
    extractionRunId: null,
    configHash: config.configHash,
    versionCreated: version.created
  };
}

/**
 * Settle a successfully activated generation into the Document's current
 * version. This is intentionally called after `activateGeneration` commits, so
 * the current-pointer lock order cannot invert against generation activation.
 */
export async function settleDocumentVersion(
  db: PrismaClient,
  input: { workspaceId: string; documentId: string; documentVersionId: string }
): Promise<ActivateDocumentVersionEligibleResult> {
  const result = await extractionRuntime.activateDocumentVersionIfEligible(db, input);
  if (!result.activated) {
    log.info(LOG_EVENTS.DOCUMENT_VERSION_ACTIVATION_SKIPPED, {
      workspaceId: input.workspaceId,
      resourceType: "DocumentVersion",
      resourceId: input.documentVersionId,
      operation: "settleDocumentVersion",
      metadata: {
        documentId: input.documentId,
        documentVersionId: input.documentVersionId,
        reason: result.reason,
        previousCurrentVersionId: result.previousCurrentVersionId
      }
    });
  }
  return result;
}

export const documentLifecycle = {
  enqueuePaperFileProcessing,
  enqueueExtractionTask,
  reprocessDocument,
  settleDocumentVersion
};
