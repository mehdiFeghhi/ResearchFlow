import { resolveApiWorkspace } from "@/lib/api-workspace";
import { activityErrorResponse } from "@/lib/activity/api";
import { stopActivity } from "@/lib/activity/service";

type Params = { params: Promise<{ workspaceId: string }> };

export async function POST(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const body = (await request.json().catch(() => null)) as
    | { idleDetected?: boolean }
    | null;
  try {
    return Response.json(
      await stopActivity({
        workspaceId,
        actor: resolved.context.user,
        role: resolved.context.role,
        idleDetected: body?.idleDetected === true
      })
    );
  } catch (error) {
    return activityErrorResponse(error);
  }
}
