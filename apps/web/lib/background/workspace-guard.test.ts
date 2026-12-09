import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    workspace: { findUnique: vi.fn(), findFirst: vi.fn() },
    workspaceMembership: { findUnique: vi.fn() },
    workspacePaper: { findUnique: vi.fn(), findFirst: vi.fn() }
  }
}));

vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));

const { verifyTaskWorkspace, canRunDeferredWorkspaceWrite } = await import("./workspace-guard");

const task = {
  id: "task-1",
  type: "embedding.generate",
  createdById: "u1",
  payload: { paperId: "p1" }
};

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.workspace.findUnique.mockResolvedValue({ status: "ACTIVE", deletedAt: null });
  prismaMock.workspace.findFirst.mockResolvedValue({ id: "w1" });
  prismaMock.workspaceMembership.findUnique.mockResolvedValue({ status: "ACTIVE" });
  prismaMock.workspacePaper.findUnique.mockResolvedValue({
    state: "visible",
    libraryResource: { accessScope: "WORKSPACE", state: "ACTIVE" }
  });
  prismaMock.workspacePaper.findFirst.mockResolvedValue({
    id: "wp1",
    libraryResource: { accessScope: "WORKSPACE", state: "ACTIVE" }
  });
});

describe("verifyTaskWorkspace", () => {
  it("passes when the workspace, creator and WORKSPACE resource are current", async () => {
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
    prismaMock.workspacePaper.findUnique.mockResolvedValue({
      state: "archived",
      libraryResource: { accessScope: "WORKSPACE", state: "ACTIVE" }
    });
    await expect(verifyTaskWorkspace({ workspaceId: "w1", task })).resolves.toEqual({
      ok: false, reason: "resource archived in workspace"
    });
  });

  it("fails closed after a scope narrowing or archived catalog row", async () => {
    prismaMock.workspacePaper.findUnique.mockResolvedValue({
      state: "visible",
      libraryResource: { accessScope: "PRIVATE", state: "ACTIVE" }
    });
    await expect(verifyTaskWorkspace({ workspaceId: "w1", task })).resolves.toEqual({
      ok: false, reason: "resource no longer readable under the current scope"
    });

    prismaMock.workspacePaper.findUnique.mockResolvedValue({
      state: "visible",
      libraryResource: { accessScope: "WORKSPACE", state: "ARCHIVED" }
    });
    await expect(verifyTaskWorkspace({ workspaceId: "w1", task })).resolves.toEqual({
      ok: false, reason: "resource no longer readable under the current scope"
    });
  });

  it("allows a document task for a PRIVATE resource only when the creator is the owner", async () => {
    const documentTask = { ...task, type: "document.extract" };
    prismaMock.workspacePaper.findUnique.mockResolvedValue({
      state: "visible",
      libraryResource: { accessScope: "PRIVATE", state: "ACTIVE", ownerId: "u1" }
    });
    await expect(verifyTaskWorkspace({ workspaceId: "w1", task: documentTask })).resolves.toEqual({
      ok: true
    });

    prismaMock.workspacePaper.findUnique.mockResolvedValue({
      state: "visible",
      libraryResource: { accessScope: "PRIVATE", state: "ACTIVE", ownerId: "u2" }
    });
    await expect(verifyTaskWorkspace({ workspaceId: "w1", task: documentTask })).resolves.toEqual({
      ok: false,
      reason: "resource no longer readable under the current scope"
    });
  });

  it("fails closed for an unregistered task type (treated as USER-owned)", async () => {
    prismaMock.workspaceMembership.findUnique.mockResolvedValue(null);
    await expect(
      verifyTaskWorkspace({ workspaceId: "w1", task: { ...task, type: "unknown.type" } })
    ).resolves.toEqual({ ok: false, reason: "creator membership no longer active" });
  });
});

describe("canRunDeferredWorkspaceWrite", () => {
  it("allows an active member against an active WORKSPACE resource", async () => {
    await expect(canRunDeferredWorkspaceWrite("w1", "p1", "u1")).resolves.toBe(true);
    expect(prismaMock.workspaceMembership.findUnique).toHaveBeenCalledWith({
      where: { workspaceId_userId: { workspaceId: "w1", userId: "u1" } },
      select: { status: true }
    });
  });

  it("denies after the requesting member is revoked", async () => {
    prismaMock.workspaceMembership.findUnique.mockResolvedValue({ status: "DISABLED" });
    await expect(canRunDeferredWorkspaceWrite("w1", "p1", "u1")).resolves.toBe(false);
    expect(prismaMock.workspacePaper.findFirst).not.toHaveBeenCalled();
  });

  it("denies an archived Workspace", async () => {
    prismaMock.workspace.findFirst.mockResolvedValue(null);
    await expect(canRunDeferredWorkspaceWrite("w1", "p1", "u1")).resolves.toBe(false);
  });

  it("denies archived or narrowed resources", async () => {
    prismaMock.workspacePaper.findFirst.mockResolvedValue(null);
    await expect(canRunDeferredWorkspaceWrite("w1", "p1", "u1")).resolves.toBe(false);

    prismaMock.workspacePaper.findFirst.mockResolvedValue({
      id: "wp1",
      libraryResource: { accessScope: "PRIVATE", state: "ACTIVE" }
    });
    await expect(canRunDeferredWorkspaceWrite("w1", "p1", "u1")).resolves.toBe(false);

    prismaMock.workspacePaper.findFirst.mockResolvedValue({
      id: "wp1",
      libraryResource: { accessScope: "WORKSPACE", state: "ARCHIVED" }
    });
    await expect(canRunDeferredWorkspaceWrite("w1", "p1", "u1")).resolves.toBe(false);
  });
});
