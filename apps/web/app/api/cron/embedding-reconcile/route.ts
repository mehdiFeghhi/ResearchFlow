import { withApiCorrelation } from "@/lib/logging/http";
/**
 * T3-5a/D-38 — scheduled reconciliation of the derived Qdrant index.
 *
 * The canonical database is authoritative; this route only enqueues one
 * workspace-scoped `embedding.reconcile` BackgroundTask per active Workspace that
 * has an embedding configuration. The worker performs the actual comparison and
 * repair. Same auth and 404-without-secret behaviour as the other cron routes.
 */

import { prisma } from "@paper-viewer/db";
import { isCronAuthorized } from "@/lib/cron-auth";
import { getEnv } from "@/lib/env";
import { createTask } from "@/lib/background/store";

export const maxDuration = 60;

async function GETHandler(request: Request) {
  const secret = getEnv().CRON_SECRET;
  if (!secret) {
    return new Response("Not Found", { status: 404 });
  }
  if (!isCronAuthorized(request, secret)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const workspaces = await prisma.workspace.findMany({
    where: {
      status: "ACTIVE",
      deletedAt: null,
      embeddingConfig: { isNot: null }
    },
    select: {
      id: true,
      memberships: {
        where: { role: "owner", status: "ACTIVE" },
        select: { userId: true },
        take: 1
      }
    }
  });

  const day = new Date().toISOString().slice(0, 10);
  let queued = 0;
  let skipped = 0;
  for (const workspace of workspaces) {
    const ownerId = workspace.memberships[0]?.userId;
    if (!ownerId) {
      skipped += 1;
      continue;
    }
    const task = await createTask(prisma, {
      workspaceId: workspace.id,
      createdById: ownerId,
      type: "embedding.reconcile",
      payload: {},
      idempotencyKey: `t3-5:reconcile:${day}`,
      maxAttempts: 2
    });
    if (task.status === "PENDING" || task.status === "QUEUED") queued += 1;
  }

  return Response.json({ ok: true, workspaces: workspaces.length, queued, skipped });
}

export const GET = withApiCorrelation(GETHandler);
