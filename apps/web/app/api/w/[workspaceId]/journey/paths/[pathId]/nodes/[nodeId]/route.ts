import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { JOURNEY_NODE_STATUSES, canCreateJourneyPath } from "@paper-viewer/core/journey";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  journeyErrorResponse,
  removeJourneyNode,
  updateJourneyNodeStatus
} from "@/lib/journey";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; pathId: string; nodeId: string }> };

const statusSchema = z
  .object({
    status: z.enum(JOURNEY_NODE_STATUSES)
  })
  .strict();

async function PATCHHandler(request: Request, { params }: Params) {
  const { workspaceId, pathId, nodeId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (!canCreateJourneyPath(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = statusSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }

  try {
    const node = await updateJourneyNodeStatus({
      workspaceId,
      actor: {
        id: resolved.context.user.id,
        email: resolved.context.user.email,
        name: resolved.context.user.name
      },
      pathId,
      nodeId,
      status: parsed.data.status
    });
    return Response.json({ node });
  } catch (error) {
    return journeyErrorResponse(error);
  }
}

async function DELETEHandler(_request: Request, { params }: Params) {
  const { workspaceId, pathId, nodeId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (!canCreateJourneyPath(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    await removeJourneyNode({
      workspaceId,
      actor: {
        id: resolved.context.user.id,
        email: resolved.context.user.email,
        name: resolved.context.user.name
      },
      pathId,
      nodeId
    });
    return Response.json({ ok: true });
  } catch (error) {
    return journeyErrorResponse(error);
  }
}

export const PATCH = withApiCorrelation(PATCHHandler);
export const DELETE = withApiCorrelation(DELETEHandler);
