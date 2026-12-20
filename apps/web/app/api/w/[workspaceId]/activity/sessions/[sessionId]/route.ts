import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  activityErrorResponse,
  parseNumber,
  updateSessionSchema,
  validationError
} from "@/lib/activity/api";
import {
  deleteActivity,
  getActivity,
  updateActivity
} from "@/lib/activity/service";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; sessionId: string }> };

async function GETHandler(_request: Request, { params }: Params) {
  const { workspaceId, sessionId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  try {
    return Response.json(
      await getActivity({
        workspaceId,
        viewer: resolved.context.user,
        role: resolved.context.role,
        sessionId
      })
    );
  } catch (error) {
    return activityErrorResponse(error);
  }
}

async function PATCHHandler(request: Request, { params }: Params) {
  const { workspaceId, sessionId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = updateSessionSchema.safeParse(jsonBody.value);
  if (!parsed.success) return validationError();
  const startedAt = parsed.data.startedAt ? new Date(parsed.data.startedAt) : undefined;
  const endedAt = parsed.data.endedAt ? new Date(parsed.data.endedAt) : undefined;
  if (
    (startedAt && Number.isNaN(startedAt.getTime())) ||
    (endedAt && Number.isNaN(endedAt.getTime()))
  ) {
    return validationError("Invalid timestamp.");
  }
  try {
    return Response.json(
      await updateActivity({
        workspaceId,
        viewer: resolved.context.user,
        role: resolved.context.role,
        sessionId,
        ...(parsed.data.version === undefined ? {} : { version: parsed.data.version }),
        input: {
          description: parsed.data.description,
          ...(startedAt ? { startedAt } : {}),
          ...(endedAt ? { endedAt } : {}),
          categoryId: parsed.data.categoryId,
          projectId: parsed.data.projectId,
          taskId: parsed.data.taskId,
          flaggedReason: parsed.data.flaggedReason
        }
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
  const url = new URL(request.url);
  try {
    await deleteActivity({
      workspaceId,
      viewer: resolved.context.user,
      role: resolved.context.role,
      sessionId,
      ...(parseNumber(url.searchParams.get("version")) === undefined
        ? {}
        : { version: parseNumber(url.searchParams.get("version"))! })
    });
    return new Response(null, { status: 204 });
  } catch (error) {
    return activityErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const PATCH = withApiCorrelation(PATCHHandler);
export const DELETE = withApiCorrelation(DELETEHandler);
