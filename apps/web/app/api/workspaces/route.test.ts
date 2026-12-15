import { beforeEach, describe, expect, it, vi } from "vitest";

const { getAuthenticatedUser, getSessionPayload, setSessionDefaultWorkspace, createWorkspaceForUser, listWorkspacesForUser, countOwnedWorkspacesForUser } =
  vi.hoisted(() => ({
    getAuthenticatedUser: vi.fn(),
    getSessionPayload: vi.fn(),
    setSessionDefaultWorkspace: vi.fn(),
    createWorkspaceForUser: vi.fn(),
    listWorkspacesForUser: vi.fn(),
    countOwnedWorkspacesForUser: vi.fn()
  }));

vi.mock("@/lib/workspace-context", () => ({ getAuthenticatedUser }));
vi.mock("@/lib/session", () => ({ getSessionPayload, setSessionDefaultWorkspace }));
vi.mock("@/lib/workspace-management", () => ({
  createWorkspaceForUser,
  listWorkspacesForUser,
  countOwnedWorkspacesForUser,
  WorkspaceRuleError: class WorkspaceRuleError extends Error {}
}));

const { GET, POST } = await import("./route");

const USER = { id: "u1", email: "u@example.com", name: "User", emailVerifiedAt: new Date(), platformRole: "USER" };

beforeEach(() => {
  vi.clearAllMocks();
  getAuthenticatedUser.mockResolvedValue(USER);
  getSessionPayload.mockResolvedValue({ userId: "u1" });
  listWorkspacesForUser.mockResolvedValue([]);
  countOwnedWorkspacesForUser.mockResolvedValue(0);
});

describe("GET /api/workspaces", () => {
  it("requires a signed session", async () => {
    getAuthenticatedUser.mockResolvedValue(null);
    const response = await GET();
    expect(response.status).toBe(401);
  });

  it("returns an empty list for a zero-workspace user (no context resolution)", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ workspaces: [], defaultWorkspaceId: null });
  });
});

describe("POST /api/workspaces", () => {
  const request = (body: unknown) =>
    new Request("http://localhost/api/workspaces", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });

  it("lets an authenticated visitor with zero workspaces create one", async () => {
    createWorkspaceForUser.mockResolvedValue({
      workspace: { id: "w1", name: "New" },
      membership: { id: "m1", role: "owner" }
    });
    const response = await POST(request({ name: "New" }));
    expect(response.status).toBe(201);
    expect(createWorkspaceForUser).toHaveBeenCalledWith({ actor: USER, name: "New" });
    expect(setSessionDefaultWorkspace).toHaveBeenCalledWith("w1");
  });

  it("rejects unauthenticated creation with 401", async () => {
    getAuthenticatedUser.mockResolvedValue(null);
    const response = await POST(request({ name: "New" }));
    expect(response.status).toBe(401);
    expect(createWorkspaceForUser).not.toHaveBeenCalled();
  });

  it("rejects an invalid name with 400", async () => {
    const response = await POST(request({ name: "" }));
    expect(response.status).toBe(400);
  });
});
