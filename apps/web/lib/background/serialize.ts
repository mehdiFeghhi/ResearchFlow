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

/**
 * L1a-04 — redact a background task's paper reference when the viewer cannot
 * read that Library resource. Task payloads never contain document content;
 * this prevents an ADMIN's task list from revealing a PRIVATE paper id.
 */
export function serializeTaskForViewer(
  task: BackgroundTask,
  readablePaperIds?: ReadonlySet<string> | undefined
) {
  const serialized = serializeTask(task);
  const paperId = serialized.payload.paperId;
  if (
    readablePaperIds &&
    typeof paperId === "string" &&
    !readablePaperIds.has(paperId)
  ) {
    const { paperId: _redacted, ...payload } = serialized.payload;
    return { ...serialized, payload };
  }
  return serialized;
}
