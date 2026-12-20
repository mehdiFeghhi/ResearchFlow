import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { canReadResearchTasks } from "@paper-viewer/core/research-tasks";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  listResearchTaskActivity,
  researchTaskErrorResponse
} from "@/lib/research-tasks";

type Params = { params: Promise<{ workspaceId: string; taskId: string }> };

const querySchema = z.object({
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional()
});

/**
 * WF-3A — Workspace-authoritative task activity.
 *
 * The global `/api/activities` feed resolves the session-default Workspace.
 * This endpoint takes the route Workspace and the task id, re-verifies both,
 * and only then returns the bounded human-task activity history.
 */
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
  const parsed = querySchema.safeParse({
    cursor: url.searchParams.get("cursor") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined
  });
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }

  try {
    const page = await listResearchTaskActivity({
      workspaceId,
      taskId,
      ...(parsed.data.cursor === undefined ? {} : { cursor: parsed.data.cursor }),
      ...(parsed.data.limit === undefined ? {} : { limit: parsed.data.limit })
    });
    return Response.json(page);
  } catch (error) {
    return researchTaskErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
