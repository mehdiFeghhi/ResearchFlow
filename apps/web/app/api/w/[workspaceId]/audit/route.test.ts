import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, resolveApiWorkspace, recordAudit } = vi.hoisted(() => ({
  prismaMock: { auditEvent: { findMany: vi.fn() } },
  resolveApiWorkspace: vi.fn(),
  recordAudit: vi.fn()
}));
vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));
vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace }));
vi.mock("@/lib/audit", () => ({
  recordAudit,
  AuditDeliveryError: class AuditDeliveryError extends Error {
    spooled = false;
  }
}));

const { GET } = await import("./route");

const request = () =>
  GET(new Request("http://localhost/api/w/ws-1/audit"), { params: Promise.resolve({ workspaceId: "ws-1" }) });

describe("GET /api/w/[workspaceId]/audit — OWNER-only", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resolveApiWorkspace.mockResolvedValue({
      context: {
        workspaceId: "ws-1",
        role: "owner",
        user: { id: "u1", email: "owner@example.test", name: "Owner" },
        workspace: { id: "ws-1", name: "Workspace", status: "ACTIVE", deletedAt: null }
      },
      error: null
    });
    recordAudit.mockResolvedValue(undefined);
    prismaMock.auditEvent.findMany.mockResolvedValue([{
      id: "ae1", action: "MEMBER_ROLE_CHANGED", actorName: "Owner", targetType: "membership",
      createdAt: new Date(0)
    }]);
  });

  it("returns the workspace-scoped, append-only event list for an OWNER", async () => {
    const response = await request();
    expect(response.status).toBe(200);
    expect((await response.json()).events).toHaveLength(1);
    expect(prismaMock.auditEvent.findMany.mock.calls[0]?.[0]).toMatchObject({
      where: { workspaceId: "ws-1" },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }]
    });
    expect(recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "AUDIT_VIEWED", targetType: "AuditEvent" })
    );
  });

  it("forbids an ADMIN even though it can manage members", async () => {
    resolveApiWorkspace.mockResolvedValue({
      context: {
        workspaceId: "ws-1",
        role: "admin",
        user: { id: "u2", email: "admin@example.test", name: "Admin" },
        workspace: { id: "ws-1", name: "Workspace", status: "ACTIVE", deletedAt: null }
      },
      error: null
    });
    expect((await request()).status).toBe(403);
    expect(prismaMock.auditEvent.findMany).not.toHaveBeenCalled();
  });

  it("forbids a plain member", async () => {
    resolveApiWorkspace.mockResolvedValue({
      context: {
        workspaceId: "ws-1",
        role: "member",
        user: { id: "u3", email: "member@example.test", name: "Member" },
        workspace: { id: "ws-1", name: "Workspace", status: "ACTIVE", deletedAt: null }
      },
      error: null
    });
    expect((await request()).status).toBe(403);
    expect(prismaMock.auditEvent.findMany).not.toHaveBeenCalled();
  });

  it("propagates the context resolver's 404 for a non-member workspace", async () => {
    resolveApiWorkspace.mockResolvedValue({
      context: null,
      error: new Response(JSON.stringify({ error: "Workspace not found" }), { status: 404 })
    });
    expect((await request()).status).toBe(404);
    expect(prismaMock.auditEvent.findMany).not.toHaveBeenCalled();
  });

  it("clamps the limit to the documented 1..200 range", async () => {
    const response = await GET(new Request("http://localhost/api/w/ws-1/audit?limit=9999"), {
      params: Promise.resolve({ workspaceId: "ws-1" })
    });
    expect(response.status).toBe(200);
    expect(prismaMock.auditEvent.findMany.mock.calls[0]?.[0].take).toBe(201);
  });
});
