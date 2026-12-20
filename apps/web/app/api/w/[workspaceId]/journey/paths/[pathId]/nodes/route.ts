import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import {
  JOURNEY_ENTITY_TYPES,
  canCreateJourneyPath,
  canViewJourney
} from "@paper-viewer/core/journey";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  JOURNEY_NODE_PAGE_MAX,
  addJourneyNode,
  journeyErrorResponse,
  listJourneyPathNodes
} from "@/lib/journey";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; pathId: string }> };

const addSchema = z
  .object({
    entityType: z.enum(JOURNEY_ENTITY_TYPES),
    entityId: z.string().trim().min(1).max(200)
  })
  .strict();

const pageQuerySchema = z
  .object({
    cursor: z.string().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(JOURNEY_NODE_PAGE_MAX).optional(),
    entityType: z.enum(JOURNEY_ENTITY_TYPES).optional(),
    entityId: z.string().trim().min(1).max(200).optional()
  })
  .refine((value) => (value.entityType === undefined) === (value.entityId === undefined), {
    message: "entityType and entityId must be provided together"
  })
  .refine((value) => !(value.cursor && value.entityType), {
    message: "cursor and entity focus cannot be combined"
  });

async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId, pathId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  if (!canViewJourney(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const url = new URL(request.url);
  const parsed = pageQuerySchema.safeParse({
    cursor: url.searchParams.get("cursor") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined,
    entityType: url.searchParams.get("entityType") ?? undefined,
    entityId: url.searchParams.get("entityId") ?? undefined
  });
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", code: "INVALID_INPUT" },
      { status: 400 }
    );
  }

  try {
    const page = await listJourneyPathNodes({
      workspaceId,
      viewer: {
        id: resolved.context.user.id,
        role: resolved.context.role
      },
      workspaceWritable: resolved.context.writable,
      pathId,
      ...(parsed.data.cursor ? { cursor: parsed.data.cursor } : {}),
      ...(parsed.data.limit ? { limit: parsed.data.limit } : {}),
      ...(parsed.data.entityType && parsed.data.entityId
        ? {
            focus: {
              entityType: parsed.data.entityType,
              entityId: parsed.data.entityId
            }
          }
        : {})
    });
    return Response.json(page);
  } catch (error) {
    return journeyErrorResponse(error);
  }
}

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId, pathId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (!canCreateJourneyPath(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = addSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }

  try {
    const result = await addJourneyNode({
      workspaceId,
      actor: {
        id: resolved.context.user.id,
        email: resolved.context.user.email,
        name: resolved.context.user.name
      },
      pathId,
      entityType: parsed.data.entityType,
      entityId: parsed.data.entityId
    });
    return Response.json(result, { status: result.created ? 201 : 200 });
  } catch (error) {
    return journeyErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const POST = withApiCorrelation(POSTHandler);
