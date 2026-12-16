import { resolveApiWorkspace } from "@/lib/api-workspace";
import { saveGalaxyPaperToLibrary } from "@/lib/galaxy/graph-service";
import { isSafeGalaxyId } from "@/lib/galaxy/navigation";

type Params = { params: Promise<{ workspaceId: string }> };

const NO_STORE = { "cache-control": "no-store" };

export async function POST(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;

  const body = (await request.json().catch(() => null)) as { paperId?: unknown } | null;
  const paperId = typeof body?.paperId === "string" ? body.paperId.trim() : "";
  if (!isSafeGalaxyId(paperId)) {
    return Response.json({ error: "Validation failed", code: "INVALID_PAPER_ID" }, { status: 400 });
  }
  const result = await saveGalaxyPaperToLibrary({
    workspaceId,
    userId: resolved.context.user.id,
    paperId
  });
  if (!result.ok) {
    return Response.json(
      { error: result.error, ...(result.code ? { code: result.code } : {}) },
      { status: result.status, headers: NO_STORE }
    );
  }
  return Response.json(result, { headers: NO_STORE });
}
