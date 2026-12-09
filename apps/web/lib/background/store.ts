/**
 * P1-T05 — PostgreSQL-backed task store. All mutations are scoped/conditional
 * so multiple workers (or a worker restart) cannot execute the same task twice.
 */
import type { BackgroundTask, Prisma } from "@prisma/client";
import { assertTransition, type TaskStatus } from "./task-state";
import { sanitizeError } from "./sanitize";

export type TaskDb = {
  backgroundTask: {
    create(args: { data: Prisma.BackgroundTaskUncheckedCreateInput }): Promise<BackgroundTask>;
    findUnique(args: { where: Prisma.BackgroundTaskWhereUniqueInput }): Promise<BackgroundTask | null>;
    findFirst(args: {
      where: Prisma.BackgroundTaskWhereInput;
      orderBy?: Prisma.BackgroundTaskOrderByWithRelationInput[];
    }): Promise<BackgroundTask | null>;
    findMany(args: {
      where: Prisma.BackgroundTaskWhereInput;
      orderBy?: Prisma.BackgroundTaskOrderByWithRelationInput[];
      take?: number;
      skip?: number;
    }): Promise<BackgroundTask[]>;
    update(args: {
      where: Prisma.BackgroundTaskWhereUniqueInput;
      data: Prisma.BackgroundTaskUncheckedUpdateInput;
    }): Promise<BackgroundTask>;
    updateMany(args: {
      where: Prisma.BackgroundTaskWhereInput;
      data: Prisma.BackgroundTaskUncheckedUpdateManyInput;
    }): Promise<{ count: number }>;
  };
};

export type CreateTaskInput = {
  workspaceId: string;
  createdById: string;
  type: string;
  payload: Prisma.InputJsonValue;
  idempotencyKey?: string;
  runAfter?: Date;
  maxAttempts?: number;
  /**
   * When true, a duplicate `(workspaceId, idempotencyKey)` is rethrown instead
   * of read back. Callers that create the task inside a transaction (where a
   * failed statement aborts the transaction) use this so they can retry the
   * whole transaction and observe the committed row on the next pass.
   */
  throwOnConflict?: boolean;
};

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002";
}

export async function createTask(db: TaskDb, input: CreateTaskInput): Promise<BackgroundTask> {
  try {
    return await db.backgroundTask.create({
      data: {
        workspaceId: input.workspaceId,
        createdById: input.createdById,
        type: input.type,
        payload: input.payload,
        status: "PENDING",
        idempotencyKey: input.idempotencyKey ?? null,
        runAfter: input.runAfter ?? new Date(),
        maxAttempts: input.maxAttempts ?? 3
      }
    });
  } catch (error) {
    // Idempotent creation: the unique (workspaceId, idempotencyKey) constraint
    // is the de-duplication key; return the original row on a racing retry.
    if (isUniqueViolation(error) && input.idempotencyKey) {
      if (input.throwOnConflict) throw error;
      const existing = await db.backgroundTask.findUnique({
        where: { workspaceId_idempotencyKey: { workspaceId: input.workspaceId, idempotencyKey: input.idempotencyKey } }
      });
      if (existing) return existing;
    }
    throw error;
  }
}

export function getTask(
  db: TaskDb,
  id: string,
  workspaceId: string,
  createdById?: string
): Promise<BackgroundTask | null> {
  return db.backgroundTask.findFirst({
    where: { id, workspaceId, ...(createdById ? { createdById } : {}) }
  });
}

export function listTasks(
  db: TaskDb,
  workspaceId: string,
  filters: { status?: TaskStatus; type?: string; limit?: number; createdById?: string } = {}
): Promise<BackgroundTask[]> {
  return db.backgroundTask.findMany({
    where: {
      workspaceId,
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.type ? { type: filters.type } : {}),
      ...(filters.createdById ? { createdById: filters.createdById } : {})
    },
    orderBy: [{ createdAt: "desc" }],
    take: Math.min(Math.max(filters.limit ?? 50, 1), 200)
  });
}

/** Conditional transition. Returns false when another worker changed the row first. */
export async function transitionTask(
  db: TaskDb,
  task: BackgroundTask,
  to: TaskStatus,
  extra: Prisma.BackgroundTaskUncheckedUpdateManyInput = {}
): Promise<boolean> {
  assertTransition(task.status as TaskStatus, to);
  const result = await db.backgroundTask.updateMany({
    where: { id: task.id, status: task.status },
    data: { status: to, ...extra }
  });
  return result.count === 1;
}

export async function claimTask(
  db: TaskDb,
  params: { workerId: string; now: Date; staleBefore: Date; types?: string[] }
): Promise<BackgroundTask | null> {
  const candidate = await db.backgroundTask.findFirst({
    where: {
      status: { in: ["PENDING", "QUEUED"] },
      runAfter: { lte: params.now },
      ...(params.types ? { type: { in: params.types } } : {}),
      OR: [{ lockedAt: null }, { lockedAt: { lt: params.staleBefore } }]
    },
    orderBy: [{ runAfter: "asc" }, { createdAt: "asc" }]
  });
  if (!candidate) return null;
  const claimed = await transitionTask(db, candidate, "RUNNING", {
    attempts: { increment: 1 },
    lockedAt: params.now,
    lockedBy: params.workerId,
    startedAt: params.now,
    progress: 0,
    progressMessage: null
  });
  return claimed
    ? {
        ...candidate,
        status: "RUNNING",
        attempts: candidate.attempts + 1,
        lockedBy: params.workerId,
        lockedAt: params.now,
        startedAt: params.now,
        progress: 0,
        progressMessage: null
      }
    : null;
}

export async function completeTask(
  db: TaskDb,
  task: BackgroundTask,
  result: Prisma.InputJsonValue,
  now = new Date()
): Promise<boolean> {
  return transitionTask(db, task, "COMPLETED", {
    result,
    progress: 100,
    progressMessage: "completed",
    finishedAt: now,
    lockedAt: null,
    lockedBy: null,
    lastError: null
  });
}

export async function failTask(db: TaskDb, task: BackgroundTask, error: unknown, now = new Date()): Promise<boolean> {
  return transitionTask(db, task, "FAILED", {
    lastError: sanitizeError(error),
    finishedAt: now,
    lockedAt: null,
    lockedBy: null
  });
}

/** Retry with capped exponential backoff; the attempt counter was incremented at claim. */
export function retryDelayMs(attempts: number): number {
  return Math.min(1_000 * 2 ** Math.max(0, attempts - 1), 60_000);
}

export async function retryTask(db: TaskDb, task: BackgroundTask, now = new Date()): Promise<boolean> {
  return transitionTask(db, task, "PENDING", {
    runAfter: new Date(now.getTime() + retryDelayMs(task.attempts)),
    lockedAt: null,
    lockedBy: null,
    startedAt: null,
    finishedAt: null,
    progress: 0,
    progressMessage: null
  });
}

export async function cancelTask(db: TaskDb, task: BackgroundTask, now = new Date()): Promise<boolean> {
  return transitionTask(db, task, "CANCELLED", {
    finishedAt: now,
    lockedAt: null,
    lockedBy: null,
    progressMessage: "cancelled"
  });
}

/** Crash recovery: any RUNNING row whose lock is older than the threshold is requeued. */
export function requeueStaleTasks(db: TaskDb, staleBefore: Date, workerId?: string): Promise<{ count: number }> {
  return db.backgroundTask.updateMany({
    where: {
      status: "RUNNING",
      lockedAt: { lt: staleBefore },
      ...(workerId ? { lockedBy: workerId } : {})
    },
    data: { status: "PENDING", lockedAt: null, lockedBy: null, startedAt: null, progressMessage: "recovered after worker restart" }
  });
}

/** Requeue work owned by this worker during a graceful shutdown. */
export function releaseWorkerTasks(db: TaskDb, workerId: string): Promise<{ count: number }> {
  return db.backgroundTask.updateMany({
    where: { status: "RUNNING", lockedBy: workerId },
    data: { status: "PENDING", lockedAt: null, lockedBy: null, startedAt: null, progressMessage: "released on shutdown" }
  });
}

export function heartbeatTasks(db: TaskDb, ids: string[], workerId: string, now = new Date()): Promise<{ count: number }> {
  if (ids.length === 0) return Promise.resolve({ count: 0 });
  return db.backgroundTask.updateMany({
    where: { id: { in: ids }, status: "RUNNING", lockedBy: workerId },
    data: { lockedAt: now }
  });
}

export function reportProgress(db: TaskDb, taskId: string, progress: number, message?: string): Promise<{ count: number }> {
  const value = Math.min(Math.max(Math.round(progress), 0), 100);
  return db.backgroundTask.updateMany({
    where: { id: taskId, status: "RUNNING" },
    data: { progress: value, ...(message ? { progressMessage: message.slice(0, 200) } : {}) }
  });
}
