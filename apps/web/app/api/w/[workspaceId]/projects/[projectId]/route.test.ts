import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  getProjectOverview: vi.fn(),
  updateProject: vi.fn(),
  deleteProject: vi.fn(),
  projectErrorResponse: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/projects", () => ({
  PROJECT_DESCRIPTION_MAX: 2_000,
  PROJECT_NAME_MAX: 1_000,
  PROJECT_SORT_ORDER_MAX: 1_000_000,
  getProjectOverview: mocks.getProjectOverview,
  updateProject: mocks.updateProject,
  deleteProject: mocks.deleteProject
}));
vi.mock("@/lib/project-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/project-api")>();
  return { ...actual, projectErrorResponse: mocks.projectErrorResponse };
});

import { DELETE, GET, PATCH } from "./route";

const PARAMS = { params: Promise.resolve({ workspaceId: "ws-1", projectId: "project-1" }) };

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

function request(method: string, body?: unknown) {
  return new Request("https://example.test/api/w/ws-1/projects/project-1", {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}

describe("/api/w/[workspaceId]/projects/[projectId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(allowed());
    mocks.getProjectOverview.mockResolvedValue({ id: "project-1", name: "Graph" });
    mocks.updateProject.mockResolvedValue({ id: "project-1", name: "Renamed" });
    mocks.deleteProject.mockResolvedValue(undefined);
    mocks.projectErrorResponse.mockReturnValue(
      Response.json({ error: "not found", code: "PROJECT_NOT_FOUND" }, { status: 404 })
    );
  });

  it("reads a project for any active member", async () => {
    const response = await GET(request("GET"), PARAMS);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      project: { id: "project-1", name: "Graph" }
    });
    expect(mocks.getProjectOverview).toHaveBeenCalledWith(expect.anything(), {
      workspaceId: "ws-1",
      projectId: "project-1",
      viewerId: "user-a",
      role: "member",
      writable: true
    });
  });

  it("lets an owner update metadata, archive and assign a lead", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(allowed("owner"));
    const response = await PATCH(
      request("PATCH", { name: "Renamed", archived: true, leadMembershipId: "m-1" }),
      PARAMS
    );
    expect(response.status).toBe(200);
    expect(mocks.updateProject).toHaveBeenCalledWith(expect.anything(), {
      workspaceId: "ws-1",
      projectId: "project-1",
      actor: { id: "user-a", name: "Alice" },
      role: "owner",
      viewerId: "user-a",
      writable: true,
      name: "Renamed",
      archived: true,
      leadMembershipId: "m-1"
    });
  });

  it("accepts explicit lead removal with null", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(allowed("admin"));
    const response = await PATCH(request("PATCH", { leadMembershipId: null }), PARAMS);
    expect(response.status).toBe(200);
    expect(mocks.updateProject).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ leadMembershipId: null, role: "admin" })
    );
  });

  it("rejects updates and deletes by an ordinary member", async () => {
    expect((await PATCH(request("PATCH", { name: "Renamed" }), PARAMS)).status).toBe(403);
    expect((await DELETE(request("DELETE"), PARAMS)).status).toBe(403);
    expect(mocks.updateProject).not.toHaveBeenCalled();
    expect(mocks.deleteProject).not.toHaveBeenCalled();
  });

  it("rejects an empty update body and unknown fields", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(allowed("owner"));
    expect((await PATCH(request("PATCH", {}), PARAMS)).status).toBe(400);
    expect(
      (await PATCH(request("PATCH", { name: "Graph", workspaceId: "ws-2" }), PARAMS)).status
    ).toBe(400);
    expect((await PATCH(request("PATCH", { leadMembershipId: "" }), PARAMS)).status).toBe(400);
    expect(mocks.updateProject).not.toHaveBeenCalled();
  });

  it("deletes an empty project for an owner", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(allowed("owner"));
    const response = await DELETE(request("DELETE"), PARAMS);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true });
    expect(mocks.deleteProject).toHaveBeenCalledWith(expect.anything(), {
      workspaceId: "ws-1",
      projectId: "project-1",
      actor: { id: "user-a", name: "Alice" }
    });
  });

  it("maps a service 404 to the shared error shape", async () => {
    mocks.getProjectOverview.mockRejectedValue(new Error("missing"));
    const response = await GET(request("GET"), PARAMS);
    expect(response.status).toBe(404);
    expect(mocks.projectErrorResponse).toHaveBeenCalledTimes(1);
  });
});
