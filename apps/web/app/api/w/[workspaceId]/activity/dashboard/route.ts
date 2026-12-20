import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { activityErrorResponse } from "@/lib/activity/api";
import { getDashboard } from "@/lib/activity/service";
import { resolveTimeZone } from "@paper-viewer/core/activity-tracking";

type Params = { params: Promise<{ workspaceId: string }> };

async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  const url = new URL(request.url);
  try {
    return Response.json(
      await getDashboard({
        workspaceId,
        viewer: resolved.context.user,
        role: resolved.context.role,
        timezone: resolveTimeZone(url.searchParams.get("timezone"), null)
      })
    );
  } catch (error) {
    return activityErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
