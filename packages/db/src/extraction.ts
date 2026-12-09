import { Prisma } from "@prisma/client";
import type {
  DocumentVersion,
  ExtractedPage,
  ExtractionBlock,
  ExtractionRun,
  PrismaClient
} from "@prisma/client";
import {
  assertExtractionRunActivatable,
  assertExtractionRunTransition,
  sanitizeExtractionError,
  type ExtractionRunStatus
} from "@paper-viewer/core/extraction-lifecycle";

/**
 * T3-2 — Workspace-scoped extraction persistence and lifecycle.
 *
 * Every mutation and read is scoped by `workspaceId`. The composite foreign
 * keys in the database are the primary tenant proof; these predicates add
 * defence in depth and turn a foreign id into the same not-found result as a
 * missing id (never a cross-tenant disclosure).
 *
 * The active extraction is ALWAYS resolved through an explicit pointer
 * (`DocumentVersion.activeExtractionRunId`, and optionally
 * `Document.currentVersionId`). This module never does MAX(createdAt), never
 * orders by "latest" to choose an active run, and never activates implicitly.
 */

type Database = PrismaClient | Prisma.TransactionClient;

export class ExtractionNotFoundError extends Error {
  readonly code = "EXTRACTION_NOT_FOUND";

  constructor(
    readonly entity: "Document" | "DocumentVersion" | "ExtractionRun" | "ExtractedPage" | "BackgroundTask",
    readonly entityId: string
  ) {
    super(`${entity} ${entityId} was not found in the requested Workspace`);
    this.name = "ExtractionNotFoundError";
  }
}

export class ExtractionStateError extends Error {
  readonly code = "EXTRACTION_INVALID_STATE";

  constructor(
    readonly current: string,
    readonly requested: string
  ) {
    super(`Cannot move extraction state from ${current} to ${requested}`);
    this.name = "ExtractionStateError";
  }
}

export class ExtractionVersionStateError extends Error {
  readonly code = "DOCUMENT_VERSION_NOT_READY";

  constructor(readonly status: string) {
    super(`Only a READY DocumentVersion can become current (current status: ${status})`);
    this.name = "ExtractionVersionStateError";
  }
}

export class ExtractionConflictError extends Error {
  readonly code = "EXTRACTION_CONFLICT";

  constructor(message: string) {
    super(message);
    this.name = "ExtractionConflictError";
  }
}

export class ExtractionSnapshotImmutableError extends Error {
  readonly code = "EXTRACTION_SNAPSHOT_IMMUTABLE";

  constructor(readonly currentStatus: string) {
    super(
      `Extraction pages and blocks may only be mutated while the run is RUNNING (current status: ${currentStatus})`
    );
    this.name = "ExtractionSnapshotImmutableError";
  }
}

export class ExtractionIncompleteError extends Error {
  readonly code = "EXTRACTION_INCOMPLETE";

  constructor(readonly extractionRunId: string) {
    super(`ExtractionRun ${extractionRunId} has no persisted ExtractedPage and cannot be completed`);
    this.name = "ExtractionIncompleteError";
  }
}

export type ExtractionLifecycleAction =
  | "CREATED"
  | "STARTED"
  | "SUCCEEDED"
  | "FAILED"
  | "ACTIVATED"
  | "VERSION_ACTIVATED";

/**
 * Structured lifecycle event handed to the caller. It deliberately contains
 * identifiers, states and outcome only: never extracted text, page contents,
 * credentials or raw provider payloads.
 */
export type ExtractionLifecycleEvent = {
  action: ExtractionLifecycleAction;
  workspaceId: string;
  documentId: string;
  documentVersionId: string;
  extractionRunId?: string;
  previousStatus?: ExtractionRunStatus;
  status?: ExtractionRunStatus;
  previousActiveExtractionRunId?: string | null;
  activeExtractionRunId?: string | null;
  outcome: "SUCCESS" | "FAILURE";
  errorCode?: string;
};

export type ExtractionLifecycleObserver = (event: ExtractionLifecycleEvent) => void;

function emit(observer: ExtractionLifecycleObserver | undefined, event: ExtractionLifecycleEvent): void {
  if (!observer) return;
  try {
    observer(event);
  } catch {
    // Observability must never change the outcome of a committed transaction.
  }
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002";
}

function statusOf(run: ExtractionRun): ExtractionRunStatus {
  return run.status as ExtractionRunStatus;
}

async function requireVersionContext(
  db: Database,
  workspaceId: string,
  documentVersionId: string
): Promise<{ id: string; documentId: string; activeExtractionRunId: string | null }> {
  const version = await db.documentVersion.findFirst({
    where: { id: documentVersionId, workspaceId },
    select: { id: true, documentId: true, activeExtractionRunId: true }
  });
  if (!version) {
    throw new ExtractionNotFoundError("DocumentVersion", documentVersionId);
  }
  return version;
}

async function requireRunContext(
  db: Database,
  workspaceId: string,
  extractionRunId: string
): Promise<ExtractionRun & { documentVersion: { documentId: string } }> {
  const run = await db.extractionRun.findFirst({
    where: { id: extractionRunId, workspaceId },
    include: { documentVersion: { select: { documentId: true } } }
  });
  if (!run) {
    throw new ExtractionNotFoundError("ExtractionRun", extractionRunId);
  }
  return run;
}

export type CreateExtractionRunInput = {
  workspaceId: string;
  documentVersionId: string;
  kind?: string;
  backgroundTaskId?: string;
  idempotencyKey?: string;
  engine?: string;
  engineVersion?: string;
  configHash?: string;
};

/**
 * Create a QUEUED domain run. Creation never activates it: the DocumentVersion
 * pointer is not touched here, even if this is the first run.
 *
 * When `idempotencyKey` is supplied, a racing duplicate returns the existing
 * row (only if it targets the same version). The queue row remains the existing
 * BackgroundTask; this is domain idempotency, not a second scheduler.
 */
export async function createExtractionRun(
  db: Database,
  input: CreateExtractionRunInput,
  observer?: ExtractionLifecycleObserver
): Promise<ExtractionRun> {
  const version = await requireVersionContext(db, input.workspaceId, input.documentVersionId);

  if (input.backgroundTaskId) {
    const task = await db.backgroundTask.findFirst({
      where: { id: input.backgroundTaskId, workspaceId: input.workspaceId },
      select: { id: true }
    });
    if (!task) {
      throw new ExtractionNotFoundError("BackgroundTask", input.backgroundTaskId);
    }
  }

  try {
    const run = await db.extractionRun.create({
      data: {
        workspaceId: input.workspaceId,
        documentVersionId: input.documentVersionId,
        status: "QUEUED",
        ...(input.kind !== undefined ? { kind: input.kind } : {}),
        ...(input.backgroundTaskId !== undefined ? { backgroundTaskId: input.backgroundTaskId } : {}),
        ...(input.idempotencyKey !== undefined ? { idempotencyKey: input.idempotencyKey } : {}),
        ...(input.engine !== undefined ? { engine: input.engine } : {}),
        ...(input.engineVersion !== undefined ? { engineVersion: input.engineVersion } : {}),
        ...(input.configHash !== undefined ? { configHash: input.configHash } : {})
      }
    });

    emit(observer, {
      action: "CREATED",
      workspaceId: run.workspaceId,
      documentId: version.documentId,
      documentVersionId: run.documentVersionId,
      extractionRunId: run.id,
      status: statusOf(run),
      outcome: "SUCCESS"
    });
    return run;
  } catch (error) {
    if (isUniqueViolation(error) && input.idempotencyKey) {
      const existing = await db.extractionRun.findUnique({
        where: {
          workspaceId_idempotencyKey: {
            workspaceId: input.workspaceId,
            idempotencyKey: input.idempotencyKey
          }
        }
      });
      if (existing) {
        if (existing.documentVersionId !== input.documentVersionId) {
          throw new ExtractionConflictError(
            "The idempotency key is already used by a run for a different DocumentVersion"
          );
        }
        return existing;
      }
    }
    throw error;
  }
}

export type RetryExtractionRunInput = {
  workspaceId: string;
  failedRunId: string;
  kind?: string;
  backgroundTaskId?: string;
  idempotencyKey?: string;
  engine?: string;
  engineVersion?: string;
  configHash?: string;
};

/**
 * T3-2 remediation — a retry is a NEW `ExtractionRun`.
 *
 * The failed source run is never mutated: its status, error, timestamps,
 * pages and blocks remain historical evidence. The new attempt starts QUEUED
 * and may inherit engine/config provenance from the failed attempt unless the
 * caller supplies new values. A caller should supply a new idempotency key;
 * reusing the failed run's key is rejected because it would resolve to the
 * old run rather than create a new attempt.
 */
export async function createRetryExtractionRun(
  db: Database,
  input: RetryExtractionRunInput,
  observer?: ExtractionLifecycleObserver
): Promise<ExtractionRun> {
  const source = await requireRunContext(db, input.workspaceId, input.failedRunId);
  const sourceStatus = statusOf(source);
  if (sourceStatus !== "FAILED") {
    throw new ExtractionStateError(sourceStatus, "FAILED");
  }
  if (input.idempotencyKey && source.idempotencyKey && input.idempotencyKey === source.idempotencyKey) {
    throw new ExtractionConflictError(
      "A retry must use a different idempotency key from the failed run"
    );
  }

  return createExtractionRun(
    db,
    {
      workspaceId: input.workspaceId,
      documentVersionId: source.documentVersionId,
      kind: input.kind ?? source.kind,
      ...(input.backgroundTaskId !== undefined ? { backgroundTaskId: input.backgroundTaskId } : {}),
      ...(input.idempotencyKey !== undefined ? { idempotencyKey: input.idempotencyKey } : {}),
      ...(input.engine !== undefined
        ? { engine: input.engine }
        : source.engine
          ? { engine: source.engine }
          : {}),
      ...(input.engineVersion !== undefined
        ? { engineVersion: input.engineVersion }
        : source.engineVersion
          ? { engineVersion: source.engineVersion }
          : {}),
      ...(input.configHash !== undefined
        ? { configHash: input.configHash }
        : source.configHash
          ? { configHash: source.configHash }
          : {})
    },
    observer
  );
}

async function updateRunStatus(
  db: Database,
  params: {
    workspaceId: string;
    extractionRunId: string;
    to: ExtractionRunStatus;
    data: Prisma.ExtractionRunUncheckedUpdateManyInput;
  }
): Promise<{ run: ExtractionRun; previousStatus: ExtractionRunStatus; documentId: string }> {
  const current = await requireRunContext(db, params.workspaceId, params.extractionRunId);
  const previousStatus = statusOf(current);
  assertExtractionRunTransition(previousStatus, params.to);

  const updated = await db.extractionRun.updateMany({
    where: {
      id: params.extractionRunId,
      workspaceId: params.workspaceId,
      status: previousStatus
    },
    data: { status: params.to, ...params.data }
  });
  if (updated.count !== 1) {
    throw new ExtractionConflictError(
      `ExtractionRun ${params.extractionRunId} changed state concurrently`
    );
  }

  const run = await db.extractionRun.findFirst({
    where: { id: params.extractionRunId, workspaceId: params.workspaceId }
  });
  if (!run) {
    throw new ExtractionNotFoundError("ExtractionRun", params.extractionRunId);
  }
  return { run, previousStatus, documentId: current.documentVersion.documentId };
}

/** QUEUED -> RUNNING. FAILED runs are terminal; retry creates a new run. */
export async function startExtractionRun(
  db: Database,
  params: { workspaceId: string; extractionRunId: string; now?: Date },
  observer?: ExtractionLifecycleObserver
): Promise<ExtractionRun> {
  const current = await requireRunContext(db, params.workspaceId, params.extractionRunId);
  if (statusOf(current) === "RUNNING") {
    return current;
  }

  const now = params.now ?? new Date();
  const { run, previousStatus, documentId } = await updateRunStatus(db, {
    workspaceId: params.workspaceId,
    extractionRunId: params.extractionRunId,
    to: "RUNNING",
    data: { startedAt: now, finishedAt: null, error: null }
  });

  emit(observer, {
    action: "STARTED",
    workspaceId: run.workspaceId,
    documentId,
    documentVersionId: run.documentVersionId,
    extractionRunId: run.id,
    previousStatus,
    status: statusOf(run),
    outcome: "SUCCESS"
  });
  return run;
}

/**
 * T3-4a — record the parser identity discovered from a structured adapter.
 *
 * The sidecar reports the exact Docling version only after conversion, so the
 * run is created with the engine label and this narrow mutation fills the
 * version while the run is RUNNING. It cannot touch a terminal run.
 */
export async function setExtractionRunEngine(
  db: Database,
  params: {
    workspaceId: string;
    extractionRunId: string;
    engine: string;
    engineVersion: string;
  }
): Promise<void> {
  const updated = await db.extractionRun.updateMany({
    where: {
      id: params.extractionRunId,
      workspaceId: params.workspaceId,
      status: "RUNNING"
    },
    data: { engine: params.engine, engineVersion: params.engineVersion }
  });
  if (updated.count !== 1) {
    throw new ExtractionNotFoundError("ExtractionRun", params.extractionRunId);
  }
}

/**
 * RUNNING -> SUCCEEDED. Success makes the run eligible for explicit activation;
 * it does NOT change the active pointer.
 */
export async function succeedExtractionRun(
  db: Database,
  params: { workspaceId: string; extractionRunId: string; now?: Date },
  observer?: ExtractionLifecycleObserver
): Promise<ExtractionRun> {
  const current = await requireRunContext(db, params.workspaceId, params.extractionRunId);
  if (statusOf(current) === "SUCCEEDED") {
    return current;
  }

  const page = await db.extractedPage.findFirst({
    where: {
      workspaceId: params.workspaceId,
      extractionRunId: params.extractionRunId
    },
    select: { id: true }
  });
  if (!page) {
    throw new ExtractionIncompleteError(params.extractionRunId);
  }

  const now = params.now ?? new Date();
  const { run, previousStatus, documentId } = await updateRunStatus(db, {
    workspaceId: params.workspaceId,
    extractionRunId: params.extractionRunId,
    to: "SUCCEEDED",
    data: { finishedAt: now, error: null }
  });

  emit(observer, {
    action: "SUCCEEDED",
    workspaceId: run.workspaceId,
    documentId,
    documentVersionId: run.documentVersionId,
    extractionRunId: run.id,
    previousStatus,
    status: statusOf(run),
    outcome: "SUCCESS"
  });
  return run;
}

/**
 * QUEUED/RUNNING -> FAILED. The sanitized diagnostic is bounded and free of
 * credentials. Failure never changes the active pointer, so a previously active
 * successful extraction remains usable.
 */
export async function failExtractionRun(
  db: Database,
  params: { workspaceId: string; extractionRunId: string; error?: unknown; now?: Date },
  observer?: ExtractionLifecycleObserver
): Promise<ExtractionRun> {
  const current = await requireRunContext(db, params.workspaceId, params.extractionRunId);
  if (statusOf(current) === "FAILED") {
    return current;
  }

  const now = params.now ?? new Date();
  const { run, previousStatus, documentId } = await updateRunStatus(db, {
    workspaceId: params.workspaceId,
    extractionRunId: params.extractionRunId,
    to: "FAILED",
    data: { finishedAt: now, error: sanitizeExtractionError(params.error) }
  });

  emit(observer, {
    action: "FAILED",
    workspaceId: run.workspaceId,
    documentId,
    documentVersionId: run.documentVersionId,
    extractionRunId: run.id,
    previousStatus,
    status: statusOf(run),
    outcome: "FAILURE",
    errorCode: run.error ? "EXTRACTION_RUN_FAILED" : "EXTRACTION_RUN_FAILED_WITHOUT_DETAIL"
  });
  return run;
}

export type ActivateExtractionRunResult = {
  run: ExtractionRun;
  version: DocumentVersion;
  previousActiveExtractionRunId: string | null;
  activeExtractionRunId: string;
  documentId: string;
};

/**
 * Explicitly activate one SUCCEEDED run.
 *
 * Runs in a transaction that locks the DocumentVersion and run rows. The
 * pointer update is atomic; concurrent activations serialize and leave a single
 * consistent pointer (last committed activation wins). A RUNNING, QUEUED or
 * FAILED run is rejected. The database trigger enforces the same condition for
 * any caller that bypasses this module.
 */
export async function activateExtractionRun(
  db: PrismaClient,
  params: { workspaceId: string; documentVersionId: string; extractionRunId: string },
  observer?: ExtractionLifecycleObserver
): Promise<ActivateExtractionRunResult> {
  const result = await db.$transaction(async (tx) => {
    const versionRows = await tx.$queryRaw<
      Array<{ id: string; documentId: string; activeExtractionRunId: string | null }>
    >`
      SELECT "id", "documentId", "activeExtractionRunId"
      FROM "DocumentVersion"
      WHERE "workspaceId" = ${params.workspaceId}
        AND "id" = ${params.documentVersionId}
      FOR UPDATE
    `;
    const lockedVersion = versionRows[0];
    if (!lockedVersion) {
      throw new ExtractionNotFoundError("DocumentVersion", params.documentVersionId);
    }

    const runRows = await tx.$queryRaw<
      Array<{ id: string; documentVersionId: string; status: ExtractionRunStatus }>
    >`
      SELECT "id", "documentVersionId", "status"
      FROM "ExtractionRun"
      WHERE "workspaceId" = ${params.workspaceId}
        AND "id" = ${params.extractionRunId}
        AND "documentVersionId" = ${params.documentVersionId}
      FOR UPDATE
    `;
    const lockedRun = runRows[0];
    if (!lockedRun) {
      throw new ExtractionNotFoundError("ExtractionRun", params.extractionRunId);
    }

    try {
      assertExtractionRunActivatable(lockedRun.status);
    } catch {
      throw new ExtractionStateError(lockedRun.status, "SUCCEEDED");
    }

    const page = await tx.extractedPage.findFirst({
      where: {
        workspaceId: params.workspaceId,
        extractionRunId: params.extractionRunId
      },
      select: { id: true }
    });
    if (!page) {
      throw new ExtractionIncompleteError(params.extractionRunId);
    }

    const version = await tx.documentVersion.update({
      where: {
        workspaceId_id: {
          workspaceId: params.workspaceId,
          id: params.documentVersionId
        }
      },
      data: {
        activeExtractionRunId: params.extractionRunId,
        extractor: await resolveExtractorLabel(tx, params.workspaceId, params.extractionRunId)
      }
    });

    const run = await tx.extractionRun.findFirst({
      where: {
        id: params.extractionRunId,
        workspaceId: params.workspaceId,
        documentVersionId: params.documentVersionId
      }
    });
    if (!run) {
      throw new ExtractionNotFoundError("ExtractionRun", params.extractionRunId);
    }

    return {
      run,
      version,
      previousActiveExtractionRunId: lockedVersion.activeExtractionRunId,
      activeExtractionRunId: params.extractionRunId,
      documentId: lockedVersion.documentId
    };
  });

  emit(observer, {
    action: "ACTIVATED",
    workspaceId: result.version.workspaceId,
    documentId: result.documentId,
    documentVersionId: result.version.id,
    extractionRunId: result.run.id,
    status: statusOf(result.run),
    previousActiveExtractionRunId: result.previousActiveExtractionRunId,
    activeExtractionRunId: result.activeExtractionRunId,
    outcome: "SUCCESS"
  });

  return result;
}

async function resolveExtractorLabel(
  db: Database,
  workspaceId: string,
  extractionRunId: string
): Promise<string | null> {
  const run = await db.extractionRun.findFirst({
    where: { id: extractionRunId, workspaceId },
    select: { engine: true, engineVersion: true }
  });
  if (!run) return null;
  if (run.engine && run.engineVersion) return `${run.engine}@${run.engineVersion}`;
  return run.engine ?? null;
}

export type ActivateDocumentVersionResult = {
  documentId: string;
  previousCurrentVersionId: string | null;
  currentVersionId: string;
  documentVersionId: string;
};

/**
 * T3-4a — move a non-ready version into PROCESSING.
 *
 * A READY version is never downgraded by the worker; reprocessing an existing
 * generation must not disturb the currently usable result. FAILED is
 * retryable through a new run, so it may re-enter PROCESSING.
 */
export async function markDocumentVersionProcessing(
  db: Database,
  params: { workspaceId: string; documentVersionId: string }
): Promise<DocumentVersion> {
  const version = await db.documentVersion.findFirst({
    where: { id: params.documentVersionId, workspaceId: params.workspaceId }
  });
  if (!version) {
    throw new ExtractionNotFoundError("DocumentVersion", params.documentVersionId);
  }
  if (version.status === "READY" || version.status === "PROCESSING") {
    return version;
  }

  await db.documentVersion.updateMany({
    where: {
      id: params.documentVersionId,
      workspaceId: params.workspaceId,
      status: { in: ["PENDING", "FAILED", "NO_EXTRACTABLE_TEXT"] }
    },
    data: { status: "PROCESSING" }
  });

  const updated = await db.documentVersion.findFirst({
    where: { id: params.documentVersionId, workspaceId: params.workspaceId }
  });
  if (!updated) {
    throw new ExtractionNotFoundError("DocumentVersion", params.documentVersionId);
  }
  return updated;
}

/**
 * T3-4a — mark a non-ready version FAILED after an unrecoverable attempt.
 *
 * A READY version is never downgraded (the database enforces this for the
 * current version too). A previous active generation therefore remains usable
 * when a reprocessing attempt fails.
 */
export async function markDocumentVersionFailed(
  db: Database,
  params: { workspaceId: string; documentVersionId: string }
): Promise<DocumentVersion> {
  const version = await db.documentVersion.findFirst({
    where: { id: params.documentVersionId, workspaceId: params.workspaceId }
  });
  if (!version) {
    throw new ExtractionNotFoundError("DocumentVersion", params.documentVersionId);
  }
  if (version.status === "READY" || version.status === "FAILED") {
    return version;
  }

  await db.documentVersion.updateMany({
    where: {
      id: params.documentVersionId,
      workspaceId: params.workspaceId,
      status: { in: ["PENDING", "PROCESSING"] }
    },
    data: { status: "FAILED" }
  });

  const updated = await db.documentVersion.findFirst({
    where: { id: params.documentVersionId, workspaceId: params.workspaceId }
  });
  if (!updated) {
    throw new ExtractionNotFoundError("DocumentVersion", params.documentVersionId);
  }
  return updated;
}

/** T3-4a — record the physical page count without changing version status. */
export async function setDocumentVersionPageCount(
  db: Database,
  params: { workspaceId: string; documentVersionId: string; pageCount: number }
): Promise<void> {
  const updated = await db.documentVersion.updateMany({
    where: { id: params.documentVersionId, workspaceId: params.workspaceId },
    data: { pageCount: params.pageCount }
  });
  if (updated.count !== 1) {
    throw new ExtractionNotFoundError("DocumentVersion", params.documentVersionId);
  }
}

/**
 * T3-4a OCR extension — record the deterministic terminal outcome when no
 * usable text exists after direct extraction and the optional OCR stage.
 *
 * A previous READY generation is never downgraded. A version that already has
 * an active chunk set keeps its usable generation; the caller must not activate
 * an empty chunk set. `NO_EXTRACTABLE_TEXT` is idempotent and is replaced by a
 * later retry through `markDocumentVersionProcessing`.
 */
export async function markDocumentVersionNoExtractableText(
  db: Database,
  params: { workspaceId: string; documentVersionId: string }
): Promise<DocumentVersion> {
  const version = await db.documentVersion.findFirst({
    where: { id: params.documentVersionId, workspaceId: params.workspaceId }
  });
  if (!version) {
    throw new ExtractionNotFoundError("DocumentVersion", params.documentVersionId);
  }
  if (version.status === "READY" || version.status === "NO_EXTRACTABLE_TEXT") {
    return version;
  }

  await db.documentVersion.updateMany({
    where: {
      id: params.documentVersionId,
      workspaceId: params.workspaceId,
      status: { in: ["PENDING", "PROCESSING", "FAILED"] }
    },
    data: { status: "NO_EXTRACTABLE_TEXT" }
  });

  const updated = await db.documentVersion.findFirst({
    where: { id: params.documentVersionId, workspaceId: params.workspaceId }
  });
  if (!updated) {
    throw new ExtractionNotFoundError("DocumentVersion", params.documentVersionId);
  }
  return updated;
}

/** Active run by explicit pointer. Never uses MAX(createdAt)/latest insert. */

/**
 * Explicitly activate a READY DocumentVersion as the Document's current
 * version. This is a separate pointer from the active extraction run and is
 * never inferred from version number or creation time.
 */
export async function activateDocumentVersion(
  db: PrismaClient,
  params: { workspaceId: string; documentId: string; documentVersionId: string },
  observer?: ExtractionLifecycleObserver
): Promise<ActivateDocumentVersionResult> {
  const result = await db.$transaction(async (tx) => {
    const documentRows = await tx.$queryRaw<Array<{ id: string; currentVersionId: string | null }>>`
      SELECT "id", "currentVersionId"
      FROM "Document"
      WHERE "workspaceId" = ${params.workspaceId}
        AND "id" = ${params.documentId}
      FOR UPDATE
    `;
    const lockedDocument = documentRows[0];
    if (!lockedDocument) {
      throw new ExtractionNotFoundError("Document", params.documentId);
    }

    const versionRows = await tx.$queryRaw<Array<{ id: string; status: string; documentId: string }>>`
      SELECT "id", "status", "documentId"
      FROM "DocumentVersion"
      WHERE "workspaceId" = ${params.workspaceId}
        AND "documentId" = ${params.documentId}
        AND "id" = ${params.documentVersionId}
      FOR UPDATE
    `;
    const lockedVersion = versionRows[0];
    if (!lockedVersion) {
      throw new ExtractionNotFoundError("DocumentVersion", params.documentVersionId);
    }
    if (lockedVersion.status !== "READY") {
      throw new ExtractionVersionStateError(lockedVersion.status);
    }

    const document = await tx.document.update({
      where: {
        workspaceId_id: {
          workspaceId: params.workspaceId,
          id: params.documentId
        }
      },
      data: { currentVersionId: params.documentVersionId }
    });

    return {
      documentId: document.id,
      previousCurrentVersionId: lockedDocument.currentVersionId,
      currentVersionId: params.documentVersionId,
      documentVersionId: params.documentVersionId
    };
  });

  emit(observer, {
    action: "VERSION_ACTIVATED",
    workspaceId: params.workspaceId,
    documentId: result.documentId,
    documentVersionId: result.documentVersionId,
    outcome: "SUCCESS"
  });

  return result;
}

/** Active run by explicit pointer. Never uses MAX(createdAt)/latest insert. */
export async function getActiveExtractionRun(
  db: Database,
  params: { workspaceId: string; documentVersionId: string }
): Promise<ExtractionRun | null> {
  const version = await db.documentVersion.findFirst({
    where: { id: params.documentVersionId, workspaceId: params.workspaceId },
    select: { activeExtractionRunId: true }
  });
  if (!version?.activeExtractionRunId) return null;

  return db.extractionRun.findFirst({
    where: {
      id: version.activeExtractionRunId,
      workspaceId: params.workspaceId,
      documentVersionId: params.documentVersionId
    }
  });
}

/**
 * Resolve a Document's active extraction through both explicit pointers:
 * Document.currentVersionId -> DocumentVersion.activeExtractionRunId.
 */
export async function getActiveExtractionForDocument(
  db: Database,
  params: { workspaceId: string; documentId: string }
): Promise<{ documentVersionId: string; extractionRun: ExtractionRun } | null> {
  const document = await db.document.findFirst({
    where: { id: params.documentId, workspaceId: params.workspaceId },
    select: { currentVersionId: true }
  });
  if (!document?.currentVersionId) return null;

  const run = await getActiveExtractionRun(db, {
    workspaceId: params.workspaceId,
    documentVersionId: document.currentVersionId
  });
  if (!run) return null;
  return { documentVersionId: document.currentVersionId, extractionRun: run };
}

/**
 * Historical run list. The descending createdAt order is a history display
 * convenience only; it is never used to choose the active run.
 */
export async function listExtractionRuns(
  db: Database,
  params: {
    workspaceId: string;
    documentVersionId: string;
    status?: ExtractionRunStatus;
    limit?: number;
  }
): Promise<ExtractionRun[]> {
  const version = await db.documentVersion.findFirst({
    where: { id: params.documentVersionId, workspaceId: params.workspaceId },
    select: { id: true }
  });
  if (!version) return [];

  return db.extractionRun.findMany({
    where: {
      workspaceId: params.workspaceId,
      documentVersionId: params.documentVersionId,
      ...(params.status ? { status: params.status } : {})
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(params.limit ?? 50, 1), 200)
  });
}

export type ExtractionRunWithContents = ExtractionRun & {
  pages: Array<ExtractedPage & { blocks: ExtractionBlock[] }>;
};

/** Tenant-scoped read of one run with pages and blocks in deterministic order. */
export async function getExtractionRunWithContents(
  db: Database,
  params: { workspaceId: string; extractionRunId: string }
): Promise<ExtractionRunWithContents | null> {
  return db.extractionRun.findFirst({
    where: { id: params.extractionRunId, workspaceId: params.workspaceId },
    include: {
      pages: {
        where: { workspaceId: params.workspaceId },
        orderBy: { pageNumber: "asc" },
        include: {
          blocks: {
            where: { workspaceId: params.workspaceId },
            orderBy: { ord: "asc" }
          }
        }
      }
    }
  }) as Promise<ExtractionRunWithContents | null>;
}

export async function listExtractedPages(
  db: Database,
  params: { workspaceId: string; extractionRunId: string }
): Promise<ExtractedPage[]> {
  return db.extractedPage.findMany({
    where: {
      workspaceId: params.workspaceId,
      extractionRunId: params.extractionRunId
    },
    orderBy: { pageNumber: "asc" }
  });
}

export async function listExtractionBlocks(
  db: Database,
  params: { workspaceId: string; extractionRunId: string; pageId?: string }
): Promise<ExtractionBlock[]> {
  return db.extractionBlock.findMany({
    where: {
      workspaceId: params.workspaceId,
      extractionRunId: params.extractionRunId,
      ...(params.pageId ? { pageId: params.pageId } : {})
    },
    orderBy: { ord: "asc" }
  });
}

export type CreateExtractedPageInput = {
  workspaceId: string;
  extractionRunId: string;
  pageNumber: number;
  widthPt: number;
  heightPt: number;
  rotation?: number;
  text: string;
  textSha256: string;
  textSource?: "DIRECT_TEXT" | "OCR" | "NO_TEXT" | "OCR_FAILED";
  ocrConfidence?: number | null;
  ocrProvider?: string | null;
  ocrProviderVersion?: string | null;
  ocrError?: string | null;
  ocrModel?: string | null;
  ocrModelVersion?: string | null;
  pageLabel?: string | null;
};

/** Persist one immutable page snapshot. The run must be RUNNING and owned by the Workspace. */
export async function createExtractedPage(
  db: Database,
  input: CreateExtractedPageInput
): Promise<ExtractedPage> {
  const run = await db.extractionRun.findFirst({
    where: { id: input.extractionRunId, workspaceId: input.workspaceId },
    select: { id: true, status: true }
  });
  if (!run) {
    throw new ExtractionNotFoundError("ExtractionRun", input.extractionRunId);
  }
  if (run.status !== "RUNNING") {
    throw new ExtractionSnapshotImmutableError(run.status);
  }

  return db.extractedPage.create({
    data: {
      workspaceId: input.workspaceId,
      extractionRunId: input.extractionRunId,
      pageNumber: input.pageNumber,
      widthPt: input.widthPt,
      heightPt: input.heightPt,
      rotation: input.rotation ?? 0,
      text: input.text,
      textSha256: input.textSha256,
      textSource: input.textSource ?? "DIRECT_TEXT",
      ...(input.ocrConfidence !== undefined ? { ocrConfidence: input.ocrConfidence } : {}),
      ...(input.ocrProvider !== undefined ? { ocrProvider: input.ocrProvider } : {}),
      ...(input.ocrProviderVersion !== undefined
        ? { ocrProviderVersion: input.ocrProviderVersion }
        : {}),
      ...(input.ocrError !== undefined ? { ocrError: input.ocrError } : {}),
      ...(input.ocrModel !== undefined ? { ocrModel: input.ocrModel } : {}),
      ...(input.ocrModelVersion !== undefined
        ? { ocrModelVersion: input.ocrModelVersion }
        : {}),
      ...(input.pageLabel !== undefined ? { pageLabel: input.pageLabel } : {})
    }
  });
}

export type CreateExtractionBlockInput = {
  workspaceId: string;
  extractionRunId: string;
  pageId: string;
  ord: number;
  kind: ExtractionBlock["kind"];
  text: string;
  bbox?: Prisma.InputJsonValue | null;
  sectionPath?: string | null;
  headingLevel?: number | null;
  charStart?: number | null;
  charEnd?: number | null;
  tableMeta?: Prisma.InputJsonValue | null;
};

/**
 * Persist one immutable block. The page and its run must belong to the same
 * Workspace and run, and the run must be RUNNING.
 */
export async function createExtractionBlock(
  db: Database,
  input: CreateExtractionBlockInput
): Promise<ExtractionBlock> {
  const page = await db.extractedPage.findFirst({
    where: {
      id: input.pageId,
      workspaceId: input.workspaceId,
      extractionRunId: input.extractionRunId
    },
    select: {
      id: true,
      extractionRun: { select: { status: true } }
    }
  });
  if (!page) {
    throw new ExtractionNotFoundError("ExtractedPage", input.pageId);
  }
  if (page.extractionRun.status !== "RUNNING") {
    throw new ExtractionSnapshotImmutableError(page.extractionRun.status);
  }

  return db.extractionBlock.create({
    data: {
      workspaceId: input.workspaceId,
      extractionRunId: input.extractionRunId,
      pageId: input.pageId,
      ord: input.ord,
      kind: input.kind,
      text: input.text,
      ...(input.bbox !== undefined
        ? { bbox: input.bbox === null ? Prisma.DbNull : input.bbox }
        : {}),
      ...(input.sectionPath !== undefined ? { sectionPath: input.sectionPath } : {}),
      ...(input.headingLevel !== undefined ? { headingLevel: input.headingLevel } : {}),
      ...(input.charStart !== undefined ? { charStart: input.charStart } : {}),
      ...(input.charEnd !== undefined ? { charEnd: input.charEnd } : {}),
      ...(input.tableMeta !== undefined
        ? { tableMeta: input.tableMeta === null ? Prisma.DbNull : input.tableMeta }
        : {})
    }
  });
}
