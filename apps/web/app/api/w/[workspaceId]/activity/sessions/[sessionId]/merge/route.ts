import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { activityErrorResponse, mergeSchema, validationError } from "@/lib/activity/api";
import { mergeActivities } from "@/lib/activity/service";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; sessionId: string }> };

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId, sessionId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = mergeSchema.safeParse(jsonBody.value);
  if (!parsed.success) return validationError();
  try {
    return Response.json(
      await mergeActivities({
        workspaceId,
        viewer: resolved.context.user,
        role: resolved.context.role,
        primaryId: sessionId,
        otherId: parsed.data.otherId
      })
    );
  } catch (error) {
    return activityErrorResponse(error);
  }
}

export const POST = withApiCorrelation(POSTHandler);
