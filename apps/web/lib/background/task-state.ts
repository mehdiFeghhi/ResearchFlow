/** P1-T05 — explicit task lifecycle. Shared by API, worker and tests. */
export const TASK_STATUSES = ["PENDING", "QUEUED", "RUNNING", "COMPLETED", "FAILED", "CANCELLED"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TERMINAL_STATUSES = ["COMPLETED", "CANCELLED"] as const;
export const CANCELLABLE_STATUSES = ["PENDING", "QUEUED", "FAILED"] as const;

/**
 * Valid transitions. RUNNING -> PENDING exists only for crash/stale recovery
 * by the worker; the API never exposes it as a user action.
 */
export const ALLOWED_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  PENDING: ["QUEUED", "RUNNING", "CANCELLED"],
  QUEUED: ["RUNNING", "CANCELLED"],
  RUNNING: ["COMPLETED", "FAILED", "PENDING"],
  FAILED: ["PENDING", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: []
};

export class TaskStateError extends Error {
  constructor(readonly from: TaskStatus, readonly to: TaskStatus) {
    super(`Invalid task transition: ${from} -> ${to}`);
    this.name = "TaskStateError";
  }
}

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function assertTransition(from: TaskStatus, to: TaskStatus): void {
  if (!canTransition(from, to)) throw new TaskStateError(from, to);
}

export function isTerminal(status: TaskStatus): boolean {
  return (TERMINAL_STATUSES as readonly string[]).includes(status);
}

export function isCancellable(status: TaskStatus): boolean {
  return (CANCELLABLE_STATUSES as readonly string[]).includes(status);
}
