import { resolveApiWorkspace } from "@/lib/api-workspace";
import { websiteErrorResponse } from "@/lib/websites/http";
import { getWebsiteDetail, updateWebsiteResourceType } from "@/lib/websites/service";

type Params = { params: Promise<{ workspaceId: string; websiteId: string }> };

export async function GET(request: Request, { params }: Params) {
  const { workspaceId, websiteId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  const snapshotId = new URL(request.url).searchParams.get("snapshotId");
  try {
    const detail = await getWebsiteDetail({
      workspaceId,
      userId: resolved.context.user.id,
      websiteId,
      ...(snapshotId ? { snapshotId } : {})
    });
    if (!detail) return Response.json({ error: "Website not found" }, { status: 404 });
    return Response.json({ website: detail }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return websiteErrorResponse(error);
  }
}

export async function PATCH(request: Request, { params }: Params) {
  const { workspaceId, websiteId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const body = (await request.json().catch(() => null)) as { resourceType?: unknown } | null;
  if (!body || typeof body.resourceType !== "string") {
    return Response.json({ error: "resourceType is required" }, { status: 400 });
  }
  try {
    await updateWebsiteResourceType({ workspaceId, websiteId, resourceType: body.resourceType });
    const detail = await getWebsiteDetail({ workspaceId, userId: resolved.context.user.id, websiteId });
    return Response.json({ website: detail }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return websiteErrorResponse(error);
  }
}
