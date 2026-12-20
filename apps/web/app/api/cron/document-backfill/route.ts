import { withApiCorrelation } from "@/lib/logging/http";
/**
 * T3-6/D-T36-03 — scheduled bounded lazy backfill.
 *
 * The route only enqueues one Workspace-scoped `document.backfill` task for
 * each active Workspace with a live OWNER/ADMIN actor. The worker handler does
 * the bounded discovery and `document.extract` enqueue. No second queue, no
 * inline processing and no cross-Workspace scan. Same auth and
 * 404-without-secret behaviour as the other cron routes.
 */

import { prisma } from "@paper-viewer/db";
import { createTask } from "@/lib/background/store";
import { isCronAuthorized } from "@/lib/cron-auth";
import { getEnv, getS3Config } from "@/lib/env";
import { DOCUMENT_BACKFILL_TASK_TYPE } from "@/lib/documents/document-task-types";

export const maxDuration = 60;

const BACKFILL_BATCH_LIMIT = 25;

async function GETHandler(request: Request) {
  const secret = getEnv().CRON_SECRET;
  if (!secret) {
    return new Response("Not Found", { status: 404 });
  }
  if (!isCronAuthorized(request, secret)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Document Intelligence under T3-6 requires canonical S3-compatible source
  // objects. A Blob-only deployment is reported as a safe skip, never silently
  // processed.
  if (!getS3Config()) {
    return Response.json({ ok: true, skipped: "s3-not-configured", workspaces: 0, queued: 0 });
  }

  const workspaces = await prisma.workspace.findMany({
    where: { status: "ACTIVE", deletedAt: null },
    select: {
      id: true,
      memberships: {
        where: {
          status: "ACTIVE",
          role: { in: ["owner", "admin"] }
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: 1,
        select: { userId: true }
      }
    }
  });

  const day = new Date().toISOString().slice(0, 10);
  let queued = 0;
  let skipped = 0;

  for (const workspace of workspaces) {
    const actorId = workspace.memberships[0]?.userId;
    if (!actorId) {
      skipped += 1;
      continue;
    }

    const active = await prisma.backgroundTask.findFirst({
      where: {
        workspaceId: workspace.id,
        type: DOCUMENT_BACKFILL_TASK_TYPE,
        status: { in: ["PENDING", "QUEUED", "RUNNING"] }
      },
      select: { id: true }
    });
    if (active) {
      skipped += 1;
      continue;
    }

    const task = await createTask(prisma, {
      workspaceId: workspace.id,
      createdById: actorId,
      type: DOCUMENT_BACKFILL_TASK_TYPE,
      payload: { limit: BACKFILL_BATCH_LIMIT },
      idempotencyKey: `t3-6:backfill:${workspace.id}:${day}`,
      maxAttempts: 2
    });
    if (task.status === "PENDING" || task.status === "QUEUED") {
      queued += 1;
    } else {
      skipped += 1;
    }
  }

  return Response.json({
    ok: true,
    workspaces: workspaces.length,
    queued,
    skipped,
    limit: BACKFILL_BATCH_LIMIT
  });
}

export const GET = withApiCorrelation(GETHandler);
