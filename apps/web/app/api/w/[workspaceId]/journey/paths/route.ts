import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { JOURNEY_PATH_NAME_MAX, canCreateJourneyPath } from "@paper-viewer/core/journey";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { createJourneyPath, journeyErrorResponse, listJourneySnapshot } from "@/lib/journey";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string }> };

const createSchema = z
  .object({
    name: z.string().trim().min(1).max(JOURNEY_PATH_NAME_MAX),
    journeyId: z.string().trim().min(1).max(200).optional()
  })
  .strict();

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (!canCreateJourneyPath(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = createSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }

  try {
    const path = await createJourneyPath({
      workspaceId,
      actor: {
        id: resolved.context.user.id,
        email: resolved.context.user.email,
        name: resolved.context.user.name
      },
      name: parsed.data.name,
      ...(parsed.data.journeyId ? { journeyId: parsed.data.journeyId } : {})
    });
    return Response.json({ path }, { status: 201 });
  } catch (error) {
    return journeyErrorResponse(error);
  }
}

async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  if (!canCreateJourneyPath(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const url = new URL(request.url);
  const journeyIdParam = url.searchParams.get("journeyId")?.trim() || undefined;
  try {
    const snapshot = await listJourneySnapshot({
      workspaceId,
      viewer: { id: resolved.context.user.id, role: resolved.context.role },
      workspaceWritable: resolved.context.writable,
      includeArchived: true,
      ...(journeyIdParam ? { journeyId: journeyIdParam } : {})
    });
    return Response.json({ journey: snapshot.journey, paths: snapshot.paths });
  } catch (error) {
    return journeyErrorResponse(error);
  }
}

export const POST = withApiCorrelation(POSTHandler);
export const GET = withApiCorrelation(GETHandler);
