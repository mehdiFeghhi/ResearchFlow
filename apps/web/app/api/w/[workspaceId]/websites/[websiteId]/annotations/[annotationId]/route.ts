import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { websiteErrorResponse } from "@/lib/websites/http";
import { deleteWebsiteAnnotation } from "@/lib/websites/service";

async function DELETEHandler(_request: Request, { params }: { params: Promise<{ workspaceId: string; websiteId: string; annotationId: string }> }) {
  const { workspaceId, websiteId, annotationId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  try {
    await deleteWebsiteAnnotation({ workspaceId, websiteId, annotationId, userId: resolved.context.user.id });
    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return websiteErrorResponse(error);
  }
}

export const DELETE = withApiCorrelation(DELETEHandler);
