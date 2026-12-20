import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  deleteGalaxyExploration,
  touchGalaxyExploration
} from "@/lib/galaxy/graph-service";
import { isSafeGalaxyId } from "@/lib/galaxy/navigation";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; sessionId: string }> };

const NO_STORE = { "cache-control": "no-store" };

async function PATCHHandler(request: Request, { params }: Params) {
  const { workspaceId, sessionId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (!isSafeGalaxyId(sessionId)) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = jsonBody.value as {
    focalPaperId?: unknown;
    expandedPaperIds?: unknown;
    filters?: unknown;
  } | null;
  const focalPaperId =
    typeof body?.focalPaperId === "string" && isSafeGalaxyId(body.focalPaperId)
      ? body.focalPaperId
      : undefined;
  const expandedPaperIds = Array.isArray(body?.expandedPaperIds)
    ? body.expandedPaperIds
        .filter((id): id is string => typeof id === "string" && isSafeGalaxyId(id))
        .slice(0, 200)
    : undefined;
  const filters =
    body?.filters && typeof body.filters === "object" && !Array.isArray(body.filters)
      ? (body.filters as Record<string, unknown>)
      : undefined;
  const session = await touchGalaxyExploration({
    workspaceId,
    userId: resolved.context.user.id,
    explorationId: sessionId,
    ...(focalPaperId ? { focalPaperId } : {}),
    ...(expandedPaperIds ? { expandedPaperIds } : {}),
    ...(filters !== undefined ? { filters } : {})
  });
  if (!session) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ session }, { headers: NO_STORE });
}

async function DELETEHandler(_request: Request, { params }: Params) {
  const { workspaceId, sessionId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (!isSafeGalaxyId(sessionId)) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  const ok = await deleteGalaxyExploration({
    workspaceId,
    userId: resolved.context.user.id,
    explorationId: sessionId
  });
  if (!ok) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ ok: true }, { headers: NO_STORE });
}

export const PATCH = withApiCorrelation(PATCHHandler);
export const DELETE = withApiCorrelation(DELETEHandler);
