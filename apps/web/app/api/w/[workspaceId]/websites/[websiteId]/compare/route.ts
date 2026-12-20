import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { websiteErrorResponse } from "@/lib/websites/http";
import { compareWebsiteSnapshots } from "@/lib/websites/service";

function versionParam(value: string | null): number | null {
  if (!value) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

async function GETHandler(request: Request, { params }: { params: Promise<{ workspaceId: string; websiteId: string }> }) {
  const { workspaceId, websiteId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  const url = new URL(request.url);
  try {
    const comparison = await compareWebsiteSnapshots({
      workspaceId,
      websiteId,
      ...(versionParam(url.searchParams.get("from")) ? { fromVersion: versionParam(url.searchParams.get("from")) } : {}),
      ...(versionParam(url.searchParams.get("to")) ? { toVersion: versionParam(url.searchParams.get("to")) } : {})
    });
    return Response.json({ comparison }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return websiteErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
