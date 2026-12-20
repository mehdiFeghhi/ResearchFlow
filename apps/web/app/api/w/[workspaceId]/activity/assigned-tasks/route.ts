import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { activityErrorResponse } from "@/lib/activity/api";
import { listAssignedTasks } from "@/lib/activity/service";

type Params = { params: Promise<{ workspaceId: string }> };

async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  const url = new URL(request.url);
  const limit = Number(url.searchParams.get("limit") ?? "100");
  try {
    return Response.json(
      await listAssignedTasks({
        workspaceId,
        viewer: resolved.context.user,
        role: resolved.context.role,
        limit: Number.isFinite(limit) ? limit : 100
      })
    );
  } catch (error) {
    return activityErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
