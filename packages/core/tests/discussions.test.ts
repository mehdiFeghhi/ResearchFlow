import { describe, expect, it } from "vitest";
import {
  DISCUSSION_ANCHOR_TYPES,
  canCreateDiscussion,
  canModifyDiscussion,
  canReadDiscussion,
  discussionAnchorColumn,
  isDiscussionAnchorType
} from "../src/discussions";

describe("P5-T03 discussion rules", () => {
  it("defines exactly the three approved anchors", () => {
    expect(DISCUSSION_ANCHOR_TYPES).toEqual(["REPORT", "FINDING", "TASK"]);
    expect(isDiscussionAnchorType("REPORT")).toBe(true);
    expect(isDiscussionAnchorType("FINDING")).toBe(true);
    expect(isDiscussionAnchorType("TASK")).toBe(true);
    expect(isDiscussionAnchorType("PAPER")).toBe(false);
    expect(discussionAnchorColumn("REPORT")).toBe("anchorReportId");
    expect(discussionAnchorColumn("FINDING")).toBe("anchorFindingId");
    expect(discussionAnchorColumn("TASK")).toBe("anchorTaskId");
  });

  it("keeps PERSONAL anchors author-only even for owners and admins", () => {
    expect(canReadDiscussion(null, "WORKSPACE", false)).toBe(false);
    expect(canReadDiscussion("member", "WORKSPACE", false)).toBe(true);
    expect(canReadDiscussion("member", "PERSONAL", false)).toBe(false);
    expect(canReadDiscussion("admin", "PERSONAL", false)).toBe(false);
    expect(canReadDiscussion("owner", "PERSONAL", false)).toBe(false);
    expect(canReadDiscussion("member", "PERSONAL", true)).toBe(true);
  });

  it("lets any active member participate once the anchor is readable", () => {
    expect(canCreateDiscussion("member", "WORKSPACE", false)).toBe(true);
    expect(canCreateDiscussion("admin", "WORKSPACE", false)).toBe(true);
    expect(canCreateDiscussion("owner", "PERSONAL", false)).toBe(false);
    expect(canCreateDiscussion("owner", "PERSONAL", true)).toBe(true);
    expect(canCreateDiscussion(null, "WORKSPACE", false)).toBe(false);
  });

  it("allows author edits and narrows moderation to WORKSPACE anchors", () => {
    expect(canModifyDiscussion("member", true, "PERSONAL")).toBe(true);
    expect(canModifyDiscussion("member", false, "WORKSPACE")).toBe(false);
    expect(canModifyDiscussion("admin", false, "WORKSPACE")).toBe(true);
    expect(canModifyDiscussion("owner", false, "WORKSPACE")).toBe(true);
    expect(canModifyDiscussion("admin", false, "PERSONAL")).toBe(false);
    expect(canModifyDiscussion("owner", false, "PERSONAL")).toBe(false);
    expect(canModifyDiscussion(null, true, "WORKSPACE")).toBe(false);
  });
});
