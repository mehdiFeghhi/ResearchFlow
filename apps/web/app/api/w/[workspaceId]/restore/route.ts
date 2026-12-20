import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { getAuthenticatedUser } from "@/lib/workspace-context";
import { restoreWorkspace } from "@/lib/workspace-management";

/**
 * A soft-deleted workspace is intentionally invisible to getWorkspaceContext().
 * Restoration therefore verifies OWNER membership directly before restoring;
 * this is the only context-bypassing member route, and it cannot read data.
 */
async function POSTHandler(_request: Request, { params }: { params: Promise<{ workspaceId: string }> }) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return Response.json({ error: "Authentication required" }, { status: 401 });
  }
  const { workspaceId } = await params;
  const membership = await prisma.workspaceMembership.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: user.id } },
    include: { workspace: true }
  });
  if (
    !membership ||
    membership.status !== "ACTIVE" ||
    membership.role !== "owner" ||
    !membership.workspace ||
    membership.workspace.deletedAt === null
  ) {
    return Response.json({ error: "Workspace not found" }, { status: 404 });
  }
  const workspace = await restoreWorkspace({ workspace: membership.workspace, actor: user });
  return Response.json({ workspace });
}

export const POST = withApiCorrelation(POSTHandler);
