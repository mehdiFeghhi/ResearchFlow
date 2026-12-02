import type { WorkspaceRole } from "./permissions";

/**
 * P4-T01 — pure human `ResearchTask` lifecycle rules.
 *
 * This module is deliberately Prisma-free. `ResearchTask` is a human research
 * workflow, not a machine job: it shares no table, enum or state machine with
 * `BackgroundTask`. The web route calls these helpers, the database stores the
 * selected values, and the worker never reads this domain.
 *
 * The initial state machine is intentionally small. Review/approval states,
 * reviewers, multi-assignee tasks and cross-workspace tasks are deferred by
 * D-05b and must not be invented here.
 */

export const RESEARCH_TASK_STATUSES = [
  "TODO",
  "IN_PROGRESS",
  "BLOCKED",
  "DONE",
  "CANCELLED"
] as const;

export type ResearchTaskStatusValue = (typeof RESEARCH_TASK_STATUSES)[number];

export const RESEARCH_TASK_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;

export type ResearchTaskPriorityValue = (typeof RESEARCH_TASK_PRIORITIES)[number];

/** Bound on the per-task dependency chips returned in a task DTO. */
export const TASK_DEPENDENCY_SUMMARY_LIMIT = 10;

/** P4-T04 — the only supported typed deliverable anchors. */
export const TASK_DELIVERABLE_KINDS = ["PAPER", "ANNOTATION", "TOPIC", "TEXT"] as const;
export type TaskDeliverableKindValue = (typeof TASK_DELIVERABLE_KINDS)[number];

/** Bound on deliverable rows returned with one task DTO. */
export const TASK_DELIVERABLE_SUMMARY_LIMIT = 20;

/**
 * Allowed human transitions. `DONE` and `CANCELLED` are terminal in the first
 * delivery: reopening a completed task is a separate product decision because
 * it affects completion history and any future review record.
 */
export const RESEARCH_TASK_TRANSITIONS: Readonly<
  Record<ResearchTaskStatusValue, readonly ResearchTaskStatusValue[]>
> = {
  TODO: ["IN_PROGRESS", "BLOCKED", "CANCELLED"],
  IN_PROGRESS: ["BLOCKED", "DONE", "CANCELLED"],
  BLOCKED: ["TODO", "IN_PROGRESS", "CANCELLED"],
  DONE: [],
  CANCELLED: []
};

export function isTerminalResearchTaskStatus(status: ResearchTaskStatusValue): boolean {
  return RESEARCH_TASK_TRANSITIONS[status].length === 0;
}

/**
 * P4-T08 — board/progress "active work" vocabulary.
 *
 * `BLOCKED` remains active work: it is an explicit human status set on a task,
 * not a derived dependency flag. `DONE` and `CANCELLED` are terminal and never
 * count as active or overdue.
 */
export const RESEARCH_TASK_ACTIVE_STATUSES = ["TODO", "IN_PROGRESS", "BLOCKED"] as const;

export type ResearchTaskActiveStatusValue = (typeof RESEARCH_TASK_ACTIVE_STATUSES)[number];

export function isResearchTaskActiveStatus(status: ResearchTaskStatusValue): boolean {
  return (RESEARCH_TASK_ACTIVE_STATUSES as readonly string[]).includes(status);
}

/**
 * A task is overdue when its due instant has passed while it is still active.
 * Due dates are stored as UTC instants and the UI date input maps a calendar
 * date to the end of that day UTC (`23:59:59.000Z`), so a task is not overdue
 * at the start of its own due date.
 */
export function isResearchTaskOverdue(
  status: ResearchTaskStatusValue,
  dueAt: Date | string | null,
  now: Date = new Date()
): boolean {
  if (!isResearchTaskActiveStatus(status) || dueAt === null) {
    return false;
  }
  const due = typeof dueAt === "string" ? new Date(dueAt) : dueAt;
  return !Number.isNaN(due.getTime()) && due.getTime() < now.getTime();
}

export function canTransitionResearchTask(
  from: ResearchTaskStatusValue,
  to: ResearchTaskStatusValue
): boolean {
  return RESEARCH_TASK_TRANSITIONS[from].includes(to);
}

export function researchTaskTransitionsFrom(
  status: ResearchTaskStatusValue
): readonly ResearchTaskStatusValue[] {
  return RESEARCH_TASK_TRANSITIONS[status];
}

/**
 * Task visibility is structural, not a `PERSONAL`/`WORKSPACE` field. P0 §9 is
 * explicit that visibility columns apply to contributions, not tasks: every
 * ACTIVE member may read the Workspace's task list, while write rights are
 * narrower. "My tasks" is a filter once assignment exists, not a second tenant.
 */
export function canReadResearchTasks(role: WorkspaceRole | null): boolean {
  return role !== null;
}

export function canCreateResearchTask(role: WorkspaceRole | null): boolean {
  return role !== null;
}

/**
 * The creator manages the task details; OWNER/ADMIN may also maintain the
 * shared plan. Assignees gain transition rights in the assignment task; adding
 * that before the assignment model exists would create a permission without an
 * identity to check it against.
 */
export function canEditResearchTask(role: WorkspaceRole | null, isCreator: boolean): boolean {
  if (role === null) {
    return false;
  }
  return isCreator || role === "owner" || role === "admin";
}

/**
 * P4-T02 — the current assignee may move their assigned task through the human
 * lifecycle. Detail editing stays creator/OWNER/ADMIN only; assignment does not
 * transfer authorship or grant archive rights.
 */
export function canTransitionResearchTaskAsActor(
  role: WorkspaceRole | null,
  isCreator: boolean,
  isAssignee = false
): boolean {
  if (role === null) {
    return false;
  }
  return canEditResearchTask(role, isCreator) || isAssignee;
}

export function canArchiveResearchTask(role: WorkspaceRole | null, isCreator: boolean): boolean {
  return canEditResearchTask(role, isCreator);
}

/**
 * P4-T03 — dependency mutation follows the same authority as task detail
 * editing: the creator or OWNER/ADMIN. Being the assignee or being able to
 * transition a task does not grant dependency-management rights.
 */
export function canManageTaskDependencies(
  role: WorkspaceRole | null,
  isCreator: boolean
): boolean {
  return canEditResearchTask(role, isCreator);
}

/** Pure self-edge guard; the database CHECK remains the final boundary. */
export function isTaskDependencySelf(taskId: string, dependsOnTaskId: string): boolean {
  return taskId === dependsOnTaskId;
}

/**
 * P4-T04 — submit a deliverable as the task creator, the current assignee, or
 * an OWNER/ADMIN. A plain member who can merely view/transition a task does not
 * gain submission rights.
 */
export function canSubmitTaskDeliverable(
  role: WorkspaceRole | null,
  isCreator: boolean,
  isAssignee: boolean
): boolean {
  if (role === null) {
    return false;
  }
  return isCreator || isAssignee || role === "owner" || role === "admin";
}

/**
 * Withdrawal: the submitter, the task creator, or OWNER/ADMIN. An assignee who
 * did not submit the deliverable cannot withdraw someone else's work.
 */
export function canWithdrawTaskDeliverable(
  role: WorkspaceRole | null,
  isSubmitter: boolean,
  isCreator: boolean
): boolean {
  if (role === null) {
    return false;
  }
  return isSubmitter || isCreator || role === "owner" || role === "admin";
}
