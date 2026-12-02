import { describe, expect, it } from "vitest";
import {
  buildDiscussionQuery,
  discussionDepth,
  indexDiscussions,
  mergeDiscussionPages,
  type DiscussionItem
} from "./discussion-ui";

function item(id: string, parentId: string | null = null): DiscussionItem {
  return {
    id,
    anchorType: "REPORT",
    anchorId: "report-1",
    parentId,
    body: id,
    pageNumber: null,
    quotedText: null,
    deleted: false,
    deletedAt: null,
    author: { id: "user-a", name: "Alice", formerMember: false },
    createdAt: "2026-11-29T00:00:00.000Z",
    updatedAt: "2026-11-29T00:00:00.000Z"
  };
}

describe("P5-T03 discussion UI helpers", () => {
  it("builds anchor-scoped and cursor queries", () => {
    expect(buildDiscussionQuery("FINDING", "finding-1")).toBe(
      "?anchorType=FINDING&anchorId=finding-1"
    );
    expect(buildDiscussionQuery("REPORT", "report-1", "cursor-1")).toBe(
      "?anchorType=REPORT&anchorId=report-1&cursor=cursor-1"
    );
  });

  it("merges pages without duplicating ids", () => {
    expect(
      mergeDiscussionPages([item("a"), item("b")], [item("b"), item("c")]).map((row) => row.id)
    ).toEqual(["a", "b", "c"]);
  });

  it("derives bounded indentation from the loaded parent chain", () => {
    const rows = [item("root"), item("reply", "root"), item("nested", "reply")];
    const byId = indexDiscussions(rows);
    expect(discussionDepth(rows[0]!, byId)).toBe(0);
    expect(discussionDepth(rows[1]!, byId)).toBe(1);
    expect(discussionDepth(rows[2]!, byId)).toBe(2);
    expect(discussionDepth(item("orphan", "missing"), byId)).toBe(0);
  });
});
