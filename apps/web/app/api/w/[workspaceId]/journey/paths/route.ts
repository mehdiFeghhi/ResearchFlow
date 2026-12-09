import { z } from "zod";
import { JOURNEY_PATH_NAME_MAX, canCreateJourneyPath } from "@paper-viewer/core/journey";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { createJourneyPath, journeyErrorResponse } from "@/lib/journey";

type Params = { params: Promise<{ workspaceId: string }> };

const createSchema = z
  .object({
    name: z.string().trim().min(1).max(JOURNEY_PATH_NAME_MAX)
  })
  .strict();

export async function POST(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (!canCreateJourneyPath(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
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
      name: parsed.data.name
    });
    return Response.json({ path }, { status: 201 });
  } catch (error) {
    return journeyErrorResponse(error);
  }
}
