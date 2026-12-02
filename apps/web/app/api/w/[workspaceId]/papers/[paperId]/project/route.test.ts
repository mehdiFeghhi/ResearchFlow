import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/paper-access", () => ({ canMutatePaperForUser: async () => true }));

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  getPaperProject: vi.fn(),
  filePaperInProject: vi.fn(),
  projectErrorResponse: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/projects", () => ({
  getPaperProject: mocks.getPaperProject,
  filePaperInProject: mocks.filePaperInProject
}));
vi.mock("@/lib/project-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/project-api")>();
  return { ...actual, projectErrorResponse: mocks.projectErrorResponse };
});

import { GET, PATCH } from "./route";

const PARAMS = { params: Promise.resolve({ workspaceId: "ws-1", paperId: "paper-1" }) };

function allowed(role: "owner" | "admin" | "member" = "member", writable = true) {
  return {
    error: null,
    context: {
      user: { id: "user-a", email: "a@example.test", name: "Alice" },
      workspaceId: "ws-1",
      role,
      writable
    }
  };
}

function patch(body: unknown) {
  return new Request("https://example.test/api/w/ws-1/papers/paper-1/project", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("/api/w/[workspaceId]/papers/[paperId]/project", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(allowed());
    mocks.getPaperProject.mockResolvedValue({
      paperId: "paper-1",
      projectId: "project-1",
      project: { id: "project-1", name: "Graph", archived: false, sortOrder: 0 }
    });
    mocks.filePaperInProject.mockResolvedValue({
      paperId: "paper-1",
      projectId: "project-1"
    });
    mocks.projectErrorResponse.mockReturnValue(
      Response.json({ error: "failed", code: "PROJECT_NOT_FOUND" }, { status: 404 })
    );
  });

  it("reads the paper's current project for an active member", async () => {
    const response = await GET(
      new Request("https://example.test/api/w/ws-1/papers/paper-1/project"),
      PARAMS
    );
    expect(response.status).toBe(200);
    expect(mocks.getPaperProject).toHaveBeenCalledWith(expect.anything(), {
      workspaceId: "ws-1",
      paperId: "paper-1",
      viewerId: "user-a"
    });
  });

  it("lets any active member file and unfile a paper", async () => {
    const filed = await PATCH(patch({ projectId: "project-1" }), PARAMS);
    expect(filed.status).toBe(200);
    expect(mocks.filePaperInProject).toHaveBeenLastCalledWith(expect.anything(), {
      workspaceId: "ws-1",
      paperId: "paper-1",
      projectId: "project-1",
      viewerId: "user-a"
    });

    const unfiled = await PATCH(patch({ projectId: null }), PARAMS);
    expect(unfiled.status).toBe(200);
    expect(mocks.filePaperInProject).toHaveBeenLastCalledWith(expect.anything(), {
      workspaceId: "ws-1",
      paperId: "paper-1",
      projectId: null,
      viewerId: "user-a"
    });
  });

  it("rejects unknown fields, a missing projectId and client workspace ids", async () => {
    expect((await PATCH(patch({}), PARAMS)).status).toBe(400);
    expect(
      (await PATCH(patch({ projectId: "project-1", workspaceId: "ws-2" }), PARAMS)).status
    ).toBe(400);
    expect(mocks.filePaperInProject).not.toHaveBeenCalled();
  });

  it("requires a writable workspace for filing", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue({
      context: null,
      error: Response.json({ error: "archived" }, { status: 403 })
    });
    expect((await PATCH(patch({ projectId: null }), PARAMS)).status).toBe(403);
    expect(mocks.resolveApiWorkspace).toHaveBeenCalledWith("ws-1", { writable: true });
    expect(mocks.filePaperInProject).not.toHaveBeenCalled();
  });

  it("maps a cross-workspace project service error", async () => {
    mocks.filePaperInProject.mockRejectedValue(new Error("foreign"));
    const response = await PATCH(patch({ projectId: "foreign-project" }), PARAMS);
    expect(response.status).toBe(404);
    expect(mocks.projectErrorResponse).toHaveBeenCalledTimes(1);
  });
});
