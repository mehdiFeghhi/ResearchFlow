import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { websiteErrorResponse } from "@/lib/websites/http";
import { saveWebsiteReadingProgress } from "@/lib/websites/service";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

async function PUTHandler(request: Request, { params }: { params: Promise<{ workspaceId: string; websiteId: string }> }) {
  const { workspaceId, websiteId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = jsonBody.value as { progress?: unknown; scrollOffset?: unknown; snapshotId?: unknown } | null;
  try {
    const state = await saveWebsiteReadingProgress({
      workspaceId,
      websiteId,
      userId: resolved.context.user.id,
      progress: typeof body?.progress === "number" ? body.progress : Number.NaN,
      scrollOffset: typeof body?.scrollOffset === "number" ? body.scrollOffset : Number.NaN,
      snapshotId: typeof body?.snapshotId === "string" ? body.snapshotId : null
    });
    return Response.json({ state }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return websiteErrorResponse(error);
  }
}

export const PUT = withApiCorrelation(PUTHandler);
