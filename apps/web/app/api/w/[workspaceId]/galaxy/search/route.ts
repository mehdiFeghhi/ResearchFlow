import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { searchGalaxy } from "@/lib/galaxy/graph-service";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string }> };

const NO_STORE = { "cache-control": "no-store" };

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  // Search writes normalized/provider cache rows and audit events, so the
  // archived read-only workspace rule applies to this POST endpoint.
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = jsonBody.value as {
    query?: unknown;
    scope?: unknown;
    limit?: unknown;
  } | null;
  const query = typeof body?.query === "string" ? body.query.trim() : "";
  const scope = body?.scope;
  if (scope !== "library" && scope !== "scholarly") {
    return Response.json({ error: "Validation failed", code: "INVALID_SCOPE" }, { status: 400 });
  }
  if (!query || query.length > 300) {
    return Response.json({ error: "Validation failed", code: "INVALID_QUERY" }, { status: 400 });
  }
  const limitRaw = typeof body?.limit === "number" ? body.limit : undefined;
  const limit =
    limitRaw !== undefined && Number.isInteger(limitRaw) && limitRaw >= 1 && limitRaw <= 30
      ? limitRaw
      : undefined;

  const result = await searchGalaxy({
    workspaceId,
    userId: resolved.context.user.id,
    query,
    scope,
    ...(limit === undefined ? {} : { limit })
  });
  return Response.json(result, { headers: NO_STORE });
}

export const POST = withApiCorrelation(POSTHandler);
