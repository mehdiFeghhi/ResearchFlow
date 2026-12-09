import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  listProjectPage: vi.fn(),
  createProject: vi.fn(),
  projectErrorResponse: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/projects", () => ({
  PROJECT_DESCRIPTION_MAX: 2_000,
  PROJECT_NAME_MAX: 1_000,
  PROJECT_SORT_ORDER_MAX: 1_000_000,
  listProjectPage: mocks.listProjectPage,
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
    mocks.listProjectPage.mockResolvedValue({ projects: [], nextCursor: null, limit: 25 });
    mocks.createProject.mockResolvedValue({ id: "project-1", name: "Graph" });
    mocks.projectErrorResponse.mockReturnValue(
      Response.json({ error: "failed", code: "PROJECT_NOT_FOUND" }, { status: 404 })
    );
  });

  it("lists the authoritative workspace's projects with bounded query state", async () => {
    mocks.listProjectPage.mockResolvedValue({
      projects: [{ id: "project-1" }],
      nextCursor: "next",
      limit: 10
    });
    const response = await GET(
      new Request(
        "https://example.test/api/w/ws-other/projects?workspaceId=spoofed&q=graph&limit=10&includeArchived=1&cursor=abc"
      ),
      PARAMS
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      projects: [{ id: "project-1" }],
      nextCursor: "next",
      limit: 10
    });
    expect(mocks.listProjectPage).toHaveBeenCalledWith(expect.anything(), {
      workspaceId: "ws-1",
      viewerId: "user-a",
      role: "member",
      includeArchived: true,
      q: "graph",
      cursor: "abc",
      limit: 10
    });
  });

  it("defaults to active projects and the default page size", async () => {
    await GET(new Request("https://example.test/x"), PARAMS);
    expect(mocks.listProjectPage).toHaveBeenCalledWith(expect.anything(), {
      workspaceId: "ws-1",
      viewerId: "user-a",
      role: "member",
      includeArchived: false
    });
  });

  it("rejects malformed pagination and search", async () => {
    expect(
      (await GET(new Request("https://example.test/x?limit=0"), PARAMS)).status
    ).toBe(400);
    expect(
      (await GET(new Request("https://example.test/x?limit=101"), PARAMS)).status
    ).toBe(400);
    expect(
      (await GET(new Request(`https://example.test/x?q=${"x".repeat(201)}`), PARAMS)).status
    ).toBe(400);
    expect(mocks.listProjectPage).not.toHaveBeenCalled();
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
      actor: { id: "user-a", name: "Alice" },
      role: "owner",
      viewerId: "user-a",
      writable: true,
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
});
