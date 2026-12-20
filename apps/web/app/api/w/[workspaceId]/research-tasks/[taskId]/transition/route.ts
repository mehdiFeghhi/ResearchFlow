import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import {
  RESEARCH_TASK_STATUSES,
  canTransitionResearchTaskAsActor,
  type ResearchTaskStatusValue
} from "@paper-viewer/core/research-tasks";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  findResearchTaskForWrite,
  researchTaskErrorResponse,
  transitionResearchTask
} from "@/lib/research-tasks";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; taskId: string }> };

const transitionSchema = z
  .object({
    status: z.enum(RESEARCH_TASK_STATUSES)
  })
  .strict();

/** P4-T01 — explicit human status transition; never a BackgroundTask mutation. */
async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId, taskId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) {
    return resolved.error;
  }

  const existing = await findResearchTaskForWrite({ workspaceId, taskId });
  if (!existing) {
    return Response.json({ error: "Task not found", code: "TASK_NOT_FOUND" }, { status: 404 });
  }
  const isAssignee = existing.assignments.some(
    (assignment) => assignment.assigneeId === resolved.context.user.id
  );
  if (
    !canTransitionResearchTaskAsActor(
      resolved.context.role,
      existing.createdById === resolved.context.user.id,
      isAssignee
    )
  ) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  if (existing.archivedAt !== null) {
    return Response.json({ error: "Task is archived", code: "TASK_ARCHIVED" }, { status: 409 });
  }

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = transitionSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }

  try {
    const task = await transitionResearchTask({
      workspaceId,
      taskId,
      actor: resolved.context.user,
      from: existing.status as ResearchTaskStatusValue,
      to: parsed.data.status
    });
    return Response.json({ task });
  } catch (error) {
    return researchTaskErrorResponse(error);
  }
}

export const POST = withApiCorrelation(POSTHandler);
