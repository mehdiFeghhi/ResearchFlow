import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import { prisma } from "@paper-viewer/db";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { deletePrivatePdf } from "@/lib/private-storage";
import { canMutatePaperForUser } from "@/lib/paper-access";

type Params = { params: Promise<{ workspaceId: string; fileId: string }> };

/** Delete only private bytes owned by this workspace; the canonical Paper row survives. */
export async function DELETE(_request: Request, { params }: Params) {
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
  await deletePrivatePdf({ backend: "s3", objectKey: file.objectKey });
  await prisma.$transaction(async (tx) => {
    await tx.paperFileExtract.deleteMany({
      where: { ownerWorkspaceId: workspaceId, paperId: file.paperId }
    });
    await tx.paperFile.delete({ where: { id: file.id } });
  });
  return Response.json({ ok: true });
}
