import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { prisma } from "@paper-viewer/db";
import { visibleAnnotationWhere } from "@paper-viewer/core/visibility";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { buildAuditEventData } from "@/lib/audit";
import { recordContributionActivity } from "@/lib/background/activities";
import { libraryResourceReadScopeWhere } from "@/lib/library-access";
import { canMutatePaperForUser } from "@/lib/paper-access";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";
import { SMALL_FORM_MAX_BYTES } from "@/lib/http/body-limits";

/**
 * P3-T05 — explicit, one-way `PERSONAL → WORKSPACE` share (D-02c).
 *
 * Only the author may share their own annotation. The route workspace is
 * authoritative (non-members 404, archived workspaces 403); the artifact is
 * looked up with the same central read predicate used by every other
 * contribution path, and additionally requires `authorId = viewer`. OWNER and
 * ADMIN therefore receive the same 404 as any other non-author, and a guessed
 * id in another workspace cannot reveal an artifact.
 *
 * Comments carry no visibility column: their effective visibility is derived
 * from the annotation (D-02e), so publishing the annotation publishes its whole
 * comment thread without touching comment rows. There is deliberately no
 * `WORKSPACE → PERSONAL` route (D-02d is approved keep-deferred).
 *
 * The visibility transition, the append-only audit row (which carries the
 * actor snapshot) and the Activity row share one transaction. The conditional
 * `updateMany` is the idempotency guard: a second concurrent share changes zero
 * rows and emits no duplicate events.
 */

// The operation needs no client input. Reject unexpected fields rather than
// silently ignoring them, using the project's standard Zod safeParse pattern.
const shareAnnotationSchema = z.object({}).strict();

type Params = {
  params: Promise<{ workspaceId: string; paperId: string; annotationId: string }>;
};

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId, paperId, annotationId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) {
    return resolved.error;
  }
  const { workspaceId: scopedWorkspaceId, workspace, user } = resolved.context;

  if (!(await canMutatePaperForUser(user.id, scopedWorkspaceId, paperId))) {
    return Response.json({ error: "Annotation not found" }, { status: 404 });
  }

  const jsonBody = await readJsonBody(request, {
    maxBytes: SMALL_FORM_MAX_BYTES,
    allowEmpty: true
  });
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = jsonBody.value;
  if (!shareAnnotationSchema.safeParse(body ?? {}).success) {
    return Response.json({ error: "Invalid request body" }, { status: 400 });
  }

  // Author-only, tenant-scoped and visibility-scoped lookup. Hidden, missing,
  // cross-workspace and non-author rows are all indistinguishable (404).
  const annotation = await prisma.annotation.findFirst({
    where: {
      id: annotationId,
      workspaceId: scopedWorkspaceId,
      paperId,
      authorId: user.id,
      workspacePaper: { libraryResource: { is: libraryResourceReadScopeWhere(user.id) } },
      ...visibleAnnotationWhere(user.id)
    },
    select: { id: true, visibility: true, sharedAt: true }
  });
  if (!annotation) {
    return Response.json({ error: "Annotation not found" }, { status: 404 });
  }

  // Already WORKSPACE (including legacy rows with sharedAt = NULL): a repeat
  // share is a successful no-op with no audit/activity duplicates.
  if (annotation.visibility === "WORKSPACE") {
    return Response.json({
      ok: true,
      shared: false,
      visibility: "WORKSPACE",
      sharedAt: annotation.sharedAt
    });
  }

  const sharedAt = await prisma.$transaction(async (tx) => {
    const now = new Date();
    // Conditional update is the concurrency-safe idempotency guard. If another
    // transaction shared the row first, count is 0 and nothing is emitted.
    const update = await tx.annotation.updateMany({
      where: {
        id: annotationId,
        workspaceId: scopedWorkspaceId,
        paperId,
        authorId: user.id,
        visibility: "PERSONAL"
      },
      data: { visibility: "WORKSPACE", sharedAt: now }
    });
    if (update.count !== 1) {
      return null;
    }

    await tx.auditEvent.create({
      data: buildAuditEventData({
        workspaceId: scopedWorkspaceId,
        workspaceName: workspace.name,
        actor: { id: user.id, name: user.name },
        action: "CONTENT_SHARED",
        targetType: "annotation",
        targetId: annotationId,
        metadata: { paperId, annotationId },
        subsystem: "AUTHORIZATION"
      })
    });

    await recordContributionActivity(tx, {
      workspaceId: scopedWorkspaceId,
      actorId: user.id,
      type: "CONTENT_SHARED",
      resourceType: "annotation",
      resourceId: annotationId,
      metadata: { paperId, annotationId }
    });

    return now;
  });

  // A concurrent share that won the race returns `null` here: it already
  // published the artifact and emitted the events, so this call stays a no-op.
  return Response.json({
    ok: true,
    shared: sharedAt !== null,
    visibility: "WORKSPACE",
    sharedAt
  });
}

export const POST = withApiCorrelation(POSTHandler);
