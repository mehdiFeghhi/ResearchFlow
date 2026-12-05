import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@paper-viewer/db";

/**
 * Content-addressed S3 replacement metadata.
 *
 * `PaperFile.objectKey` is globally unique. Two uploads of the same bytes for
 * the same Workspace/Paper therefore resolve to the same key, and attempting a
 * second `create` would violate the database constraint. The unique index is
 * the correctness boundary: this helper reuses the existing row instead of
 * removing or weakening that guarantee.
 *
 * The row identity (`PaperFile.id`) is never replaced, so DocumentVersion and
 * any future dependent reference stay valid. The physical object is never
 * deleted here; S3 keys are shared by identical content and object retention is
 * handled by a separate reconciliation pass.
 */

export class PaperFileObjectKeyOwnershipError extends Error {
  constructor() {
    super("PaperFile object key is owned by another Workspace or Paper");
    this.name = "PaperFileObjectKeyOwnershipError";
  }
}

export type S3PaperFileReplacementResult = {
  paperFileId: string;
  objectKey: string;
  /** True when an existing row was reused instead of creating a duplicate. */
  reused: boolean;
  /** True when the stored extraction cache no longer matches the content. */
  extractionCacheInvalidated: boolean;
};

type ReplacementInput = {
  workspaceId: string;
  paperId: string;
  objectKey: string;
  fileName: string;
  contentType: string;
  byteLength: number;
  sha256: string;
  status: "ready";
};

const fileIdentitySelect = {
  id: true,
  paperId: true,
  ownerWorkspaceId: true,
  objectKey: true,
  sha256: true,
  createdAt: true
} satisfies Prisma.PaperFileSelect;

type FileIdentity = Prisma.PaperFileGetPayload<{ select: typeof fileIdentitySelect }>;

function isUniqueConstraintViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

function assertSameScope(file: FileIdentity, input: ReplacementInput): void {
  // An object key embeds workspace + paper, but a malformed/legacy row must not
  // be adopted across tenant or Paper boundaries.
  if (file.ownerWorkspaceId !== input.workspaceId || file.paperId !== input.paperId) {
    throw new PaperFileObjectKeyOwnershipError();
  }
}

function mutableMetadata(input: ReplacementInput) {
  return {
    fileName: input.fileName,
    contentType: input.contentType,
    byteLength: input.byteLength,
    sha256: input.sha256,
    status: input.status
  };
}

/**
 * Reconcile an existing metadata row. The caller must have established that the
 * row belongs to the same Workspace and Paper. `createdAt` is refreshed only
 * when the reused row is no longer the newest one, so restoring earlier bytes
 * makes that object current again while preserving the row id.
 */
async function reuseExistingRow(
  tx: Prisma.TransactionClient,
  input: ReplacementInput,
  existing?: FileIdentity
): Promise<S3PaperFileReplacementResult> {
  const file =
    existing ??
    (await tx.paperFile.findUnique({
      where: { objectKey: input.objectKey },
      select: fileIdentitySelect
    }));
  if (!file) {
    throw new Error("Expected an existing PaperFile row for the content-addressed object key");
  }
  assertSameScope(file, input);

  const current = await tx.paperFile.findFirst({
    where: { ownerWorkspaceId: input.workspaceId, paperId: input.paperId },
    orderBy: { createdAt: "desc" },
    select: fileIdentitySelect
  });
  // Identical bytes keep a valid extraction cache. A different sha256 means the
  // cached text belongs to superseded content and must be invalidated.
  const extractionCacheInvalidated = current?.sha256 !== input.sha256;
  if (extractionCacheInvalidated) {
    await tx.paperFileExtract.deleteMany({
      where: { ownerWorkspaceId: input.workspaceId, paperId: input.paperId }
    });
  }

  await tx.workspacePaper.update({
    where: {
      workspaceId_paperId: {
        workspaceId: input.workspaceId,
        paperId: input.paperId
      }
    },
    data: { blobUrl: null }
  });

  const updated = await tx.paperFile.update({
    where: { id: file.id },
    data: {
      ...mutableMetadata(input),
      ...(current?.id === file.id ? {} : { createdAt: new Date() })
    },
    select: fileIdentitySelect
  });

  return {
    paperFileId: updated.id,
    objectKey: updated.objectKey,
    reused: true,
    extractionCacheInvalidated
  };
}

/**
 * Persist the S3 PaperFile metadata for one Workspace/Paper/content hash.
 *
 * - Existing row with the same key: reuse it (and its id).
 * - No row: create one.
 * - Concurrent writer wins the `objectKey` unique index (P2002): the failed
 *   transaction is rolled back, then the committed row is read back and
 *   validated before it is reused. The conflict is never silently swallowed.
 *
 * All database work is transactional; no in-memory mutex participates in the
 * decision. S3 object writes happen before this call and are never rolled back
 * or deleted.
 */
export async function persistS3PaperFileReplacement(
  input: ReplacementInput,
  db: PrismaClient = prisma
): Promise<S3PaperFileReplacementResult> {
  try {
    return await db.$transaction(async (tx) => {
      // Read the unique key first, then the current content. Both reads happen
      // before any write so a concurrent creator is resolved by the database
      // unique index rather than by a check-then-create race.
      const existing = await tx.paperFile.findUnique({
        where: { objectKey: input.objectKey },
        select: fileIdentitySelect
      });
      if (existing) {
        return reuseExistingRow(tx, input, existing);
      }

      const current = await tx.paperFile.findFirst({
        where: { ownerWorkspaceId: input.workspaceId, paperId: input.paperId },
        orderBy: { createdAt: "desc" },
        select: fileIdentitySelect
      });
      const extractionCacheInvalidated = current?.sha256 !== input.sha256;
      if (extractionCacheInvalidated) {
        await tx.paperFileExtract.deleteMany({
          where: { ownerWorkspaceId: input.workspaceId, paperId: input.paperId }
        });
      }

      await tx.workspacePaper.update({
        where: {
          workspaceId_paperId: {
            workspaceId: input.workspaceId,
            paperId: input.paperId
          }
        },
        data: { blobUrl: null }
      });

      const created = await tx.paperFile.create({
        data: {
          paperId: input.paperId,
          ownerWorkspaceId: input.workspaceId,
          objectKey: input.objectKey,
          ...mutableMetadata(input)
        },
        select: fileIdentitySelect
      });

      return {
        paperFileId: created.id,
        objectKey: created.objectKey,
        reused: false,
        extractionCacheInvalidated
      };
    });
  } catch (error) {
    if (!isUniqueConstraintViolation(error)) {
      throw error;
    }
    // The transaction that hit the unique index is aborted. Reconcile in a new
    // transaction by reading and validating the row the winner committed.
    return db.$transaction((tx) => reuseExistingRow(tx, input));
  }
}
