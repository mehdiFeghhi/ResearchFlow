import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeTask } from "@/lib/background/test-db";

const { prismaMock, getCurrentUser } = vi.hoisted(() => ({
  prismaMock: {
    backgroundTask: { findFirst: vi.fn(), updateMany: vi.fn() },
    activity: { create: vi.fn() }
  },
  getCurrentUser: vi.fn()
}));
vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));
vi.mock("@/lib/auth", () => ({ getCurrentUser }));

const { POST } = await import("./route");

function call(taskId = "task-1"): Promise<Response> {
  return POST(new Request(`http://localhost/api/tasks/${taskId}/cancel`, { method: "POST" }), {
    params: Promise.resolve({ taskId })
  });
}

describe("POST /api/tasks/:taskId/cancel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCurrentUser.mockResolvedValue({ id: "u1", workspaceId: "ws-1", role: "member", email: "u@x.test" });
    prismaMock.backgroundTask.findFirst.mockResolvedValue(makeTask({ id: "task-1", status: "PENDING" }));
    prismaMock.backgroundTask.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.activity.create.mockResolvedValue({ id: "a1" });
  });

  it("cancels an eligible task and records the activity", async () => {
    const response = await call();
    expect(response.status).toBe(200);
    expect((await response.json()).task.status).toBe("CANCELLED");
    expect(prismaMock.activity.create.mock.calls[0]?.[0].data.type).toBe("TASK_CANCELLED");
  });

  it("refuses to cancel a RUNNING task", async () => {
    prismaMock.backgroundTask.findFirst.mockResolvedValue(makeTask({ id: "task-1", status: "RUNNING" }));
    expect((await call()).status).toBe(409);
    expect(prismaMock.backgroundTask.updateMany).not.toHaveBeenCalled();
  });

  it("never exposes another user's task", async () => {
    prismaMock.backgroundTask.findFirst.mockResolvedValue(null);
    expect((await call()).status).toBe(404);
    expect(prismaMock.backgroundTask.findFirst.mock.calls[0]?.[0].where).toMatchObject({
      id: "task-1", workspaceId: "ws-1", createdById: "u1"
    });
  });

  it("requires authentication", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
  });
});
