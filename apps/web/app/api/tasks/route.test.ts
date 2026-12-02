import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeTask } from "@/lib/background/test-db";

const { prismaMock, getCurrentUser, canAccessPaperForUser, canUsePaperForEmbedding } = vi.hoisted(() => ({
  prismaMock: {
    backgroundTask: { create: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
    activity: { create: vi.fn(), findMany: vi.fn() },
    libraryResource: { findMany: vi.fn() }
  },
  getCurrentUser: vi.fn(),
  canAccessPaperForUser: vi.fn(),
  canUsePaperForEmbedding: vi.fn()
}));
vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));
vi.mock("@/lib/auth", () => ({ getCurrentUser }));
vi.mock("@/lib/paper-access", () => ({ canAccessPaperForUser, canUsePaperForEmbedding }));

const { POST, GET } = await import("./route");

function request(body: unknown): Request {
  return new Request("http://localhost/api/tasks", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("POST/GET /api/tasks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCurrentUser.mockResolvedValue({ id: "u1", workspaceId: "ws-1", role: "member", email: "u@x.test" });
    canAccessPaperForUser.mockResolvedValue(true);
    canUsePaperForEmbedding.mockResolvedValue(true);
    prismaMock.backgroundTask.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
      makeTask({ ...data, id: "task-1" } as never)
    );
    prismaMock.backgroundTask.findMany.mockResolvedValue([]);
    prismaMock.activity.create.mockResolvedValue({ id: "activity-1" });
    prismaMock.libraryResource.findMany.mockResolvedValue([{ paperId: "paper-1" }]);
  });

  it("requires authentication", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect((await POST(request({ type: "infrastructure.noop" }))).status).toBe(401);
    expect((await GET(new Request("http://localhost/api/tasks"))).status).toBe(401);
  });

  it("creates a workspace-owned task with an activity record", async () => {
    const response = await POST(request({ type: "infrastructure.noop", payload: { paperTitle: "A paper" } }));
    expect(response.status).toBe(201);
    const { task } = await response.json();
    expect(task).toMatchObject({ id: "task-1", status: "PENDING", type: "infrastructure.noop" });
    expect(prismaMock.backgroundTask.create.mock.calls[0]?.[0]).toMatchObject({
      data: { workspaceId: "ws-1", createdById: "u1" }
    });
    expect(prismaMock.activity.create.mock.calls[0]?.[0]).toMatchObject({
      data: { type: "TASK_CREATED", workspaceId: "ws-1", actorId: "u1", resourceId: "task-1" }
    });
  });

  it("never stores sensitive payload fields", async () => {
    await POST(request({
      type: "infrastructure.noop",
      payload: { paperTitle: "ok", apiKey: "sk-very-secret", password: "hunter2", nested: { secret: "x" } }
    }));
    const stored = prismaMock.backgroundTask.create.mock.calls[0]?.[0].data.payload;
    expect(stored).toEqual({ paperTitle: "ok" });
    expect(JSON.stringify(stored)).not.toContain("sk-very-secret");
  });

  it("rejects unknown task types and inaccessible papers", async () => {
    expect((await POST(request({ type: "malicious.exec" }))).status).toBe(400);
    canAccessPaperForUser.mockResolvedValue(false);
    expect((await POST(request({ type: "infrastructure.noop", paperId: "secret-paper" }))).status).toBe(404);
  });

  it("lets workspace admins enqueue an embedding task and injects the paperId", async () => {
    getCurrentUser.mockResolvedValue({ id: "admin", workspaceId: "ws-1", role: "admin", email: "a@x.test" });

    const response = await POST(request({
      type: "embedding.generate",
      paperId: "paper-1",
      payload: { note: "ignored-ish", apiKey: "sk-must-not-persist" }
    }));

    expect(response.status).toBe(201);
    expect(canUsePaperForEmbedding).toHaveBeenCalledWith("admin", "ws-1", "paper-1");
    expect(canAccessPaperForUser).not.toHaveBeenCalled();
    const stored = prismaMock.backgroundTask.create.mock.calls[0]?.[0].data.payload;
    expect(stored).toEqual({ note: "ignored-ish", paperId: "paper-1" });
    expect(JSON.stringify(stored)).not.toContain("sk-must-not-persist");
  });

  it("rejects shared/digest papers that are not saved to the workspace", async () => {
    getCurrentUser.mockResolvedValue({ id: "admin", workspaceId: "ws-1", role: "admin", email: "a@x.test" });
    // The broad access rule would still allow this paper; the embedding-specific
    // rule must not, because the worker requires a WorkspacePaper row.
    canUsePaperForEmbedding.mockResolvedValue(false);
    canAccessPaperForUser.mockResolvedValue(true);

    const response = await POST(request({ type: "embedding.generate", paperId: "shared-paper" }));

    expect(response.status).toBe(404);
    expect(canUsePaperForEmbedding).toHaveBeenCalledWith("admin", "ws-1", "shared-paper");
    expect(prismaMock.backgroundTask.create).not.toHaveBeenCalled();
  });

  it("rejects a paper belonging to another workspace without revealing it", async () => {
    getCurrentUser.mockResolvedValue({ id: "admin", workspaceId: "ws-1", role: "admin", email: "a@x.test" });
    canUsePaperForEmbedding.mockImplementation(async (_userId: string, workspaceId: string) => workspaceId === "ws-2");

    const response = await POST(request({ type: "embedding.generate", paperId: "foreign-paper" }));

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Paper not found" });
    expect(prismaMock.backgroundTask.create).not.toHaveBeenCalled();
  });

  it("requires authentication for embedding tasks", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect((await POST(request({ type: "embedding.generate", paperId: "paper-1" }))).status).toBe(401);
    expect(canUsePaperForEmbedding).not.toHaveBeenCalled();
  });

  it("forbids members from enqueueing embedding tasks", async () => {
    expect((await POST(request({ type: "embedding.generate", paperId: "paper-1" }))).status).toBe(403);
    expect(prismaMock.backgroundTask.create).not.toHaveBeenCalled();
  });

  it("requires a paper for embedding tasks", async () => {
    getCurrentUser.mockResolvedValue({ id: "admin", workspaceId: "ws-1", role: "owner", email: "o@x.test" });
    expect((await POST(request({ type: "embedding.generate" }))).status).toBe(400);
    expect(prismaMock.backgroundTask.create).not.toHaveBeenCalled();
  });

  it("lists only the caller's tasks for members, all for admins", async () => {
    const url = "http://localhost/api/tasks?limit=10&status=PENDING";
    await GET(new Request(url));
    expect(prismaMock.backgroundTask.findMany.mock.calls[0]?.[0]).toMatchObject({
      where: { workspaceId: "ws-1", createdById: "u1", status: "PENDING" },
      take: 10
    });

    getCurrentUser.mockResolvedValue({ id: "admin", workspaceId: "ws-1", role: "admin", email: "a@x.test" });
    await GET(new Request(url));
    expect(prismaMock.backgroundTask.findMany.mock.calls[1]?.[0].where).not.toHaveProperty("createdById");
  });
});
