import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import {
  JOURNEY_ENTITY_TYPES,
  JOURNEY_LAYOUT_MAX_RADIUS,
  canEditJourneyLayout,
  canViewJourney
} from "@paper-viewer/core/journey";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  journeyErrorResponse,
  resetJourneyLayout,
  saveJourneyLayout
} from "@/lib/journey";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; journeyId: string }> };

const scopeSchema = z.enum(["shared", "personal"]);

const saveSchema = z
  .object({
    scope: scopeSchema,
    positions: z
      .array(
        z
          .object({
            entityType: z.enum(JOURNEY_ENTITY_TYPES),
            entityId: z.string().trim().min(1).max(200),
            x: z.number().finite().min(-JOURNEY_LAYOUT_MAX_RADIUS).max(JOURNEY_LAYOUT_MAX_RADIUS),
            z: z.number().finite().min(-JOURNEY_LAYOUT_MAX_RADIUS).max(JOURNEY_LAYOUT_MAX_RADIUS),
            expectedVersion: z.number().int().min(0).nullable().optional()
          })
          .strict()
      )
      .min(1)
      .max(500)
  })
  .strict();

async function PUTHandler(request: Request, { params }: Params) {
  const { workspaceId, journeyId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (
    !canViewJourney(resolved.context.role) ||
    !canEditJourneyLayout(resolved.context.role, resolved.context.writable)
  ) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = saveSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", code: "INVALID_INPUT" },
      { status: 400 }
    );
  }
  try {
    const layout = await saveJourneyLayout({
      workspaceId,
      journeyId,
      scope: parsed.data.scope,
      viewer: { id: resolved.context.user.id, role: resolved.context.role },
      workspaceWritable: resolved.context.writable,
      actor: {
        id: resolved.context.user.id,
        email: resolved.context.user.email,
        name: resolved.context.user.name
      },
      positions: parsed.data.positions
    });
    return Response.json({ layout });
  } catch (error) {
    return journeyErrorResponse(error);
  }
}

async function DELETEHandler(request: Request, { params }: Params) {
  const { workspaceId, journeyId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (
    !canViewJourney(resolved.context.role) ||
    !canEditJourneyLayout(resolved.context.role, resolved.context.writable)
  ) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const url = new URL(request.url);
  const scopeParsed = scopeSchema.safeParse(url.searchParams.get("scope") ?? "shared");
  if (!scopeParsed.success) {
    return Response.json(
      { error: "Validation failed", code: "INVALID_INPUT" },
      { status: 400 }
    );
  }
  const entityType = url.searchParams.get("entityType")?.trim() || undefined;
  const entityId = url.searchParams.get("entityId")?.trim() || undefined;
  try {
    const layout = await resetJourneyLayout({
      workspaceId,
      journeyId,
      scope: scopeParsed.data,
      viewer: { id: resolved.context.user.id, role: resolved.context.role },
      workspaceWritable: resolved.context.writable,
      actor: {
        id: resolved.context.user.id,
        email: resolved.context.user.email,
        name: resolved.context.user.name
      },
      ...(entityType ? { entityType } : {}),
      ...(entityId ? { entityId } : {})
    });
    return Response.json({ layout });
  } catch (error) {
    return journeyErrorResponse(error);
  }
}

export const PUT = withApiCorrelation(PUTHandler);
export const DELETE = withApiCorrelation(DELETEHandler);
