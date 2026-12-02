import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  getDiscussion: vi.fn(),
  updateDiscussion: vi.fn(),
  deleteDiscussion: vi.fn(),
  discussionErrorResponse: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/discussions", () => ({
  getDiscussion: mocks.getDiscussion,
  updateDiscussion: mocks.updateDiscussion,
  deleteDiscussion: mocks.deleteDiscussion,
  discussionErrorResponse: mocks.discussionErrorResponse
}));

import { DELETE, GET, PATCH } from "./route";

const PARAMS = {
  params: Promise.resolve({ workspaceId: "ws-1", discussionId: "discussion-1" })
};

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

function request(method: string, body?: unknown) {
  return new Request("https://example.test/api/w/ws-1/discussions/discussion-1", {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}

describe("/api/w/[workspaceId]/discussions/[discussionId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(allowed());
    mocks.getDiscussion.mockResolvedValue({ id: "discussion-1" });
    mocks.updateDiscussion.mockResolvedValue({ id: "discussion-1", body: "Edited" });
    mocks.deleteDiscussion.mockResolvedValue({ deleted: true });
    mocks.discussionErrorResponse.mockReturnValue(
      Response.json({ error: "denied" }, { status: 403 })
    );
  });

  it("reads one discussion after server-side anchor authorization", async () => {
    const response = await GET(request("GET"), PARAMS);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ discussion: { id: "discussion-1" } });
    expect(mocks.getDiscussion).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      viewerId: "user-a",
      actorRole: "member",
      discussionId: "discussion-1"
    });
  });

  it("updates and tombstones a discussion", async () => {
    const updated = await PATCH(request("PATCH", { body: " Edited " }), PARAMS);
    expect(updated.status).toBe(200);
    expect(mocks.updateDiscussion).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      discussionId: "discussion-1",
      actor: { id: "user-a", email: "a@example.test", name: "Alice", role: "member" },
      body: "Edited"
    });

    const deleted = await DELETE(request("DELETE"), PARAMS);
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({ deleted: true });
    expect(mocks.deleteDiscussion).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      discussionId: "discussion-1",
      actor: { id: "user-a", email: "a@example.test", name: "Alice", role: "member" }
    });
  });

  it("rejects empty or oversized updates and unknown fields", async () => {
    expect((await PATCH(request("PATCH", { body: "   " }), PARAMS)).status).toBe(400);
    expect((await PATCH(request("PATCH", { body: "x".repeat(20_001) }), PARAMS)).status).toBe(400);
    expect(
      (await PATCH(request("PATCH", { body: "ok", discussionId: "other" }), PARAMS)).status
    ).toBe(400);
    expect(mocks.updateDiscussion).not.toHaveBeenCalled();
  });
});
