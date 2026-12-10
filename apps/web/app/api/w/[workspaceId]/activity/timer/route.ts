import { resolveApiWorkspace } from "@/lib/api-workspace";
import { timerUpdateSchema, validationError, activityErrorResponse } from "@/lib/activity/api";
import { getActiveActivity, updateActiveActivity } from "@/lib/activity/service";

type Params = { params: Promise<{ workspaceId: string }> };

export async function GET(_request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  try {
    return Response.json(
      await getActiveActivity({
        workspaceId,
        viewer: resolved.context.user,
        role: resolved.context.role
      })
    );
  } catch (error) {
    return activityErrorResponse(error);
  }
}

export async function PATCH(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const parsed = timerUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationError();
  try {
    return Response.json(
      await updateActiveActivity({
        workspaceId,
        actor: resolved.context.user,
        role: resolved.context.role,
        input: parsed.data
      })
    );
  } catch (error) {
    return activityErrorResponse(error);
  }
}
