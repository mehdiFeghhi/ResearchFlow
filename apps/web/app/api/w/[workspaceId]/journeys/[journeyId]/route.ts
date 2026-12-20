import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import {
  JOURNEY_DESCRIPTION_MAX,
  JOURNEY_NAME_MAX,
  canViewJourney
} from "@paper-viewer/core/journey";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { journeyErrorResponse, updateJourney } from "@/lib/journey";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; journeyId: string }> };

const updateSchema = z
  .object({
    name: z.string().trim().min(1).max(JOURNEY_NAME_MAX).optional(),
    description: z.string().trim().max(JOURNEY_DESCRIPTION_MAX).nullable().optional(),
    archived: z.boolean().optional()
  })
  .strict()
  .refine(
    (value) =>
      value.name !== undefined ||
      value.description !== undefined ||
      value.archived !== undefined,
    { message: "At least one field is required" }
  );

async function PATCHHandler(request: Request, { params }: Params) {
  const { workspaceId, journeyId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (!canViewJourney(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = updateSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", code: "INVALID_INPUT" },
      { status: 400 }
    );
  }
  try {
    const journey = await updateJourney({
      workspaceId,
      journeyId,
      viewer: { id: resolved.context.user.id, role: resolved.context.role },
      workspaceWritable: resolved.context.writable,
      actor: {
        id: resolved.context.user.id,
        email: resolved.context.user.email,
        name: resolved.context.user.name
      },
      ...(parsed.data.name === undefined ? {} : { name: parsed.data.name }),
      ...(parsed.data.description === undefined
        ? {}
        : { description: parsed.data.description }),
      ...(parsed.data.archived === undefined ? {} : { archived: parsed.data.archived })
    });
    return Response.json({ journey });
  } catch (error) {
    return journeyErrorResponse(error);
  }
}

export const PATCH = withApiCorrelation(PATCHHandler);
