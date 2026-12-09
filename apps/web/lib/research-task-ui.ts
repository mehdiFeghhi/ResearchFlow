import {
  RESEARCH_TASK_PRIORITIES,
  RESEARCH_TASK_STATUSES,
  type ResearchTaskPriorityValue,
  type ResearchTaskStatusValue,
  type TaskDeliverableKindValue
} from "@paper-viewer/core/research-tasks";

/**
 * P4-T01 — React-free helpers for the human task API contract. Security
 * decisions stay on the server; these helpers only build a query and merge
 * cursor pages without duplicates.
 */

export type ResearchTaskDependencySummary = {
  dependencyId: string;
  task: {
    id: string;
    title: string;
    status: ResearchTaskStatusValue;
    archived: boolean;
  };
};

export type TaskDeliverableItem = {
  id: string;
  kind: TaskDeliverableKindValue;
  status: "ACTIVE" | "WITHDRAWN";
  text: string | null;
  paper: { id: string; title: string } | null;
  annotation: {
    id: string;
    paperId: string;
    paperTitle: string;
    quotedText: string | null;
  } | null;
  topic: { id: string; name: string } | null;
  submittedBy: { id: string | null; name: string; formerMember: boolean };
  submittedAt: string;
  withdrawnBy: { id: string | null; name: string; formerMember: boolean } | null;
  withdrawnAt: string | null;
};

export type ResearchTaskItem = {
  id: string;
  title: string;
  description: string | null;
  status: ResearchTaskStatusValue;
  priority: ResearchTaskPriorityValue;
  dueAt: string | null;
  projectId: string | null;
  project: { id: string; name: string; archived: boolean } | null;
  createdBy: { id: string | null; name: string; formerMember: boolean };
  assignee: { id: string | null; name: string; formerMember: boolean } | null;
  blockedBy: ResearchTaskDependencySummary[];
  blocks: ResearchTaskDependencySummary[];
  deliverables: TaskDeliverableItem[];
  blockedByTotal: number;
  blocksTotal: number;
  deliverableTotal: number;
  completedAt: string | null;
  archivedAt: string | null;
  overdue: boolean;
  createdAt: string;
  updatedAt: string;
};

export type DeliverableAnchorOptions = {
  papers: Array<{ id: string; title: string }>;
  topics: Array<{ id: string; name: string }>;
  annotations: Array<{
    id: string;
    paperId: string;
    paperTitle: string;
    quotedText: string | null;
  }>;
};

export type ResearchTaskPage = {
  items: ResearchTaskItem[];
  nextCursor: string | null;
  limit: number;
};

export type ResearchTaskDeliverablePage = {
  items: TaskDeliverableItem[];
  nextCursor: string | null;
  limit: number;
  total: number;
};

export type ResearchTaskDependencyDirection = "blockedBy" | "blocks";

export type ResearchTaskDependencyPage = {
  direction: ResearchTaskDependencyDirection;
  items: ResearchTaskDependencySummary[];
  nextCursor: string | null;
  limit: number;
  total: number;
};

export type ResearchTaskListFilters = {
  /** Bounded case-insensitive title/description search. */
  q?: string;
  status?: ResearchTaskStatusValue;
  priority?: ResearchTaskPriorityValue;
  /** `me`, `unassigned`, or a Workspace user id. */
  assigneeId?: string;
  /** Project Manager V1 — one Project in the route Workspace. */
  projectId?: string;
  /** Inclusive ISO instant upper bound. */
  dueBefore?: string;
  overdue?: boolean;
  includeArchived?: boolean;
};

export type ResearchTaskView = "list" | "table" | "board";

export type ResearchTaskListState = {
  view: ResearchTaskView;
  filters: ResearchTaskListFilters;
};

/** WF-3A — the selected task and cursor are separate from the list filters. */
export type ResearchTaskWorkState = ResearchTaskListState & {
  taskId?: string;
  cursor?: string;
};

export type ResearchTaskProgressStatusCounts = Record<ResearchTaskStatusValue, number>;

export type ResearchTaskProgressTotals = {
  tasks: number;
  active: number;
  completed: number;
  blocked: number;
  cancelled: number;
  overdue: number;
  unassigned: number;
};

export type ResearchTaskProgressAssignee = {
  assignee: { id: string | null; name: string; formerMember: boolean } | null;
  total: number;
  active: number;
  completed: number;
  blocked: number;
  cancelled: number;
  overdue: number;
};

export type ResearchTaskProgress = {
  totals: ResearchTaskProgressTotals;
  byStatus: ResearchTaskProgressStatusCounts;
  byAssignee: ResearchTaskProgressAssignee[];
  archivedExcluded: number;
  generatedAt: string;
};

function applyResearchTaskFilters(
  params: URLSearchParams,
  filters: ResearchTaskListFilters
): void {
  if (filters.q) params.set("q", filters.q);
  if (filters.status) params.set("status", filters.status);
  if (filters.priority) params.set("priority", filters.priority);
  if (filters.assigneeId) params.set("assigneeId", filters.assigneeId);
  if (filters.projectId) params.set("projectId", filters.projectId);
  if (filters.dueBefore) params.set("dueBefore", filters.dueBefore);
  if (filters.overdue) params.set("overdue", "true");
  if (filters.includeArchived) params.set("includeArchived", "true");
}

export function buildResearchTaskQuery(
  filters: ResearchTaskListFilters,
  cursor?: string | null
): string {
  const params = new URLSearchParams();
  applyResearchTaskFilters(params, filters);
  if (cursor) params.set("cursor", cursor);
  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}

/** Rollups accept the same filters; cursor/limit are list-only concerns. */
export function buildResearchTaskProgressQuery(filters: ResearchTaskListFilters): string {
  const params = new URLSearchParams();
  applyResearchTaskFilters(params, filters);
  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}

function parseIsoInstant(value: string | null): string | undefined {
  if (value === null || value === "") return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function parseResearchTaskView(value: string | null): ResearchTaskView {
  return value === "board" ? "board" : value === "table" ? "table" : "list";
}

/**
 * Read the shareable `/tasks?view=board&...` state. Unknown enum/date values
 * are ignored rather than trusted, so a stale bookmark degrades to the default
 * list instead of sending an invalid request.
 */
export function parseResearchTaskListState(search: string): ResearchTaskListState {
  const params = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
  const q = params.get("q")?.trim() || undefined;
  const status = params.get("status");
  const priority = params.get("priority");
  const assigneeId = params.get("assigneeId") ?? undefined;
  const projectId = params.get("projectId") ?? params.get("project") ?? undefined;
  const dueBefore = parseIsoInstant(params.get("dueBefore"));
  const overdue = params.get("overdue");
  const includeArchived = params.get("includeArchived");

  return {
    view: parseResearchTaskView(params.get("view")),
    filters: {
      ...(q ? { q } : {}),
      ...(RESEARCH_TASK_STATUSES.includes(status as ResearchTaskStatusValue)
        ? { status: status as ResearchTaskStatusValue }
        : {}),
      ...(RESEARCH_TASK_PRIORITIES.includes(priority as ResearchTaskPriorityValue)
        ? { priority: priority as ResearchTaskPriorityValue }
        : {}),
      ...(assigneeId ? { assigneeId } : {}),
      ...(projectId ? { projectId } : {}),
      ...(dueBefore ? { dueBefore } : {}),
      ...(overdue === "true" || overdue === "1" ? { overdue: true } : {}),
      ...(includeArchived === "true" || includeArchived === "1"
        ? { includeArchived: true }
        : {})
    }
  };
}

/**
 * WF-3A — parse the Workspace Task surface state without trusting unknown
 * values. The selected task and the keyset cursor are not list filters.
 */
export function parseResearchTaskWorkState(search: string): ResearchTaskWorkState {
  const params = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
  const base = parseResearchTaskListState(search);
  const taskId = params.get("task")?.trim() || undefined;
  const cursor = params.get("cursor")?.trim() || undefined;
  return {
    ...base,
    ...(taskId ? { taskId } : {}),
    ...(cursor ? { cursor } : {})
  };
}

/** Deterministic URL state for the list/board/table toggle and filters. */
export function buildResearchTaskListSearch(state: ResearchTaskListState): string {
  const params = new URLSearchParams();
  if (state.view !== "list") params.set("view", state.view);
  applyResearchTaskFilters(params, state.filters);
  // Shareable Task Manager links use the friendlier `?project=` alias; the API
  // query uses `projectId` internally.
  const projectId = params.get("projectId");
  if (projectId) {
    params.delete("projectId");
    params.set("project", projectId);
  }
  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}

/** Build a stable selection URL from the current list state. */
export function buildResearchTaskSelectionHref(
  basePath: string,
  state: ResearchTaskListState,
  taskId: string
): string {
  const params = new URLSearchParams();
  if (state.view !== "list") params.set("view", state.view);
  applyResearchTaskFilters(params, state.filters);
  params.set("task", taskId);
  return `${basePath}?${params.toString()}`;
}

/** The board shows every status column unless the status filter is narrowed. */
export function researchTaskBoardStatuses(
  status?: ResearchTaskStatusValue
): readonly ResearchTaskStatusValue[] {
  return status ? [status] : RESEARCH_TASK_STATUSES;
}

/** Group one loaded page into status columns without reordering the page. */
export function groupResearchTaskItemsByStatus(
  items: readonly ResearchTaskItem[]
): Record<ResearchTaskStatusValue, ResearchTaskItem[]> {
  const grouped: Record<ResearchTaskStatusValue, ResearchTaskItem[]> = {
    TODO: [],
    IN_PROGRESS: [],
    BLOCKED: [],
    DONE: [],
    CANCELLED: []
  };
  for (const task of items) {
    grouped[task.status].push(task);
  }
  return grouped;
}

export function mergeResearchTaskPages(
  existing: readonly ResearchTaskItem[],
  incoming: readonly ResearchTaskItem[]
): ResearchTaskItem[] {
  const seen = new Set(existing.map((task) => task.id));
  const merged = [...existing];
  for (const task of incoming) {
    if (seen.has(task.id)) continue;
    seen.add(task.id);
    merged.push(task);
  }
  return merged;
}

/**
 * `<input type="date">` yields a calendar date, while the API stores an
 * unambiguous UTC instant. A due date is the end of that calendar day in UTC:
 * the task is not overdue at 00:00 on its own due date.
 */
export function dueDateInputToIso(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T23:59:59.000Z`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Reverse mapping for editing an existing task. */
export function isoToDueDateInput(value: string | null): string {
  return value === null ? "" : value.slice(0, 10);
}

/** Display-only fallback; the API already returns ISO strings. */
export function displayDueDate(value: string | null): string | null {
  return value === null ? null : value.slice(0, 10);
}

/**
 * Candidate tasks for a new "depends on" edge. The picker is bounded to the
 * currently loaded, non-archived tasks (and excludes self/already-linked tasks).
 * This is the same loaded-page limitation pattern used by the contribution
 * filters; reducing it requires a dedicated bounded task-options endpoint.
 */
export function dependencyCandidates(
  items: readonly ResearchTaskItem[],
  task: ResearchTaskItem
): ResearchTaskItem[] {
  if (task.archivedAt !== null) return [];
  const alreadyBlockedBy = new Set(task.blockedBy.map((entry) => entry.task.id));
  return items.filter(
    (candidate) =>
      candidate.id !== task.id &&
      candidate.archivedAt === null &&
      !alreadyBlockedBy.has(candidate.id)
  );
}
