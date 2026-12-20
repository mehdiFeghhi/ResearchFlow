import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { activityErrorResponse } from "@/lib/activity/api";
import { getActivityEvents } from "@/lib/activity/service";

type Params = { params: Promise<{ workspaceId: string; sessionId: string }> };

async function GETHandler(_request: Request, { params }: Params) {
  const { workspaceId, sessionId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  try {
    return Response.json(
      await getActivityEvents({
        workspaceId,
        viewer: resolved.context.user,
        role: resolved.context.role,
        sessionId
      })
    );
  } catch (error) {
    return activityErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
