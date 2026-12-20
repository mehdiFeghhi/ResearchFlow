import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { timerUpdateSchema, validationError, activityErrorResponse } from "@/lib/activity/api";
import { getActiveActivity, updateActiveActivity } from "@/lib/activity/service";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string }> };

async function GETHandler(_request: Request, { params }: Params) {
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

async function PATCHHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = timerUpdateSchema.safeParse(jsonBody.value);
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

export const GET = withApiCorrelation(GETHandler);
export const PATCH = withApiCorrelation(PATCHHandler);
