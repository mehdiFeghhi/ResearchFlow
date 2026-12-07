import type { WorkspaceRole } from "./permissions";
import { canEditResearchTask } from "./research-tasks";

/**
 * Project Manager V1 — pure Project/Task-association/Project-Lead rules.
 *
 * This module is deliberately Prisma-free. The web services own tenancy and
 * database persistence; the route layer owns the role decision. These helpers
 * keep the approved product boundaries explicit and reusable in tests:
 *
 * - Project access is Workspace membership (ADR-005); there is no ProjectMember.
 * - A Task may belong to zero or one Project; moving a Task uses the existing
 *   `canEditResearchTask` predicate (creator or OWNER/ADMIN).
 * - A Project Lead is a responsibility, not a role and not a permission bundle.
 *   Assigning one is OWNER/ADMIN only. Leading a Project never changes
 *   `canAssignTasks`, `canEditResearchTask`, or any other authorization.
 * - Archived Projects are readable but reject new Project-scoped work,
 *   including new Task associations and lead changes.
 */

export const PROJECT_NAME_MAX = 1_000;
export const PROJECT_DESCRIPTION_MAX = 2_000;
export const PROJECT_SORT_ORDER_MAX = 1_000_000;
export const PROJECT_LEAD_SNAPSHOT_MAX = 200;
export const PROJECT_LIST_DEFAULT_LIMIT = 25;
export const PROJECT_LIST_MAX_LIMIT = 100;

export const PROJECT_LEAD_STATES = ["ACTIVE", "FORMER"] as const;
export type ProjectLeadStateValue = (typeof PROJECT_LEAD_STATES)[number];

/** Any active member may read Projects; a non-member has no Project context. */
export function canReadProjects(role: WorkspaceRole | null): boolean {
  return role !== null;
}

/**
 * Project lifecycle and Project Lead assignment are OWNER/ADMIN actions.
 * This is the same authority as the accepted `canManageProjects`; it is named
 * separately so a future lead-specific decision cannot silently widen it.
 */
export function canManageProjectLead(role: WorkspaceRole | null): boolean {
  return role === "owner" || role === "admin";
}

/** Leading a Project never grants Task-assignment authority. */
export function projectLeadGrantsTaskAssignment(_role: WorkspaceRole | null): boolean {
  return false;
}

/**
 * Associating/moving/removing a Task's Project uses the canonical Task detail
 * authority: the creator or an OWNER/ADMIN. The current assignee does not gain
 * project-move rights merely by being assigned.
 */
export function canChangeTaskProject(
  role: WorkspaceRole | null,
  isCreator: boolean
): boolean {
  return canEditResearchTask(role, isCreator);
}

/** New associations require an active Project. Moving out is always allowed. */
export function projectAcceptsNewAssociation(archived: boolean): boolean {
  return !archived;
}

/** Archived Projects keep their history readable. */
export function isProjectVisible(role: WorkspaceRole | null): boolean {
  return role !== null;
}

/**
 * D-11 snapshot normalization. An empty name falls back to the stable id so a
 * live lead always has a non-blank durable snapshot; the database CHECK is the
 * final defence.
 */
export function normalizeProjectLeadSnapshot(
  name: string | null | undefined,
  fallback: string
): string {
  const trimmed = (name ?? "").trim();
  const value = trimmed === "" ? fallback.trim() : trimmed;
  return value.slice(0, PROJECT_LEAD_SNAPSHOT_MAX);
}

/**
 * Resolve the display state without trusting a stale live reference:
 * - no reference and no snapshot => never assigned;
 * - live reference to an ACTIVE membership => ACTIVE;
 * - retained snapshot with no live reference (or a non-ACTIVE membership)
 *   => FORMER, with no active authority implied.
 */
export function projectLeadState(
  membershipId: string | null,
  nameSnapshot: string | null,
  membershipStatus: "ACTIVE" | "DISABLED" | null
): ProjectLeadStateValue | null {
  if (membershipId !== null && membershipStatus === "ACTIVE") {
    return "ACTIVE";
  }
  if (nameSnapshot !== null && nameSnapshot.trim() !== "") {
    return "FORMER";
  }
  return null;
}
