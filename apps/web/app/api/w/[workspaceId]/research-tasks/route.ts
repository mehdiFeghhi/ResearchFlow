import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import {
  RESEARCH_TASK_PRIORITIES,
  canCreateResearchTask,
  canReadResearchTasks
} from "@paper-viewer/core/research-tasks";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  createResearchTask,
  listResearchTasks,
  parseResearchTaskQuery,
  researchTaskErrorResponse
} from "@/lib/research-tasks";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string }> };

const createSchema = z
  .object({
    title: z.string().trim().min(1).max(300),
    description: z.string().max(20_000).nullable().optional(),
    priority: z.enum(RESEARCH_TASK_PRIORITIES).optional(),
    dueAt: z.string().datetime().nullable().optional(),
    projectId: z.string().trim().min(1).max(200).nullable().optional()
  })
  .strict();

async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) {
    return resolved.error;
  }
  if (!canReadResearchTasks(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const filters = parseResearchTaskQuery(new URL(request.url));
    const page = await listResearchTasks({
      ...filters,
      workspaceId,
      viewerId: resolved.context.user.id
    });
    return Response.json(page);
  } catch (error) {
    return researchTaskErrorResponse(error);
  }
}

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) {
    return resolved.error;
  }
  if (!canCreateResearchTask(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = createSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }

  try {
    const task = await createResearchTask({
      workspaceId,
      actor: resolved.context.user,
      title: parsed.data.title,
      ...(parsed.data.description === undefined ? {} : { description: parsed.data.description }),
      ...(parsed.data.priority === undefined ? {} : { priority: parsed.data.priority }),
      ...(parsed.data.dueAt === undefined
        ? {}
        : { dueAt: parsed.data.dueAt === null ? null : new Date(parsed.data.dueAt) }),
      ...(parsed.data.projectId === undefined ? {} : { projectId: parsed.data.projectId })
    });
    return Response.json({ task }, { status: 201 });
  } catch (error) {
    return researchTaskErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const POST = withApiCorrelation(POSTHandler);
