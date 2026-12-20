import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { activityErrorResponse } from "@/lib/activity/api";
import { stopActivity } from "@/lib/activity/service";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";
import { SMALL_FORM_MAX_BYTES } from "@/lib/http/body-limits";

type Params = { params: Promise<{ workspaceId: string }> };

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const jsonBody = await readJsonBody(request, {
    maxBytes: SMALL_FORM_MAX_BYTES,
    allowEmpty: true
  });
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = (jsonBody.value ?? null) as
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

export const POST = withApiCorrelation(POSTHandler);
