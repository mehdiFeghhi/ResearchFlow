import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import {
  JOURNEY_ENTITY_TYPES,
  canViewJourney,
  isJourneyEntityType
} from "@paper-viewer/core/journey";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { journeyErrorResponse, listJourneyCandidates } from "@/lib/journey";

type Params = { params: Promise<{ workspaceId: string }> };

const querySchema = z.object({
  type: z.enum(JOURNEY_ENTITY_TYPES),
  q: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional()
});

async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  if (!canViewJourney(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const url = new URL(request.url);
  const parsed = querySchema.safeParse({
    type: url.searchParams.get("type") ?? undefined,
    q: url.searchParams.get("q") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined
  });
  if (!parsed.success || !isJourneyEntityType(parsed.data.type)) {
    return Response.json({ error: "Validation failed" }, { status: 400 });
  }

  try {
    const candidates = await listJourneyCandidates({
      workspaceId,
      viewerId: resolved.context.user.id,
      entityType: parsed.data.type,
      ...(parsed.data.q === undefined ? {} : { query: parsed.data.q }),
      ...(parsed.data.limit === undefined ? {} : { limit: parsed.data.limit })
    });
    return Response.json({ candidates });
  } catch (error) {
    return journeyErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
