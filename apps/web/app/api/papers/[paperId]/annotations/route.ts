import { prisma } from "@paper-viewer/db";
import { z } from "zod";
import { annotationTypes } from "@paper-viewer/core/labels";
import { visibleAnnotationWhere } from "@paper-viewer/core/visibility";
import { requireCurrentUser, type CurrentUser } from "@/lib/auth";
import { cookies } from "next/headers";
import { annotationInclude, toAnnotationView } from "@/lib/annotation-view";
import { libraryResourceReadScopeWhere } from "@/lib/library-access";
import { annotationInvolvesUser, readViewMode, VIEW_MODE_COOKIE } from "@/lib/view-mode";
import { canMutatePaperForUser } from "@/lib/paper-access";
import { recordContributionActivity } from "@/lib/background/activities";

const scaledRect = z.object({
  x1: z.number(),
  y1: z.number(),
  x2: z.number(),
  y2: z.number(),
  width: z.number(),
  height: z.number(),
  pageNumber: z.number().int().positive().optional()
});

const createAnnotationSchema = z
  .object({
    type: z.enum(annotationTypes),
    pageNumber: z.number().int().positive(),
    position: z.object({
      boundingRect: scaledRect,
      // Area selections legitimately carry no rects — react-pdf-highlighter
      // builds them from `boundingRect` alone and emits `rects: []`. Text
      // highlights must still ship at least one rect (checked below).
      rects: z.array(scaledRect),
      pageNumber: z.number().int().positive(),
      usePdfCoordinates: z.boolean().optional()
    }),
    quotedText: z.string().max(4000).optional(),
    // Screenshot of the selected region, produced client-side by
    // react-pdf-highlighter. Only area selections have one.
    areaImage: z
      .string()
      .regex(/^data:image\/(png|jpeg);base64,/)
      .max(500_000)
      .optional(),
    labelIds: z.array(z.string()).max(10).default([]),
    firstComment: z.string().min(1).max(5000).optional()
  })
  .refine((input) => input.position.pageNumber === input.pageNumber, {
    message: "pageNumber mismatch",
    path: ["position", "pageNumber"]
  })
  .refine((input) => input.type !== "highlight" || input.position.rects.length > 0, {
    message: "highlight requires at least one rect",
    path: ["position", "rects"]
  })
  .refine((input) => input.type === "area" || input.areaImage === undefined, {
    message: "areaImage is only allowed on area annotations",
    path: ["areaImage"]
  });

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

export async function GET(_request: Request, { params }: { params: Promise<{ paperId: string }> }) {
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

export async function POST(request: Request, { params }: { params: Promise<{ paperId: string }> }) {
  const user = await resolveCurrentUser();
  if (!user) {
    return Response.json({ error: "Authentication required" }, { status: 401 });
  }

  const { paperId } = await params;
  if (!(await canMutatePaperForUser(user.id, user.workspaceId, paperId))) {
    return Response.json({ error: "Paper not found" }, { status: 404 });
  }

  const input = createAnnotationSchema.parse(await request.json());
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
