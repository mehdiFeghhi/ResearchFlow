import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildContributionsQuery,
  canShareAnnotation,
  commentDomId,
  contributionKey,
  deriveContributorOptions,
  derivePaperOptions,
  mergeContributionPages,
  mergeContributorOptions,
  mergePaperOptions,
  parseDeepLinkParams,
  shareAnnotation,
  type ContributionItem
} from "./contribution-ui";

function item(
  artifactType: "annotation" | "comment",
  id: string,
  overrides: Partial<ContributionItem> = {}
): ContributionItem {
  return {
    id,
    artifactType,
    paperId: "paper-1",
    paperTitle: "Primary Paper",
    topicIds: ["topic-root"],
    author: { id: "user-a", name: "Alice" },
    visibility: "WORKSPACE",
    createdAt: "2026-01-10T12:00:00.000Z",
    deepLink: `/papers/paper-1?workspaceId=ws-1&artifact=${artifactType}&artifactId=${id}`,
    replyCount: 0,
    ...overrides
  };
}

describe("P3-T07 contribution query and pagination helpers", () => {
  it("builds a query with all filters and passes the opaque cursor verbatim", () => {
    const cursor = "eyJ2IjoxLCJjcmVhdGVkQXQiOiIyMDI2LTAxLTEwVDEyOjAwOjAwLjAwMFoiLCJpZCI6ImEifQ";
    const query = buildContributionsQuery(
      { paperId: "paper-1", topicId: "topic-root", memberId: "user-a", type: "annotation" },
      cursor
    );
    const params = new URLSearchParams(query.replace(/^\?/, ""));
    expect(params.get("paperId")).toBe("paper-1");
    expect(params.get("topicId")).toBe("topic-root");
    expect(params.get("memberId")).toBe("user-a");
    expect(params.get("type")).toBe("annotation");
    expect(params.get("cursor")).toBe(cursor);
  });

  it("produces an empty query when nothing is filtered", () => {
    expect(buildContributionsQuery({}, null)).toBe("");
  });

  it("merges pages without duplicate rows and preserves order", () => {
    const first = [item("annotation", "ann-1"), item("comment", "com-1")];
    const second = [item("comment", "com-1"), item("annotation", "ann-2")];
    const merged = mergeContributionPages(first, second);
    expect(merged.map(contributionKey)).toEqual([
      "annotation:ann-1",
      "comment:com-1",
      "annotation:ann-2"
    ]);
    expect(new Set(merged.map(contributionKey)).size).toBe(3);
  });

  it("derives distinct contributor choices from visible results only (no email or role)", () => {
    const options = deriveContributorOptions([
      item("annotation", "ann-1", { author: { id: "user-a", name: "Alice" } }),
      item("comment", "com-1", { author: { id: "user-a", name: "Alice" } }),
      item("annotation", "ann-2", { author: { id: "user-b", name: null } })
    ]);
    expect(options).toEqual([
      { id: "user-a", name: "Alice" },
      { id: "user-b", name: "user-b" }
    ]);
    expect(JSON.stringify(options)).not.toMatch(/email|role|invitation/i);
  });

  it("derives distinct paper choices from visible results", () => {
    const options = derivePaperOptions([
      item("annotation", "ann-1"),
      item("comment", "com-1", { paperId: "paper-2", paperTitle: null })
    ]);
    expect(options).toHaveLength(2);
    expect(options).toEqual(
      expect.arrayContaining([
        { id: "paper-1", title: "Primary Paper" },
        { id: "paper-2", title: "paper-2" }
      ])
    );
  });
});

describe("P3-T07-2 filter option retention", () => {
  it("keeps known paper and contributor choices when a reset page is empty", () => {
    const knownPapers = [{ id: "paper-1", title: "Primary Paper" }];
    const knownContributors = [{ id: "user-a", name: "Alice" }];

    expect(mergePaperOptions(knownPapers, [])).toEqual(knownPapers);
    expect(mergeContributorOptions(knownContributors, [])).toEqual(knownContributors);
  });

  it("adds newly loaded choices, de-duplicates ids and keeps a stable sort", () => {
    const papers = mergePaperOptions([{ id: "paper-2", title: "Zeta" }], [
      item("annotation", "ann-1", { paperId: "paper-2", paperTitle: "Zeta" }),
      item("comment", "com-1", { paperId: "paper-1", paperTitle: "Alpha" })
    ]);
    expect(papers).toEqual([
      { id: "paper-1", title: "Alpha" },
      { id: "paper-2", title: "Zeta" }
    ]);

    const contributors = mergeContributorOptions([{ id: "user-b", name: "Bob" }], [
      item("annotation", "ann-1", { author: { id: "user-a", name: "Alice" } }),
      item("comment", "com-1", { author: { id: "user-b", name: "Bob" } })
    ]);
    expect(contributors).toEqual([
      { id: "user-a", name: "Alice" },
      { id: "user-b", name: "Bob" }
    ]);
  });

  it("does not let a retained option widen visibility: no email or role fields exist", () => {
    const options = mergeContributorOptions([], [
      item("annotation", "ann-1", { author: { id: "user-x", name: null } })
    ]);
    expect(options).toEqual([{ id: "user-x", name: "user-x" }]);
    expect(JSON.stringify(options)).not.toMatch(/email|role|invitation/i);
  });
});

describe("P3-T07 deep-link parsing", () => {
  it("accepts a valid annotation or comment selection in the authorized workspace", () => {
    expect(parseDeepLinkParams({ workspaceId: "ws-1", artifact: "annotation", artifactId: "ann-1" }, "ws-1")).toEqual({
      type: "annotation",
      id: "ann-1"
    });
    expect(parseDeepLinkParams({ workspaceId: "ws-1", artifact: "comment", artifactId: "com-1" }, "ws-1")).toEqual({
      type: "comment",
      id: "com-1"
    });
  });

  it("ignores mismatched workspaces, invalid artifact types, empty ids and absent params", () => {
    expect(parseDeepLinkParams({ workspaceId: "ws-2", artifact: "annotation", artifactId: "ann-1" }, "ws-1")).toBeNull();
    expect(parseDeepLinkParams({ workspaceId: "ws-1", artifact: "reply", artifactId: "ann-1" }, "ws-1")).toBeNull();
    expect(parseDeepLinkParams({ workspaceId: "ws-1", artifact: "annotation", artifactId: "  " }, "ws-1")).toBeNull();
    expect(parseDeepLinkParams({}, "ws-1")).toBeNull();
  });

  it("provides a stable DOM anchor for comments", () => {
    expect(commentDomId("com-1")).toBe("comment-com-1");
  });
});

describe("P3-T07 author-only share gate and flow", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("allows only the author's own PERSONAL annotation in an active workspace", () => {
    const annotation = { visibility: "PERSONAL" as const, author: { id: "user-a" } };
    expect(canShareAnnotation(annotation, "user-a", true)).toBe(true);
    expect(canShareAnnotation(annotation, "user-b", true)).toBe(false);
    expect(canShareAnnotation({ ...annotation, visibility: "WORKSPACE" }, "user-a", true)).toBe(false);
    expect(canShareAnnotation(annotation, "user-a", false)).toBe(false);
  });

  it("POSTs the strict empty body to the T05 route and reflects WORKSPACE on success", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, shared: true, visibility: "WORKSPACE", sharedAt: "2026-01-10T12:00:00.000Z" })
    });
    vi.stubGlobal("fetch", fetchMock);
    const result = await shareAnnotation({ workspaceId: "ws-1", paperId: "paper-1", annotationId: "ann-1" });
    expect(result).toEqual({ shared: true, visibility: "WORKSPACE" });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/w/ws-1/papers/paper-1/annotations/ann-1/share",
      expect.objectContaining({ method: "POST", body: "{}" })
    );
  });

  it("treats an idempotent repeat share and a server denial as successful/no-op or failure correctly", async () => {
    const idempotent = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, shared: false, visibility: "WORKSPACE", sharedAt: null })
    });
    vi.stubGlobal("fetch", idempotent);
    expect(await shareAnnotation({ workspaceId: "ws-1", paperId: "paper-1", annotationId: "ann-1" })).toEqual({
      shared: false,
      visibility: "WORKSPACE"
    });

    const denied = vi.fn().mockResolvedValue({ ok: false, status: 404, json: async () => ({}) });
    vi.stubGlobal("fetch", denied);
    await expect(
      shareAnnotation({ workspaceId: "ws-1", paperId: "paper-1", annotationId: "foreign" })
    ).rejects.toThrow("share failed");
  });
});
