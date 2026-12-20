import { withApiCorrelation } from "@/lib/logging/http";
/** P1-T05 — task status detail. Members see only their own tasks; admins see the workspace. */
import { prisma } from "@paper-viewer/db";
import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import { getCurrentUser } from "@/lib/auth";
import { getTask } from "@/lib/background/store";
import { serializeTaskForViewer } from "@/lib/background/serialize";
import { listReadableLibraryPaperIds } from "@/lib/library-access";

async function GETHandler(_request: Request, { params }: { params: Promise<{ taskId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required" }, { status: 401 });

  const { taskId } = await params;
  const admin = canManageWorkspaceSettings(user.role);
  const task = await getTask(prisma, taskId, user.workspaceId, admin ? undefined : user.id);
  if (!task) return Response.json({ error: "Task not found" }, { status: 404 });

  const readablePaperIds = new Set(
    await listReadableLibraryPaperIds(user.id, user.workspaceId)
  );
  return Response.json({ task: serializeTaskForViewer(task, readablePaperIds) });
}

export const GET = withApiCorrelation(GETHandler);
