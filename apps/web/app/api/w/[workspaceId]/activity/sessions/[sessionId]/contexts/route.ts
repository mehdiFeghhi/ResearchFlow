import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  activityErrorResponse,
  contextSchema,
  removeContextSchema,
  validationError
} from "@/lib/activity/api";
import { addSessionContext, removeSessionContext } from "@/lib/activity/service";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; sessionId: string }> };

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId, sessionId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = contextSchema.safeParse(jsonBody.value);
  if (!parsed.success) return validationError();
  try {
    return Response.json(
      await addSessionContext({
        workspaceId,
        viewer: resolved.context.user,
        role: resolved.context.role,
        sessionId,
        context: parsed.data
      })
    );
  } catch (error) {
    return activityErrorResponse(error);
  }
}

async function DELETEHandler(request: Request, { params }: Params) {
  const { workspaceId, sessionId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = removeContextSchema.safeParse(jsonBody.value);
  if (!parsed.success) return validationError();
  try {
    return Response.json(
      await removeSessionContext({
        workspaceId,
        viewer: resolved.context.user,
        role: resolved.context.role,
        sessionId,
        contextType: parsed.data.contextType,
        contextId: parsed.data.contextId
      })
    );
  } catch (error) {
    return activityErrorResponse(error);
  }
}

export const POST = withApiCorrelation(POSTHandler);
export const DELETE = withApiCorrelation(DELETEHandler);
