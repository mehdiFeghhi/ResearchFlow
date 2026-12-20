import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import {
  JOURNEY_DESCRIPTION_MAX,
  JOURNEY_NAME_MAX,
  canCreateJourney,
  canViewJourney
} from "@paper-viewer/core/journey";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  createJourney,
  journeyErrorResponse,
  listJourneys
} from "@/lib/journey";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string }> };

const createSchema = z
  .object({
    name: z.string().trim().min(1).max(JOURNEY_NAME_MAX),
    description: z.string().trim().max(JOURNEY_DESCRIPTION_MAX).nullable().optional()
  })
  .strict();

async function GETHandler(_request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  if (!canViewJourney(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const journeys = await listJourneys({
    workspaceId,
    viewer: { id: resolved.context.user.id, role: resolved.context.role },
    workspaceWritable: resolved.context.writable
  });
  return Response.json({ journeys });
}

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (!canCreateJourney(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = createSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", code: "INVALID_INPUT" },
      { status: 400 }
    );
  }
  try {
    const journey = await createJourney({
      workspaceId,
      actor: {
        id: resolved.context.user.id,
        email: resolved.context.user.email,
        name: resolved.context.user.name
      },
      name: parsed.data.name,
      ...(parsed.data.description === undefined ? {} : { description: parsed.data.description })
    });
    return Response.json({ journey }, { status: 201 });
  } catch (error) {
    return journeyErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const POST = withApiCorrelation(POSTHandler);
