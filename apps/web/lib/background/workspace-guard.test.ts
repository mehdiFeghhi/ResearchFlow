import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    workspace: { findUnique: vi.fn() },
    workspaceMembership: { findUnique: vi.fn() },
    workspacePaper: { findUnique: vi.fn() }
  }
}));

vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));

const { verifyTaskWorkspace } = await import("./workspace-guard");

const task = {
  id: "task-1",
  type: "embedding.generate",
  createdById: "u1",
  payload: { paperId: "p1" }
};

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.workspace.findUnique.mockResolvedValue({ status: "ACTIVE", deletedAt: null });
  prismaMock.workspaceMembership.findUnique.mockResolvedValue({ status: "ACTIVE" });
  prismaMock.workspacePaper.findUnique.mockResolvedValue({ state: "visible" });
});

describe("verifyTaskWorkspace", () => {
  it("passes when the workspace is active and the resource is in it", async () => {
    await expect(verifyTaskWorkspace({ workspaceId: "w1", task })).resolves.toEqual({ ok: true });
  });

  it("fails when the workspace no longer exists", async () => {
    prismaMock.workspace.findUnique.mockResolvedValue(null);
    await expect(verifyTaskWorkspace({ workspaceId: "w1", task })).resolves.toMatchObject({
      ok: false
    });
    expect(prismaMock.workspacePaper.findUnique).not.toHaveBeenCalled();
  });

  it("fails when the workspace is archived", async () => {
    prismaMock.workspace.findUnique.mockResolvedValue({ status: "ARCHIVED", deletedAt: null });
    await expect(verifyTaskWorkspace({ workspaceId: "w1", task })).resolves.toEqual({
      ok: false,
      reason: "workspace archived"
    });
  });

  it("fails when the workspace is soft-deleted", async () => {
    prismaMock.workspace.findUnique.mockResolvedValue({ status: "ACTIVE", deletedAt: new Date() });
    await expect(verifyTaskWorkspace({ workspaceId: "w1", task })).resolves.toEqual({
      ok: false,
      reason: "workspace unavailable"
    });
  });

  it("fails when the resource was removed from the workspace", async () => {
    prismaMock.workspacePaper.findUnique.mockResolvedValue(null);
    await expect(verifyTaskWorkspace({ workspaceId: "w1", task })).resolves.toEqual({
      ok: false,
      reason: "resource no longer in workspace"
    });
  });

  it("does not require a resource check when the task has no paperId", async () => {
    await expect(
      verifyTaskWorkspace({ workspaceId: "w1", task: { ...task, payload: {} } })
    ).resolves.toEqual({ ok: true });
    expect(prismaMock.workspacePaper.findUnique).not.toHaveBeenCalled();
  });

  // --- P1-T10-B ----------------------------------------------------------
  it("fails when the creator's membership was revoked", async () => {
    prismaMock.workspaceMembership.findUnique.mockResolvedValue(null);
    await expect(verifyTaskWorkspace({ workspaceId: "w1", task })).resolves.toEqual({
      ok: false, reason: "creator membership no longer active"
    });
    expect(prismaMock.workspacePaper.findUnique).not.toHaveBeenCalled();
  });

  it("fails when the creator's membership is DISABLED", async () => {
    prismaMock.workspaceMembership.findUnique.mockResolvedValue({ status: "DISABLED" });
    await expect(verifyTaskWorkspace({ workspaceId: "w1", task })).resolves.toEqual({
      ok: false, reason: "creator membership no longer active"
    });
  });

  it("fails when the paper was archived in the workspace library", async () => {
    prismaMock.workspacePaper.findUnique.mockResolvedValue({ state: "archived" });
    await expect(verifyTaskWorkspace({ workspaceId: "w1", task })).resolves.toEqual({
      ok: false, reason: "resource archived in workspace"
    });
  });

  it("fails closed for an unregistered task type (treated as USER-owned)", async () => {
    prismaMock.workspaceMembership.findUnique.mockResolvedValue(null);
    await expect(
      verifyTaskWorkspace({ workspaceId: "w1", task: { ...task, type: "unknown.type" } })
    ).resolves.toEqual({ ok: false, reason: "creator membership no longer active" });
  });
});
