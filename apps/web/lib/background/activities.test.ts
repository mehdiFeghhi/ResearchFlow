import { describe, expect, it, vi } from "vitest";
import { buildContributionMetadata, recordContributionActivity } from "./activities";

describe("P3-T04 contribution metadata allowlist", () => {
  it("keeps only resource ids and small scalar labels", () => {
    expect(
      buildContributionMetadata({
        paperId: "p-1",
        annotationId: "a-1",
        parentId: "c-1",
        annotationType: "highlight",
        labelCount: 2
      })
    ).toEqual({
      paperId: "p-1",
      annotationId: "a-1",
      parentId: "c-1",
      annotationType: "highlight",
      labelCount: 2
    });
  });

  it("drops content, paths, credentials and nested values", () => {
    const result = buildContributionMetadata({
      body: "SECRET BODY",
      quotedText: "SECRET QUOTE",
      path: "/tmp/secret",
      url: "https://example.com/secret",
      apiKey: "sk-secret",
      nested: { body: "hidden" },
      paperId: "p-1"
    });
    expect(result).toEqual({ paperId: "p-1" });
    expect(JSON.stringify(result)).not.toMatch(/SECRET|secret|apiKey|body|path|url/);
  });

  it("returns null for non-objects and for objects with no allowed keys", () => {
    expect(buildContributionMetadata(null)).toBeNull();
    expect(buildContributionMetadata("paperId")).toBeNull();
    expect(buildContributionMetadata({ body: "x" })).toBeNull();
  });

  it("passes only allowlisted metadata to recordActivity", async () => {
    const create = vi.fn().mockResolvedValue({ id: "activity-1" });
    await recordContributionActivity(
      { activity: { create, findMany: vi.fn() } },
      {
        workspaceId: "ws-1",
        actorId: "u-1",
        type: "COMMENT_CREATED",
        resourceType: "comment",
        resourceId: "c-1",
        metadata: { body: "SECRET BODY", paperId: "p-1" }
      }
    );
    expect(create).toHaveBeenCalledTimes(1);
    const data = create.mock.calls[0]?.[0].data;
    expect(data.metadata).toEqual({ paperId: "p-1" });
    expect(JSON.stringify(data)).not.toContain("SECRET BODY");
  });
});
