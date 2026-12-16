import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSessionPayload, prisma } = vi.hoisted(() => ({
  getSessionPayload: vi.fn(),
  prisma: {
    user: { findUnique: vi.fn() },
    workspaceMembership: { findFirst: vi.fn() }
  }
}));

vi.mock("@/lib/session", () => ({ getSessionPayload }));
vi.mock("@paper-viewer/db", () => ({ prisma }));
vi.mock("@/lib/abuse-rate-limit", () => ({
  accountFlowLimiter: { consume: () => ({ allowed: true, retryAfterSeconds: 0 }) }
}));
vi.mock("@/lib/auth/rate-limit", () => ({ clientIp: () => "127.0.0.1" }));

const { POST } = await import("./route");

function request(body: unknown): Request {
  return new Request("http://localhost/api/providers/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("POST /api/providers/test access control", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSessionPayload.mockResolvedValue({ userId: "u1" });
    prisma.user.findUnique.mockResolvedValue({ emailVerifiedAt: new Date(), disabledAt: null });
    prisma.workspaceMembership.findFirst.mockResolvedValue({ id: "m1" });
  });

  it("rejects unauthenticated callers", async () => {
    getSessionPayload.mockResolvedValue(null);
    const response = await POST(request({ provider: "OPENAI_COMPATIBLE" }));
    expect(response.status).toBe(401);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it("rejects disabled or missing users", async () => {
    prisma.user.findUnique.mockResolvedValue({ emailVerifiedAt: new Date(), disabledAt: new Date() });
    const response = await POST(request({ provider: "OPENAI_COMPATIBLE" }));
    expect(response.status).toBe(401);
  });

  it("rejects unverified email sessions before any provider call", async () => {
    prisma.user.findUnique.mockResolvedValue({ emailVerifiedAt: null, disabledAt: null });
    const response = await POST(request({ provider: "OPENAI_COMPATIBLE" }));
    expect(response.status).toBe(403);
    expect(prisma.workspaceMembership.findFirst).not.toHaveBeenCalled();
  });

  it("requires an active OWNER/ADMIN membership in an active workspace", async () => {
    prisma.workspaceMembership.findFirst.mockResolvedValue(null);
    const response = await POST(request({ provider: "OPENAI_COMPATIBLE" }));
    expect(response.status).toBe(403);
    expect(prisma.workspaceMembership.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: "u1",
          status: "ACTIVE",
          role: { in: ["owner", "admin"] }
        })
      })
    );
  });

  it("allows a verified workspace administrator to reach validation", async () => {
    const response = await POST(request({ provider: "NOT_A_PROVIDER" }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(expect.objectContaining({ error: expect.any(String) }));
  });
});
