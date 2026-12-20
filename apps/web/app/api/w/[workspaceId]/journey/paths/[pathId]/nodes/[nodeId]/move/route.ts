import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { canCreateJourneyPath } from "@paper-viewer/core/journey";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { journeyErrorResponse, moveJourneyNode } from "@/lib/journey";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; pathId: string; nodeId: string }> };

const moveSchema = z
  .object({
    direction: z.enum(["up", "down"])
  })
  .strict();

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId, pathId, nodeId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (!canCreateJourneyPath(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = moveSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }

  try {
    await moveJourneyNode({
      workspaceId,
      actor: {
        id: resolved.context.user.id,
        email: resolved.context.user.email,
        name: resolved.context.user.name
      },
      pathId,
      nodeId,
      direction: parsed.data.direction
    });
    return Response.json({ ok: true });
  } catch (error) {
    return journeyErrorResponse(error);
  }
}

export const POST = withApiCorrelation(POSTHandler);
