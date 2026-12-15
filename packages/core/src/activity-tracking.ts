import type { WorkspaceRole } from "./permissions";

/**
 * M8 — pure Context-aware Research Work Journal rules.
 *
 * Prisma-free and framework-free. The web service owns persistence,
 * transactions and database constraints; this module owns the arithmetic,
 * context resolution and policy shared by the UI, API and tests.
 *
 * Persisted instants are UTC. Local-day attribution uses an explicit IANA
 * timezone, never the server timezone.
 */

export const ACTIVITY_ACTOR_TYPES = ["HUMAN", "AGENT"] as const;
export type ActivityActorTypeValue = (typeof ACTIVITY_ACTOR_TYPES)[number];

export const ACTIVITY_SOURCES = ["MANUAL", "TIMER", "CONTEXT_ASSISTED"] as const;
export type ActivitySourceValue = (typeof ACTIVITY_SOURCES)[number];

export const ACTIVITY_REVIEW_STATUSES = ["PENDING_REVIEW", "CONFIRMED"] as const;
export type ActivityReviewStatusValue = (typeof ACTIVITY_REVIEW_STATUSES)[number];

export const ACTIVITY_CONTEXT_TYPES = [
  "WORKSPACE",
  "PROJECT",
  "TASK",
  "PAPER",
  "TOPIC",
  "LIBRARY_RESOURCE"
] as const;
export type ActivityContextTypeValue = (typeof ACTIVITY_CONTEXT_TYPES)[number];

export const ACTIVITY_CONTEXT_SOURCES = ["EXPLICIT", "INFERRED"] as const;
export type ActivityContextSourceValue = (typeof ACTIVITY_CONTEXT_SOURCES)[number];

export const ACTIVITY_IDLE_ACTIONS = ["OFF", "ASK", "PAUSE"] as const;
export type ActivityIdleActionValue = (typeof ACTIVITY_IDLE_ACTIONS)[number];

export const ACTIVITY_SESSION_EVENT_ACTIONS = [
  "CREATED",
  "STARTED",
  "PAUSED",
  "RESUMED",
  "COMPLETED",
  "CONTEXT_ADDED",
  "CONTEXT_CHANGED",
  "CONTEXT_REMOVED",
  "DESCRIPTION_UPDATED",
  "CATEGORY_CHANGED",
  "CORRECTED",
  "REASSIGNED",
  "SPLIT",
  "MERGED",
  "CONFIRMED",
  "REOPENED",
  "FLAGGED",
  "DELETED",
  "RESTORED",
  "IDLE_DETECTED",
  "IDLE_PAUSED"
] as const;
export type ActivitySessionEventActionValue =
  (typeof ACTIVITY_SESSION_EVENT_ACTIONS)[number];

export const TIME_REPORT_PRESETS = [
  "today",
  "yesterday",
  "this_week",
  "last_week",
  "this_month",
  "all_time",
  "custom"
] as const;
export type TimeReportPreset = (typeof TIME_REPORT_PRESETS)[number];

export const TIME_REPORT_SCOPES = ["personal", "project", "task", "workspace"] as const;
export type TimeReportScope = (typeof TIME_REPORT_SCOPES)[number];

export const DEFAULT_TIMEZONE = "UTC";

/** A single manual entry longer than this is almost always a data-entry mistake. */
export const MAX_MANUAL_ENTRY_SECONDS = 24 * 60 * 60;

export type ActivityState = "RUNNING" | "PAUSED" | "COMPLETED";

export type SessionTimerFields = {
  startedAt: Date;
  endedAt: Date | null;
  pausedAt: Date | null;
  resumedAt: Date | null;
  accumulatedSeconds: number;
};

/** Default categories seeded lazily for a Workspace. */
export const DEFAULT_ACTIVITY_CATEGORIES = [
  { name: "Reading", color: "#2563eb", sortOrder: 10 },
  { name: "Literature Review", color: "#7c3aed", sortOrder: 20 },
  { name: "Annotation", color: "#0891b2", sortOrder: 30 },
  { name: "Writing", color: "#059669", sortOrder: 40 },
  { name: "Experiment", color: "#d97706", sortOrder: 50 },
  { name: "Planning", color: "#4f46e5", sortOrder: 60 },
  { name: "Discussion", color: "#db2777", sortOrder: 70 },
  { name: "Review", color: "#dc2626", sortOrder: 80 },
  { name: "Documentation", color: "#64748b", sortOrder: 90 },
  { name: "Other", color: "#94a3b8", sortOrder: 100 }
] as const;

/* ------------------------------------------------------------------------- *
 * Timezone
 * ------------------------------------------------------------------------- */

export function isValidTimeZone(value: string | null | undefined): value is string {
  if (!value || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function resolveTimeZone(
  requested: string | null | undefined,
  userDefault?: string | null
): string {
  if (isValidTimeZone(requested)) return requested;
  if (isValidTimeZone(userDefault)) return userDefault;
  return DEFAULT_TIMEZONE;
}

/* ------------------------------------------------------------------------- *
 * Timer arithmetic
 * ------------------------------------------------------------------------- */

export function activityState(
  entry: Pick<SessionTimerFields, "endedAt" | "pausedAt">
): ActivityState {
  if (entry.endedAt !== null) return "COMPLETED";
  return entry.pausedAt === null ? "RUNNING" : "PAUSED";
}

export function computeElapsedSeconds(
  entry: SessionTimerFields,
  now: Date = new Date()
): number {
  if (entry.endedAt !== null) return Math.max(0, entry.accumulatedSeconds);
  if (entry.pausedAt !== null || entry.resumedAt === null) {
    return Math.max(0, entry.accumulatedSeconds);
  }
  const segment = Math.max(0, Math.floor((now.getTime() - entry.resumedAt.getTime()) / 1000));
  return Math.max(0, entry.accumulatedSeconds + segment);
}

export function bankRunningSegment(
  entry: Pick<SessionTimerFields, "accumulatedSeconds" | "pausedAt" | "resumedAt">,
  now: Date
): number {
  if (entry.pausedAt !== null || entry.resumedAt === null) {
    return Math.max(0, entry.accumulatedSeconds);
  }
  const segment = Math.max(0, Math.floor((now.getTime() - entry.resumedAt.getTime()) / 1000));
  return Math.max(0, entry.accumulatedSeconds + segment);
}

export type ManualEntryValidation =
  | { ok: true; seconds: number }
  | { ok: false; code: "TIME_ORDER" | "DURATION_TOO_LONG" | "DURATION_TOO_SHORT" };

export function validateManualEntry(startedAt: Date, endedAt: Date): ManualEntryValidation {
  if (
    Number.isNaN(startedAt.getTime()) ||
    Number.isNaN(endedAt.getTime()) ||
    endedAt.getTime() <= startedAt.getTime()
  ) {
    return { ok: false, code: "TIME_ORDER" };
  }
  const seconds = Math.floor((endedAt.getTime() - startedAt.getTime()) / 1000);
  if (seconds < 1) return { ok: false, code: "DURATION_TOO_SHORT" };
  if (seconds > MAX_MANUAL_ENTRY_SECONDS) return { ok: false, code: "DURATION_TOO_LONG" };
  return { ok: true, seconds };
}

export type Interval = { start: number; end: number };

export function intervalsOverlap(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

/* ------------------------------------------------------------------------- *
 * Formatting
 * ------------------------------------------------------------------------- */

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  if (minutes > 0) return `${minutes}m ${String(secs).padStart(2, "0")}s`;
  return `${secs}s`;
}

export function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/* ------------------------------------------------------------------------- *
 * Timezone conversion (DST-aware, no dependency)
 * ------------------------------------------------------------------------- */

function timeZoneOffsetMs(date: Date, timeZone: string): number {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
  const parts: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") parts[part.type] = part.value;
  }
  const hour = parts.hour === "24" ? "00" : parts.hour;
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(hour),
    Number(parts.minute),
    Number(parts.second)
  );
  return asUtc - date.getTime();
}

const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_KEY = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;

export function zonedDateTimeToUtc(
  date: string,
  timeZone: string,
  time = "00:00:00"
): Date {
  const dateMatch = DATE_KEY.exec(date);
  const timeMatch = TIME_KEY.exec(time);
  if (!dateMatch || !timeMatch || !isValidTimeZone(timeZone)) {
    throw new Error("INVALID_LOCAL_DATETIME");
  }
  const [, y, m, d] = dateMatch;
  const [, hh, mm, ss = "00"] = timeMatch;
  const wallClock = Date.UTC(
    Number(y),
    Number(m) - 1,
    Number(d),
    Number(hh),
    Number(mm),
    Number(ss)
  );
  const firstOffset = timeZoneOffsetMs(new Date(wallClock), timeZone);
  let instant = wallClock - firstOffset;
  const secondOffset = timeZoneOffsetMs(new Date(instant), timeZone);
  if (secondOffset !== firstOffset) instant = wallClock - secondOffset;
  return new Date(instant);
}

export function localDateKey(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(instant);
}

function addDaysToDateKey(dateKey: string, days: number): string {
  const match = DATE_KEY.exec(dateKey);
  if (!match) throw new Error("INVALID_DATE_KEY");
  const [, y, m, d] = match;
  const base = Date.UTC(Number(y), Number(m) - 1, Number(d));
  return new Date(base + days * 86_400_000).toISOString().slice(0, 10);
}

export type DateRange = { from: Date; toExclusive: Date; fromKey: string; toKey: string };

export function localDateRangeToUtc(
  fromKey: string,
  toKey: string,
  timeZone: string
): DateRange {
  if (!DATE_KEY.test(fromKey) || !DATE_KEY.test(toKey)) throw new Error("INVALID_DATE_KEY");
  const from = zonedDateTimeToUtc(fromKey, timeZone);
  const toExclusive = zonedDateTimeToUtc(addDaysToDateKey(toKey, 1), timeZone);
  if (toExclusive.getTime() <= from.getTime()) throw new Error("INVALID_DATE_RANGE");
  return { from, toExclusive, fromKey, toKey };
}

export function resolveDateRange(
  preset: TimeReportPreset,
  timeZone: string,
  now: Date = new Date()
): DateRange {
  const todayKey = localDateKey(now, timeZone);
  if (preset === "custom") throw new Error("CUSTOM_RANGE_REQUIRES_DATES");
  if (preset === "all_time") {
    return localDateRangeToUtc("2000-01-01", todayKey, timeZone);
  }

  if (preset === "today") return localDateRangeToUtc(todayKey, todayKey, timeZone);
  if (preset === "yesterday") {
    const yesterday = addDaysToDateKey(todayKey, -1);
    return localDateRangeToUtc(yesterday, yesterday, timeZone);
  }

  if (preset === "this_week" || preset === "last_week") {
    const [y, m, d] = todayKey.split("-").map(Number);
    const dayOfWeek = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
    const mondayOffset = (dayOfWeek + 6) % 7;
    const thisMonday = addDaysToDateKey(todayKey, -mondayOffset);
    const start = preset === "this_week" ? thisMonday : addDaysToDateKey(thisMonday, -7);
    return localDateRangeToUtc(start, addDaysToDateKey(start, 6), timeZone);
  }

  const [y, m] = todayKey.split("-").map(Number);
  const first = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-01`;
  const nextMonth = new Date(Date.UTC(y!, m!, 1));
  const last = new Date(nextMonth.getTime() - 86_400_000).toISOString().slice(0, 10);
  return localDateRangeToUtc(first, last, timeZone);
}

/* ------------------------------------------------------------------------- *
 * Review and confirmation
 * ------------------------------------------------------------------------- */

/**
 * Manual entries are explicit user statements and start confirmed. Timer and
 * context-assisted sessions start pending review: the user must accept that the
 * recorded interval represents real work.
 */
export function initialReviewStatus(source: ActivitySourceValue): ActivityReviewStatusValue {
  return source === "MANUAL" ? "CONFIRMED" : "PENDING_REVIEW";
}

/** The owner reviews their own records; OWNER/ADMIN may review the Workspace. */
export function canConfirmActivity(role: WorkspaceRole | null, isOwner: boolean): boolean {
  if (role === null) return false;
  return isOwner || canViewAllActivity(role);
}

export function canViewAllActivity(role: WorkspaceRole | null): boolean {
  return role === "owner" || role === "admin";
}

export function canViewWorkspaceActivityReport(role: WorkspaceRole | null): boolean {
  return canViewAllActivity(role);
}

export function canEditActivity(role: WorkspaceRole | null, isOwner: boolean): boolean {
  if (role === null) return false;
  return isOwner || canViewAllActivity(role);
}

export function canDeleteActivity(role: WorkspaceRole | null, isOwner: boolean): boolean {
  return canEditActivity(role, isOwner);
}

export function canRestoreActivity(role: WorkspaceRole | null, isOwner: boolean): boolean {
  return canEditActivity(role, isOwner);
}

export function canSplitActivity(role: WorkspaceRole | null, isOwner: boolean): boolean {
  return canEditActivity(role, isOwner);
}

export function canMergeActivity(role: WorkspaceRole | null, isOwner: boolean): boolean {
  return canEditActivity(role, isOwner);
}

/** A human API may only ever create HUMAN sessions for the authenticated user. */
export function isHumanActor(actorType: string): boolean {
  return actorType === "HUMAN";
}

export function humanActorKey(userId: string): string {
  return `human:${userId}`;
}

/* ------------------------------------------------------------------------- *
 * Idle policy
 * ------------------------------------------------------------------------- */

/**
 * Transparent idle handling. The client measures application inactivity (no
 * pointer/keyboard events inside ResearchFlow and the tab visible); the server
 * only receives the resulting explicit action. No OS-level monitoring exists.
 */
export type IdleDecision = "NONE" | "ASK" | "PAUSE";

export function decideIdleAction(params: {
  idleSeconds: number;
  thresholdSeconds: number;
  graceSeconds: number;
  action: ActivityIdleActionValue;
  timerRunning: boolean;
}): IdleDecision {
  if (!params.timerRunning || params.action === "OFF") return "NONE";
  const threshold = Math.max(60, params.thresholdSeconds);
  const grace = Math.max(0, params.graceSeconds);
  if (params.idleSeconds < threshold) return "NONE";
  if (params.idleSeconds < threshold + grace) return params.action === "PAUSE" ? "PAUSE" : "ASK";
  return params.action === "PAUSE" ? "PAUSE" : "ASK";
}

/* ------------------------------------------------------------------------- *
 * Context resolver
 * ------------------------------------------------------------------------- */

export type ResolvedContext = {
  contextType: ActivityContextTypeValue;
  contextId: string;
  label?: string;
  /** EXPLICIT when the route names the entity; INFERRED when it is a parent. */
  source: ActivityContextSourceValue;
  route: string;
};

export type RouteContextInput = {
  pathname: string;
  search?: string | URLSearchParams | null;
  workspaceId?: string | null;
};

function searchValue(search: RouteContextInput["search"], key: string): string | null {
  if (!search) return null;
  const params = search instanceof URLSearchParams ? search : new URLSearchParams(search);
  const value = params.get(key);
  return value && value.trim() ? value.trim() : null;
}

/**
 * Deterministic, explainable context resolution from the current route.
 *
 * It never invents a Task from a Paper: a Paper page is PAPER context, a Task
 * page is TASK context, and a generic page is WORKSPACE context. The server
 * re-validates every id before it is persisted.
 */
export function resolveRouteContext(input: RouteContextInput): ResolvedContext | null {
  const path = input.pathname.replace(/\/+$/, "") || "/";
  const route = input.search
    ? `${path}?${input.search instanceof URLSearchParams ? input.search.toString() : String(input.search).replace(/^\?/, "")}`
    : path;

  const workspaceMatch = /^\/w\/([^/]+)(?:\/(.*))?$/.exec(path);
  const routeWorkspaceId = workspaceMatch?.[1] ?? null;
  const workspaceId = routeWorkspaceId ?? input.workspaceId ?? null;
  const rest = workspaceMatch?.[2] ?? "";

  if (routeWorkspaceId && rest.startsWith("projects/")) {
    const projectId = rest.split("/")[1];
    if (projectId) {
      return { contextType: "PROJECT", contextId: projectId, source: "EXPLICIT", route };
    }
  }

  if (routeWorkspaceId && rest.startsWith("work/tasks")) {
    const taskId = searchValue(input.search, "task");
    if (taskId) {
      return { contextType: "TASK", contextId: taskId, source: "EXPLICIT", route };
    }
    const projectId = searchValue(input.search, "project");
    if (projectId) {
      return { contextType: "PROJECT", contextId: projectId, source: "EXPLICIT", route };
    }
  }

  const paperMatch = /^\/papers\/([^/]+)/.exec(path);
  if (paperMatch?.[1]) {
    return { contextType: "PAPER", contextId: paperMatch[1], source: "EXPLICIT", route };
  }

  const libraryMatch = /^\/library\/([^/]+)/.exec(path);
  if (libraryMatch?.[1]) {
    return {
      contextType: "LIBRARY_RESOURCE",
      contextId: libraryMatch[1],
      source: "EXPLICIT",
      route
    };
  }

  if (path === "/topics" || path.startsWith("/topics/")) {
    const topicId = searchValue(input.search, "topic");
    if (topicId) {
      return { contextType: "TOPIC", contextId: topicId, source: "EXPLICIT", route };
    }
  }

  if (workspaceId) {
    return { contextType: "WORKSPACE", contextId: workspaceId, source: "INFERRED", route };
  }

  return null;
}

export function contextKey(type: ActivityContextTypeValue, id: string): string {
  return `${type}:${id}`;
}

/* ------------------------------------------------------------------------- *
 * Split and merge
 * ------------------------------------------------------------------------- */

export type SplitValidation =
  | { ok: true; firstSeconds: number; secondSeconds: number }
  | { ok: false; code: "OUT_OF_RANGE" | "TOO_SHORT" };

export function validateSplit(
  startedAt: Date,
  endedAt: Date,
  splitAt: Date
): SplitValidation {
  if (
    splitAt.getTime() <= startedAt.getTime() ||
    splitAt.getTime() >= endedAt.getTime()
  ) {
    return { ok: false, code: "OUT_OF_RANGE" };
  }
  const firstSeconds = Math.floor((splitAt.getTime() - startedAt.getTime()) / 1000);
  const secondSeconds = Math.floor((endedAt.getTime() - splitAt.getTime()) / 1000);
  if (firstSeconds < 1 || secondSeconds < 1) {
    return { ok: false, code: "TOO_SHORT" };
  }
  return { ok: true, firstSeconds, secondSeconds };
}

export type MergeCandidate = {
  id: string;
  userId: string | null;
  projectId: string | null;
  taskId: string | null;
  categoryId: string | null;
  source: ActivitySourceValue;
  startedAt: Date;
  endedAt: Date | null;
  deletedAt: Date | null;
};

/**
 * Merge is deliberately conservative: same owner and context, both completed,
 * not deleted, and exactly adjacent. Allowing a gap would either inflate the
 * merged duration or produce a span that does not match the recorded work.
 */
export function validateMerge(
  a: MergeCandidate,
  b: MergeCandidate
): { ok: true; earlier: MergeCandidate; later: MergeCandidate } | { ok: false; code: string } {
  if (a.id === b.id) return { ok: false, code: "SAME_SESSION" };
  if (a.deletedAt !== null || b.deletedAt !== null) return { ok: false, code: "DELETED" };
  if (a.endedAt === null || b.endedAt === null) return { ok: false, code: "NOT_COMPLETED" };
  if (a.userId !== b.userId) return { ok: false, code: "DIFFERENT_OWNER" };
  if (a.projectId !== b.projectId) return { ok: false, code: "DIFFERENT_PROJECT" };
  if (a.taskId !== b.taskId) return { ok: false, code: "DIFFERENT_TASK" };
  if (a.categoryId !== b.categoryId) return { ok: false, code: "DIFFERENT_CATEGORY" };
  if (a.source !== b.source) return { ok: false, code: "DIFFERENT_SOURCE" };

  const [earlier, later] =
    a.startedAt.getTime() <= b.startedAt.getTime() ? [a, b] : [b, a];
  if (earlier.endedAt!.getTime() !== later.startedAt.getTime()) {
    return { ok: false, code: "NOT_ADJACENT" };
  }
  return { ok: true, earlier, later };
}

/* ------------------------------------------------------------------------- *
 * Reporting helpers
 * ------------------------------------------------------------------------- */

export type ReportBucket = { key: string; seconds: number; entryCount: number };

export function mergeBuckets(buckets: ReportBucket[]): ReportBucket[] {
  const map = new Map<string, ReportBucket>();
  for (const bucket of buckets) {
    const existing = map.get(bucket.key);
    if (existing) {
      existing.seconds += bucket.seconds;
      existing.entryCount += bucket.entryCount;
    } else {
      map.set(bucket.key, { ...bucket });
    }
  }
  return [...map.values()];
}
