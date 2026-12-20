import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { activityErrorResponse } from "@/lib/activity/api";
import { resumeActivity } from "@/lib/activity/service";

type Params = { params: Promise<{ workspaceId: string }> };

async function POSTHandler(_request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  try {
    return Response.json(
      await resumeActivity({
        workspaceId,
        actor: resolved.context.user,
        role: resolved.context.role
      })
    );
  } catch (error) {
    return activityErrorResponse(error);
  }
}

export const POST = withApiCorrelation(POSTHandler);
