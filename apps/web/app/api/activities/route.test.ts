import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, getCurrentUser } = vi.hoisted(() => ({
  prismaMock: { activity: { findMany: vi.fn() } },
  getCurrentUser: vi.fn()
}));
vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));
vi.mock("@/lib/auth", () => ({ getCurrentUser }));

const { GET } = await import("./route");

describe("GET /api/activities", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCurrentUser.mockResolvedValue({ id: "u1", workspaceId: "ws-1", role: "member", email: "u@x.test" });
    prismaMock.activity.findMany.mockResolvedValue([{
      id: "a1", type: "TASK_CREATED", resourceType: "task", resourceId: "t1",
      metadata: { type: "infrastructure.noop" }, createdAt: new Date(0)
    }]);
  });

  it("requires authentication", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect((await GET(new Request("http://localhost/api/activities"))).status).toBe(401);
  });

  it("returns workspace-scoped activities with safe filters", async () => {
    const response = await GET(new Request(
      "http://localhost/api/activities?type=TASK_CREATED&resourceType=task&resourceId=t1&limit=5"
    ));
    expect(response.status).toBe(200);
    expect((await response.json()).activities).toHaveLength(1);
    expect(prismaMock.activity.findMany.mock.calls[0]?.[0]).toMatchObject({
      where: { workspaceId: "ws-1", type: "TASK_CREATED", resourceType: "task", resourceId: "t1" },
      take: 5
    });
  });

  it("rejects invalid filters", async () => {
    const response = await GET(new Request("http://localhost/api/activities?type=DROP_TABLE"));
    expect(response.status).toBe(400);
    expect(prismaMock.activity.findMany).not.toHaveBeenCalled();
  });
});
