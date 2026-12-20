import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { activityErrorResponse, splitSchema, validationError } from "@/lib/activity/api";
import { splitActivity } from "@/lib/activity/service";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; sessionId: string }> };

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId, sessionId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = splitSchema.safeParse(jsonBody.value);
  if (!parsed.success) return validationError();
  const splitAt = new Date(parsed.data.splitAt);
  if (Number.isNaN(splitAt.getTime())) return validationError("Invalid split time.");
  try {
    return Response.json(
      await splitActivity({
        workspaceId,
        viewer: resolved.context.user,
        role: resolved.context.role,
        sessionId,
        splitAt
      })
    );
  } catch (error) {
    return activityErrorResponse(error);
  }
}

export const POST = withApiCorrelation(POSTHandler);
