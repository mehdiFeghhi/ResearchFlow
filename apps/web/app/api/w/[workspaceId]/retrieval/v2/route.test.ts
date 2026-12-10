import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  retrieveCanonicalV2: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/retrieval-v2/service", () => ({
  retrieveCanonicalV2: mocks.retrieveCanonicalV2
}));

import { POST } from "./route";
import { RetrievalV2Error } from "@/lib/retrieval-v2/types";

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
  return new Request("https://example.test/api/w/ws-1/retrieval/v2", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

function result() {
  return {
    schemaVersion: 2,
    workspaceId: "ws-1",
    scope: { kind: "paper", id: "paper-1" },
    query: "graph",
    retrieval: {
      mode: "lexical",
      degraded: [],
      counts: {
        authorizedPapers: 1,
        eligibleDocuments: 0,
        denseGenerations: 0,
        lexicalCandidates: 0,
        denseCandidates: 0,
        denseValidated: 0,
        staleDenseHitsDropped: 0,
        invalidCandidatesDropped: 0
      },
      coverage: {
        scope: { authorizedPapers: 1, complete: true },
        dense: { eligibleDocuments: 0, coveredDocuments: 0, status: "empty" }
      }
    },
    limit: 10,
    pagination: {
      limit: 10,
      hasMore: false,
      nextCursor: null,
      window: { lexicalDepth: 100, denseDepth: 100, truncated: false }
    },
    items: []
  };
}

describe("POST /api/w/[workspaceId]/retrieval/v2", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(allowed());
    mocks.retrieveCanonicalV2.mockResolvedValue(result());
  });

  it("uses the authoritative route workspace and viewer", async () => {
    const response = await POST(
      post({ scope: "paper", scopeId: "paper-1", query: " graph ", limit: 5 }),
      PARAMS
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store, max-age=0");
    expect(response.headers.get("Pragma")).toBe("no-cache");
    expect(mocks.retrieveCanonicalV2).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      viewerId: "user-a",
      scope: "paper",
      scopeId: "paper-1",
      query: "graph",
      limit: 5,
      signal: expect.any(AbortSignal)
    });
  });

  it("forwards workspace scope with a null scope id", async () => {
    const response = await POST(post({ scope: "workspace", query: " graph " }), PARAMS);
    expect(response.status).toBe(200);
    expect(mocks.retrieveCanonicalV2).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      viewerId: "user-a",
      scope: "workspace",
      scopeId: null,
      query: "graph",
      signal: expect.any(AbortSignal)
    });
  });

  it("passes supported filters through to the service", async () => {
    await POST(
      post({
        scope: "project",
        scopeId: "project-1",
        query: "graph",
        filters: {
          paperIds: ["paper-1"],
          pageRange: { from: 1, to: 2 },
          blockKinds: ["TABLE"]
        }
      }),
      PARAMS
    );
    expect(mocks.retrieveCanonicalV2).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      viewerId: "user-a",
      scope: "project",
      scopeId: "project-1",
      query: "graph",
      filters: {
        paperIds: ["paper-1"],
        pageRange: { from: 1, to: 2 },
        blockKinds: ["TABLE"]
      },
      signal: expect.any(AbortSignal)
    });
  });

  it("forwards an opaque pagination cursor", async () => {
    await POST(
      post({ scope: "workspace", query: "graph", limit: 10, cursor: "signed.cursor" }),
      PARAMS
    );
    expect(mocks.retrieveCanonicalV2).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      viewerId: "user-a",
      scope: "workspace",
      scopeId: null,
      query: "graph",
      limit: 10,
      cursor: "signed.cursor",
      signal: expect.any(AbortSignal)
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
    expect(
      (await POST(
        post({
          scope: "paper",
          scopeId: "p",
          query: "x",
          filters: { pageRange: { from: 3, to: 2 } }
        }),
        PARAMS
      )).status
    ).toBe(400);
    expect(
      (await POST(post({ scope: "workspace", scopeId: "ws-1", query: "x" }), PARAMS)).status
    ).toBe(400);
    expect(
      (await POST(
        post({ scope: "paper", scopeId: "p", query: "x", filters: { blockKinds: ["UNKNOWN"] } }),
        PARAMS
      )).status
    ).toBe(400);
    expect(
      (await POST(
        post({ scope: "paper", scopeId: "p", query: "x", filters: { unknown: true } }),
        PARAMS
      )).status
    ).toBe(400);
    const cursorResponse = await POST(
      post({ scope: "paper", scopeId: "p", query: "x", cursor: "x".repeat(2_049) }),
      PARAMS
    );
    expect(cursorResponse.status).toBe(400);
    expect(await cursorResponse.json()).toMatchObject({ code: "INVALID_CURSOR" });
    expect(mocks.retrieveCanonicalV2).not.toHaveBeenCalled();
  });

  it("propagates unauthenticated and non-member resolver failures", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue({
      context: null,
      error: Response.json({ error: "denied" }, { status: 404 })
    });
    const response = await POST(post({ scope: "workspace", query: "x" }), PARAMS);
    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(mocks.retrieveCanonicalV2).not.toHaveBeenCalled();
  });

  it("maps a typed retrieval error without leaking internal details", async () => {
    mocks.retrieveCanonicalV2.mockRejectedValue(
      new RetrievalV2Error("PROJECT_NOT_FOUND", "Project not found", 404)
    );
    const response = await POST(
      post({ scope: "project", scopeId: "project-1", query: "x" }),
      PARAMS
    );
    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store, max-age=0");
    await expect(response.json()).resolves.toEqual({
      error: "Project not found",
      code: "PROJECT_NOT_FOUND"
    });
  });

  it("maps an unexpected service failure to a generic 503 without internal details", async () => {
    mocks.retrieveCanonicalV2.mockRejectedValue(
      new Error("secret internal host qdrant.internal")
    );
    const response = await POST(post({ scope: "workspace", query: "x" }), PARAMS);
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body).toEqual({
      error: "Retrieval is temporarily unavailable.",
      code: "RETRIEVAL_UNAVAILABLE"
    });
    expect(JSON.stringify(body)).not.toContain("qdrant.internal");
  });
});
