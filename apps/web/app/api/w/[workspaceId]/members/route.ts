import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import { resolveApiWorkspace } from "@/lib/api-workspace";

/**
 * Workspace-scoped member listing. Invitation creation is intentionally NOT
 * duplicated here: the existing POST /api/members/invitations was extended to
 * use the shared, audited createInvitation helper (P0 §11.1).
 */
async function GETHandler(_request: Request, { params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) {
    return resolved.error;
  }
  const { context } = resolved;
  if (!canManageWorkspaceSettings(context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const [members, invitations] = await Promise.all([
    prisma.workspaceMembership.findMany({
      where: { workspaceId, status: "ACTIVE" },
      include: { user: { select: { id: true, email: true, name: true } } },
      orderBy: { createdAt: "asc" }
    }),
    prisma.invitation.findMany({
      where: { workspaceId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, email: true, role: true, expiresAt: true, createdAt: true },
      orderBy: { createdAt: "desc" }
    })
  ]);
  return Response.json({
    members: members.map((m) => ({
      id: m.id,
      userId: m.userId,
      email: m.user.email,
      name: m.user.name,
      role: m.role,
      status: m.status,
      joinedAt: m.createdAt
    })),
    invitations: invitations.map((i) => ({
      id: i.id,
      email: i.email,
      role: i.role,
      expiresAt: i.expiresAt
    }))
  });
}

export const GET = withApiCorrelation(GETHandler);
