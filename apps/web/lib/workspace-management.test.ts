import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    $transaction: vi.fn(),
    workspace: { create: vi.fn(), update: vi.fn(), findUnique: vi.fn() },
    workspaceMembership: {
      create: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      update: vi.fn(),
      delete: vi.fn()
    },
    auditEvent: { create: vi.fn() },
    activity: { create: vi.fn() },
    taskAssignment: { findMany: vi.fn() }
  }
}));

vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));

const {
  createWorkspaceForUser,
  changeMemberRole,
  transferOwnership,
  removeMember,
  WorkspaceRuleError
} = await import("./workspace-management");

const ACTOR = { id: "u1", name: "Owner" };
const WS = {
  id: "w1",
  name: "Alpha",
  status: "ACTIVE" as const,
  deletedAt: null,
  slug: null,
  createdById: "u1",
  createdAt: new Date(),
  updatedAt: new Date()
};

function member(overrides: Partial<{ id: string; userId: string; role: "owner" | "admin" | "member"; status: "ACTIVE" | "DISABLED" }> = {}) {
  return {
    id: overrides.id ?? `m-${overrides.userId ?? "u1"}`,
    workspaceId: "w1",
    userId: overrides.userId ?? "u1",
    role: overrides.role ?? "member",
    status: overrides.status ?? ("ACTIVE" as const),
    createdAt: new Date()
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.$transaction.mockImplementation((fn: (tx: typeof prismaMock) => Promise<unknown>) => fn(prismaMock));
  prismaMock.workspace.create.mockImplementation(async ({ data }: { data: { name: string } }) => ({
    ...WS,
    id: "new-ws",
    name: data.name
  }));
  prismaMock.workspaceMembership.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    ...member(),
    ...data
  }));
  prismaMock.workspaceMembership.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    ...member(),
    ...data
  }));
  prismaMock.workspaceMembership.count.mockResolvedValue(1);
  prismaMock.auditEvent.create.mockResolvedValue({ id: "a1" });
  prismaMock.taskAssignment.findMany.mockResolvedValue([]);
  prismaMock.activity.create.mockResolvedValue({ id: "act1" });
});

describe("createWorkspaceForUser", () => {
  it("creates a workspace and initial OWNER membership without needing an existing membership", async () => {
    const result = await createWorkspaceForUser({ actor: ACTOR, name: "  My Lab  " });
    expect(result.workspace.name).toBe("My Lab");
    expect(prismaMock.workspace.create).toHaveBeenCalledWith({
      data: { name: "My Lab", createdById: "u1" }
    });
    expect(prismaMock.workspaceMembership.create).toHaveBeenCalledWith({
      data: { workspaceId: "new-ws", userId: "u1", role: "owner", status: "ACTIVE" }
    });
    expect(prismaMock.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: "WORKSPACE_CREATED", actorId: "u1" })
    });
  });

  it("rejects a blank name", async () => {
    await expect(createWorkspaceForUser({ actor: ACTOR, name: "   " })).rejects.toBeInstanceOf(
      WorkspaceRuleError
    );
  });
});

describe("last OWNER invariant", () => {
  it("refuses to demote the only active owner", async () => {
    prismaMock.workspaceMembership.findUnique.mockResolvedValue(member({ userId: "u1", role: "owner" }));
    prismaMock.workspaceMembership.count.mockResolvedValue(1);
    await expect(
      changeMemberRole({ workspace: WS, actor: ACTOR, targetUserId: "u1", role: "member" })
    ).rejects.toMatchObject({ code: "LAST_OWNER" });
  });

  it("refuses to remove the only active owner", async () => {
    prismaMock.workspaceMembership.findUnique.mockResolvedValue(member({ userId: "u1", role: "owner" }));
    prismaMock.workspaceMembership.count.mockResolvedValue(1);
    await expect(removeMember({ workspace: WS, actor: ACTOR, targetUserId: "u1" })).rejects.toMatchObject({
      code: "LAST_OWNER"
    });
  });

  it("allows demotion when another active owner exists", async () => {
    prismaMock.workspaceMembership.findUnique.mockResolvedValue(member({ userId: "u1", role: "owner" }));
    prismaMock.workspaceMembership.count.mockResolvedValue(2);
    await expect(
      changeMemberRole({ workspace: WS, actor: ACTOR, targetUserId: "u1", role: "admin" })
    ).resolves.toMatchObject({ role: "admin" });
  });
});

describe("ownership transfer", () => {
  it("atomically swaps owner -> admin and admin -> owner", async () => {
    prismaMock.workspaceMembership.findUnique.mockImplementation(
      async ({ where }: { where: { workspaceId_userId: { userId: string } } }) =>
        where.workspaceId_userId.userId === "u1"
          ? member({ userId: "u1", role: "owner" })
          : member({ userId: "u2", role: "admin" })
    );
    await transferOwnership({ workspace: WS, actor: ACTOR, targetUserId: "u2" });
    const updates = prismaMock.workspaceMembership.update.mock.calls.map(
      (call: unknown[]) => (call[0] as { data: { role: string } }).data.role
    );
    expect(updates).toEqual(["admin", "owner"]);
    expect(prismaMock.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: "OWNERSHIP_TRANSFERRED" })
    });
  });

  it("rejects transfer to a non-member", async () => {
    prismaMock.workspaceMembership.findUnique.mockResolvedValue(null);
    await expect(transferOwnership({ workspace: WS, actor: ACTOR, targetUserId: "u2" })).rejects.toMatchObject({
      code: "MEMBER_NOT_FOUND"
    });
  });
});

describe("member removal", () => {
  it("deletes only the membership and emits an audit event (contributions survive)", async () => {
    prismaMock.workspaceMembership.findUnique.mockResolvedValue(member({ userId: "u2", role: "member" }));
    prismaMock.workspaceMembership.count.mockResolvedValue(1);
    prismaMock.taskAssignment.findMany.mockResolvedValue([
      { taskId: "task-1", assigneeId: "u2" }
    ]);
    await removeMember({ workspace: WS, actor: ACTOR, targetUserId: "u2" });
    expect(prismaMock.workspaceMembership.delete).toHaveBeenCalled();
    expect(prismaMock.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: "MEMBER_REMOVED", targetId: "u2" })
    });
    expect(prismaMock.activity.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        type: "RESEARCH_TASK_UNASSIGNED",
        actorId: "u1",
        actorNameSnapshot: "Owner",
        resourceType: "research_task",
        resourceId: "task-1",
        metadata: { assigneeId: "u2", reason: "member_removed" }
      })
    });
  });
});
