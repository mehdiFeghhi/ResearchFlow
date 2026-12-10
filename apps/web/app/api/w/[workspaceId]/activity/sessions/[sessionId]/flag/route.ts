import { resolveApiWorkspace } from "@/lib/api-workspace";
import { activityErrorResponse, flagSchema, validationError } from "@/lib/activity/api";
import { flagActivity } from "@/lib/activity/service";

type Params = { params: Promise<{ workspaceId: string; sessionId: string }> };

export async function POST(request: Request, { params }: Params) {
  const { workspaceId, sessionId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const parsed = flagSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationError();
  try {
    return Response.json(
      await flagActivity({
        workspaceId,
        viewer: resolved.context.user,
        role: resolved.context.role,
        sessionId,
        reason: parsed.data.reason
      })
    );
  } catch (error) {
    return activityErrorResponse(error);
  }
}
