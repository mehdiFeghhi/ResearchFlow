import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { canWithdrawTaskDeliverable } from "@paper-viewer/core/research-tasks";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";
import { SMALL_FORM_MAX_BYTES } from "@/lib/http/body-limits";
import {
  findResearchTaskForWrite,
  findTaskDeliverableForWrite,
  researchTaskErrorResponse,
  withdrawTaskDeliverable
} from "@/lib/research-tasks";

type Params = {
  params: Promise<{ workspaceId: string; taskId: string; deliverableId: string }>;
};

const withdrawSchema = z.object({}).strict();

/**
 * P4-T04 — soft withdrawal. The submitter, task creator or OWNER/ADMIN may
 * withdraw. The row remains for history; there is no hard-delete route.
 */
async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId, taskId, deliverableId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) {
    return resolved.error;
  }

  const task = await findResearchTaskForWrite({ workspaceId, taskId });
  if (!task) {
    return Response.json({ error: "Task not found", code: "TASK_NOT_FOUND" }, { status: 404 });
  }
  if (task.archivedAt !== null) {
    return Response.json({ error: "Task is archived", code: "TASK_ARCHIVED" }, { status: 409 });
  }

  const deliverable = await findTaskDeliverableForWrite({ workspaceId, taskId, deliverableId });
  if (!deliverable) {
    return Response.json(
      { error: "Deliverable not found", code: "DELIVERABLE_NOT_FOUND" },
      { status: 404 }
    );
  }
  if (
    !canWithdrawTaskDeliverable(
      resolved.context.role,
      deliverable.submittedById === resolved.context.user.id,
      task.createdById === resolved.context.user.id
    )
  ) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const jsonBody = await readJsonBody(request, {
    maxBytes: SMALL_FORM_MAX_BYTES,
    allowEmpty: true
  });
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = jsonBody.value;
  if (!withdrawSchema.safeParse(body ?? {}).success) {
    return Response.json({ error: "Invalid request body", code: "INVALID_INPUT" }, { status: 400 });
  }

  try {
    const updated = await withdrawTaskDeliverable({
      workspaceId,
      taskId,
      deliverableId,
      actor: resolved.context.user
    });
    return Response.json({ task: updated });
  } catch (error) {
    return researchTaskErrorResponse(error);
  }
}

export const POST = withApiCorrelation(POSTHandler);
