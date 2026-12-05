import { prisma } from "@paper-viewer/db";
import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { recordAuditSafe } from "@/lib/audit";
import { withRequestLogging } from "@/lib/logging/http";

type Params = { params: Promise<{ workspaceId: string; id: string }> };

async function revokeInvitationHandler(_request: Request, { params }: Params) {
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
  await recordAuditSafe({
    workspaceId,
    workspaceName: resolved.context.workspace.name,
    actor: resolved.context.user,
    action: "INVITATION_REVOKED",
    targetType: "Invitation",
    targetId: id,
    subsystem: "AUTHORIZATION"
  });
  return Response.json({ ok: true });
}

export const DELETE = withRequestLogging(revokeInvitationHandler, {
  route: "/api/w/[workspaceId]/invitations/[id]",
  operation: "revokeInvitation"
});
