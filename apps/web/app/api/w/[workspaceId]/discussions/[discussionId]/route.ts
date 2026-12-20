import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { DISCUSSION_BODY_MAX } from "@paper-viewer/core/discussions";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  deleteDiscussion,
  discussionErrorResponse,
  getDiscussion,
  updateDiscussion
} from "@/lib/discussions";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; discussionId: string }> };

const updateSchema = z
  .object({ body: z.string().trim().min(1).max(DISCUSSION_BODY_MAX) })
  .strict();

async function GETHandler(_request: Request, { params }: Params) {
  const { workspaceId, discussionId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  try {
    const discussion = await getDiscussion({
      workspaceId,
      viewerId: resolved.context.user.id,
      actorRole: resolved.context.role,
      discussionId
    });
    return Response.json({ discussion });
  } catch (error) {
    return discussionErrorResponse(error);
  }
}

async function PATCHHandler(request: Request, { params }: Params) {
  const { workspaceId, discussionId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = updateSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }
  try {
    const discussion = await updateDiscussion({
      workspaceId,
      discussionId,
      actor: { ...resolved.context.user, role: resolved.context.role },
      body: parsed.data.body
    });
    return Response.json({ discussion });
  } catch (error) {
    return discussionErrorResponse(error);
  }
}

async function DELETEHandler(_request: Request, { params }: Params) {
  const { workspaceId, discussionId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  try {
    const result = await deleteDiscussion({
      workspaceId,
      discussionId,
      actor: { ...resolved.context.user, role: resolved.context.role }
    });
    return Response.json(result);
  } catch (error) {
    return discussionErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const PATCH = withApiCorrelation(PATCHHandler);
export const DELETE = withApiCorrelation(DELETEHandler);
