import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { websiteErrorResponse } from "@/lib/websites/http";
import { addWebsite, listWebsites } from "@/lib/websites/service";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string }> };

async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  const query = new URL(request.url).searchParams.get("q") ?? undefined;
  const websites = await listWebsites(workspaceId, query);
  return Response.json({ websites }, { headers: { "cache-control": "no-store" } });
}

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = jsonBody.value as { url?: unknown } | null;
  if (!body || typeof body.url !== "string") {
    return Response.json({ error: "URL is required", code: "INVALID_URL" }, { status: 400 });
  }
  try {
    const result = await addWebsite({
      workspaceId,
      actor: resolved.context.user,
      url: body.url
    });
    return Response.json({ created: result.created, websiteId: result.websiteId, website: result.detail }, { status: result.created ? 201 : 200, headers: { "cache-control": "no-store" } });
  } catch (error) {
    return websiteErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const POST = withApiCorrelation(POSTHandler);
