import { beforeEach, describe, expect, it, vi } from "vitest";

const resolveMock = vi.fn();

vi.mock("@/lib/api-workspace", () => ({
  resolveApiWorkspace: (...args: unknown[]) => resolveMock(...args)
}));

vi.mock("@/lib/library-resource-management", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/library-resource-management")>();
  return {
    ...actual,
    getLibraryResourceManagementView: vi.fn(),
    updateLibraryResourceDescription: vi.fn(),
    transferLibraryResourceOwner: vi.fn(),
    changeLibraryResourceAccessScope: vi.fn(),
    archiveLibraryResource: vi.fn(),
    removeLibraryResource: vi.fn(),
    restoreLibraryResource: vi.fn()
  };
});

import { GET, PATCH } from "./route";
import {
  archiveLibraryResource,
  changeLibraryResourceAccessScope,
  getLibraryResourceManagementView,
  LibraryManagementError,
  removeLibraryResource,
  restoreLibraryResource,
  transferLibraryResourceOwner,
  updateLibraryResourceDescription
} from "@/lib/library-resource-management";

const getMock = vi.mocked(getLibraryResourceManagementView);
const updateMock = vi.mocked(updateLibraryResourceDescription);
const transferMock = vi.mocked(transferLibraryResourceOwner);
const scopeMock = vi.mocked(changeLibraryResourceAccessScope);
const archiveMock = vi.mocked(archiveLibraryResource);
const removeMock = vi.mocked(removeLibraryResource);
const restoreMock = vi.mocked(restoreLibraryResource);

const context = {
  ok: true as const,
  user: { id: "u-1", email: "u@example.test", name: "User" },
  workspaceId: "ws-1",
  workspace: { id: "ws-1", name: "Lab", status: "ACTIVE", deletedAt: null },
  role: "owner" as const,
  membership: { id: "m-1", workspaceId: "ws-1", userId: "u-1", role: "owner" as const, status: "ACTIVE" as const },
  writable: true,
  source: "session" as const
};

const params = Promise.resolve({ workspaceId: "ws-1", resourceId: "res-1" });
const view = { resourceId: "res-1", title: "Resource" };

function patch(body: unknown) {
  return PATCH(
    new Request("http://localhost/api/w/ws-1/library/res-1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }),
    { params }
  );
}

describe("L1a-06 Library resource API route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resolveMock.mockResolvedValue({ context, error: null });
  });

  it("returns the authorized management view", async () => {
    getMock.mockResolvedValue(view as never);
    const response = await GET(new Request("http://localhost"), { params });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(view);
    expect(getMock).toHaveBeenCalledWith({
      userId: "u-1",
      workspaceId: "ws-1",
      resourceId: "res-1"
    });
  });

  it("passes workspace context failures straight through", async () => {
    resolveMock.mockResolvedValue({
      context: null,
      error: Response.json({ error: "Workspace not found" }, { status: 404 })
    });
    const response = await GET(new Request("http://localhost"), { params });
    expect(response.status).toBe(404);
    expect(getMock).not.toHaveBeenCalled();
  });

  it("rejects malformed and unknown actions before calling the service", async () => {
    for (const body of [{}, { action: "delete" }, { action: "updateDescription" }]) {
      const response = await patch(body);
      expect(response.status).toBe(400);
      expect((await response.json()).code).toBe("INVALID_INPUT");
    }
    expect(updateMock).not.toHaveBeenCalled();
    expect(transferMock).not.toHaveBeenCalled();
    expect(scopeMock).not.toHaveBeenCalled();
  });

  it("dispatches description, owner and scope actions with the server identity", async () => {
    updateMock.mockResolvedValue(view as never);
    transferMock.mockResolvedValue(view as never);
    scopeMock.mockRejectedValue(
      new LibraryManagementError(409, "SCOPE_UNAVAILABLE", "PRIVATE is unavailable")
    );

    let response = await patch({ action: "updateDescription", description: "New" });
    expect(response.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith({
      userId: "u-1",
      workspaceId: "ws-1",
      resourceId: "res-1",
      description: "New"
    });

    response = await patch({ action: "transferOwner", ownerId: "u-2" });
    expect(response.status).toBe(200);
    expect(transferMock).toHaveBeenCalledWith({
      userId: "u-1",
      workspaceId: "ws-1",
      resourceId: "res-1",
      ownerId: "u-2"
    });

    response = await patch({
      action: "changeAccessScope",
      accessScope: "PRIVATE",
      confirm: true
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "PRIVATE is unavailable",
      code: "SCOPE_UNAVAILABLE"
    });
  });

  it("maps an L0-02C scope-authorization denial to 403 without trusting client role", async () => {
    scopeMock.mockRejectedValue(
      new LibraryManagementError(
        403,
        "FORBIDDEN",
        "Only the resource owner or an OWNER/ADMIN of an unowned resource may change its access scope."
      )
    );

    const response = await patch({
      action: "changeAccessScope",
      accessScope: "PRIVATE",
      confirm: true
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error:
        "Only the resource owner or an OWNER/ADMIN of an unowned resource may change its access scope.",
      code: "FORBIDDEN"
    });
    expect(scopeMock).toHaveBeenCalledWith({
      userId: "u-1",
      workspaceId: "ws-1",
      resourceId: "res-1",
      accessScope: "PRIVATE",
      confirm: true
    });
  });

  it("dispatches archive and restore lifecycle actions with confirmation", async () => {
    archiveMock.mockResolvedValue(view as never);
    restoreMock.mockResolvedValue(view as never);

    let response = await patch({ action: "archive", confirm: true });
    expect(response.status).toBe(200);
    expect(archiveMock).toHaveBeenCalledWith({
      userId: "u-1",
      workspaceId: "ws-1",
      resourceId: "res-1",
      confirm: true
    });

    response = await patch({ action: "restore", confirm: true });
    expect(response.status).toBe(200);
    expect(restoreMock).toHaveBeenCalledWith({
      userId: "u-1",
      workspaceId: "ws-1",
      resourceId: "res-1",
      confirm: true
    });

    response = await patch({ action: "archive" });
    expect(response.status).toBe(400);
    expect(archiveMock).toHaveBeenCalledTimes(1);
  });

  it("dispatches an explicit remove action to the scoped removal service", async () => {
    removeMock.mockResolvedValue(view as never);

    const response = await patch({ action: "remove", confirm: true });

    expect(response.status).toBe(200);
    expect(removeMock).toHaveBeenCalledWith({
      userId: "u-1",
      workspaceId: "ws-1",
      resourceId: "res-1",
      confirm: true
    });
    expect(archiveMock).not.toHaveBeenCalled();
  });

  it("requires explicit confirmation for remove and does not call the service without it", async () => {
    const response = await patch({ action: "remove" });

    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe("INVALID_INPUT");
    expect(removeMock).not.toHaveBeenCalled();
  });

  it("maps a removal authorization denial to the established error shape", async () => {
    removeMock.mockRejectedValue(
      new LibraryManagementError(404, "NOT_FOUND", "Library resource not found")
    );

    const response = await patch({ action: "remove", confirm: true });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: "Library resource not found",
      code: "NOT_FOUND"
    });
  });

  it("requests a writable Workspace for removal", async () => {
    removeMock.mockResolvedValue(view as never);
    await patch({ action: "remove", confirm: true });
    expect(resolveMock).toHaveBeenCalledWith("ws-1", { writable: true });
  });

  it("requests a writable Workspace for mutations", async () => {
    updateMock.mockResolvedValue(view as never);
    await patch({ action: "updateDescription", description: "New" });
    expect(resolveMock).toHaveBeenCalledWith("ws-1", { writable: true });
  });
});
