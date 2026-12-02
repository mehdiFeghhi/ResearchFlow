import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  findResearchTaskForWrite: vi.fn(),
  transitionResearchTask: vi.fn(),
  researchTaskErrorResponse: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/research-tasks", () => ({
  findResearchTaskForWrite: mocks.findResearchTaskForWrite,
  transitionResearchTask: mocks.transitionResearchTask,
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

function task(overrides: Record<string, unknown> = {}) {
  return {
    id: "task-1",
    workspaceId: "ws-1",
    status: "TODO",
    createdById: "user-a",
    archivedAt: null,
    assignments: [],
    ...overrides
  };
}

function post(body: unknown) {
  return new Request("https://example.test/api/w/ws-1/research-tasks/task-1/transition", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("POST /api/w/[workspaceId]/research-tasks/[taskId]/transition", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(context("member"));
    mocks.findResearchTaskForWrite.mockResolvedValue(task());
    mocks.transitionResearchTask.mockResolvedValue({ id: "task-1", status: "IN_PROGRESS" });
    mocks.researchTaskErrorResponse.mockReturnValue(
      Response.json({ error: "Invalid status transition", code: "INVALID_TRANSITION" }, { status: 422 })
    );
  });

  it("applies the exact current-to-target transition for the creator", async () => {
    const response = await POST(post({ status: "IN_PROGRESS" }), PARAMS);
    expect(response.status).toBe(200);
    expect(mocks.transitionResearchTask).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      taskId: "task-1",
      actor: { id: "user-a", email: "user-a@example.test", name: "user-a" },
      from: "TODO",
      to: "IN_PROGRESS"
    });
  });

  it("denies a plain member who is neither creator nor current assignee", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(context("member", "user-b"));
    expect((await POST(post({ status: "IN_PROGRESS" }), PARAMS)).status).toBe(403);
    expect(mocks.transitionResearchTask).not.toHaveBeenCalled();
  });

  it("allows the current assignee to transition without granting creator rights", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(context("member", "user-b"));
    mocks.findResearchTaskForWrite.mockResolvedValue(
      task({ assignments: [{ assigneeId: "user-b", removedAt: null }] })
    );
    const response = await POST(post({ status: "IN_PROGRESS" }), PARAMS);
    expect(response.status).toBe(200);
    expect(mocks.transitionResearchTask).toHaveBeenCalledTimes(1);
  });

  it("allows OWNER/ADMIN to move another member's task", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(context("owner", "user-b"));
    expect((await POST(post({ status: "IN_PROGRESS" }), PARAMS)).status).toBe(200);
  });

  it("rejects a malformed/unknown status and archived tasks", async () => {
    expect((await POST(post({ status: "IN_REVIEW" }), PARAMS)).status).toBe(400);
    mocks.findResearchTaskForWrite.mockResolvedValue(task({ archivedAt: new Date() }));
    expect((await POST(post({ status: "IN_PROGRESS" }), PARAMS)).status).toBe(409);
    expect(mocks.transitionResearchTask).not.toHaveBeenCalled();
  });

  it("maps a stored terminal transition through the shared error shape", async () => {
    mocks.findResearchTaskForWrite.mockResolvedValue(task({ status: "DONE" }));
    mocks.transitionResearchTask.mockRejectedValue(new Error("Invalid status transition"));
    const response = await POST(post({ status: "IN_PROGRESS" }), PARAMS);
    expect(response.status).toBe(422);
    expect(mocks.researchTaskErrorResponse).toHaveBeenCalledTimes(1);
  });
});
