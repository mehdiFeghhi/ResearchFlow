/** P1-T05 — cancel a task that has not started irreversible work yet. */
import { prisma } from "@paper-viewer/db";
import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import { getCurrentUser } from "@/lib/auth";
import { recordActivity } from "@/lib/background/activities";
import { cancelTask, getTask } from "@/lib/background/store";
import { serializeTask } from "@/lib/background/serialize";
import { isCancellable } from "@/lib/background/task-state";

export async function POST(_request: Request, { params }: { params: Promise<{ taskId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required" }, { status: 401 });

  const { taskId } = await params;
  const admin = canManageWorkspaceSettings(user.role);
  const task = await getTask(prisma, taskId, user.workspaceId, admin ? undefined : user.id);
  if (!task) return Response.json({ error: "Task not found" }, { status: 404 });
  if (!isCancellable(task.status as "PENDING" | "QUEUED" | "FAILED")) {
    return Response.json({ error: "Task cannot be cancelled in its current state" }, { status: 409 });
  }

  const cancelled = await cancelTask(prisma, task);
  if (!cancelled) return Response.json({ error: "Task status changed; retry" }, { status: 409 });
  await recordActivity(prisma, {
    workspaceId: user.workspaceId,
    actorId: user.id,
    type: "TASK_CANCELLED",
    resourceType: "task",
    resourceId: task.id,
    metadata: { type: task.type }
  });

  return Response.json({ task: serializeTask({ ...task, status: "CANCELLED" }) });
}
