import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import {
  canManageTaskDependencies,
  canReadResearchTasks
} from "@paper-viewer/core/research-tasks";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  addTaskDependency,
  findResearchTaskForWrite,
  listResearchTaskDependencies,
  listResearchTaskDependencyPage,
  researchTaskErrorResponse
} from "@/lib/research-tasks";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; taskId: string }> };

const addSchema = z
  .object({
    dependsOnTaskId: z.string().min(1).max(200)
  })
  .strict();

const pageQuerySchema = z.object({
  direction: z.enum(["blockedBy", "blocks"]),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional()
});

/** P4-T03 — read the bounded blocked-by/blocking summary. */
async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId, taskId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) {
    return resolved.error;
  }
  if (!canReadResearchTasks(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const url = new URL(request.url);
  const direction = url.searchParams.get("direction");
  if (direction !== null) {
    const parsed = pageQuerySchema.safeParse({
      direction,
      cursor: url.searchParams.get("cursor") ?? undefined,
      limit: url.searchParams.get("limit") ?? undefined
    });
    if (!parsed.success) {
      return Response.json(
        { error: "Validation failed", code: "INVALID_INPUT" },
        { status: 400 }
      );
    }
    try {
      const page = await listResearchTaskDependencyPage({
        workspaceId,
        taskId,
        direction: parsed.data.direction,
        ...(parsed.data.cursor === undefined ? {} : { cursor: parsed.data.cursor }),
        ...(parsed.data.limit === undefined ? {} : { limit: parsed.data.limit })
      });
      return Response.json(page);
    } catch (error) {
      return researchTaskErrorResponse(error);
    }
  }

  try {
    const dependencies = await listResearchTaskDependencies({ workspaceId, taskId });
    return Response.json(dependencies);
  } catch (error) {
    return researchTaskErrorResponse(error);
  }
}

/**
 * P4-T03 — add "this task depends on another task".
 *
 * Dependency management is creator or OWNER/ADMIN, matching task-detail
 * authority. Being the assignee or being able to transition the task does not
 * grant this right.
 */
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

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = addSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }

  try {
    const task = await addTaskDependency({
      workspaceId,
      taskId,
      dependsOnTaskId: parsed.data.dependsOnTaskId,
      actor: resolved.context.user
    });
    return Response.json({ task }, { status: 201 });
  } catch (error) {
    return researchTaskErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const POST = withApiCorrelation(POSTHandler);
