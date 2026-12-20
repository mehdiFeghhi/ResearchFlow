import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { activityErrorResponse, presenceSchema, validationError } from "@/lib/activity/api";
import { recordPresence } from "@/lib/activity/service";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string }> };

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = presenceSchema.safeParse(jsonBody.value);
  if (!parsed.success) return validationError();
  try {
    return Response.json(
      await recordPresence({
        workspaceId,
        userId: resolved.context.user.id,
        contextType: parsed.data.contextType,
        contextId: parsed.data.contextId,
        route: parsed.data.route ?? null,
        visible: parsed.data.visible
      })
    );
  } catch (error) {
    return activityErrorResponse(error);
  }
}

export const POST = withApiCorrelation(POSTHandler);
