import { resolveApiWorkspace } from "@/lib/api-workspace";
import { activityErrorResponse } from "@/lib/activity/api";
import { resumeActivity } from "@/lib/activity/service";

type Params = { params: Promise<{ workspaceId: string }> };

export async function POST(_request: Request, { params }: Params) {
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
