import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  createLibraryProjectReference,
  libraryReferenceErrorResponse
} from "@/lib/library-references";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; resourceId: string }> };

const createSchema = z.object({ projectId: z.string().trim().min(1).max(200) }).strict();

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId, resourceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = createSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }

  try {
    const result = await createLibraryProjectReference({
      userId: resolved.context.user.id,
      workspaceId,
      resourceId,
      targetId: parsed.data.projectId
    });
    return Response.json(result, { status: result.created ? 201 : 200 });
  } catch (error) {
    return libraryReferenceErrorResponse(error);
  }
}

export const POST = withApiCorrelation(POSTHandler);
