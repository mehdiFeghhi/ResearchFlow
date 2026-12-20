import { withApiCorrelation } from "@/lib/logging/http";
import { canViewJourney } from "@paper-viewer/core/journey";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  JOURNEY_NODE_PAGE_MAX,
  journeyErrorResponse,
  listJourneySnapshot
} from "@/lib/journey";

type Params = { params: Promise<{ workspaceId: string }> };

async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  if (!canViewJourney(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const url = new URL(request.url);
  const archivedParam = url.searchParams.get("includeArchived");
  const includeArchived = archivedParam === "true" || archivedParam === "1";
  const nodeLimitParam = url.searchParams.get("nodeLimit");
  const nodeLimit = nodeLimitParam === null ? undefined : Number(nodeLimitParam);
  if (
    nodeLimit !== undefined &&
    (!Number.isInteger(nodeLimit) ||
      nodeLimit < 1 ||
      nodeLimit > JOURNEY_NODE_PAGE_MAX)
  ) {
    return Response.json(
      { error: "Validation failed", code: "INVALID_INPUT" },
      { status: 400 }
    );
  }

  const journeyIdParam = url.searchParams.get("journeyId")?.trim() || undefined;
  const layoutScope = url.searchParams.get("layout") === "personal" ? "personal" : "shared";

  try {
    const snapshot = await listJourneySnapshot({
      workspaceId,
      viewer: { id: resolved.context.user.id, role: resolved.context.role },
      workspaceWritable: resolved.context.writable,
      includeArchived,
      ...(journeyIdParam ? { journeyId: journeyIdParam } : {}),
      layoutScope,
      ...(nodeLimit === undefined ? {} : { nodeLimit })
    });
    return Response.json(snapshot);
  } catch (error) {
    return journeyErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
