import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  findResearchTaskForWrite: vi.fn(),
  archiveResearchTask: vi.fn(),
  researchTaskErrorResponse: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/research-tasks", () => ({
  findResearchTaskForWrite: mocks.findResearchTaskForWrite,
  archiveResearchTask: mocks.archiveResearchTask,
  researchTaskErrorResponse: mocks.researchTaskErrorResponse
}));

import { POST } from "./route";

const PARAMS = { params: Promise.resolve({ workspaceId: "ws-1", taskId: "task-1" }) };

function context(role: "owner" | "admin" | "member", userId = "user-a") {
  return {
    error: null,
    context: {
      user: { id: userId, email: `${userId}@example.test`, name: userId },
      workspaceId: "ws-1",
      role,
      writable: true
    }
  };
}

function post(body: unknown = {}) {
  return new Request("https://example.test/api/w/ws-1/research-tasks/task-1/archive", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("POST /api/w/[workspaceId]/research-tasks/[taskId]/archive", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(context("member"));
    mocks.findResearchTaskForWrite.mockResolvedValue({
      id: "task-1",
      workspaceId: "ws-1",
      createdById: "user-a",
      archivedAt: null
    });
    mocks.archiveResearchTask.mockResolvedValue({ id: "task-1", archivedAt: "2026-01-10T12:00:00.000Z" });
    mocks.researchTaskErrorResponse.mockReturnValue(
      Response.json({ error: "Task not found", code: "TASK_NOT_FOUND" }, { status: 404 })
    );
  });

  it("archives for the creator and is idempotent at the service boundary", async () => {
    expect((await POST(post(), PARAMS)).status).toBe(200);
    expect(mocks.archiveResearchTask).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      taskId: "task-1",
      actor: { id: "user-a", email: "user-a@example.test", name: "user-a" }
    });
  });

  it("denies a non-creator member and allows OWNER/ADMIN", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(context("member", "user-b"));
    expect((await POST(post(), PARAMS)).status).toBe(403);
    expect(mocks.archiveResearchTask).not.toHaveBeenCalled();

    mocks.resolveApiWorkspace.mockResolvedValue(context("admin", "user-b"));
    expect((await POST(post(), PARAMS)).status).toBe(200);
  });

  it("returns 404 for a task outside the workspace", async () => {
    mocks.findResearchTaskForWrite.mockResolvedValue(null);
    expect((await POST(post(), PARAMS)).status).toBe(404);
    expect(mocks.archiveResearchTask).not.toHaveBeenCalled();
  });

  it("rejects unexpected body fields", async () => {
    expect((await POST(post({ hardDelete: true }), PARAMS)).status).toBe(400);
    expect(mocks.archiveResearchTask).not.toHaveBeenCalled();
  });
});
