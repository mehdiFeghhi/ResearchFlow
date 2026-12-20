import { withApiCorrelation } from "@/lib/logging/http";
import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import { prisma } from "@paper-viewer/db";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { deletePaperFileMetadata } from "@/lib/paper-file-deletion";
import { canMutatePaperForUser } from "@/lib/paper-access";

type Params = { params: Promise<{ workspaceId: string; fileId: string }> };

/**
 * Remove only this workspace's PaperFile metadata; the canonical Paper row and
 * the physical object are retained.
 *
 * Deleting bytes before the database commits can leave dangling metadata when
 * the transaction fails or a restrictive reference (DocumentVersion) blocks the
 * delete. Deleting bytes after commit can race a concurrent upload that
 * republishes the same content-addressed key. The metadata-first transition
 * below is the safe boundary; orphan reconciliation owns physical deletion.
 */
async function DELETEHandler(_request: Request, { params }: Params) {
  const { workspaceId, fileId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) {
    return resolved.error;
  }
  if (!canManageWorkspaceSettings(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const file = await prisma.paperFile.findFirst({
    where: { id: fileId, ownerWorkspaceId: workspaceId }
  });
  if (!file || !(await canMutatePaperForUser(resolved.context.user.id, workspaceId, file.paperId))) {
    return Response.json({ error: "File not found" }, { status: 404 });
  }

  const result = await deletePaperFileMetadata({
    fileId: file.id,
    workspaceId,
    paperId: file.paperId,
    objectKey: file.objectKey
  });

  if (result.kind === "not_found") {
    return Response.json({ error: "File not found" }, { status: 404 });
  }
  if (result.kind === "in_use") {
    return Response.json({ error: "File is still referenced" }, { status: 409 });
  }

  return Response.json({ ok: true });
}

export const DELETE = withApiCorrelation(DELETEHandler);
