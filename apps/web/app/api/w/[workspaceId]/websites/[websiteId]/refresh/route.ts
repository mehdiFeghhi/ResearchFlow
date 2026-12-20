import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { websiteErrorResponse } from "@/lib/websites/http";
import { refreshWebsite } from "@/lib/websites/service";

async function POSTHandler(_request: Request, { params }: { params: Promise<{ workspaceId: string; websiteId: string }> }) {
  const { workspaceId, websiteId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  try {
    const detail = await refreshWebsite({ workspaceId, actor: resolved.context.user, websiteId });
    return Response.json({ website: detail }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return websiteErrorResponse(error);
  }
}

export const POST = withApiCorrelation(POSTHandler);
