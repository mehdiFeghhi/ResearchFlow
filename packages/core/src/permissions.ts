import type { VisibilityValue } from "./visibility";

export type WorkspaceRole = "owner" | "admin" | "member";

export function canManageWorkspaceSettings(role: WorkspaceRole | null): boolean {
  return role === "owner" || role === "admin";
}

/**
 * P2-T03 topic authorization.
 *
 * Reading, creating topics, assigning papers and creating semantic edges are
 * normal library curation for any ACTIVE member. Renaming, moving, reordering,
 * archiving and changing a semantic edge's type change shared navigation, so
 * they require OWNER/ADMIN (the P2 plan's stable-curator rule). Deleting a
 * semantic edge follows the comment/annotation convention: its creator or an
 * OWNER/ADMIN may remove it.
 */
export function canReadTopics(role: WorkspaceRole | null): boolean {
  return role !== null;
}

export function canCreateTopic(role: WorkspaceRole | null): boolean {
  return role !== null;
}

export function canManageTopicStructure(role: WorkspaceRole | null): boolean {
  return role === "owner" || role === "admin";
}

export function canArchiveTopic(role: WorkspaceRole | null): boolean {
  return role === "owner" || role === "admin";
}

export function canCreateTopicRelation(role: WorkspaceRole | null): boolean {
  return role !== null;
}

/** Update/delete of an existing semantic edge: creator or OWNER/ADMIN. */
export function canModifyTopicRelation(
  role: WorkspaceRole | null,
  isCreator: boolean
): boolean {
  if (role === null) {
    return false;
  }
  return isCreator || role === "owner" || role === "admin";
}

export function canAssociatePaperTopic(role: WorkspaceRole | null): boolean {
  return role !== null;
}

export function canReadTopicGraph(role: WorkspaceRole | null): boolean {
  return role !== null;
}

/**
 * Saving a paper into the shared library and taking it back out are both open
 * to every member: a reading list is curated by the people reading it, and
 * removal only archives the row — annotations, comments and reading state
 * survive, so the action is recoverable rather than destructive. What the check
 * still enforces is membership: someone outside the workspace has no say over
 * its library.
 */
export function canRemovePaper(role: WorkspaceRole | null): boolean {
  return role !== null;
}

/**
 * P3-T03 — moderation narrowing for PERSONAL content (P0 §5 row 2, D-02a).
 *
 * Deleting an annotation: the author always manages their own, regardless of
 * visibility. OWNER/ADMIN may moderate only WORKSPACE annotations — role and
 * visibility are orthogonal, so a role is never an automatic override on
 * another member's PERSONAL content. Non-members cannot act at all.
 *
 * Editing stays author-only (see the PATCH route): an annotation's labels are
 * the author's reading of the passage, not a moderation surface.
 *
 * `visibility` is required rather than defaulted: every caller must state the
 * artifact's visibility explicitly, so a legacy two-argument call cannot
 * silently restore the old OWNER/ADMIN override.
 */
export function canDeleteAnnotation(
  role: WorkspaceRole | null,
  isAuthor: boolean,
  visibility: VisibilityValue
): boolean {
  if (role === null) {
    return false;
  }
  if (isAuthor) {
    return true;
  }
  return visibility === "WORKSPACE" && (role === "admin" || role === "owner");
}

/**
 * P3-T03 — comment moderation follows the same rule as annotation deletion.
 * Authors manage their own comments (edit and delete alike); OWNER/ADMIN may
 * moderate WORKSPACE comments only. A reply inherits its thread's effective
 * visibility (D-02e), which the caller supplies here.
 */
export function canModifyComment(
  role: WorkspaceRole | null,
  isAuthor: boolean,
  visibility: VisibilityValue
): boolean {
  if (role === null) {
    return false;
  }
  if (isAuthor) {
    return true;
  }
  return visibility === "WORKSPACE" && (role === "admin" || role === "owner");
}
