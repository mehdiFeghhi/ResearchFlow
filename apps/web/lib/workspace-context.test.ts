import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MembershipStatus, WorkspaceStatus } from "@prisma/client";

const { prismaMock, getSessionPayload } = vi.hoisted(() => ({
  prismaMock: {
    user: { findUnique: vi.fn() },
    workspaceMembership: { findUnique: vi.fn(), findMany: vi.fn() }
  },
  getSessionPayload: vi.fn()
}));

vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));
vi.mock("./session", () => ({ getSessionPayload }));

const { getWorkspaceContext, requireWorkspaceContext, requireWritableWorkspaceContext, statusForContextFailure } =
  await import("./workspace-context");

const USER = { id: "u1", email: "u@example.com", name: "User" };

function membership(opts: {
  id?: string;
  workspaceId: string;
  role?: "owner" | "admin" | "member";
  status?: MembershipStatus;
  workspaceStatus?: WorkspaceStatus;
  deletedAt?: Date | null;
  createdAt?: Date;
}) {
  const workspaceId = opts.workspaceId;
  return {
    id: opts.id ?? `m-${workspaceId}`,
    workspaceId,
    userId: USER.id,
    role: opts.role ?? "member",
    status: opts.status ?? ("ACTIVE" as MembershipStatus),
    createdAt: opts.createdAt ?? new Date("2026-01-01T00:00:00Z"),
    workspace: {
      id: workspaceId,
      name: `Workspace ${workspaceId}`,
      status: opts.workspaceStatus ?? ("ACTIVE" as WorkspaceStatus),
      deletedAt: opts.deletedAt ?? null,
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-01T00:00:00Z")
    }
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  getSessionPayload.mockResolvedValue({ userId: USER.id });
  prismaMock.user.findUnique.mockResolvedValue(USER);
  prismaMock.workspaceMembership.findMany.mockResolvedValue([]);
  prismaMock.workspaceMembership.findUnique.mockResolvedValue(null);
});

describe("getWorkspaceContext", () => {
  it("is UNAUTHENTICATED without a signed session", async () => {
    getSessionPayload.mockResolvedValue(null);
    await expect(getWorkspaceContext()).resolves.toEqual({ ok: false, reason: "UNAUTHENTICATED" });
    expect(statusForContextFailure("UNAUTHENTICATED")).toBe(401);
  });

  it("is UNAUTHENTICATED when the session user no longer exists", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    await expect(getWorkspaceContext()).resolves.toEqual({ ok: false, reason: "UNAUTHENTICATED" });
  });

  it("returns NO_WORKSPACE for an authenticated user with zero memberships", async () => {
    await expect(getWorkspaceContext()).resolves.toEqual({ ok: false, reason: "NO_WORKSPACE" });
  });

  it("resolves the earliest membership deterministically for one/many workspaces", async () => {
    prismaMock.workspaceMembership.findMany.mockResolvedValue([
      membership({ workspaceId: "w-late", createdAt: new Date("2026-03-01T00:00:00Z") }),
      membership({ workspaceId: "w-early", createdAt: new Date("2026-01-01T00:00:00Z") })
    ]);
    const result = await getWorkspaceContext();
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.workspaceId).toBe("w-early");
      expect(result.source).toBe("deterministic-default");
    }
  });

  it("prefers the signed session default over the deterministic fallback", async () => {
    getSessionPayload.mockResolvedValue({ userId: USER.id, defaultWorkspaceId: "w-two" });
    prismaMock.workspaceMembership.findMany.mockResolvedValue([
      membership({ workspaceId: "w-one", createdAt: new Date("2026-01-01T00:00:00Z") }),
      membership({ workspaceId: "w-two", createdAt: new Date("2026-02-01T00:00:00Z"), role: "admin" })
    ]);
    const result = await getWorkspaceContext();
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.workspaceId).toBe("w-two");
      expect(result.role).toBe("admin");
      expect(result.source).toBe("session");
    }
  });

  it("falls through a stale session default to the next ACTIVE membership", async () => {
    getSessionPayload.mockResolvedValue({ userId: USER.id, defaultWorkspaceId: "w-revoked" });
    prismaMock.workspaceMembership.findMany.mockResolvedValue([
      membership({ workspaceId: "w-good", createdAt: new Date("2026-02-01T00:00:00Z") }),
      // A DISABLED membership is not even returned by the query (where status ACTIVE).
    ]);
    const result = await getWorkspaceContext();
    if (result.ok) {
      expect(result.workspaceId).toBe("w-good");
      expect(result.source).toBe("deterministic-default");
    } else {
      throw new Error("expected a resolved context");
    }
  });

  it("treats a route id as authoritative even when a session default exists", async () => {
    getSessionPayload.mockResolvedValue({ userId: USER.id, defaultWorkspaceId: "w-session" });
    prismaMock.workspaceMembership.findUnique.mockResolvedValue(
      membership({ workspaceId: "w-route", role: "owner" })
    );
    const result = await getWorkspaceContext({ routeWorkspaceId: "w-route" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.workspaceId).toBe("w-route");
      expect(result.source).toBe("route");
    }
    expect(prismaMock.workspaceMembership.findMany).not.toHaveBeenCalled();
  });

  it("returns 404 for a non-member route id without falling back", async () => {
    getSessionPayload.mockResolvedValue({ userId: USER.id, defaultWorkspaceId: "w-session" });
    prismaMock.workspaceMembership.findUnique.mockResolvedValue(null);
    const result = await getWorkspaceContext({ routeWorkspaceId: "w-other" });
    expect(result).toEqual({ ok: false, reason: "WORKSPACE_INACCESSIBLE" });
    expect(statusForContextFailure("WORKSPACE_INACCESSIBLE")).toBe(404);
  });

  it("rejects a DISABLED membership for a route id", async () => {
    prismaMock.workspaceMembership.findUnique.mockResolvedValue(
      membership({ workspaceId: "w1", status: "DISABLED" })
    );
    await expect(getWorkspaceContext({ routeWorkspaceId: "w1" })).resolves.toEqual({
      ok: false,
      reason: "WORKSPACE_INACCESSIBLE"
    });
  });

  it("rejects a deleted workspace", async () => {
    prismaMock.workspaceMembership.findUnique.mockResolvedValue(
      membership({ workspaceId: "w1", deletedAt: new Date() })
    );
    await expect(getWorkspaceContext({ routeWorkspaceId: "w1" })).resolves.toEqual({
      ok: false,
      reason: "WORKSPACE_INACCESSIBLE"
    });
  });

  it("allows reads but marks an ARCHIVED workspace non-writable", async () => {
    prismaMock.workspaceMembership.findUnique.mockResolvedValue(
      membership({ workspaceId: "w1", workspaceStatus: "ARCHIVED" })
    );
    const result = await getWorkspaceContext({ routeWorkspaceId: "w1" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.writable).toBe(false);
      expect(result.workspace.status).toBe("ARCHIVED");
    }
  });

  it("does not use a session default when the endpoint forbids it", async () => {
    getSessionPayload.mockResolvedValue({ userId: USER.id, defaultWorkspaceId: "w1" });
    await expect(getWorkspaceContext({ allowSessionDefault: false })).resolves.toEqual({
      ok: false,
      reason: "CONTEXT_NOT_PERMITTED"
    });
    expect(statusForContextFailure("CONTEXT_NOT_PERMITTED")).toBe(400);
  });

  it("requireWorkspaceContext throws a typed error with an HTTP status", async () => {
    await expect(requireWorkspaceContext({ routeWorkspaceId: "w1" })).rejects.toMatchObject({
      name: "WorkspaceContextError",
      reason: "WORKSPACE_INACCESSIBLE",
      status: 404
    });
  });

  it("rejects a write to an ARCHIVED workspace with 403, not 404", async () => {
    prismaMock.workspaceMembership.findUnique.mockResolvedValue(
      membership({ workspaceId: "w1", workspaceStatus: "ARCHIVED" })
    );

    await expect(requireWritableWorkspaceContext({ routeWorkspaceId: "w1" })).rejects.toMatchObject({
      name: "WorkspaceContextError",
      reason: "WORKSPACE_ARCHIVED",
      status: 403
    });
    expect(statusForContextFailure("WORKSPACE_ARCHIVED")).toBe(403);
  });
});
