import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import {
  RESEARCH_TASK_PRIORITIES,
  canEditResearchTask,
  canReadResearchTasks
} from "@paper-viewer/core/research-tasks";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  findResearchTaskForWrite,
  getResearchTask,
  researchTaskErrorResponse,
  updateResearchTask
} from "@/lib/research-tasks";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; taskId: string }> };

const updateSchema = z
  .object({
    title: z.string().trim().min(1).max(300).optional(),
    description: z.string().max(20_000).nullable().optional(),
    priority: z.enum(RESEARCH_TASK_PRIORITIES).optional(),
    dueAt: z.string().datetime().nullable().optional(),
    projectId: z.string().trim().min(1).max(200).nullable().optional()
  })
  .strict();

async function GETHandler(_request: Request, { params }: Params) {
  const { workspaceId, taskId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) {
    return resolved.error;
  }
  if (!canReadResearchTasks(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    // Archived tasks stay readable as history; only writes are blocked.
    const task = await getResearchTask({ workspaceId, taskId, includeArchived: true });
    return Response.json({ task });
  } catch (error) {
    return researchTaskErrorResponse(error);
  }
}

async function PATCHHandler(request: Request, { params }: Params) {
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
    !canEditResearchTask(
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
  const parsed = updateSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }

  try {
    const task = await updateResearchTask({
      workspaceId,
      taskId,
      actor: resolved.context.user,
      ...(parsed.data.title === undefined ? {} : { title: parsed.data.title }),
      ...(parsed.data.description === undefined ? {} : { description: parsed.data.description }),
      ...(parsed.data.priority === undefined ? {} : { priority: parsed.data.priority }),
      ...(parsed.data.dueAt === undefined
        ? {}
        : { dueAt: parsed.data.dueAt === null ? null : new Date(parsed.data.dueAt) }),
      ...(parsed.data.projectId === undefined ? {} : { projectId: parsed.data.projectId })
    });
    return Response.json({ task });
  } catch (error) {
    return researchTaskErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const PATCH = withApiCorrelation(PATCHHandler);
