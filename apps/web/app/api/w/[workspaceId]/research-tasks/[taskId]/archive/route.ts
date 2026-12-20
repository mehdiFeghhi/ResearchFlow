import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { canArchiveResearchTask } from "@paper-viewer/core/research-tasks";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";
import { SMALL_FORM_MAX_BYTES } from "@/lib/http/body-limits";
import {
  archiveResearchTask,
  findResearchTaskForWrite,
  researchTaskErrorResponse
} from "@/lib/research-tasks";

type Params = { params: Promise<{ workspaceId: string; taskId: string }> };

// No client input is needed. Reject unexpected fields instead of ignoring them.
const archiveSchema = z.object({}).strict();

/**
 * P4-T01 — soft archive. There is deliberately no hard-delete route: research
 * task history stays attributable after a task is removed from the active list.
 */
async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId, taskId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) {
    return resolved.error;
  }

  const jsonBody = await readJsonBody(request, {
    maxBytes: SMALL_FORM_MAX_BYTES,
    allowEmpty: true
  });
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = jsonBody.value;
  if (!archiveSchema.safeParse(body ?? {}).success) {
    return Response.json({ error: "Invalid request body", code: "INVALID_INPUT" }, { status: 400 });
  }

  const existing = await findResearchTaskForWrite({ workspaceId, taskId });
  if (!existing) {
    return Response.json({ error: "Task not found", code: "TASK_NOT_FOUND" }, { status: 404 });
  }
  if (
    !canArchiveResearchTask(
      resolved.context.role,
      existing.createdById === resolved.context.user.id
    )
  ) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const task = await archiveResearchTask({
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
