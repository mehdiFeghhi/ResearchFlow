import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  retrieve: vi.fn(),
  retrievalErrorResponse: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/retrieval", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/retrieval")>();
  return {
    ...actual,
    retrieve: mocks.retrieve,
    retrievalErrorResponse: mocks.retrievalErrorResponse
  };
});

import { POST } from "./route";

const PARAMS = { params: Promise.resolve({ workspaceId: "ws-1" }) };

function allowed() {
  return {
    error: null,
    context: {
      user: { id: "user-a", email: "a@example.test", name: "Alice" },
      workspaceId: "ws-1",
      workspace: { id: "ws-1", name: "Workspace one", status: "ACTIVE", deletedAt: null },
      role: "member",
      writable: true
    }
  };
}

function post(body: unknown) {
  return new Request("https://example.test/api/w/ws-1/retrieval", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("POST /api/w/[workspaceId]/retrieval", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(allowed());
    mocks.retrieve.mockResolvedValue({
      scope: "paper",
      scopeId: "paper-1",
      query: "graph",
      mode: "lexical",
      degraded: "embeddings-unavailable",
      limit: 10,
      paperCount: 1,
      chunkCount: 1,
      items: []
    });
    mocks.retrievalErrorResponse.mockReturnValue(
      Response.json({ error: "not found", code: "PAPER_NOT_FOUND" }, { status: 404 })
    );
  });

  it("uses the authoritative route workspace and viewer", async () => {
    const response = await POST(
      post({ scope: "paper", scopeId: "paper-1", query: " graph ", limit: 5 }),
      PARAMS
    );
    expect(response.status).toBe(200);
    expect(mocks.retrieve).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      viewerId: "user-a",
      scope: "paper",
      scopeId: "paper-1",
      query: "graph",
      limit: 5
    });
  });

  it("rejects malformed bodies and unknown fields", async () => {
    expect((await POST(post({ scope: "paper", query: "graph" }), PARAMS)).status).toBe(400);
    expect((await POST(post({ scope: "project", query: "graph" }), PARAMS)).status).toBe(400);
    expect((await POST(post({ scope: "universe", query: "graph" }), PARAMS)).status).toBe(400);
    expect((await POST(post({ scope: "paper", scopeId: "p", query: "" }), PARAMS)).status).toBe(400);
    expect(
      (await POST(post({ scope: "paper", scopeId: "p", query: "x", workspaceId: "ws-2" }), PARAMS))
        .status
    ).toBe(400);
    expect(
      (await POST(post({ scope: "paper", scopeId: "p", query: "x".repeat(2_001) }), PARAMS)).status
    ).toBe(400);
    expect(
      (await POST(post({ scope: "paper", scopeId: "p", query: "x", limit: 51 }), PARAMS)).status
    ).toBe(400);
    expect(mocks.retrieve).not.toHaveBeenCalled();
  });

  it("propagates unauthenticated and non-member resolver failures", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue({
      context: null,
      error: Response.json({ error: "denied" }, { status: 404 })
    });
    expect((await POST(post({ scope: "workspace", query: "x" }), PARAMS)).status).toBe(404);
    expect(mocks.retrieve).not.toHaveBeenCalled();
  });

  it("passes a valid project scope and maps its service errors", async () => {
    mocks.retrieve.mockRejectedValue(
      Object.assign(new Error("not found"), {
        status: 404,
        code: "PROJECT_NOT_FOUND"
      })
    );
    const response = await POST(
      post({ scope: "project", scopeId: "project-1", query: "x" }),
      PARAMS
    );
    expect(response.status).toBe(404);
    expect(mocks.retrieve).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      viewerId: "user-a",
      scope: "project",
      scopeId: "project-1",
      query: "x",
      limit: undefined
    });
    expect(mocks.retrievalErrorResponse).toHaveBeenCalled();
  });
});
