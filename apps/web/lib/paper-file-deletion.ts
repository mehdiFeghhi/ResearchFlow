import type { PrismaClient } from "@prisma/client";
import { prisma } from "@paper-viewer/db";

export type PaperFileDeletionResult =
  | {
      kind: "deleted";
      /** Retained physical object; exposed for a future reconciliation/GC pass. */
      retainedObjectKey: string;
      workspaceId: string;
      paperId: string;
    }
  | { kind: "not_found" }
  | { kind: "in_use" };

function isForeignKeyViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2003"
  );
}

/**
 * Remove PaperFile metadata (and the Workspace/Paper extraction cache) in one
 * database transaction. The physical object is deliberately NOT deleted here.
 *
 * PostgreSQL and object storage do not share a transaction. Deleting the object
 * first would leave a dangling reference if the transaction failed, and deleting
 * it after commit can race a concurrent upload that republishes the same
 * content-addressed key. The only safe conservative order is:
 *
 *   1. establish the metadata transition in PostgreSQL;
 *   2. retain the bytes for an age-gated reconciliation process.
 *
 * A restrictive reference (currently DocumentVersion.paperFile) aborts the
 * transaction with P2003. Nothing is deleted in that case, and the caller can
 * report that the file is still referenced.
 */
export async function deletePaperFileMetadata(
  input: {
    fileId: string;
    workspaceId: string;
    paperId: string;
    objectKey: string;
  },
  db: PrismaClient = prisma
): Promise<PaperFileDeletionResult> {
  try {
    return await db.$transaction(async (tx) => {
      const deleted = await tx.paperFile.deleteMany({
        where: {
          id: input.fileId,
          ownerWorkspaceId: input.workspaceId,
          paperId: input.paperId,
          objectKey: input.objectKey
        }
      });
      if (deleted.count === 0) {
        return { kind: "not_found" };
      }

      await tx.paperFileExtract.deleteMany({
        where: {
          ownerWorkspaceId: input.workspaceId,
          paperId: input.paperId
        }
      });

      return {
        kind: "deleted",
        retainedObjectKey: input.objectKey,
        workspaceId: input.workspaceId,
        paperId: input.paperId
      };
    });
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      return { kind: "in_use" };
    }
    throw error;
  }
}
