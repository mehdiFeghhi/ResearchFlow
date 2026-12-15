import type {
  ActivityActorTypeValue,
  ActivityContextSourceValue,
  ActivityContextTypeValue,
  ActivityIdleActionValue,
  ActivityReviewStatusValue,
  ActivitySessionEventActionValue,
  ActivitySourceValue,
  ActivityState
} from "@paper-viewer/core/activity-tracking";

export type ActivityErrorCode =
  | "INVALID_INPUT"
  | "SESSION_NOT_FOUND"
  | "TIMER_ALREADY_RUNNING"
  | "TIMER_NOT_RUNNING"
  | "TIMER_STATE_CONFLICT"
  | "SESSION_OVERLAP"
  | "SESSION_VERSION_CONFLICT"
  | "TIMER_RUNNING_EDIT"
  | "TIMER_RUNNING_DELETE"
  | "PROJECT_NOT_FOUND"
  | "PROJECT_ARCHIVED"
  | "TASK_NOT_FOUND"
  | "TASK_ARCHIVED"
  | "TASK_CANCELLED"
  | "TASK_PROJECT_MISMATCH"
  | "TASK_NOT_ASSIGNED"
  | "CATEGORY_NOT_FOUND"
  | "CONTEXT_NOT_FOUND"
  | "CATEGORY_DUPLICATE"
  | "SPLIT_INVALID"
  | "MERGE_INVALID"
  | "WORKSPACE_ARCHIVED";

export class ActivityError extends Error {
  readonly code: ActivityErrorCode;
  readonly status: number;

  constructor(code: ActivityErrorCode, message: string, status: number) {
    super(message);
    this.name = "ActivityError";
    this.code = code;
    this.status = status;
  }
}

export type ActivityActorDto = {
  id: string | null;
  name: string;
  email: string | null;
  formerMember: boolean;
};

export type ActivityCategoryDto = {
  id: string;
  name: string;
  color: string | null;
  archived: boolean;
  isDefault: boolean;
  sortOrder: number;
};

export type ActivityContextDto = {
  contextType: ActivityContextTypeValue;
  contextId: string;
  label: string | null;
  source: ActivityContextSourceValue;
  isPrimary: boolean;
};

export type ActivityProjectRef = { id: string; name: string; archived: boolean };
export type ActivityTaskRef = {
  id: string;
  title: string;
  status: string;
  archived: boolean;
  projectId: string | null;
  dueAt: string | null;
};

export type ActivitySessionDto = {
  id: string;
  workspaceId: string;
  actorType: ActivityActorTypeValue;
  actor: ActivityActorDto;
  description: string;
  category: ActivityCategoryDto | null;
  startedAt: string;
  endedAt: string | null;
  pausedAt: string | null;
  resumedAt: string | null;
  state: ActivityState;
  durationSeconds: number;
  accumulatedSeconds: number;
  source: ActivitySourceValue;
  reviewStatus: ActivityReviewStatusValue;
  confirmedAt: string | null;
  flaggedReason: string | null;
  timezone: string;
  project: ActivityProjectRef | null;
  task: ActivityTaskRef | null;
  contexts: ActivityContextDto[];
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  version: number;
  permissions: {
    isOwner: boolean;
    canEdit: boolean;
    canDelete: boolean;
    canRestore: boolean;
    canConfirm: boolean;
    canSplit: boolean;
    canMerge: boolean;
  };
};

export type ActivitySessionPage = {
  items: ActivitySessionDto[];
  nextCursor: string | null;
  limit: number;
};

export type ActiveActivityDto = {
  session: ActivitySessionDto | null;
  serverNow: string;
  /** Current user preference, so the client can drive the idle policy. */
  preference: ActivityPreferenceDto;
};

export type ActivityPreferenceDto = {
  idleAction: ActivityIdleActionValue;
  idleThresholdSeconds: number;
  idleGraceSeconds: number;
  contextAssistEnabled: boolean;
  autoSwitchContext: boolean;
};

export type AssignedTaskDto = {
  task: {
    id: string;
    title: string;
    status: string;
    priority: string;
    dueAt: string | null;
    archived: boolean;
  };
  project: ActivityProjectRef | null;
  assignment: { assignedAt: string; assignedByName: string };
  mySeconds: number;
  confirmedSeconds: number;
  pendingSeconds: number;
  recentSessions: ActivitySessionDto[];
};

export type ReportGroupDto = {
  key: string | null;
  label: string;
  recordedSeconds: number;
  confirmedSeconds: number;
  pendingSeconds: number;
  sessionCount: number;
};

export type ReportDayDto = {
  date: string;
  recordedSeconds: number;
  confirmedSeconds: number;
  pendingSeconds: number;
  sessionCount: number;
};

export type ActivityReportDto = {
  scope: "personal" | "project" | "task" | "workspace";
  timezone: string;
  from: string;
  to: string;
  fromKey: string;
  toKey: string;
  totals: {
    recordedSeconds: number;
    confirmedSeconds: number;
    pendingSeconds: number;
    sessionCount: number;
    averageSessionSeconds: number;
    unassignedSeconds: number;
    observedSeconds: number;
  };
  byProject: ReportGroupDto[];
  byTask: ReportGroupDto[];
  byMember: ReportGroupDto[];
  byCategory: ReportGroupDto[];
  bySource: ReportGroupDto[];
  byDay: ReportDayDto[];
  byWeek: ReportDayDto[];
  project?: { id: string; name: string } | null;
  task?: { id: string; title: string } | null;
};

export type ActivitySessionEventDto = {
  id: string;
  action: ActivitySessionEventActionValue;
  actorName: string;
  createdAt: string;
  changes: unknown;
};

export type ActivityDashboardDto = {
  serverNow: string;
  active: ActivitySessionDto[];
  pendingReviewCount: number;
  todaySeconds: number;
  todayConfirmedSeconds: number;
  todayPendingSeconds: number;
  weekSeconds: number;
  weekConfirmedSeconds: number;
  totalSeconds: number;
  unassignedSeconds: number;
  byProject: ReportGroupDto[];
  weekByProject: ReportGroupDto[];
  byCategory: ReportGroupDto[];
  recent: ActivitySessionDto[];
};
