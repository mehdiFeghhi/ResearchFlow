import { prisma } from "@paper-viewer/db";
import type { TaskHandler, TaskHandlerContext } from "@/lib/background/handlers";
import { DOCUMENT_BACKFILL_TASK_TYPE } from "@/lib/documents/document-task-types";
import {
  DEFAULT_BACKFILL_BATCH_SIZE,
  runBackfillBatch
} from "@/lib/documents/document-backfill";

export { DOCUMENT_BACKFILL_TASK_TYPE };

function readLimit(payload: Record<string, unknown>): number {
  const value = payload.limit;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_BACKFILL_BATCH_SIZE;
  }
  return Math.min(Math.max(Math.trunc(value), 1), DEFAULT_BACKFILL_BATCH_SIZE);
}

async function resolveTaskCreator(
  db: typeof prisma,
  taskId: string,
  workspaceId: string
): Promise<string | null> {
  const task = await db.backgroundTask.findFirst({
    where: { id: taskId, workspaceId },
    select: { createdById: true }
  });
  return task?.createdById ?? null;
}

/**
 * T3-6/D-T36-03 — bounded backfill worker handler.
 *
 * The scheduled cron route enqueues one `document.backfill` task per active
 * Workspace per day. This handler reuses the existing BackgroundTask queue,
 * claim/lease/retry semantics and `document.extract` handler. It processes at
 * most 25 candidates per Workspace per batch and isolates per-candidate
 * failures, so one bad source can never abort the remaining batch.
 */
export function createDocumentBackfillTaskHandler(
  overrides: {
    db?: typeof prisma;
    runBatch?: typeof runBackfillBatch;
  } = {}
): TaskHandler {
  const db = overrides.db ?? prisma;
  const runBatch = overrides.runBatch ?? runBackfillBatch;

  return async (context: TaskHandlerContext): Promise<Record<string, unknown>> => {
    const createdById =
      context.createdById ?? (await resolveTaskCreator(db, context.taskId, context.workspaceId));
    if (!createdById) {
      // A backfill task without a live creator cannot enqueue USER-owned
      // document.extract work. Fail closed rather than invent an actor.
      throw new Error("Backfill task creator is missing");
    }

    const limit = readLimit(context.payload);
    const result = await runBatch(db, {
      workspaceId: context.workspaceId,
      createdById,
      limit,
      onProgress: (processed, total) => {
        const percent = total === 0 ? 100 : Math.round((processed / total) * 100);
        void context
          .reportProgress(percent, `backfill ${processed}/${total}`)
          .catch(() => undefined);
      }
    });
    return { ...result };
  };
}

export const DOCUMENT_BACKFILL_HANDLERS: Readonly<Record<string, TaskHandler>> = {
  [DOCUMENT_BACKFILL_TASK_TYPE]: createDocumentBackfillTaskHandler()
};
