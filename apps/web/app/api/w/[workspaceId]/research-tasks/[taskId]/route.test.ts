import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  findResearchTaskForWrite: vi.fn(),
  getResearchTask: vi.fn(),
  updateResearchTask: vi.fn(),
  researchTaskErrorResponse: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/research-tasks", () => ({
  findResearchTaskForWrite: mocks.findResearchTaskForWrite,
  getResearchTask: mocks.getResearchTask,
  updateResearchTask: mocks.updateResearchTask,
  researchTaskErrorResponse: mocks.researchTaskErrorResponse
}));

import { GET, PATCH } from "./route";

const PARAMS = { params: Promise.resolve({ workspaceId: "ws-1", taskId: "task-1" }) };

function context(role: "owner" | "admin" | "member", userId = "user-a", writable = true) {
  return {
    error: null,
    context: {
      user: { id: userId, email: `${userId}@example.test`, name: userId },
      workspaceId: "ws-1",
      role,
      writable
    }
  };
}

function task(overrides: Record<string, unknown> = {}) {
  return {
    id: "task-1",
    workspaceId: "ws-1",
    status: "TODO",
    createdById: "user-a",
    archivedAt: null,
    ...overrides
  };
}

function patch(body: unknown) {
  return new Request("https://example.test/api/w/ws-1/research-tasks/task-1", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("GET/PATCH /api/w/[workspaceId]/research-tasks/[taskId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(context("member"));
    mocks.findResearchTaskForWrite.mockResolvedValue(task());
    mocks.getResearchTask.mockResolvedValue({ id: "task-1", status: "TODO" });
    mocks.updateResearchTask.mockResolvedValue({ id: "task-1", title: "Updated" });
    mocks.researchTaskErrorResponse.mockReturnValue(
      Response.json({ error: "not found", code: "TASK_NOT_FOUND" }, { status: 404 })
    );
  });

  it("returns an archived task as readable history", async () => {
    const response = await GET(new Request("https://example.test/x"), PARAMS);
    expect(response.status).toBe(200);
    expect(mocks.getResearchTask).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      taskId: "task-1",
      includeArchived: true
    });
  });

  it("lets the creator edit details", async () => {
    const response = await PATCH(patch({ title: "Updated", priority: "URGENT" }), PARAMS);
    expect(response.status).toBe(200);
    expect(mocks.updateResearchTask).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      taskId: "task-1",
      actor: { id: "user-a", email: "user-a@example.test", name: "user-a" },
      title: "Updated",
      priority: "URGENT"
    });
  });

  it("lets OWNER/ADMIN edit another member's task but denies a plain member", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(context("member", "user-b"));
    expect((await PATCH(patch({ title: "Nope" }), PARAMS)).status).toBe(403);
    expect(mocks.updateResearchTask).not.toHaveBeenCalled();

    mocks.resolveApiWorkspace.mockResolvedValue(context("admin", "user-b"));
    expect((await PATCH(patch({ title: "Admin edit" }), PARAMS)).status).toBe(200);
  });

  it("rejects writes to an archived task with 409", async () => {
    mocks.findResearchTaskForWrite.mockResolvedValue(task({ archivedAt: new Date() }));
    const response = await PATCH(patch({ title: "Nope" }), PARAMS);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "Task is archived", code: "TASK_ARCHIVED" });
    expect(mocks.updateResearchTask).not.toHaveBeenCalled();
  });

  it("returns 404 for a missing or cross-workspace task before parsing the body", async () => {
    mocks.findResearchTaskForWrite.mockResolvedValue(null);
    const response = await PATCH(patch({ title: "Nope" }), PARAMS);
    expect(response.status).toBe(404);
    expect(mocks.updateResearchTask).not.toHaveBeenCalled();
  });

  it("rejects invalid fields and does not allow status through PATCH", async () => {
    expect((await PATCH(patch({ title: "" }), PARAMS)).status).toBe(400);
    expect((await PATCH(patch({ status: "DONE" }), PARAMS)).status).toBe(400);
    expect((await PATCH(patch({ workspaceId: "ws-2" }), PARAMS)).status).toBe(400);
    expect(mocks.updateResearchTask).not.toHaveBeenCalled();
  });
});
