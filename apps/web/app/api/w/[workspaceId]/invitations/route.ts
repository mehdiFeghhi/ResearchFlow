import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import { resolveApiWorkspace } from "@/lib/api-workspace";

async function GETHandler(_request: Request, { params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) {
    return resolved.error;
  }
  if (!canManageWorkspaceSettings(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const invitations = await prisma.invitation.findMany({
    where: { workspaceId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
    select: { id: true, email: true, role: true, expiresAt: true, createdAt: true },
    orderBy: { createdAt: "desc" }
  });
  return Response.json({ invitations });
}

export const GET = withApiCorrelation(GETHandler);
