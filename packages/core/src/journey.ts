import type { WorkspaceRole } from "./permissions";

/**
 * WF-1 — pure Research Journey rules.
 *
 * The Journey is a Workspace-shared trajectory layer over canonical entities.
 * This module deliberately has no Prisma dependency: the web service owns
 * tenancy, canonical authorization, and persistence, while these helpers keep
 * naming, palette assignment, and path-ownership predicates consistent.
 */

export const JOURNEY_ENTITY_TYPES = [
  "PAPER",
  "TASK",
  "TOPIC",
  "REPORT",
  "FINDING",
  "WEBSITE"
] as const;

export type JourneyEntityTypeValue = (typeof JOURNEY_ENTITY_TYPES)[number];

export const JOURNEY_NODE_STATUSES = [
  "PLANNED",
  "ACTIVE",
  "COMPLETED",
  "BLOCKED",
  "ABANDONED"
] as const;

export type JourneyNodeStatusValue = (typeof JOURNEY_NODE_STATUSES)[number];

/** Fixed, accessible palette from the UX architecture. Keys, never hex. */
export const JOURNEY_COLOR_KEYS = [
  "indigo",
  "teal",
  "rose",
  "amber",
  "violet",
  "cyan",
  "olive",
  "slate"
] as const;

export type JourneyColorKeyValue = (typeof JOURNEY_COLOR_KEYS)[number];

export const JOURNEY_PATH_NAME_MAX = 120;
export const JOURNEY_NAME_MAX = 120;
export const JOURNEY_DESCRIPTION_MAX = 2000;
/** Shared/personal spatial layouts stay on the carpet field. */
export const JOURNEY_LAYOUT_MAX_RADIUS = 120;

/**
 * Bounded Journey reads. Each path returns at most this many nodes per page;
 * the API maximum is a separate hard limit.
 */
export const JOURNEY_NODE_PAGE_DEFAULT = 200;
export const JOURNEY_NODE_PAGE_MAX = 500;

export function isJourneyEntityType(value: unknown): value is JourneyEntityTypeValue {
  return (JOURNEY_ENTITY_TYPES as readonly unknown[]).includes(value);
}

export function isJourneyNodeStatus(value: unknown): value is JourneyNodeStatusValue {
  return (JOURNEY_NODE_STATUSES as readonly unknown[]).includes(value);
}

export function isJourneyColorKey(value: unknown): value is JourneyColorKeyValue {
  return (JOURNEY_COLOR_KEYS as readonly unknown[]).includes(value);
}

/**
 * Deterministically assign the next unused palette key. If every key is in
 * use, cycle through the palette instead of generating an arbitrary color.
 * The service reads existing keys under a transaction; rendering never
 * randomizes them.
 */
export function nextJourneyColorKey(
  existing: readonly (string | null | undefined)[]
): JourneyColorKeyValue {
  const used = new Set(existing.filter((value): value is string => typeof value === "string"));
  const unused = JOURNEY_COLOR_KEYS.find((key) => !used.has(key));
  if (unused) {
    return unused;
  }
  return JOURNEY_COLOR_KEYS[existing.length % JOURNEY_COLOR_KEYS.length]!;
}

/** Any active Workspace member may see the shared Journey. */
export function canViewJourney(role: WorkspaceRole | null): boolean {
  return role !== null;
}

/** Any active Workspace member may create a path for themselves. */
export function canCreateJourneyPath(role: WorkspaceRole | null): boolean {
  return role !== null;
}

/**
 * Path ownership is owner-only (PD-02). Workspace OWNER/ADMIN do not gain
 * automatic authority over another researcher's trajectory, and a path owner
 * still cannot mutate in an archived Workspace.
 */
export function canEditJourneyPath(
  role: WorkspaceRole | null,
  isOwner: boolean,
  workspaceWritable: boolean
): boolean {
  return role !== null && isOwner && workspaceWritable;
}

export function normalizeJourneyPathName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

/** Any active Workspace member may create a Journey. */
export function canCreateJourney(role: WorkspaceRole | null): boolean {
  return role !== null;
}

/**
 * Journey lifecycle (rename / describe / archive) belongs to the creator or a
 * Workspace OWNER/ADMIN, and only while the Workspace is writable.
 */
export function canManageJourney(
  role: WorkspaceRole | null,
  isCreator: boolean,
  workspaceWritable: boolean
): boolean {
  if (role === null || !workspaceWritable) return false;
  return isCreator || role === "owner" || role === "admin";
}

/** Shared spatial layout is collaborative for every member of a writable Workspace. */
export function canEditJourneyLayout(role: WorkspaceRole | null, workspaceWritable: boolean): boolean {
  return role !== null && workspaceWritable;
}

export function normalizeJourneyName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}
