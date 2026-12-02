import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  findResearchTaskForWrite: vi.fn(),
  assignResearchTask: vi.fn(),
  unassignResearchTask: vi.fn(),
  researchTaskErrorResponse: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/research-tasks", () => ({
  findResearchTaskForWrite: mocks.findResearchTaskForWrite,
  assignResearchTask: mocks.assignResearchTask,
  unassignResearchTask: mocks.unassignResearchTask,
  researchTaskErrorResponse: mocks.researchTaskErrorResponse
}));

import { DELETE, POST } from "./route";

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

function task(overrides: Record<string, unknown> = {}) {
  return {
    id: "task-1",
    workspaceId: "ws-1",
    createdById: "user-a",
    archivedAt: null,
    assignments: [],
    ...overrides
  };
}

function post(body: unknown) {
  return new Request("https://example.test/api/w/ws-1/research-tasks/task-1/assignment", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

function del() {
  return new Request("https://example.test/api/w/ws-1/research-tasks/task-1/assignment", {
    method: "DELETE"
  });
}

describe("POST/DELETE /api/w/[workspaceId]/research-tasks/[taskId]/assignment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(context("owner"));
    mocks.findResearchTaskForWrite.mockResolvedValue(task());
    mocks.assignResearchTask.mockResolvedValue({ id: "task-1", assignee: { id: "user-b", name: "Bob" } });
    mocks.unassignResearchTask.mockResolvedValue({ id: "task-1", assignee: null });
    mocks.researchTaskErrorResponse.mockReturnValue(
      Response.json({ error: "Assignee not found", code: "ASSIGNEE_NOT_FOUND" }, { status: 404 })
    );
  });

  it("lets OWNER/ADMIN assign an active member and passes the route workspace", async () => {
    for (const role of ["owner", "admin"] as const) {
      mocks.resolveApiWorkspace.mockResolvedValue(context(role));
      const response = await POST(post({ assigneeId: "user-b" }), PARAMS);
      expect(response.status).toBe(200);
    }
    expect(mocks.assignResearchTask).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      taskId: "task-1",
      assigneeId: "user-b",
      actor: { id: "user-a", email: "user-a@example.test", name: "user-a" }
    });
  });

  it("denies ordinary members without leaking whether the task exists", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(context("member"));
    expect((await POST(post({ assigneeId: "user-b" }), PARAMS)).status).toBe(403);
    expect((await DELETE(del(), PARAMS)).status).toBe(403);
    expect(mocks.findResearchTaskForWrite).not.toHaveBeenCalled();
    expect(mocks.assignResearchTask).not.toHaveBeenCalled();
  });

  it("rejects missing, empty or extra assignment fields", async () => {
    expect((await POST(post({}), PARAMS)).status).toBe(400);
    expect((await POST(post({ assigneeId: "" }), PARAMS)).status).toBe(400);
    expect((await POST(post({ assigneeId: "user-b", workspaceId: "ws-2" }), PARAMS)).status).toBe(400);
    expect(mocks.assignResearchTask).not.toHaveBeenCalled();
  });

  it("returns 404 for a missing/cross-workspace task and 409 for an archived task", async () => {
    mocks.findResearchTaskForWrite.mockResolvedValue(null);
    expect((await POST(post({ assigneeId: "user-b" }), PARAMS)).status).toBe(404);

    mocks.findResearchTaskForWrite.mockResolvedValue(task({ archivedAt: new Date() }));
    expect((await POST(post({ assigneeId: "user-b" }), PARAMS)).status).toBe(409);
    expect((await DELETE(del(), PARAMS)).status).toBe(409);
    expect(mocks.assignResearchTask).not.toHaveBeenCalled();
  });

  it("maps a non-member assignee from the service to the stable error shape", async () => {
    mocks.assignResearchTask.mockRejectedValue(new Error("Assignee not found"));
    const response = await POST(post({ assigneeId: "outsider" }), PARAMS);
    expect(response.status).toBe(404);
    expect(mocks.researchTaskErrorResponse).toHaveBeenCalledTimes(1);
  });

  it("unassigns through DELETE and is a server-authorized operation", async () => {
    const response = await DELETE(del(), PARAMS);
    expect(response.status).toBe(200);
    expect(mocks.unassignResearchTask).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      taskId: "task-1",
      actor: { id: "user-a", email: "user-a@example.test", name: "user-a" }
    });
  });
});
