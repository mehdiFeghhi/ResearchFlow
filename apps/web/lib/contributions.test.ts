import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  prisma: {
    annotation: { findMany: vi.fn() },
    comment: { findMany: vi.fn(), groupBy: vi.fn() },
    workspacePaperTopic: { findMany: vi.fn() },
    paper: { findMany: vi.fn() },
    readingStateRecord: { findMany: vi.fn() },
    libraryResource: { findMany: vi.fn() }
  },
  getTopicSubtreeIds: vi.fn()
}));

vi.mock("@paper-viewer/db", () => ({ prisma: mocks.prisma }));
vi.mock("@paper-viewer/db/topic-graph", () => ({ getTopicSubtreeIds: mocks.getTopicSubtreeIds }));

import {
  ContributionValidationError,
  decodeCursor,
  DEFAULT_CONTRIBUTION_LIMIT,
  encodeCursor,
  listContributions,
  MAX_CONTRIBUTION_LIMIT,
  parseContributionQuery
} from "./contributions";
import { visibleAnnotationWhere, visibleCommentWhere } from "@paper-viewer/core/visibility";

const WORKSPACE = "ws-1";
const VIEWER = "user-viewer";
const AT = new Date("2026-01-10T12:00:00.000Z");

function resetMocks() {
  vi.resetAllMocks();
  mocks.prisma.annotation.findMany.mockResolvedValue([]);
  mocks.prisma.comment.findMany.mockResolvedValue([]);
  mocks.prisma.comment.groupBy.mockResolvedValue([]);
  mocks.prisma.workspacePaperTopic.findMany.mockResolvedValue([]);
  mocks.prisma.paper.findMany.mockResolvedValue([]);
  mocks.prisma.libraryResource.findMany.mockResolvedValue(
    [
      "paper-1",
      "paper-2",
      "paper-7",
      "paper-from-topic",
      "paper-a",
      "paper-b"
    ].map((paperId) => ({ paperId }))
  );
  mocks.getTopicSubtreeIds.mockResolvedValue([]);
}

function annotationRow(id: string, paperId = "paper-1") {
  return {
    id,
    paperId,
    visibility: "WORKSPACE" as const,
    createdAt: AT,
    author: { id: "user-a", name: "Alice" }
  };
}

function commentRow(id: string, annotationId: string | null = null, paperId = "paper-1") {
  return {
    id,
    paperId,
    annotationId,
    createdAt: AT,
    author: { id: "user-b", name: "Bob" },
    annotation: annotationId === null ? null : { visibility: "PERSONAL" as const }
  };
}

describe("P3-T06 cursor encoding", () => {
  it("round-trips the full ordering tuple", () => {
    const payload = { v: 1 as const, createdAt: AT.toISOString(), id: "ann-1", artifactType: "annotation" as const };
    expect(decodeCursor(encodeCursor(payload))).toEqual(payload);
  });

  it.each([
    ["not base64 json", "%%%not-a-cursor%%%"],
    ["wrong shape", Buffer.from(JSON.stringify({ v: 1, id: "x" })).toString("base64url")],
    ["bad date", Buffer.from(JSON.stringify({ v: 1, createdAt: "yesterday", id: "x", artifactType: "annotation" })).toString("base64url")],
    ["bad type", Buffer.from(JSON.stringify({ v: 1, createdAt: AT.toISOString(), id: "x", artifactType: "reply" })).toString("base64url")],
    ["non-canonical ordering", Buffer.from(JSON.stringify({ id: "x", artifactType: "annotation", createdAt: AT.toISOString(), v: 1 })).toString("base64url")]
  ])("rejects %s", (_label, raw) => {
    expect(() => decodeCursor(raw)).toThrow(ContributionValidationError);
  });
});

describe("P3-T06 query validation", () => {
  beforeEach(resetMocks);

  it("uses defaults when no parameters are supplied", () => {
    expect(parseContributionQuery(new URL("https://example.test/api/w/ws-1/contributions"))).toEqual({
      limit: DEFAULT_CONTRIBUTION_LIMIT
    });
  });

  it("parses all approved filters and a valid cursor", () => {
    const cursor = encodeCursor({ v: 1, createdAt: AT.toISOString(), id: "ann-1", artifactType: "annotation" });
    const parsed = parseContributionQuery(
      new URL(`https://example.test/api/w/ws-1/contributions?paperId=p1&topicId=t1&memberId=u1&type=comment&limit=25&cursor=${cursor}`)
    );
    expect(parsed).toEqual({
      paperId: "p1",
      topicId: "t1",
      memberId: "u1",
      type: "comment",
      limit: 25,
      cursor
    });
  });

  it("caps limit at 100 and accepts the boundary", () => {
    expect(parseContributionQuery(new URL("https://example.test/x?limit=200")).limit).toBe(MAX_CONTRIBUTION_LIMIT);
    expect(parseContributionQuery(new URL("https://example.test/x?limit=100")).limit).toBe(100);
  });

  it.each(["0", "-1", "1.5", "abc"])("rejects invalid limit %s", (limit) => {
    expect(() => parseContributionQuery(new URL(`https://example.test/x?limit=${limit}`))).toThrow(
      ContributionValidationError
    );
  });

  it("rejects an unapproved artifact type and a malformed cursor", () => {
    expect(() => parseContributionQuery(new URL("https://example.test/x?type=reply"))).toThrow(
      ContributionValidationError
    );
    expect(() => parseContributionQuery(new URL("https://example.test/x?cursor=bogus"))).toThrow(
      ContributionValidationError
    );
  });
});

describe("P3-T06 listContributions", () => {
  beforeEach(resetMocks);

  it("applies central visibility predicates at the query layer for both artifact types", async () => {
    mocks.prisma.annotation.findMany.mockResolvedValue([annotationRow("ann-1")]);
    mocks.prisma.comment.findMany.mockResolvedValue([commentRow("com-1")]);
    mocks.prisma.paper.findMany.mockResolvedValue([{ id: "paper-1", title: "A Paper" }]);

    const page = await listContributions({ workspaceId: WORKSPACE, viewerId: VIEWER, limit: 10 });

    const annotationArgs = mocks.prisma.annotation.findMany.mock.calls[0]![0];
    const commentArgs = mocks.prisma.comment.findMany.mock.calls[0]![0];
    expect(annotationArgs.where).toMatchObject({ workspaceId: WORKSPACE, OR: visibleAnnotationWhere(VIEWER).OR });
    expect(commentArgs.where).toMatchObject({
      workspaceId: WORKSPACE,
      parentId: null,
      OR: visibleCommentWhere(VIEWER).OR
    });
    expect(annotationArgs.take).toBe(11);
    expect(commentArgs.take).toBe(11);
    // Same createdAt: descending id puts "com-1" before "ann-1".
    expect(page.items.map((item) => item.artifactType)).toEqual(["comment", "annotation"]);
    const annotation = page.items.find((item) => item.artifactType === "annotation")!;
    const comment = page.items.find((item) => item.artifactType === "comment")!;
    expect(annotation).toMatchObject({
      id: "ann-1",
      author: { id: "user-a", name: "Alice" },
      visibility: "WORKSPACE",
      paperId: "paper-1",
      paperTitle: "A Paper"
    });
    expect(comment.visibility).toBe("WORKSPACE"); // paper-level thread
    expect(annotation.deepLink).toContain(`/papers/paper-1?workspaceId=${WORKSPACE}&artifact=annotation&artifactId=ann-1`);
    expect(Object.keys(annotation)).not.toContain("snapshot");
    expect(mocks.prisma.readingStateRecord.findMany).not.toHaveBeenCalled();
  });

  it("skips the other artifact branch for a type filter", async () => {
    await listContributions({ workspaceId: WORKSPACE, viewerId: VIEWER, limit: 5, type: "comment" });
    expect(mocks.prisma.annotation.findMany).not.toHaveBeenCalled();
    expect(mocks.prisma.comment.findMany).toHaveBeenCalledTimes(1);
  });

  it("resolves the active topic subtree and narrows both branches to linked papers", async () => {
    mocks.getTopicSubtreeIds.mockResolvedValue(["root", "child"]);
    mocks.prisma.workspacePaperTopic.findMany
      .mockResolvedValueOnce([{ paperId: "paper-2" }, { paperId: "paper-2" }])
      .mockResolvedValueOnce([]);

    await listContributions({ workspaceId: WORKSPACE, viewerId: VIEWER, limit: 5, topicId: "root" });

    expect(mocks.getTopicSubtreeIds).toHaveBeenCalledWith(mocks.prisma, {
      workspaceId: WORKSPACE,
      topicId: "root"
    });
    expect(mocks.getTopicSubtreeIds.mock.calls[0]![1]).not.toHaveProperty("includeArchived");
    expect(mocks.prisma.annotation.findMany.mock.calls[0]![0].where.paperId).toEqual({ in: ["paper-2"] });
    expect(mocks.prisma.comment.findMany.mock.calls[0]![0].where.paperId).toEqual({ in: ["paper-2"] });
  });

  it("returns an empty page for an archived topic subtree without reading artifacts", async () => {
    mocks.getTopicSubtreeIds.mockResolvedValue([]);
    const page = await listContributions({ workspaceId: WORKSPACE, viewerId: VIEWER, limit: 5, topicId: "archived" });
    expect(page).toEqual({ items: [], nextCursor: null, limit: 5 });
    expect(mocks.prisma.annotation.findMany).not.toHaveBeenCalled();
    expect(mocks.prisma.comment.findMany).not.toHaveBeenCalled();
  });

  it("applies paper, member and cursor filters to both branches", async () => {
    const cursor = encodeCursor({ v: 1, createdAt: AT.toISOString(), id: "ann-9", artifactType: "annotation" });
    await listContributions({
      workspaceId: WORKSPACE,
      viewerId: VIEWER,
      limit: 5,
      paperId: "paper-7",
      memberId: "user-a",
      cursor
    });
    for (const call of [mocks.prisma.annotation.findMany, mocks.prisma.comment.findMany]) {
      const where = call.mock.calls[0]![0].where;
      expect(where.paperId).toEqual({ in: ["paper-7"] });
      expect(where.authorId).toBe("user-a");
      // Cursor OR must live under AND so it cannot overwrite visibility OR.
      expect(Array.isArray(where.OR)).toBe(true);
      expect(where.AND[0].OR.some((branch: Record<string, unknown>) => branch.createdAt !== undefined)).toBe(true);
    }
  });

  it("merges deterministically without duplicate items and emits a stable cursor", async () => {
    const later = new Date("2026-01-11T12:00:00.000Z");
    mocks.prisma.annotation.findMany
      .mockResolvedValueOnce([annotationRow("shared-id"), { ...annotationRow("ann-new"), createdAt: later }])
      .mockResolvedValueOnce([]);
    mocks.prisma.comment.findMany.mockResolvedValueOnce([commentRow("shared-id")]);

    const page = await listContributions({ workspaceId: WORKSPACE, viewerId: VIEWER, limit: 2 });

    expect(page.items.map((item) => [item.id, item.artifactType])).toEqual([
      ["ann-new", "annotation"],
      ["shared-id", "annotation"],
      ["shared-id", "comment"]
    ].slice(0, 2));
    expect(new Set(page.items.map((item) => `${item.artifactType}:${item.id}`)).size).toBe(page.items.length);
    expect(decodeCursor(page.nextCursor!)).toEqual({
      v: 1,
      createdAt: AT.toISOString(),
      id: "shared-id",
      artifactType: "annotation"
    });
  });

  it("derives visibility-filtered, batched reply counts with no reply rows", async () => {
    mocks.prisma.annotation.findMany.mockResolvedValue([annotationRow("ann-1")]);
    mocks.prisma.comment.findMany.mockResolvedValue([commentRow("com-root", "ann-1")]);
    mocks.prisma.comment.groupBy
      .mockResolvedValueOnce([{ annotationId: "ann-1", _count: { _all: 3 } }])
      .mockResolvedValueOnce([{ parentId: "com-root", _count: { _all: 2 } }]);

    const page = await listContributions({ workspaceId: WORKSPACE, viewerId: VIEWER, limit: 10 });

    expect(page.items.map((item) => item.replyCount)).toEqual([2, 3]); // comment first by descending id
    expect(page.items.every((item) => String(item.artifactType) !== "reply")).toBe(true);
    expect(mocks.prisma.comment.groupBy).toHaveBeenCalledTimes(2);
    for (const call of mocks.prisma.comment.groupBy.mock.calls) {
      expect(call[0].where).toMatchObject({ workspaceId: WORKSPACE, OR: visibleCommentWhere(VIEWER).OR });
    }
    expect(mocks.prisma.comment.findMany.mock.calls[0]![0].where.parentId).toBeNull();
  });

  it("returns a null cursor when the page is complete", async () => {
    mocks.prisma.annotation.findMany.mockResolvedValue([annotationRow("ann-1")]);
    const page = await listContributions({ workspaceId: WORKSPACE, viewerId: VIEWER, limit: 5 });
    expect(page.nextCursor).toBeNull();
  });
});

/**
 * P3-T06 combined-filter regression (Decision C).
 *
 * `paperId ?? topicPaperIds` silently discarded the topic subtree whenever a
 * paper id was supplied. These cases pin the intended intersection on both the
 * annotation and the top-level comment read paths.
 */
describe("P3-T06 combined paperId + topicId filter (regression)", () => {
  beforeEach(resetMocks);

  function topicLinksTo(...paperIds: string[]) {
    mocks.getTopicSubtreeIds.mockResolvedValue(["root", "child"]);
    mocks.prisma.workspacePaperTopic.findMany.mockResolvedValueOnce(
      paperIds.map((paperId) => ({ paperId }))
    );
  }

  it("1. paperId only narrows both branches to the exact paper", async () => {
    await listContributions({ workspaceId: WORKSPACE, viewerId: VIEWER, limit: 5, paperId: "paper-7" });
    for (const call of [mocks.prisma.annotation.findMany, mocks.prisma.comment.findMany]) {
      expect(call.mock.calls[0]![0].where.paperId).toEqual({ in: ["paper-7"] });
    }
    expect(mocks.getTopicSubtreeIds).not.toHaveBeenCalled();
  });

  it("2. topicId only narrows both branches to the active subtree papers", async () => {
    topicLinksTo("paper-from-topic", "paper-from-topic");
    await listContributions({ workspaceId: WORKSPACE, viewerId: VIEWER, limit: 5, topicId: "root" });
    for (const call of [mocks.prisma.annotation.findMany, mocks.prisma.comment.findMany]) {
      expect(call.mock.calls[0]![0].where.paperId).toEqual({ in: ["paper-from-topic"] });
    }
  });

  it("3. both filters with a matching paper intersect to that paper on both branches", async () => {
    topicLinksTo("paper-a", "paper-7", "paper-b");
    mocks.prisma.annotation.findMany.mockResolvedValue([annotationRow("ann-1", "paper-7")]);
    mocks.prisma.comment.findMany.mockResolvedValue([commentRow("com-1", null, "paper-7")]);

    const page = await listContributions({
      workspaceId: WORKSPACE,
      viewerId: VIEWER,
      limit: 5,
      paperId: "paper-7",
      topicId: "root"
    });

    for (const call of [mocks.prisma.annotation.findMany, mocks.prisma.comment.findMany]) {
      expect(call.mock.calls[0]![0].where.paperId).toEqual({ in: ["paper-7"] });
    }
    expect(page.items.map((item) => item.id).sort()).toEqual(["ann-1", "com-1"]);
  });

  it("4. both filters with a non-matching paper return an empty page without artifact reads", async () => {
    topicLinksTo("paper-a", "paper-b");
    const page = await listContributions({
      workspaceId: WORKSPACE,
      viewerId: VIEWER,
      limit: 5,
      paperId: "paper-7",
      topicId: "root"
    });
    expect(page).toEqual({ items: [], nextCursor: null, limit: 5 });
    expect(mocks.prisma.annotation.findMany).not.toHaveBeenCalled();
    expect(mocks.prisma.comment.findMany).not.toHaveBeenCalled();
    expect(mocks.prisma.comment.groupBy).not.toHaveBeenCalled();
  });

  it("5. an empty topic subtree short-circuits even when a paperId is supplied", async () => {
    mocks.getTopicSubtreeIds.mockResolvedValue([]);
    const page = await listContributions({
      workspaceId: WORKSPACE,
      viewerId: VIEWER,
      limit: 5,
      paperId: "paper-7",
      topicId: "archived"
    });
    expect(page).toEqual({ items: [], nextCursor: null, limit: 5 });
    expect(mocks.prisma.annotation.findMany).not.toHaveBeenCalled();
    expect(mocks.prisma.comment.findMany).not.toHaveBeenCalled();
  });

  it("6. central visibility predicates remain intact with both filters active", async () => {
    topicLinksTo("paper-7");
    mocks.prisma.annotation.findMany.mockResolvedValue([annotationRow("ann-1", "paper-7")]);
    mocks.prisma.comment.findMany.mockResolvedValue([commentRow("com-1", null, "paper-7")]);

    await listContributions({ workspaceId: WORKSPACE, viewerId: VIEWER, limit: 5, paperId: "paper-7", topicId: "root" });

    expect(mocks.prisma.annotation.findMany.mock.calls[0]![0].where).toMatchObject({
      workspaceId: WORKSPACE,
      OR: visibleAnnotationWhere(VIEWER).OR,
      paperId: { in: ["paper-7"] }
    });
    expect(mocks.prisma.comment.findMany.mock.calls[0]![0].where).toMatchObject({
      workspaceId: WORKSPACE,
      parentId: null,
      OR: visibleCommentWhere(VIEWER).OR,
      paperId: { in: ["paper-7"] }
    });
  });

  it("7. the cursor predicate composes with both filters on both branches", async () => {
    topicLinksTo("paper-7", "paper-a");
    const cursor = encodeCursor({ v: 1, createdAt: AT.toISOString(), id: "ann-9", artifactType: "annotation" });
    await listContributions({
      workspaceId: WORKSPACE,
      viewerId: VIEWER,
      limit: 5,
      paperId: "paper-7",
      topicId: "root",
      cursor
    });
    for (const call of [mocks.prisma.annotation.findMany, mocks.prisma.comment.findMany]) {
      const where = call.mock.calls[0]![0].where;
      expect(where.paperId).toEqual({ in: ["paper-7"] });
      expect(Array.isArray(where.OR)).toBe(true);
      expect(where.AND[0].OR.some((branch: Record<string, unknown>) => branch.createdAt !== undefined)).toBe(true);
    }
  });
});
