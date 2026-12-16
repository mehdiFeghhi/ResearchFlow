/**
 * P1-T05 — minimal in-process worker engine.
 *
 * Tasks live in PostgreSQL; workers claim them with conditional updates, so
 * several independent processes can run safely. One failing handler never
 * stops the polling loop. Stale RUNNING rows are recovered after a configurable
 * threshold (crashed worker), and graceful shutdown requeues this worker's work.
 */
import type { BackgroundTask } from "@prisma/client";
import { readWorkerConfig, type WorkerConfig } from "./config";
import { recordActivity, type ActivityDb } from "./activities";
import { findHandler, type TaskHandler } from "./handlers";
import { sanitizeError } from "./sanitize";
import { requiresWorkspaceAuthorization } from "./task-types";
import { createLogger } from "../logging/logger";
import { LOG_EVENTS } from "../logging/types";
import {
  claimTask,
  completeTask,
  failTask,
  getTask,
  heartbeatTasks,
  releaseWorkerTasks,
  reportProgress,
  requeueStaleTasks,
  retryTask,
  type TaskDb
} from "./store";

export type WorkerLogEvent = { level: "info" | "warn" | "error"; event: string; [key: string]: unknown };
export type WorkerLogger = (entry: WorkerLogEvent) => void;

const workerLog = createLogger({
  category: "TASKS_AND_BACKGROUND_JOBS",
  subsystem: "WORKER",
  service: "researchflow-worker"
});

const WORKER_EVENT_MAP: Record<string, string> = {
  task_started: LOG_EVENTS.JOB_STARTED,
  task_completed: LOG_EVENTS.JOB_COMPLETED,
  task_failed: LOG_EVENTS.JOB_FAILED,
  task_retry_scheduled: LOG_EVENTS.JOB_RETRIED,
  task_skipped: "JOB_SKIPPED",
  task_result_discarded: "JOB_RESULT_DISCARDED",
  task_poisoned: LOG_EVENTS.JOB_FAILED,
  task_workspace_invalid: LOG_EVENTS.AUTHZ_ACCESS_DENIED,
  worker_started: "WORKER_STARTED",
  worker_stopping: "WORKER_STOPPING",
  worker_stopped: "WORKER_STOPPED",
  worker_fatal: "WORKER_FATAL",
  shutdown_signal: "WORKER_SHUTDOWN_SIGNAL",
  poll_failed: "WORKER_POLL_FAILED",
  heartbeat_failed: "WORKER_HEARTBEAT_FAILED",
  stale_recovery_failed: "WORKER_STALE_RECOVERY_FAILED"
};

const WORKER_LEVEL_MAP = { info: "INFO", warn: "WARN", error: "ERROR" } as const;

/**
 * Adapter from the worker's small logger interface to the canonical logger.
 * The worker's existing fields are preserved as metadata; taskId is promoted
 * to jobId/resourceId so a dashboard can correlate every step of one job.
 */
export const jsonLogger: WorkerLogger = (entry) => {
  const { level, event, error, taskId, workerId, ...rest } = entry;
  const mappedEvent = WORKER_EVENT_MAP[event] ?? `WORKER_${event.toUpperCase()}`;
  const errorValue =
    error instanceof Error
      ? error
      : typeof error === "string" && error.length > 0
        ? new Error(error)
        : undefined;
  const metadata = { ...rest, ...(workerId ? { workerId } : {}) };

  workerLog.log({
    event: mappedEvent,
    level: WORKER_LEVEL_MAP[level],
    message: `Background worker: ${event.replace(/_/g, " ")}`,
    ...(typeof taskId === "string"
      ? { jobId: taskId, resourceType: "BackgroundTask", resourceId: taskId }
      : {}),
    ...(errorValue ? { error: errorValue } : {}),
    metadata
  });
};

export type WorkspaceAuthorizationCheck = (params: {
  workspaceId: string;
  task: Pick<BackgroundTask, "id" | "type" | "payload" | "createdById">;
}) => Promise<{ ok: true } | { ok: false; reason: string }>;

export type WorkerOptions = {
  db: TaskDb & ActivityDb;
  config?: WorkerConfig;
  handlers?: Readonly<Record<string, TaskHandler>>;
  logger?: WorkerLogger;
  workerId?: string;
  /**
   * P1-T10-A: MANDATORY. Every task carries a workspaceId and is tenant-scoped;
   * a worker without a validator must never execute one. Required in the type
   * system and checked again at construction for JavaScript callers.
   */
  validateWorkspace: WorkspaceAuthorizationCheck;
};

export function createWorker(options: WorkerOptions) {
  // Fail closed at construction: no worker instance exists without a validator.
  if (typeof options.validateWorkspace !== "function") {
    throw new Error("Workspace validator is required to create a task worker");
  }
  const config = options.config ?? readWorkerConfig();
  const logger = options.logger ?? jsonLogger;
  const workerId = options.workerId ?? `worker-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const handlers = options.handlers ?? {};
  /** In-flight work: promise -> task id (used for heartbeats and shutdown). */
  const active = new Map<Promise<void>, string>();
  const timers: NodeJS.Timeout[] = [];
  let running = false;
  let loopTimer: NodeJS.Timeout | undefined;

  const log = (level: WorkerLogEvent["level"], event: string, fields: Record<string, unknown> = {}) =>
    logger({ level, event, workerId, ...fields });

  async function runTask(task: BackgroundTask): Promise<void> {
    // Re-read immediately: a task may have been cancelled between claim and start.
    const current = await getTask(options.db, task.id, task.workspaceId);
    if (!current || current.status !== "RUNNING") {
      log("warn", "task_skipped", { taskId: task.id, reason: "no longer RUNNING" });
      return;
    }

    log("info", "task_started", {
      taskId: current.id,
      workspaceId: current.workspaceId,
      type: current.type,
      attempt: current.attempts,
      maxAttempts: current.maxAttempts
    });

    // P1/D-09b + P1-T10-A: re-verify workspace + resource authorization at
    // execution time. This is no longer conditional: every task carries a
    // workspaceId, and an unregistered type is treated as REQUIRED (fail closed).
    if (requiresWorkspaceAuthorization(current.type)) {
      let authorization: Awaited<ReturnType<WorkspaceAuthorizationCheck>>;
      try {
        authorization = await options.validateWorkspace({ workspaceId: current.workspaceId, task: current });
      } catch (error) {
        // A failed authorization lookup must never become permission granted.
        authorization = { ok: false, reason: `validator error: ${sanitizeError(error)}` };
      }
      if (!authorization.ok) {
        const failed = await failTask(
          options.db,
          current,
          new Error(`Workspace authorization failed: ${authorization.reason}`)
        );
        if (!failed) {
          log("warn", "task_result_discarded", {
            taskId: current.id,
            reason: "lease lost before workspace authorization failure could be recorded"
          });
          return;
        }
        log("warn", "task_workspace_invalid", {
          taskId: current.id,
          workspaceId: current.workspaceId,
          reason: authorization.reason
        });
        return;
      }
    }

    const handler = findHandler(current.type, handlers);
    if (!handler) {
      const failed = await failTask(options.db, current, new Error(`Unknown task type: ${current.type}`));
      if (!failed) {
        log("warn", "task_result_discarded", {
          taskId: current.id,
          reason: "lease lost before unknown-task failure could be recorded"
        });
        return;
      }
      log("error", "task_failed", { taskId: current.id, type: current.type, reason: "unknown task type" });
      return;
    }

    const started = Date.now();
    try {
      const result = await handler({
        taskId: current.id,
        workspaceId: current.workspaceId,
        type: current.type,
        payload: (current.payload ?? {}) as Record<string, unknown>,
        createdById: current.createdById,
        reportProgress: async (progress, message) => {
          await reportProgress(options.db, current.id, progress, message, {
            lockedBy: current.lockedBy,
            lockToken: current.lockToken ?? null
          });
        }
      });
      // Fenced completion: never resurrect a cancelled task, and never let a
      // stale worker whose lease was recovered commit over the new owner.
      const completed = await completeTask(options.db, current, result as object);
      if (!completed) {
        log("warn", "task_result_discarded", {
          taskId: current.id,
          reason: "lease lost or task state changed during execution"
        });
        return;
      }
      await recordActivity(options.db, {
        workspaceId: current.workspaceId,
        actorId: current.createdById,
        type: "TASK_COMPLETED",
        resourceType: "task",
        resourceId: current.id,
        metadata: { type: current.type, durationMs: Date.now() - started }
      });
      log("info", "task_completed", { taskId: current.id, type: current.type, durationMs: Date.now() - started });
    } catch (error) {
      const failed = await failTask(options.db, current, error);
      if (!failed) {
        log("warn", "task_result_discarded", {
          taskId: current.id,
          reason: "lease lost before failure could be recorded"
        });
        return;
      }
      log("error", "task_failed", { taskId: current.id, type: current.type, error: sanitizeError(error) });
      if (current.attempts < current.maxAttempts) {
        const scheduled = await retryTask(options.db, { ...current, status: "FAILED" });
        if (scheduled) {
          log("warn", "task_retry_scheduled", { taskId: current.id, attempt: current.attempts, max: current.maxAttempts });
        } else {
          log("warn", "task_result_discarded", {
            taskId: current.id,
            reason: "failed task changed before retry could be scheduled"
          });
        }
      } else {
        await recordActivity(options.db, {
          workspaceId: current.workspaceId,
          actorId: current.createdById,
          type: "TASK_FAILED",
          resourceType: "task",
          resourceId: current.id,
          metadata: { type: current.type, attempts: current.attempts, maxAttempts: current.maxAttempts }
        });
      }
    }
  }

  function track(task: BackgroundTask): void {
    const promise = runTask(task).finally(() => active.delete(promise));
    active.set(promise, task.id);
  }

  async function tick(): Promise<void> {
    if (!running) return;
    try {
      const recovered = await requeueStaleTasks(options.db, new Date(Date.now() - config.staleAfterMs));
      if (recovered.exhausted > 0) {
        log("error", "task_poisoned", { count: recovered.exhausted });
      }
      while (active.size < config.concurrency) {
        const task = await claimTask(options.db, {
          workerId,
          now: new Date(),
          staleBefore: new Date(Date.now() - config.staleAfterMs)
        });
        if (!task) break;
        track(task);
      }
    } catch (error) {
      // Failure isolation: a DB/resolver hiccup must not kill the worker.
      log("error", "poll_failed", { error: sanitizeError(error) });
    }
    if (running) loopTimer = setTimeout(() => void tick(), config.pollIntervalMs);
  }

  return {
    workerId,
    config,
    get isRunning() {
      return running;
    },
    start(): void {
      if (running) return;
      running = true;
      log("info", "worker_started", { concurrency: config.concurrency, pollIntervalMs: config.pollIntervalMs });
      timers.push(
        setInterval(() => {
          void heartbeatTasks(options.db, [...active.values()], workerId).catch((error: unknown) =>
            log("error", "heartbeat_failed", { error: sanitizeError(error) })
          );
        }, config.heartbeatMs),
        setInterval(() => {
          void requeueStaleTasks(options.db, new Date(Date.now() - config.staleAfterMs))
            .then((recovered) => {
              if (recovered.exhausted > 0) log("error", "task_poisoned", { count: recovered.exhausted });
            })
            .catch((error: unknown) => log("error", "stale_recovery_failed", { error: sanitizeError(error) }));
        }, Math.max(config.staleAfterMs, 10_000))
      );
      void tick();
    },
    /** Claim and run at most `max` tasks once (useful for tests / manual drains). */
    async runOnce(max = 1): Promise<number> {
      const recovered = await requeueStaleTasks(options.db, new Date(Date.now() - config.staleAfterMs));
      if (recovered.exhausted > 0) log("error", "task_poisoned", { count: recovered.exhausted });
      let executed = 0;
      for (let i = 0; i < max; i += 1) {
        const task = await claimTask(options.db, {
          workerId,
          now: new Date(),
          staleBefore: new Date(Date.now() - config.staleAfterMs)
        });
        if (!task) break;
        await runTask(task);
        executed += 1;
      }
      return executed;
    },
    async stop(): Promise<void> {
      running = false;
      if (loopTimer) clearTimeout(loopTimer);
      timers.forEach(clearInterval);
      log("info", "worker_stopping", { inFlight: active.size });
      await Promise.race([
        Promise.allSettled([...active.keys()]),
        new Promise<void>((resolve) => setTimeout(resolve, config.shutdownGraceMs))
      ]);
      const released = await releaseWorkerTasks(options.db, workerId);
      log("info", "worker_stopped", { requeued: released.count });
    }
  };
}
