import { withApiCorrelation } from "@/lib/logging/http";
import { canManageTaskDependencies } from "@paper-viewer/core/research-tasks";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  findResearchTaskForWrite,
  removeTaskDependency,
  researchTaskErrorResponse
} from "@/lib/research-tasks";

type Params = { params: Promise<{ workspaceId: string; taskId: string; dependencyId: string }> };

/**
 * P4-T03 — remove one dependency edge from the dependent task.
 * The dependency id is scoped by (workspaceId, taskId); a guessed id in another
 * task/workspace is a uniform 404.
 */
async function DELETEHandler(_request: Request, { params }: Params) {
  const { workspaceId, taskId, dependencyId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) {
    return resolved.error;
  }

  const existing = await findResearchTaskForWrite({ workspaceId, taskId });
  if (!existing) {
    return Response.json({ error: "Task not found", code: "TASK_NOT_FOUND" }, { status: 404 });
  }
  if (
    !canManageTaskDependencies(
      resolved.context.role,
      existing.createdById === resolved.context.user.id
    )
  ) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  if (existing.archivedAt !== null) {
    return Response.json({ error: "Task is archived", code: "TASK_ARCHIVED" }, { status: 409 });
  }

  try {
    const task = await removeTaskDependency({
      workspaceId,
      taskId,
      dependencyId,
      actor: resolved.context.user
    });
    return Response.json({ task });
  } catch (error) {
    return researchTaskErrorResponse(error);
  }
}

export const DELETE = withApiCorrelation(DELETEHandler);
