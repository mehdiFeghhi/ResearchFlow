import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

type InvitationRow = {
  id: string;
  workspaceId: string;
  email: string;
  role: "owner" | "admin" | "member";
  tokenHash: string;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  expiresAt: Date;
  createdAt: Date;
  invitedById: string | null;
  workspace: { status: "ACTIVE" | "ARCHIVED"; deletedAt: Date | null };
};

const state = {
  invitations: [] as InvitationRow[],
  memberships: [] as { workspaceId: string; userId: string; role: string; status: string }[],
  audits: [] as Record<string, unknown>[],
  activities: [] as Record<string, unknown>[]
};

let counter = 0;

const db = {
  invitation: {
    async findUnique(args: { where: { tokenHash: string } }) {
      const row = state.invitations.find((i) => i.tokenHash === args.where.tokenHash);
      return row ? { ...row, workspace: { ...row.workspace } } : null;
    },
    async updateMany(args: {
      where: { workspaceId: string; email: string; acceptedAt: null; revokedAt: null };
      data: { revokedAt: Date };
    }) {
      let count = 0;
      for (const row of state.invitations) {
        if (
          row.workspaceId === args.where.workspaceId &&
          row.email === args.where.email &&
          row.acceptedAt === null &&
          row.revokedAt === null
        ) {
          row.revokedAt = args.data.revokedAt;
          count += 1;
        }
      }
      return { count };
    },
    async create(args: { data: Omit<InvitationRow, "id" | "acceptedAt" | "revokedAt" | "createdAt" | "workspace"> }) {
      const row: InvitationRow = {
        ...args.data,
        id: `inv-${++counter}`,
        acceptedAt: null,
        revokedAt: null,
        createdAt: new Date(),
        workspace: { status: "ACTIVE", deletedAt: null }
      };
      state.invitations.push(row);
      return row;
    },
    async update(args: { where: { id: string }; data: { acceptedAt: Date } }) {
      const row = state.invitations.find((i) => i.id === args.where.id);
      if (!row) throw new Error("missing invitation");
      row.acceptedAt = args.data.acceptedAt;
      return row;
    }
  },
  workspaceMembership: {
    async findUnique(args: { where: { workspaceId_userId: { workspaceId: string; userId: string } } }) {
      const { workspaceId, userId } = args.where.workspaceId_userId;
      return state.memberships.find((m) => m.workspaceId === workspaceId && m.userId === userId) ?? null;
    },
    async create(args: { data: { workspaceId: string; userId: string; role: string; status: string } }) {
      state.memberships.push(args.data);
      return args.data;
    }
  },
  workspace: {
    async findUnique(args: { where: { id: string } }) {
      return { id: args.where.id, name: "Research Team" };
    }
  },
  auditEvent: {
    async create(args: { data: Record<string, unknown> }) {
      state.audits.push(args.data);
      return args.data;
    }
  },
  activity: {
    async create(args: { data: Record<string, unknown> }) {
      state.activities.push(args.data);
      return args.data;
    }
  }
};

const prisma = {
  ...db,
  async $transaction<T>(fn: (tx: typeof db) => Promise<T>) {
    return fn(db);
  }
};

vi.mock("@paper-viewer/db", () => ({ prisma }));

const { createInvitation, acceptInvitationForUser, hashInvitationToken } = await import("./invitations");

const workspace = { id: "w1", name: "Research Team", status: "ACTIVE" as const, deletedAt: null };

beforeEach(() => {
  state.invitations.length = 0;
  state.memberships.length = 0;
  state.audits.length = 0;
  state.activities.length = 0;
  counter = 0;
});

describe("invitation creation", () => {
  it("stores only a hash of the token and audits the invitation", async () => {
    const result = await createInvitation({
      workspace,
      actor: { id: "u1", name: "Owner" },
      email: "  New@Example.com ",
      role: "member"
    });

    expect(result.email).toBe("new@example.com");
    expect(state.invitations).toHaveLength(1);
    expect(state.invitations[0]?.tokenHash).toBe(hashInvitationToken(result.token));
    expect(state.invitations[0]?.tokenHash).not.toBe(result.token);
    expect(state.audits[0]).toMatchObject({ action: "MEMBER_INVITED", targetId: "new@example.com" });
    expect(state.activities[0]).toMatchObject({ type: "MEMBER_INVITED" });
  });

  it("revokes an outstanding invitation for the same address", async () => {
    const first = await createInvitation({
      workspace,
      actor: { id: "u1", name: null },
      email: "a@example.com",
      role: "member"
    });
    await createInvitation({
      workspace,
      actor: { id: "u1", name: null },
      email: "a@example.com",
      role: "admin"
    });

    const old = state.invitations.find((row) => row.tokenHash === hashInvitationToken(first.token));
    expect(old?.revokedAt).toBeInstanceOf(Date);
  });
});

describe("invitation acceptance", () => {
  async function invite(role: "admin" | "member" = "member") {
    const result = await createInvitation({
      workspace,
      actor: { id: "u1", name: "Owner" },
      email: "new@example.com",
      role
    });
    return result.token;
  }

  it("creates the membership, spends the invitation and emits audit + activity", async () => {
    const token = await invite("admin");

    const result = await acceptInvitationForUser({ token, user: { id: "u2" } });

    expect(result).toMatchObject({ ok: true, workspaceId: "w1", userId: "u2" });
    expect(state.memberships).toEqual([
      { workspaceId: "w1", userId: "u2", role: "admin", status: "ACTIVE" }
    ]);
    expect(state.invitations[0]?.acceptedAt).toBeInstanceOf(Date);
    expect(state.audits.at(-1)).toMatchObject({ action: "INVITATION_ACCEPTED" });
    expect(state.activities.at(-1)).toMatchObject({ type: "MEMBER_JOINED" });
  });

  it("rejects an expired, revoked or already spent token", async () => {
    const token = await invite();

    state.invitations[0]!.expiresAt = new Date(Date.now() - 1_000);
    await expect(acceptInvitationForUser({ token, user: { id: "u2" } })).resolves.toEqual({
      ok: false,
      reason: "invalid"
    });

    state.invitations[0]!.expiresAt = new Date(Date.now() + 60_000);
    state.invitations[0]!.revokedAt = new Date();
    await expect(acceptInvitationForUser({ token, user: { id: "u2" } })).resolves.toEqual({
      ok: false,
      reason: "invalid"
    });

    state.invitations[0]!.revokedAt = null;
    state.invitations[0]!.acceptedAt = new Date();
    await expect(acceptInvitationForUser({ token, user: { id: "u2" } })).resolves.toEqual({
      ok: false,
      reason: "invalid"
    });
  });

  it("rejects an invitation into an archived workspace", async () => {
    const token = await invite();
    state.invitations[0]!.workspace.status = "ARCHIVED";

    await expect(acceptInvitationForUser({ token, user: { id: "u2" } })).resolves.toEqual({
      ok: false,
      reason: "invalid"
    });
    expect(state.memberships).toHaveLength(0);
  });

  it("rejects an invitation into a soft-deleted workspace", async () => {
    const token = await invite();
    state.invitations[0]!.workspace.deletedAt = new Date();

    await expect(acceptInvitationForUser({ token, user: { id: "u2" } })).resolves.toEqual({
      ok: false,
      reason: "invalid"
    });
    expect(state.memberships).toHaveLength(0);
  });

  it("does not create a duplicate membership", async () => {
    const token = await invite();
    state.memberships.push({ workspaceId: "w1", userId: "u2", role: "member", status: "ACTIVE" });

    await expect(acceptInvitationForUser({ token, user: { id: "u2" } })).resolves.toEqual({
      ok: false,
      reason: "taken"
    });
  });
});
