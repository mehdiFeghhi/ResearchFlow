import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  listProjects: vi.fn(),
  createProject: vi.fn(),
  projectErrorResponse: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/projects", () => ({
  PROJECT_DESCRIPTION_MAX: 2_000,
  PROJECT_NAME_MAX: 1_000,
  PROJECT_SORT_ORDER_MAX: 1_000_000,
  listProjects: mocks.listProjects,
  createProject: mocks.createProject
}));
vi.mock("@/lib/project-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/project-api")>();
  return { ...actual, projectErrorResponse: mocks.projectErrorResponse };
});

import { GET, POST } from "./route";

const PARAMS = { params: Promise.resolve({ workspaceId: "ws-1" }) };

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

function denied(status: number) {
  return { context: null, error: Response.json({ error: "denied" }, { status }) };
}

function post(body: unknown) {
  return new Request("https://example.test/api/w/ws-1/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("GET/POST /api/w/[workspaceId]/projects", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(allowed());
    mocks.listProjects.mockResolvedValue([]);
    mocks.createProject.mockResolvedValue({ id: "project-1", name: "Graph" });
    mocks.projectErrorResponse.mockReturnValue(
      Response.json({ error: "failed", code: "PROJECT_NOT_FOUND" }, { status: 404 })
    );
  });

  it("lists the authoritative workspace's active projects", async () => {
    mocks.listProjects.mockResolvedValue([{ id: "project-1" }]);
    const response = await GET(
      new Request("https://example.test/api/w/ws-other/projects?workspaceId=spoofed"),
      PARAMS
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ projects: [{ id: "project-1" }] });
    expect(mocks.listProjects).toHaveBeenCalledWith(expect.anything(), {
      workspaceId: "ws-1",
      viewerId: "user-a",
      includeArchived: false
    });
  });

  it("includes archived projects only when requested", async () => {
    await GET(new Request("https://example.test/x?includeArchived=1"), PARAMS);
    expect(mocks.listProjects).toHaveBeenCalledWith(expect.anything(), {
      workspaceId: "ws-1",
      viewerId: "user-a",
      includeArchived: true
    });
  });

  it("lets an owner create a project and ignores a client workspace id", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(allowed("owner"));
    const response = await POST(
      post({ name: "  Graph project  ", description: "desc", workspaceId: "ws-2" }),
      PARAMS
    );
    expect(response.status).toBe(400);
    expect(mocks.createProject).not.toHaveBeenCalled();

    const valid = await POST(post({ name: "  Graph project  ", description: "desc" }), PARAMS);
    expect(valid.status).toBe(201);
    expect(mocks.createProject).toHaveBeenCalledWith(expect.anything(), {
      workspaceId: "ws-1",
      actorId: "user-a",
      name: "Graph project",
      description: "desc"
    });
  });

  it("rejects project creation by an ordinary member", async () => {
    const response = await POST(post({ name: "Graph project" }), PARAMS);
    expect(response.status).toBe(403);
    expect(mocks.createProject).not.toHaveBeenCalled();
  });

  it("requires a writable workspace for creation", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(denied(403));
    expect((await POST(post({ name: "Graph project" }), PARAMS)).status).toBe(403);
    expect(mocks.resolveApiWorkspace).toHaveBeenCalledWith("ws-1", { writable: true });
    expect(mocks.createProject).not.toHaveBeenCalled();
  });

  it.each([
    ["unauthenticated", 401],
    ["non-member", 404]
  ])("propagates the resolver response for %s", async (_label, status) => {
    mocks.resolveApiWorkspace.mockResolvedValue(denied(status));
    expect((await GET(new Request("https://example.test/x"), PARAMS)).status).toBe(status);
    expect(mocks.listProjects).not.toHaveBeenCalled();
  });
});
