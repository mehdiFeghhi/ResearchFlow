import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { canAssignTasks } from "@paper-viewer/core/permissions";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  assignResearchTask,
  findResearchTaskForWrite,
  researchTaskErrorResponse,
  unassignResearchTask
} from "@/lib/research-tasks";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; taskId: string }> };

const assignSchema = z
  .object({
    assigneeId: z.string().min(1).max(200)
  })
  .strict();

/**
 * P4-T02 — assignment authority is the existing `canAssignTasks` policy from
 * DATA_MODEL.md §1.1/§6.1: OWNER/ADMIN only. Ordinary members may work on
 * tasks but cannot assign another member (or themselves) through this route.
 *
 * The route Workspace is authoritative. The assignee must be an ACTIVE member
 * of that same Workspace; the service returns a uniform 404 otherwise.
 */
async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId, taskId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) {
    return resolved.error;
  }
  if (!canAssignTasks(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = assignSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }

  const existing = await findResearchTaskForWrite({ workspaceId, taskId });
  if (!existing) {
    return Response.json({ error: "Task not found", code: "TASK_NOT_FOUND" }, { status: 404 });
  }
  if (existing.archivedAt !== null) {
    return Response.json({ error: "Task is archived", code: "TASK_ARCHIVED" }, { status: 409 });
  }

  try {
    const task = await assignResearchTask({
      workspaceId,
      taskId,
      assigneeId: parsed.data.assigneeId,
      actor: resolved.context.user
    });
    return Response.json({ task });
  } catch (error) {
    return researchTaskErrorResponse(error);
  }
}

/** Remove the active assignee; history is retained by the service. */
async function DELETEHandler(_request: Request, { params }: Params) {
  const { workspaceId, taskId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) {
    return resolved.error;
  }
  if (!canAssignTasks(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const existing = await findResearchTaskForWrite({ workspaceId, taskId });
  if (!existing) {
    return Response.json({ error: "Task not found", code: "TASK_NOT_FOUND" }, { status: 404 });
  }
  if (existing.archivedAt !== null) {
    return Response.json({ error: "Task is archived", code: "TASK_ARCHIVED" }, { status: 409 });
  }

  try {
    const task = await unassignResearchTask({
      workspaceId,
      taskId,
      actor: resolved.context.user
    });
    return Response.json({ task });
  } catch (error) {
    return researchTaskErrorResponse(error);
  }
}

export const POST = withApiCorrelation(POSTHandler);
export const DELETE = withApiCorrelation(DELETEHandler);
