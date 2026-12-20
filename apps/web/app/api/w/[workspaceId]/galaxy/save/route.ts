import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { saveGalaxyPaperToLibrary } from "@/lib/galaxy/graph-service";
import { isSafeGalaxyId } from "@/lib/galaxy/navigation";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string }> };

const NO_STORE = { "cache-control": "no-store" };

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = jsonBody.value as { paperId?: unknown } | null;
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

export const POST = withApiCorrelation(POSTHandler);
