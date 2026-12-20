import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import {
  JOURNEY_COLOR_KEYS,
  JOURNEY_PATH_NAME_MAX,
  canCreateJourneyPath
} from "@paper-viewer/core/journey";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { journeyErrorResponse, updateJourneyPath } from "@/lib/journey";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; pathId: string }> };

const updateSchema = z
  .object({
    name: z.string().trim().min(1).max(JOURNEY_PATH_NAME_MAX).optional(),
    colorKey: z.enum(JOURNEY_COLOR_KEYS).optional(),
    archived: z.boolean().optional()
  })
  .strict()
  .refine(
    (value) =>
      value.name !== undefined ||
      value.colorKey !== undefined ||
      value.archived !== undefined,
    { message: "At least one field is required" }
  );

async function PATCHHandler(request: Request, { params }: Params) {
  const { workspaceId, pathId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (!canCreateJourneyPath(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = updateSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }

  try {
    const path = await updateJourneyPath({
      workspaceId,
      actor: {
        id: resolved.context.user.id,
        email: resolved.context.user.email,
        name: resolved.context.user.name
      },
      pathId,
      ...(parsed.data.name === undefined ? {} : { name: parsed.data.name }),
      ...(parsed.data.colorKey === undefined ? {} : { colorKey: parsed.data.colorKey }),
      ...(parsed.data.archived === undefined ? {} : { archived: parsed.data.archived })
    });
    return Response.json({ path });
  } catch (error) {
    return journeyErrorResponse(error);
  }
}

export const PATCH = withApiCorrelation(PATCHHandler);
