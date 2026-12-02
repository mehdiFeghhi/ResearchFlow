import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeTask } from "@/lib/background/test-db";

const { prismaMock, getCurrentUser } = vi.hoisted(() => ({
  prismaMock: { backgroundTask: { findFirst: vi.fn() }, libraryResource: { findMany: vi.fn() } },
  getCurrentUser: vi.fn()
}));
vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));
vi.mock("@/lib/auth", () => ({ getCurrentUser }));

const { GET } = await import("./route");

function call(): Promise<Response> {
  return GET(new Request("http://localhost/api/tasks/task-1"), { params: Promise.resolve({ taskId: "task-1" }) });
}

describe("GET /api/tasks/:taskId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCurrentUser.mockResolvedValue({ id: "u1", workspaceId: "ws-1", role: "member", email: "u@x.test" });
    prismaMock.backgroundTask.findFirst.mockResolvedValue(makeTask({ id: "task-1" }));
    prismaMock.libraryResource.findMany.mockResolvedValue([]);
  });

  it("returns the task with a sanitized public shape", async () => {
    const response = await call();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.task).toMatchObject({ id: "task-1", status: "PENDING" });
    expect(body.task).not.toHaveProperty("lockedBy");
    expect(body.task).not.toHaveProperty("workspaceId");
  });

  it("scopes task lookup to workspace and creator", async () => {
    await call();
    expect(prismaMock.backgroundTask.findFirst.mock.calls[0]?.[0].where).toEqual({
      id: "task-1", workspaceId: "ws-1", createdById: "u1"
    });
  });

  it("lets admins read any task in their workspace", async () => {
    getCurrentUser.mockResolvedValue({ id: "admin", workspaceId: "ws-1", role: "admin", email: "a@x.test" });
    await call();
    expect(prismaMock.backgroundTask.findFirst.mock.calls[0]?.[0].where).not.toHaveProperty("createdById");
  });

  it("requires authentication and hides missing tasks", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
    getCurrentUser.mockResolvedValue({ id: "u1", workspaceId: "ws-1", role: "member", email: "u@x.test" });
    prismaMock.backgroundTask.findFirst.mockResolvedValue(null);
    expect((await call()).status).toBe(404);
  });
});
