import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { z } from "zod";
import { canDeleteAnnotation } from "@paper-viewer/core/permissions";
import { visibleAnnotationWhere, visibleCommentWhere } from "@paper-viewer/core/visibility";
import { requireCurrentUser, type CurrentUser } from "@/lib/auth";
import { annotationInclude, toAnnotationView } from "@/lib/annotation-view";
import { libraryResourceReadScopeWhere } from "@/lib/library-access";
import { canMutatePaperForUser } from "@/lib/paper-access";
import { recordContributionActivity } from "@/lib/background/activities";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";
import { SMALL_FORM_MAX_BYTES } from "@/lib/http/body-limits";

const updateAnnotationSchema = z.object({
  labelIds: z.array(z.string()).max(10)
});

async function resolveCurrentUser(): Promise<CurrentUser | null> {
  try {
    return await requireCurrentUser();
  } catch {
    return null;
  }
}

/**
 * P3-T02-R1: the direct-id lookup is scoped by the central predicate in SQL, so
 * another member's PERSONAL annotation reads as `null` for members, admins and
 * owners alike (D-02a). Hidden, missing and cross-workspace rows are all treated
 * identically by the callers, which return a uniform 404.
 *
 * The derived comment count is filtered by the comment predicate too: a reply
 * always inherits its thread's annotationId, so a visible annotation's whole
 * thread remains countable while hidden content can never inflate the count.
 */
async function findAnnotation(
  annotationId: string,
  workspaceId: string,
  paperId: string,
  viewerId: string
) {
  return prisma.annotation.findFirst({
    where: {
      id: annotationId,
      workspaceId,
      paperId,
      workspacePaper: { libraryResource: { is: libraryResourceReadScopeWhere(viewerId) } },
      ...visibleAnnotationWhere(viewerId)
    },
    include: {
      _count: {
        select: { comments: { where: visibleCommentWhere(viewerId) } }
      }
    }
  });
}

async function PATCHHandler(
  request: Request,
  { params }: { params: Promise<{ paperId: string; annotationId: string }> }
) {
  const user = await resolveCurrentUser();
  if (!user) {
    return Response.json({ error: "Authentication required" }, { status: 401 });
  }

  const { paperId, annotationId } = await params;
  if (!(await canMutatePaperForUser(user.id, user.workspaceId, paperId))) {
    return Response.json({ error: "Annotation not found" }, { status: 404 });
  }
  const annotation = await findAnnotation(annotationId, user.workspaceId, paperId, user.id);
  if (!annotation) {
    return Response.json({ error: "Annotation not found" }, { status: 404 });
  }

  if (annotation.authorId !== user.id) {
    return Response.json({ error: "Only the author can edit labels" }, { status: 403 });
  }

  const jsonBody = await readJsonBody(request, { maxBytes: SMALL_FORM_MAX_BYTES });
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsedInput = updateAnnotationSchema.safeParse(jsonBody.value);
  if (!parsedInput.success) {
    return Response.json({ error: "Validation failed" }, { status: 400 });
  }
  const input = parsedInput.data;
  const labelIds = [...new Set(input.labelIds)];

  if (labelIds.length > 0) {
    const ownedLabelCount = await prisma.label.count({
      where: { id: { in: labelIds }, workspaceId: user.workspaceId, scope: "annotation" }
    });
    if (ownedLabelCount !== labelIds.length) {
      return Response.json({ error: "Invalid label" }, { status: 400 });
    }
  }

  // P3-T04: label rewrite, timestamp and WORKSPACE-only activity share one
  // transaction. A failure rolls all of them back, so no event is left behind.
  await prisma.$transaction(async (tx) => {
    await tx.annotationLabel.deleteMany({ where: { annotationId } });
    await tx.annotationLabel.createMany({
      data: labelIds.map((labelId, order) => ({ annotationId, labelId, order }))
    });
    // @updatedAt does not fire for an empty-data update, so set it explicitly.
    await tx.annotation.update({ where: { id: annotationId }, data: { updatedAt: new Date() } });
    if (annotation.visibility === "WORKSPACE") {
      await recordContributionActivity(tx, {
        workspaceId: user.workspaceId,
        actorId: user.id,
        type: "ANNOTATION_UPDATED",
        resourceType: "annotation",
        resourceId: annotationId,
        metadata: { paperId, annotationId, labelCount: labelIds.length }
      });
    }
  });

  // Re-read through the same SQL-level predicate as the authorization lookup,
  // so the response can never serialize a row outside the viewer's visibility.
  const updated = await prisma.annotation.findFirstOrThrow({
    where: {
      id: annotationId,
      workspaceId: user.workspaceId,
      paperId,
      ...visibleAnnotationWhere(user.id)
    },
    include: annotationInclude
  });

  return Response.json({ annotation: toAnnotationView(updated) });
}

async function DELETEHandler(
  _request: Request,
  { params }: { params: Promise<{ paperId: string; annotationId: string }> }
) {
  const user = await resolveCurrentUser();
  if (!user) {
    return Response.json({ error: "Authentication required" }, { status: 401 });
  }

  const { paperId, annotationId } = await params;
  if (!(await canMutatePaperForUser(user.id, user.workspaceId, paperId))) {
    return Response.json({ error: "Annotation not found" }, { status: 404 });
  }
  const annotation = await findAnnotation(annotationId, user.workspaceId, paperId, user.id);
  if (!annotation) {
    return Response.json({ error: "Annotation not found" }, { status: 404 });
  }

  // P3-T03: the author always deletes their own annotation; OWNER/ADMIN
  // moderate WORKSPACE annotations only. PERSONAL rows are never overridable.
  if (!canDeleteAnnotation(user.role, annotation.authorId === user.id, annotation.visibility)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  // P3-T04: deletion and its WORKSPACE-only event are atomic. Cascaded comments
  // are not separately emitted — the user's mutation is this one annotation.
  await prisma.$transaction(async (tx) => {
    await tx.annotation.delete({ where: { id: annotationId } });
    if (annotation.visibility === "WORKSPACE") {
      await recordContributionActivity(tx, {
        workspaceId: user.workspaceId,
        actorId: user.id,
        type: "ANNOTATION_DELETED",
        resourceType: "annotation",
        resourceId: annotationId,
        metadata: { paperId, annotationId }
      });
    }
  });

  return Response.json({ ok: true, deletedComments: annotation._count.comments });
}

export const PATCH = withApiCorrelation(PATCHHandler);
export const DELETE = withApiCorrelation(DELETEHandler);
