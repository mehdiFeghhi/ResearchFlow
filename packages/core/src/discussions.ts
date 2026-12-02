import type { WorkspaceRole } from "./permissions";
import type { VisibilityValue } from "./visibility";

/**
 * P5-T03 — pure rules for Discussion.
 *
 * Prisma-free by design. Discussion has no visibility column: it inherits the
 * effective visibility of its single anchor (report, finding or human task).
 * The server resolves and authorizes the anchor first; these predicates encode
 * the role/visibility rule so the API, UI and tests cannot drift.
 */

export const DISCUSSION_ANCHOR_TYPES = ["REPORT", "FINDING", "TASK"] as const;
export type DiscussionAnchorType = (typeof DISCUSSION_ANCHOR_TYPES)[number];

export const DISCUSSION_BODY_MAX = 20_000;
export const DISCUSSION_QUOTED_TEXT_MAX = 4_000;
export const DEFAULT_DISCUSSION_LIMIT = 30;
export const MAX_DISCUSSION_LIMIT = 100;

export function isDiscussionAnchorType(value: string): value is DiscussionAnchorType {
  return (DISCUSSION_ANCHOR_TYPES as readonly string[]).includes(value);
}

/**
 * Reading a discussion is the same read as its anchor. A PERSONAL anchor is
 * readable only by its author; WORKSPACE content is readable by any active
 * member. OWNER/ADMIN receive no automatic PERSONAL override.
 */
export function canReadDiscussion(
  role: WorkspaceRole | null,
  anchorVisibility: VisibilityValue,
  isAnchorAuthor: boolean
): boolean {
  if (role === null) return false;
  return anchorVisibility === "WORKSPACE" || isAnchorAuthor;
}

/**
 * Any active member may participate in a discussion they can read. This is the
 * approved `canPublishToDiscussion` rule from DATA_MODEL §5.4; it deliberately
 * does not require ownership of the anchor.
 */
export function canCreateDiscussion(
  role: WorkspaceRole | null,
  anchorVisibility: VisibilityValue,
  isAnchorAuthor: boolean
): boolean {
  return canReadDiscussion(role, anchorVisibility, isAnchorAuthor);
}

/**
 * Authors edit/delete their own messages. OWNER/ADMIN may moderate only a
 * discussion anchored to WORKSPACE content, matching comment moderation. A
 * PERSONAL anchor never grants moderation rights to another member.
 */
export function canModifyDiscussion(
  role: WorkspaceRole | null,
  isAuthor: boolean,
  anchorVisibility: VisibilityValue
): boolean {
  if (role === null) return false;
  if (isAuthor) return true;
  return anchorVisibility === "WORKSPACE" && (role === "owner" || role === "admin");
}

/** The database columns corresponding to an anchor type. */
export function discussionAnchorColumn(
  anchorType: DiscussionAnchorType
): "anchorReportId" | "anchorFindingId" | "anchorTaskId" {
  switch (anchorType) {
    case "REPORT":
      return "anchorReportId";
    case "FINDING":
      return "anchorFindingId";
    case "TASK":
      return "anchorTaskId";
  }
}
