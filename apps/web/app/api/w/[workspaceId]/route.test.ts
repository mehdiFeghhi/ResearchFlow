import { beforeEach, describe, expect, it, vi } from "vitest";

const { resolveApiWorkspace, renameWorkspace, setWorkspaceStatus, softDeleteWorkspace, setSessionDefaultWorkspace } =
  vi.hoisted(() => ({
    resolveApiWorkspace: vi.fn(),
    renameWorkspace: vi.fn(),
    setWorkspaceStatus: vi.fn(),
    softDeleteWorkspace: vi.fn(),
    setSessionDefaultWorkspace: vi.fn()
  }));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace }));
vi.mock("@/lib/session", () => ({ setSessionDefaultWorkspace }));
vi.mock("@/lib/workspace-management", () => ({
  renameWorkspace,
  setWorkspaceStatus,
  softDeleteWorkspace,
  WorkspaceRuleError: class WorkspaceRuleError extends Error {
    status = 403;
    code = "RULE";
  }
}));

const { PATCH, DELETE } = await import("./route");

const workspace = {
  id: "ws-1",
  name: "Alpha",
  status: "ACTIVE" as "ACTIVE" | "ARCHIVED",
  deletedAt: null
};
const user = { id: "u1", email: "u@example.com", name: "Owner" };

function context(overrides: { role?: "owner" | "admin" | "member"; status?: "ACTIVE" | "ARCHIVED" } = {}) {
  const status = overrides.status ?? "ACTIVE";
  return {
    ok: true as const,
    user,
    workspaceId: "ws-1",
    workspace: { ...workspace, status },
    role: overrides.role ?? "owner",
    membership: { id: "m1", workspaceId: "ws-1", userId: "u1", role: "owner", status: "ACTIVE" },
    writable: status === "ACTIVE",
    source: "route" as const
  };
}

function request(method: "PATCH" | "DELETE", body?: unknown) {
  return new Request("http://localhost/api/w/ws-1", {
    method,
    ...(body !== undefined ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {})
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  resolveApiWorkspace.mockResolvedValue({ context: context(), error: null });
  renameWorkspace.mockImplementation(async ({ name }: { name: string }) => ({ ...workspace, name }));
  setWorkspaceStatus.mockImplementation(async ({ status }: { status: "ACTIVE" | "ARCHIVED" }) => ({
    ...workspace,
    status
  }));
  softDeleteWorkspace.mockResolvedValue(undefined);
});

describe("PATCH /api/w/[workspaceId]", () => {
  it("allows an OWNER to unarchive while the workspace is still ARCHIVED", async () => {
    resolveApiWorkspace.mockResolvedValue({ context: context({ status: "ARCHIVED" }), error: null });

    const response = await PATCH(request("PATCH", { status: "ACTIVE" }), {
      params: Promise.resolve({ workspaceId: "ws-1" })
    });

    expect(response.status).toBe(200);
    expect(setWorkspaceStatus).toHaveBeenCalledWith({
      workspace: expect.objectContaining({ status: "ARCHIVED" }),
      actor: user,
      status: "ACTIVE"
    });
  });

  it("rejects a rename of an ARCHIVED workspace with 403", async () => {
    resolveApiWorkspace.mockResolvedValue({ context: context({ status: "ARCHIVED" }), error: null });

    const response = await PATCH(request("PATCH", { name: "Renamed" }), {
      params: Promise.resolve({ workspaceId: "ws-1" })
    });

    expect(response.status).toBe(403);
    expect(renameWorkspace).not.toHaveBeenCalled();
  });

  it("rejects combined rename + unarchive", async () => {
    resolveApiWorkspace.mockResolvedValue({ context: context({ status: "ARCHIVED" }), error: null });

    const response = await PATCH(request("PATCH", { name: "Renamed", status: "ACTIVE" }), {
      params: Promise.resolve({ workspaceId: "ws-1" })
    });

    expect(response.status).toBe(403);
  });

  it("forbids an ADMIN", async () => {
    resolveApiWorkspace.mockResolvedValue({ context: context({ role: "admin" }), error: null });

    const response = await PATCH(request("PATCH", { name: "Renamed" }), {
      params: Promise.resolve({ workspaceId: "ws-1" })
    });

    expect(response.status).toBe(403);
    expect(renameWorkspace).not.toHaveBeenCalled();
  });

  it("propagates the resolver's 404 for a non-member", async () => {
    resolveApiWorkspace.mockResolvedValue({
      context: null,
      error: new Response(JSON.stringify({ error: "Workspace not found" }), { status: 404 })
    });

    const response = await PATCH(request("PATCH", { name: "Renamed" }), {
      params: Promise.resolve({ workspaceId: "ws-1" })
    });

    expect(response.status).toBe(404);
  });
});

describe("DELETE /api/w/[workspaceId]", () => {
  it("allows an OWNER to soft-delete an ARCHIVED workspace", async () => {
    resolveApiWorkspace.mockResolvedValue({ context: context({ status: "ARCHIVED" }), error: null });

    const response = await DELETE(request("DELETE", { confirmation: "Alpha" }), {
      params: Promise.resolve({ workspaceId: "ws-1" })
    });

    expect(response.status).toBe(200);
    expect(softDeleteWorkspace).toHaveBeenCalled();
    expect(setSessionDefaultWorkspace).toHaveBeenCalledWith(null);
  });

  it("rejects a non-owner", async () => {
    resolveApiWorkspace.mockResolvedValue({ context: context({ role: "member" }), error: null });

    const response = await DELETE(request("DELETE", { confirmation: "Alpha" }), {
      params: Promise.resolve({ workspaceId: "ws-1" })
    });

    expect(response.status).toBe(403);
    expect(softDeleteWorkspace).not.toHaveBeenCalled();
  });
});
