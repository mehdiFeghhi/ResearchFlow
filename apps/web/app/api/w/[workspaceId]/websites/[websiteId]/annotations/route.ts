import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { websiteErrorResponse } from "@/lib/websites/http";
import { createWebsiteAnnotation, getWebsiteDetail } from "@/lib/websites/service";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; websiteId: string }> };

async function GETHandler(_request: Request, { params }: Params) {
  const { workspaceId, websiteId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  const detail = await getWebsiteDetail({ workspaceId, userId: resolved.context.user.id, websiteId });
  if (!detail) return Response.json({ error: "Website not found" }, { status: 404 });
  return Response.json({ annotations: detail.annotations }, { headers: { "cache-control": "no-store" } });
}

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId, websiteId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = jsonBody.value as Record<string, unknown> | null;
  if (!body || typeof body.quote !== "string") {
    return Response.json({ error: "quote is required", code: "INVALID_QUOTE" }, { status: 400 });
  }
  try {
    const annotation = await createWebsiteAnnotation({
      workspaceId,
      websiteId,
      actor: resolved.context.user,
      quote: body.quote,
      note: typeof body.note === "string" ? body.note : "",
      visibility: body.visibility === "WORKSPACE" ? "WORKSPACE" : "PERSONAL",
      snapshotId: typeof body.snapshotId === "string" ? body.snapshotId : null
    });
    return Response.json({ annotation }, { status: 201, headers: { "cache-control": "no-store" } });
  } catch (error) {
    return websiteErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const POST = withApiCorrelation(POSTHandler);
