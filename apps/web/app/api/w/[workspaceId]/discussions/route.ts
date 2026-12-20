import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import {
  DISCUSSION_ANCHOR_TYPES,
  DISCUSSION_BODY_MAX,
  DISCUSSION_QUOTED_TEXT_MAX
} from "@paper-viewer/core/discussions";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  createDiscussion,
  discussionErrorResponse,
  listDiscussions,
  parseDiscussionQuery
} from "@/lib/discussions";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string }> };

const createSchema = z
  .object({
    anchorType: z.enum(DISCUSSION_ANCHOR_TYPES),
    anchorId: z.string().trim().min(1).max(200),
    body: z.string().trim().min(1).max(DISCUSSION_BODY_MAX),
    parentId: z.string().trim().min(1).max(200).nullable().optional(),
    pageNumber: z.number().int().positive().nullable().optional(),
    quotedText: z.string().max(DISCUSSION_QUOTED_TEXT_MAX).nullable().optional()
  })
  .strict();

async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  try {
    const filters = parseDiscussionQuery(new URL(request.url));
    const page = await listDiscussions({
      workspaceId,
      viewerId: resolved.context.user.id,
      actorRole: resolved.context.role,
      filters
    });
    return Response.json(page);
  } catch (error) {
    return discussionErrorResponse(error);
  }
}

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = createSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }
  try {
    const discussion = await createDiscussion({
      workspaceId,
      actor: { ...resolved.context.user, role: resolved.context.role },
      ...parsed.data
    });
    return Response.json({ discussion }, { status: 201 });
  } catch (error) {
    return discussionErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const POST = withApiCorrelation(POSTHandler);
