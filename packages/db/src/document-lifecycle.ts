import { Prisma } from "@prisma/client";
import type { Document, DocumentVersion, PrismaClient } from "@prisma/client";
import type { ExtractionLifecycleObserver } from "./extraction";

/**
 * T3-6/D-T36-01 — canonical Document and DocumentVersion allocation.
 *
 * This module owns the two database invariants the upload/reprocess/backfill
 * orchestration service must not reimplement:
 *
 * 1. `ensureDocument` is an idempotent upsert by `(workspaceId, paperId)`.
 * 2. `createDocumentVersionForFile` allocates the next immutable version under
 *    a transaction-scoped advisory lock keyed on the Document. The
 *    `@@unique([documentId, version])` constraint remains the hard backstop.
 *
 * It never activates a version. `activateDocumentVersionIfEligible` is the
 * separate, monotonic current-pointer operation: it runs only after a version
 * is READY with an active SUCCEEDED run and an active READY chunk set, and it
 * never moves the pointer backwards. It never depends on embeddings.
 */

type Database = PrismaClient | Prisma.TransactionClient;

export class DocumentLifecycleNotFoundError extends Error {
  readonly code = "DOCUMENT_LIFECYCLE_NOT_FOUND";

  constructor(
    readonly entity: "Document" | "DocumentVersion" | "PaperFile",
    readonly entityId: string
  ) {
    super(`${entity} ${entityId} was not found in the requested Workspace`);
    this.name = "DocumentLifecycleNotFoundError";
  }
}

export class DocumentLifecycleSourceMismatchError extends Error {
  readonly code = "DOCUMENT_LIFECYCLE_SOURCE_MISMATCH";

  constructor(message = "The PaperFile digest does not match the DocumentVersion source digest") {
    super(message);
    this.name = "DocumentLifecycleSourceMismatchError";
  }
}

export class DocumentLifecycleConflictError extends Error {
  readonly code = "DOCUMENT_LIFECYCLE_CONFLICT";

  constructor(message: string) {
    super(message);
    this.name = "DocumentLifecycleConflictError";
  }
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002";
}

function documentLockKey(documentId: string): string {
  return `t3-6:document-version:${documentId}`;
}

export type EnsureDocumentResult = {
  document: Document;
  created: boolean;
};

/**
 * Idempotent `(workspaceId, paperId)` Document resolution.
 *
 * The unique index is the concurrency boundary. A racing caller that loses the
 * insert reads and returns the committed row instead of surfacing a conflict.
 */
export async function ensureDocument(
  db: Database,
  input: { workspaceId: string; paperId: string }
): Promise<EnsureDocumentResult> {
  const existing = await db.document.findUnique({
    where: {
      workspaceId_paperId: {
        workspaceId: input.workspaceId,
        paperId: input.paperId
      }
    }
  });
  if (existing) {
    return { document: existing, created: false };
  }

  try {
    const created = await db.document.create({
      data: {
        workspaceId: input.workspaceId,
        paperId: input.paperId
      }
    });
    return { document: created, created: true };
  } catch (error) {
    if (isUniqueViolation(error)) {
      const raced = await db.document.findUnique({
        where: {
          workspaceId_paperId: {
            workspaceId: input.workspaceId,
            paperId: input.paperId
          }
        }
      });
      if (raced) {
        return { document: raced, created: false };
      }
    }
    throw error;
  }
}

export type CreateDocumentVersionInput = {
  workspaceId: string;
  documentId: string;
  paperId: string;
  paperFileId: string;
  sha256: string;
};

export type CreateDocumentVersionResult = {
  version: DocumentVersion;
  created: boolean;
};

async function createDocumentVersionTx(
  db: Prisma.TransactionClient,
  input: CreateDocumentVersionInput
): Promise<CreateDocumentVersionResult> {
  const document = await db.document.findFirst({
    where: {
      id: input.documentId,
      workspaceId: input.workspaceId,
      paperId: input.paperId
    },
    select: { id: true }
  });
  if (!document) {
    throw new DocumentLifecycleNotFoundError("Document", input.documentId);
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
    throw new DocumentLifecycleNotFoundError("PaperFile", input.paperFileId);
  }
  if (paperFile.sha256 !== input.sha256) {
    throw new DocumentLifecycleSourceMismatchError(
      "The PaperFile digest does not match the requested DocumentVersion digest"
    );
  }

  // Same immutable bytes never create a second version. A forced reprocess
  // creates a new ExtractionRun on this version instead; new bytes create a
  // new version. This is the only duplicate-version guard the service needs.
  const existing = await db.documentVersion.findFirst({
    where: {
      workspaceId: input.workspaceId,
      documentId: input.documentId,
      sha256: input.sha256
    },
    orderBy: { version: "desc" }
  });
  if (existing) {
    return { version: existing, created: false };
  }

  // Serialize version-number allocation per Document. The unique constraint
  // remains the backstop if an external writer bypasses this lock.
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${documentLockKey(input.documentId)}))`;

  // Re-check under the lock: a concurrent upload of the same immutable bytes
  // may have committed between the pre-lock read and lock acquisition.
  const existingAfterLock = await db.documentVersion.findFirst({
    where: {
      workspaceId: input.workspaceId,
      documentId: input.documentId,
      sha256: input.sha256
    },
    orderBy: { version: "desc" }
  });
  if (existingAfterLock) {
    return { version: existingAfterLock, created: false };
  }

  const aggregate = await db.documentVersion.aggregate({
    where: { workspaceId: input.workspaceId, documentId: input.documentId },
    _max: { version: true }
  });
  const nextVersion = (aggregate._max.version ?? 0) + 1;

  const version = await db.documentVersion.create({
    data: {
      workspaceId: input.workspaceId,
      documentId: input.documentId,
      paperId: input.paperId,
      paperFileId: input.paperFileId,
      sha256: input.sha256,
      version: nextVersion,
      status: "PENDING"
    }
  });

  return { version, created: true };
}

/**
 * Create or reuse the immutable DocumentVersion for one source PaperFile.
 *
 * `version = max(version) + 1` is computed under the Document advisory lock.
 * A concurrent upload never reuses or mutates an existing version number. The
 * returned version starts `PENDING`; only successful generation activation can
 * make it READY and only the monotonic current-selection operation can make it
 * current.
 */
export async function createDocumentVersionForFile(
  db: PrismaClient,
  input: CreateDocumentVersionInput
): Promise<CreateDocumentVersionResult> {
  // A duplicate-version race is resolved by retrying the whole transaction on
  // the unique backstop. This is an extremely narrow path (an external writer
  // that does not take the advisory lock) and remains bounded.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await db.$transaction((tx) => createDocumentVersionTx(tx, input), {
        maxWait: 10_000,
        timeout: 30_000
      });
    } catch (error) {
      if (!isUniqueViolation(error) || attempt === 2) {
        throw error;
      }
    }
  }
  throw new DocumentLifecycleConflictError("Could not allocate a DocumentVersion");
}

export type ActivateDocumentVersionEligibleResult =
  | {
      activated: true;
      documentId: string;
      documentVersionId: string;
      previousCurrentVersionId: string | null;
      currentVersionId: string;
      version: number;
    }
  | {
      activated: false;
      documentId: string;
      documentVersionId: string;
      reason:
        | "NOT_READY"
        | "NO_ACTIVE_EXTRACTION_RUN"
        | "EXTRACTION_RUN_NOT_SUCCEEDED"
        | "NO_ACTIVE_CHUNK_SET"
        | "CHUNK_SET_NOT_READY"
        | "NOT_NEWER";
      previousCurrentVersionId: string | null;
    };

/**
 * T3-6/D-T36-01 — monotonic, success-only current-version selection.
 *
 * Locks the Document and the target DocumentVersion `FOR UPDATE`, then verifies
 * the exact READY contract:
 *
 * - the version is READY;
 * - its active ExtractionRun exists in the same Workspace/version and is
 *   SUCCEEDED;
 * - its active ChunkSet exists in the same Workspace/version and is READY;
 * - the version number is greater than the current version (or none is set).
 *
 * A failed or older attempt never displaces a valid current version. Embedding
 * generation state is deliberately not consulted.
 */
export async function activateDocumentVersionIfEligible(
  db: PrismaClient,
  params: { workspaceId: string; documentId: string; documentVersionId: string },
  observer?: ExtractionLifecycleObserver
): Promise<ActivateDocumentVersionEligibleResult> {
  const result = await db.$transaction(async (tx) => {
    const documentRows = await tx.$queryRaw<Array<{ id: string; currentVersionId: string | null }>>`
      SELECT "id", "currentVersionId"
      FROM "Document"
      WHERE "workspaceId" = ${params.workspaceId}
        AND "id" = ${params.documentId}
      FOR UPDATE
    `;
    const document = documentRows[0];
    if (!document) {
      throw new DocumentLifecycleNotFoundError("Document", params.documentId);
    }

    const versionRows = await tx.$queryRaw<
      Array<{
        id: string;
        status: string;
        version: number;
        activeExtractionRunId: string | null;
        activeChunkSetId: string | null;
      }>
    >`
      SELECT "id", "status", "version", "activeExtractionRunId", "activeChunkSetId"
      FROM "DocumentVersion"
      WHERE "workspaceId" = ${params.workspaceId}
        AND "documentId" = ${params.documentId}
        AND "id" = ${params.documentVersionId}
      FOR UPDATE
    `;
    const version = versionRows[0];
    if (!version) {
      throw new DocumentLifecycleNotFoundError("DocumentVersion", params.documentVersionId);
    }

    const notActivated = (
      reason: Extract<ActivateDocumentVersionEligibleResult, { activated: false }>["reason"]
    ): ActivateDocumentVersionEligibleResult => ({
      activated: false,
      documentId: params.documentId,
      documentVersionId: params.documentVersionId,
      reason,
      previousCurrentVersionId: document.currentVersionId
    });

    if (version.status !== "READY") {
      return notActivated("NOT_READY");
    }
    if (!version.activeExtractionRunId) {
      return notActivated("NO_ACTIVE_EXTRACTION_RUN");
    }
    if (!version.activeChunkSetId) {
      return notActivated("NO_ACTIVE_CHUNK_SET");
    }

    const run = await tx.extractionRun.findFirst({
      where: {
        id: version.activeExtractionRunId,
        workspaceId: params.workspaceId,
        documentVersionId: version.id
      },
      select: { status: true }
    });
    if (!run) {
      return notActivated("NO_ACTIVE_EXTRACTION_RUN");
    }
    if (run.status !== "SUCCEEDED") {
      return notActivated("EXTRACTION_RUN_NOT_SUCCEEDED");
    }

    const chunkSet = await tx.chunkSet.findFirst({
      where: {
        id: version.activeChunkSetId,
        workspaceId: params.workspaceId,
        documentVersionId: version.id
      },
      select: { status: true }
    });
    if (!chunkSet) {
      return notActivated("NO_ACTIVE_CHUNK_SET");
    }
    if (chunkSet.status !== "READY") {
      return notActivated("CHUNK_SET_NOT_READY");
    }

    if (document.currentVersionId) {
      const currentRows = await tx.$queryRaw<Array<{ version: number }>>`
        SELECT "version"
        FROM "DocumentVersion"
        WHERE "workspaceId" = ${params.workspaceId}
          AND "documentId" = ${params.documentId}
          AND "id" = ${document.currentVersionId}
        FOR UPDATE
      `;
      const current = currentRows[0];
      if (current && version.version <= current.version) {
        return notActivated("NOT_NEWER");
      }
    }

    const updated = await tx.document.update({
      where: {
        workspaceId_id: {
          workspaceId: params.workspaceId,
          id: params.documentId
        }
      },
      data: { currentVersionId: version.id }
    });

    return {
      activated: true,
      documentId: updated.id,
      documentVersionId: version.id,
      previousCurrentVersionId: document.currentVersionId,
      currentVersionId: version.id,
      version: version.version
    } satisfies ActivateDocumentVersionEligibleResult;
  });

  if (result.activated) {
    try {
      observer?.({
        action: "VERSION_ACTIVATED",
        workspaceId: params.workspaceId,
        documentId: result.documentId,
        documentVersionId: result.documentVersionId,
        outcome: "SUCCESS"
      });
    } catch {
      // Observability must never change a committed activation.
    }
  }

  return result;
}
