import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { visibleAnnotationWhere } from "@paper-viewer/core/visibility";
import { requireCurrentUser, type CurrentUser } from "@/lib/auth";
import { cookies } from "next/headers";
import { annotationInclude, toAnnotationView } from "@/lib/annotation-view";
import { libraryResourceReadScopeWhere } from "@/lib/library-access";
import { annotationInvolvesUser, readViewMode, VIEW_MODE_COOKIE } from "@/lib/view-mode";
import { canMutatePaperForUser } from "@/lib/paper-access";
import { recordContributionActivity } from "@/lib/background/activities";
import { createAnnotationSchema } from "@/lib/annotation-schema";
import { readJsonBody } from "@/lib/http/request-body";

async function resolveCurrentUser(): Promise<CurrentUser | null> {
  try {
    return await requireCurrentUser();
  } catch {
    return null;
  }
}

async function workspacePaperExists(
  userId: string,
  workspaceId: string,
  paperId: string
): Promise<boolean> {
  const workspacePaper = await prisma.workspacePaper.findUnique({
    where: {
      workspaceId_paperId: { workspaceId, paperId },
      libraryResource: { is: libraryResourceReadScopeWhere(userId) }
    }
  });
  return workspacePaper !== null;
}

async function GETHandler(_request: Request, { params }: { params: Promise<{ paperId: string }> }) {
  const user = await resolveCurrentUser();
  if (!user) {
    return Response.json({ error: "Authentication required" }, { status: 401 });
  }

  const { paperId } = await params;
  if (!(await workspacePaperExists(user.id, user.workspaceId, paperId))) {
    return Response.json({ error: "Paper not found" }, { status: 404 });
  }

  // P3-T02: access is scoped in SQL, never by the view cookie. The central
  // predicate keeps another member's PERSONAL annotations out of the result
  // before any in-memory lens runs.
  const annotations = await prisma.annotation.findMany({
    where: {
      workspaceId: user.workspaceId,
      paperId,
      ...visibleAnnotationWhere(user.id)
    },
    orderBy: [{ pageNumber: "asc" }, { createdAt: "asc" }],
    include: annotationInclude
  });

  // The personal view is now a UI-only lens over the already-scoped rows: it
  // narrows to annotations that involve the caller — their own, or ones they
  // joined the discussion on. It cannot reveal content the SQL filter removed,
  // and switching back restores only what SQL allows. Filtered here rather
  // than in the query so "involves" can look at the comment authors, and
  // because this one endpoint feeds both the sidebar list and the in-PDF
  // highlights, which must agree.
  const viewMode = readViewMode((await cookies()).get(VIEW_MODE_COOKIE)?.value);
  const visible =
    viewMode === "mine"
      ? annotations.filter((annotation) => annotationInvolvesUser(annotation, user.id))
      : annotations;

  return Response.json({ annotations: visible.map(toAnnotationView) });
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

  const body = await readJsonBody(request, { maxBytes: 1024 * 1024 });
  if (!body.ok) {
    return Response.json({ error: body.error }, { status: body.status });
  }
  const parsedInput = createAnnotationSchema.safeParse(body.value);
  if (!parsedInput.success) {
    return Response.json(
      { error: "Validation failed", details: parsedInput.error.issues.slice(0, 20) },
      { status: 400 }
    );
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

  // P3-T04: create and its WORKSPACE-only activity are one transaction, so a
  // rolled-back create leaves no event and a successful create emits exactly one.
  const annotation = await prisma.$transaction(async (tx) => {
    const created = await tx.annotation.create({
      data: {
        workspaceId: user.workspaceId,
        paperId,
        authorId: user.id,
        type: input.type,
        pageNumber: input.pageNumber,
        position: input.position,
        quotedText: input.quotedText ?? null,
        areaImage: input.areaImage ?? null,
        labels: {
          create: labelIds.map((labelId, index) => ({ labelId, order: index }))
        },
        ...(input.firstComment
          ? {
              comments: {
                create: {
                  workspaceId: user.workspaceId,
                  paperId,
                  authorId: user.id,
                  body: input.firstComment
                }
              }
            }
          : {})
      },
      include: annotationInclude
    });

    if (created.visibility === "WORKSPACE") {
      await recordContributionActivity(tx, {
        workspaceId: user.workspaceId,
        actorId: user.id,
        type: "ANNOTATION_CREATED",
        resourceType: "annotation",
        resourceId: created.id,
        metadata: {
          paperId,
          annotationType: created.type,
          labelCount: labelIds.length
        }
      });
    }
    return created;
  });

  return Response.json({ annotation: toAnnotationView(annotation) }, { status: 201 });
}

export const GET = withApiCorrelation(GETHandler);
export const POST = withApiCorrelation(POSTHandler);
