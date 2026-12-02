import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  listDiscussions: vi.fn(),
  createDiscussion: vi.fn(),
  parseDiscussionQuery: vi.fn(),
  discussionErrorResponse: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/discussions", () => ({
  listDiscussions: mocks.listDiscussions,
  createDiscussion: mocks.createDiscussion,
  parseDiscussionQuery: mocks.parseDiscussionQuery,
  discussionErrorResponse: mocks.discussionErrorResponse
}));

import { GET, POST } from "./route";

const PARAMS = { params: Promise.resolve({ workspaceId: "ws-1" }) };

function allowed(writable = true) {
  return {
    error: null,
    context: {
      user: { id: "user-a", email: "a@example.test", name: "Alice" },
      workspaceId: "ws-1",
      workspace: { id: "ws-1", name: "Workspace one", status: "ACTIVE", deletedAt: null },
      role: "member",
      writable
    }
  };
}

function post(body: unknown) {
  return new Request("https://example.test/api/w/ws-1/discussions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("GET/POST /api/w/[workspaceId]/discussions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(allowed());
    mocks.parseDiscussionQuery.mockReturnValue({
      anchorType: "REPORT",
      anchorId: "report-1",
      limit: 30
    });
    mocks.listDiscussions.mockResolvedValue({ items: [], nextCursor: null, limit: 30 });
    mocks.createDiscussion.mockResolvedValue({ id: "discussion-1" });
    mocks.discussionErrorResponse.mockReturnValue(
      Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 })
    );
  });

  it("lists a thread for the authoritative route workspace", async () => {
    const page = { items: [{ id: "discussion-1" }], nextCursor: null, limit: 30 };
    mocks.listDiscussions.mockResolvedValue(page);
    const response = await GET(
      new Request("https://example.test/api/w/ws-other/discussions?anchorType=REPORT&anchorId=report-1"),
      PARAMS
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(page);
    expect(mocks.listDiscussions).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      viewerId: "user-a",
      actorRole: "member",
      filters: { anchorType: "REPORT", anchorId: "report-1", limit: 30 }
    });
  });

  it("creates a comment with a server-resolved workspace and actor", async () => {
    const response = await POST(
      post({
        anchorType: "FINDING",
        anchorId: "finding-1",
        body: "  A comment  ",
        parentId: null
      }),
      PARAMS
    );
    expect(response.status).toBe(201);
    expect(mocks.createDiscussion).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      actor: { id: "user-a", email: "a@example.test", name: "Alice", role: "member" },
      anchorType: "FINDING",
      anchorId: "finding-1",
      body: "A comment",
      parentId: null
    });
  });

  it("rejects unknown fields, bad anchors and oversized bodies", async () => {
    expect(
      (
        await POST(
          post({ anchorType: "REPORT", anchorId: "r-1", body: "x", workspaceId: "ws-2" }),
          PARAMS
        )
      ).status
    ).toBe(400);
    expect(
      (await POST(post({ anchorType: "PAPER", anchorId: "r-1", body: "x" }), PARAMS)).status
    ).toBe(400);
    expect(
      (await POST(post({ anchorType: "REPORT", anchorId: "r-1", body: "   " }), PARAMS)).status
    ).toBe(400);
    expect(
      (
        await POST(
          post({ anchorType: "REPORT", anchorId: "r-1", body: "x".repeat(20_001) }),
          PARAMS
        )
      ).status
    ).toBe(400);
    expect(mocks.createDiscussion).not.toHaveBeenCalled();
  });

  it.each([
    ["unauthenticated", 401],
    ["non-member", 404]
  ])("propagates resolver failures for %s", async (_label, status) => {
    mocks.resolveApiWorkspace.mockResolvedValue({
      context: null,
      error: Response.json({ error: "denied" }, { status })
    });
    expect((await GET(new Request("https://example.test/x"), PARAMS)).status).toBe(status);
    expect(mocks.listDiscussions).not.toHaveBeenCalled();
  });
});
