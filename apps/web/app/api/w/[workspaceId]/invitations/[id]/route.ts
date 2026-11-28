import { prisma } from "@paper-viewer/db";
import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import { resolveApiWorkspace } from "@/lib/api-workspace";

type Params = { params: Promise<{ workspaceId: string; id: string }> };

export async function DELETE(_request: Request, { params }: Params) {
  const { workspaceId, id } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) {
    return resolved.error;
  }
  if (!canManageWorkspaceSettings(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  // Workspace-scoped lookup: an id from another workspace must not be revocable.
  const invitation = await prisma.invitation.findFirst({
    where: { id, workspaceId, acceptedAt: null, revokedAt: null }
  });
  if (!invitation) {
    return Response.json({ error: "Invitation not found" }, { status: 404 });
  }
  await prisma.invitation.update({ where: { id }, data: { revokedAt: new Date() } });
  await prisma.auditEvent.create({
    data: {
      workspaceId,
      workspaceName: resolved.context.workspace.name,
      actorId: resolved.context.user.id,
      actorName: resolved.context.user.name ?? resolved.context.user.id,
      action: "INVITATION_REVOKED",
      targetType: "Invitation",
      targetId: id
    }
  });
  return Response.json({ ok: true });
}
