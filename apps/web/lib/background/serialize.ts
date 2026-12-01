import type { BackgroundTask } from "@prisma/client";
import { sanitizeMetadata } from "./sanitize";

/** Public shape for task APIs — no worker locks, workspace internals or raw payloads. */
export function serializeTask(task: BackgroundTask) {
  return {
    id: task.id,
    type: task.type,
    status: task.status,
    payload: sanitizeMetadata(task.payload) ?? {},
    progress: task.progress,
    progressMessage: task.progressMessage,
    attempts: task.attempts,
    maxAttempts: task.maxAttempts,
    runAfter: task.runAfter,
    startedAt: task.startedAt,
    finishedAt: task.finishedAt,
    lastError: task.lastError,
    result: sanitizeMetadata(task.result),
    createdAt: task.createdAt,
    updatedAt: task.updatedAt
  };
}
