import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { websiteErrorResponse } from "@/lib/websites/http";
import { assertWebsiteForSession } from "@/lib/websites/session-http";
import {
  getWebsiteSessionInfo,
  revokeWebsiteSession,
  saveWebsiteSession
} from "@/lib/websites/sessions";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; websiteId: string }> };

async function GETHandler(_request: Request, { params }: Params) {
  const { workspaceId, websiteId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  try {
    const resource = await assertWebsiteForSession(workspaceId, websiteId);
    const session = await getWebsiteSessionInfo({
      workspaceId,
      userId: resolved.context.user.id,
      normalizedUrl: resource.normalizedUrl
    });
    return Response.json({ session }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return websiteErrorResponse(error);
  }
}

async function PUTHandler(request: Request, { params }: Params) {
  const { workspaceId, websiteId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = jsonBody.value as { headerName?: unknown; value?: unknown } | null;
  try {
    const resource = await assertWebsiteForSession(workspaceId, websiteId);
    const session = await saveWebsiteSession({
      workspaceId,
      userId: resolved.context.user.id,
      normalizedUrl: resource.normalizedUrl,
      headerNameRaw: body?.headerName,
      valueRaw: body?.value,
      actor: resolved.context.user
    });
    return Response.json({ session }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return websiteErrorResponse(error);
  }
}

async function DELETEHandler(_request: Request, { params }: Params) {
  const { workspaceId, websiteId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  try {
    const resource = await assertWebsiteForSession(workspaceId, websiteId);
    await revokeWebsiteSession({
      workspaceId,
      userId: resolved.context.user.id,
      normalizedUrl: resource.normalizedUrl,
      actor: resolved.context.user
    });
    const session = await getWebsiteSessionInfo({
      workspaceId,
      userId: resolved.context.user.id,
      normalizedUrl: resource.normalizedUrl
    });
    return Response.json({ session }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return websiteErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const PUT = withApiCorrelation(PUTHandler);
export const DELETE = withApiCorrelation(DELETEHandler);
