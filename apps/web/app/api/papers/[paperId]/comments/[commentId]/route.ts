import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { z } from "zod";
import { canModifyComment } from "@paper-viewer/core/permissions";
import { effectiveCommentVisibility, visibleCommentWhere } from "@paper-viewer/core/visibility";
import { requireCurrentUser, type CurrentUser } from "@/lib/auth";
import { recordContributionActivity } from "@/lib/background/activities";
import { libraryResourceReadScopeWhere } from "@/lib/library-access";
import { canMutatePaperForUser } from "@/lib/paper-access";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

const updateCommentSchema = z.object({
  body: z.string().min(1).max(5000)
});

const commentInclude = {
  author: { select: { id: true, email: true, name: true } }
};

async function resolveCurrentUser(): Promise<CurrentUser | null> {
  try {
    return await requireCurrentUser();
  } catch {
    return null;
  }
}

/**
 * P3-T02-R1: a comment attached to another member's PERSONAL annotation is not
 * a readable resource for this viewer, so the direct-id lookup is scoped by the
 * central predicate in SQL. Hidden, missing and cross-workspace rows all read
 * as `null` and therefore produce the same 404 — no existence oracle and no
 * OWNER/ADMIN visibility override. Moderation permissions are still checked
 * afterwards, but only for rows the viewer is allowed to read in the first place.
 *
 * `_count.replies` is the direct-reply count used by the delete response; it is
 * filtered by the same predicate so a reply in an inaccessible thread can never
 * contribute to a derived count. Deeper descendants go with the parent through
 * the self-referential cascade.
 */
async function findComment(
  commentId: string,
  workspaceId: string,
  paperId: string,
  viewerId: string
) {
  return prisma.comment.findFirst({
    where: {
      id: commentId,
      workspaceId,
      paperId,
      workspacePaper: { libraryResource: { is: libraryResourceReadScopeWhere(viewerId) } },
      ...visibleCommentWhere(viewerId)
    },
    include: {
      // P3-T03: load the thread's visibility for the moderation decision. This
      // is the same relation the read predicate uses, so it cannot widen access.
      annotation: { select: { visibility: true } },
      _count: {
        select: { replies: { where: visibleCommentWhere(viewerId) } }
      }
    }
  });
}

async function PATCHHandler(
  request: Request,
  { params }: { params: Promise<{ paperId: string; commentId: string }> }
) {
  const user = await resolveCurrentUser();
  if (!user) {
    return Response.json({ error: "Authentication required" }, { status: 401 });
  }

  const { paperId, commentId } = await params;
  if (!(await canMutatePaperForUser(user.id, user.workspaceId, paperId))) {
    return Response.json({ error: "Comment not found" }, { status: 404 });
  }
  const comment = await findComment(commentId, user.workspaceId, paperId, user.id);
  if (!comment) {
    return Response.json({ error: "Comment not found" }, { status: 404 });
  }

  // Authors manage their own comments; admins and owners may moderate only
  // WORKSPACE comments (P0 §5 row 2). Visibility is enforced by the lookup
  // above; the effective thread visibility here narrows moderation as well.
  if (
    !canModifyComment(
      user.role,
      comment.authorId === user.id,
      effectiveCommentVisibility(comment)
    )
  ) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = updateCommentSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Invalid comment body" }, { status: 400 });
  }

  const visibility = effectiveCommentVisibility(comment);
  // P3-T04: update and WORKSPACE-only activity are atomic; no body text is
  // written to the event metadata.
  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.comment.update({
      where: { id: commentId },
      data: { body: parsed.data.body },
      include: commentInclude
    });
    if (visibility === "WORKSPACE") {
      await recordContributionActivity(tx, {
        workspaceId: user.workspaceId,
        actorId: user.id,
        type: "COMMENT_UPDATED",
        resourceType: "comment",
        resourceId: commentId,
        metadata: {
          paperId: comment.paperId,
          ...(comment.annotationId ? { annotationId: comment.annotationId } : {}),
          ...(comment.parentId ? { parentId: comment.parentId } : {})
        }
      });
    }
    return row;
  });

  return Response.json({ comment: updated });
}

async function DELETEHandler(
  _request: Request,
  { params }: { params: Promise<{ paperId: string; commentId: string }> }
) {
  const user = await resolveCurrentUser();
  if (!user) {
    return Response.json({ error: "Authentication required" }, { status: 401 });
  }

  const { paperId, commentId } = await params;
  if (!(await canMutatePaperForUser(user.id, user.workspaceId, paperId))) {
    return Response.json({ error: "Comment not found" }, { status: 404 });
  }
  const comment = await findComment(commentId, user.workspaceId, paperId, user.id);
  if (!comment) {
    return Response.json({ error: "Comment not found" }, { status: 404 });
  }

  if (
    !canModifyComment(
      user.role,
      comment.authorId === user.id,
      effectiveCommentVisibility(comment)
    )
  ) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  // P3-T04: deletion and WORKSPACE-only activity are atomic. Cascaded replies
  // are not separately emitted; the user's mutation is this one comment.
  const visibility = effectiveCommentVisibility(comment);
  await prisma.$transaction(async (tx) => {
    await tx.comment.delete({ where: { id: commentId } });
    if (visibility === "WORKSPACE") {
      await recordContributionActivity(tx, {
        workspaceId: user.workspaceId,
        actorId: user.id,
        type: "COMMENT_DELETED",
        resourceType: "comment",
        resourceId: commentId,
        metadata: {
          paperId: comment.paperId,
          ...(comment.annotationId ? { annotationId: comment.annotationId } : {}),
          ...(comment.parentId ? { parentId: comment.parentId } : {})
        }
      });
    }
  });

  return Response.json({ ok: true, deletedReplies: comment._count.replies });
}

export const PATCH = withApiCorrelation(PATCHHandler);
export const DELETE = withApiCorrelation(DELETEHandler);
