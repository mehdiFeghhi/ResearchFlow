import { withApiCorrelation } from "@/lib/logging/http";
import { canReadResearchTasks } from "@paper-viewer/core/research-tasks";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  getResearchTaskProgress,
  parseResearchTaskQuery,
  researchTaskErrorResponse
} from "@/lib/research-tasks";

type Params = { params: Promise<{ workspaceId: string }> };

/**
 * P4-T08 — read-only progress rollups for the same filters as the task list.
 * The route workspace id is resolved server-side; a client cannot widen the
 * aggregate to another tenant through a query parameter.
 */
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
    const progress = await getResearchTaskProgress({
      ...filters,
      workspaceId,
      viewerId: resolved.context.user.id
    });
    return Response.json({ progress });
  } catch (error) {
    return researchTaskErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
