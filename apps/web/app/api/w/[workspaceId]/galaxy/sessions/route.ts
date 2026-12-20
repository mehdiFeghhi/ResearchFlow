import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  createGalaxyExploration,
  listGalaxyExplorations
} from "@/lib/galaxy/graph-service";
import { isSafeGalaxyId } from "@/lib/galaxy/navigation";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string }> };

const NO_STORE = { "cache-control": "no-store" };

async function GETHandler(_request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  const sessions = await listGalaxyExplorations({
    workspaceId,
    userId: resolved.context.user.id
  });
  return Response.json({ sessions }, { headers: NO_STORE });
}

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = jsonBody.value as {
    name?: unknown;
    focalPaperId?: unknown;
    expandedPaperIds?: unknown;
    filters?: unknown;
  } | null;
  const focalPaperId = typeof body?.focalPaperId === "string" ? body.focalPaperId.trim() : "";
  if (!isSafeGalaxyId(focalPaperId)) {
    return Response.json({ error: "Validation failed", code: "INVALID_PAPER_ID" }, { status: 400 });
  }
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 160) : "";
  if (!name) {
    return Response.json({ error: "Validation failed", code: "INVALID_NAME" }, { status: 400 });
  }
  const expandedPaperIds = Array.isArray(body?.expandedPaperIds)
    ? body.expandedPaperIds
        .filter((id): id is string => typeof id === "string" && isSafeGalaxyId(id))
        .slice(0, 200)
    : [];
  const filters =
    body?.filters && typeof body.filters === "object" && !Array.isArray(body.filters)
      ? (body.filters as Record<string, unknown>)
      : null;
  const created = await createGalaxyExploration({
    workspaceId,
    userId: resolved.context.user.id,
    name,
    focalPaperId,
    expandedPaperIds,
    filters
  });
  if ("ok" in created && !created.ok) {
    return Response.json({ error: created.error }, { status: created.status });
  }
  return Response.json({ session: created }, { status: 201, headers: NO_STORE });
}

export const GET = withApiCorrelation(GETHandler);
export const POST = withApiCorrelation(POSTHandler);
