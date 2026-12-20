import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { z } from "zod";
import {
  effectiveCommentVisibility,
  visibleAnnotationWhere,
  visibleCommentWhere
} from "@paper-viewer/core/visibility";
import { requireCurrentUser, type CurrentUser } from "@/lib/auth";
import { recordContributionActivity } from "@/lib/background/activities";
import { canMutatePaperForUser } from "@/lib/paper-access";
import { bodyErrorResponse, readFormDataBody, readJsonBody } from "@/lib/http/request-body";
import { SMALL_FORM_MAX_BYTES } from "@/lib/http/body-limits";

const commentSchema = z.object({
  body: z.string().min(1).max(5000),
  pageNumber: z.coerce.number().int().positive().optional(),
  quotedText: z.string().max(4000).optional(),
  parentId: z.string().optional(),
  annotationId: z.string().optional()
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

async function readRawInput(
  request: Request
): Promise<{ ok: true; value: Record<string, unknown> } | { ok: false; response: Response }> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const body = await readJsonBody(request, { maxBytes: SMALL_FORM_MAX_BYTES });
    if (!body.ok) return { ok: false, response: bodyErrorResponse(body) };
    return { ok: true, value: (body.value ?? {}) as Record<string, unknown> };
  }
  const body = await readFormDataBody(request, { maxBytes: SMALL_FORM_MAX_BYTES });
  if (!body.ok) return { ok: false, response: bodyErrorResponse(body) };
  return { ok: true, value: Object.fromEntries(body.value.entries()) };
}

async function POSTHandler(request: Request, { params }: { params: Promise<{ paperId: string }> }) {
  const user = await resolveCurrentUser();
  if (!user) {
    return Response.json({ error: "Authentication required" }, { status: 401 });
  }

  const { paperId } = await params;
  if (!(await canMutatePaperForUser(user.id, user.workspaceId, paperId))) {
    return Response.json({ error: "Paper not found" }, { status: 404 });
  }

  const rawResult = await readRawInput(request);
  if (!rawResult.ok) return rawResult.response;
  const raw = rawResult.value;
  const input = commentSchema.parse({
    ...raw,
    pageNumber: raw.pageNumber || undefined,
    quotedText: raw.quotedText || undefined,
    parentId: raw.parentId || undefined,
    annotationId: raw.annotationId || undefined
  });

  // A reply always carries its parent's exact annotationId (null included), so an
  // annotation's comment thread is fully identified by annotationId alone.
  let annotationId: string | null = input.annotationId ?? null;
  // P3-T04: the thread's effective visibility decides whether this mutation is
  // a workspace contribution. PERSONAL threads emit nothing.
  let threadVisibility: "PERSONAL" | "WORKSPACE" = "WORKSPACE";

  // P3-T02-R1: resolving a parent or an annotation is itself a protected read.
  // Both lookups are scoped by the central predicates in SQL, so a hidden
  // PERSONAL thread, a missing row and a cross-workspace row are all reported
  // identically — no existence oracle and no write into an inaccessible thread.
  if (input.parentId) {
    const parent = await prisma.comment.findFirst({
      where: {
        id: input.parentId,
        workspaceId: user.workspaceId,
        paperId,
        ...visibleCommentWhere(user.id)
      },
      include: { annotation: { select: { visibility: true } } }
    });
    if (!parent) {
      return Response.json({ error: "Invalid parent comment" }, { status: 400 });
    }
    if (input.annotationId && input.annotationId !== parent.annotationId) {
      return Response.json({ error: "Reply must stay in its parent's thread" }, { status: 400 });
    }
    annotationId = parent.annotationId;
    threadVisibility = effectiveCommentVisibility(parent);
  } else if (annotationId) {
    const annotation = await prisma.annotation.findFirst({
      where: {
        id: annotationId,
        workspaceId: user.workspaceId,
        paperId,
        ...visibleAnnotationWhere(user.id)
      }
    });
    if (!annotation) {
      return Response.json({ error: "Invalid annotation" }, { status: 400 });
    }
    threadVisibility = annotation.visibility;
  }

  // P3-T04: create and WORKSPACE-only activity are atomic. Body/quoted text
  // stay out of the metadata allowlist.
  const comment = await prisma.$transaction(async (tx) => {
    const created = await tx.comment.create({
      data: {
        workspaceId: user.workspaceId,
        paperId,
        authorId: user.id,
        body: input.body,
        pageNumber: input.pageNumber ?? null,
        quotedText: input.quotedText ?? null,
        parentId: input.parentId ?? null,
        annotationId
      },
      include: commentInclude
    });

    if (threadVisibility === "WORKSPACE") {
      await recordContributionActivity(tx, {
        workspaceId: user.workspaceId,
        actorId: user.id,
        type: "COMMENT_CREATED",
        resourceType: "comment",
        resourceId: created.id,
        metadata: {
          paperId,
          ...(annotationId ? { annotationId } : {}),
          ...(input.parentId ? { parentId: input.parentId } : {})
        }
      });
    }
    return created;
  });

  return Response.json({ comment }, { status: 201 });
}

export const POST = withApiCorrelation(POSTHandler);
