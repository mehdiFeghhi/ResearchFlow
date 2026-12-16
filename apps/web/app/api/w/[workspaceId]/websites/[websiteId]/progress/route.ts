import { resolveApiWorkspace } from "@/lib/api-workspace";
import { websiteErrorResponse } from "@/lib/websites/http";
import { saveWebsiteReadingProgress } from "@/lib/websites/service";

export async function PUT(request: Request, { params }: { params: Promise<{ workspaceId: string; websiteId: string }> }) {
  const { workspaceId, websiteId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const body = (await request.json().catch(() => null)) as { progress?: unknown; scrollOffset?: unknown; snapshotId?: unknown } | null;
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
