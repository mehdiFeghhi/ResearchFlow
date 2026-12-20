import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { getGalaxyNeighborhood } from "@/lib/galaxy/graph-service";
import { isSafeGalaxyId } from "@/lib/galaxy/navigation";

type Params = { params: Promise<{ workspaceId: string }> };

const NO_STORE = { "cache-control": "no-store" };

async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;

  const url = new URL(request.url);
  const paperId = url.searchParams.get("paperId")?.trim() ?? "";
  if (!isSafeGalaxyId(paperId)) {
    return Response.json({ error: "Validation failed", code: "INVALID_PAPER_ID" }, { status: 400 });
  }
  const portal = url.searchParams.get("portal") === "1";
  const limitParam = url.searchParams.get("limit");
  let limit: number | undefined;
  if (limitParam !== null) {
    const parsed = Number(limitParam);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 80) {
      return Response.json({ error: "Validation failed", code: "INVALID_LIMIT" }, { status: 400 });
    }
    limit = parsed;
  }

  const result = await getGalaxyNeighborhood({
    workspaceId,
    userId: resolved.context.user.id,
    paperId,
    portal,
    ...(limit === undefined ? {} : { limit })
  });
  if (!result.ok) {
    return Response.json({ error: "Paper not found" }, { status: 404 });
  }
  return Response.json(result.data, { headers: NO_STORE });
}

export const GET = withApiCorrelation(GETHandler);
