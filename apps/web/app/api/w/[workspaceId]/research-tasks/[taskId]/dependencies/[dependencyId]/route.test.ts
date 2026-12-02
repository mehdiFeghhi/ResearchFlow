import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  findResearchTaskForWrite: vi.fn(),
  removeTaskDependency: vi.fn(),
  researchTaskErrorResponse: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/research-tasks", () => ({
  findResearchTaskForWrite: mocks.findResearchTaskForWrite,
  removeTaskDependency: mocks.removeTaskDependency,
  researchTaskErrorResponse: mocks.researchTaskErrorResponse
}));

import { DELETE } from "./route";

const PARAMS = { params: Promise.resolve({ workspaceId: "ws-1", taskId: "task-1", dependencyId: "dep-1" }) };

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

function del() {
  return new Request("https://example.test/api/w/ws-1/research-tasks/task-1/dependencies/dep-1", {
    method: "DELETE"
  });
}

describe("DELETE /api/w/[workspaceId]/research-tasks/[taskId]/dependencies/[dependencyId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(context("member"));
    mocks.findResearchTaskForWrite.mockResolvedValue(task());
    mocks.removeTaskDependency.mockResolvedValue({ id: "task-1", blockedBy: [], blocks: [] });
    mocks.researchTaskErrorResponse.mockReturnValue(
      Response.json({ error: "not found", code: "TASK_DEPENDENCY_NOT_FOUND" }, { status: 404 })
    );
  });

  it("lets the creator remove a dependency", async () => {
    const response = await DELETE(del(), PARAMS);
    expect(response.status).toBe(200);
    expect(mocks.removeTaskDependency).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      taskId: "task-1",
      dependencyId: "dep-1",
      actor: { id: "user-a", email: "user-a@example.test", name: "user-a" }
    });
  });

  it("denies a non-creator member even if assigned", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(context("member", "user-b"));
    mocks.findResearchTaskForWrite.mockResolvedValue(
      task({ assignments: [{ assigneeId: "user-b", removedAt: null }] })
    );
    expect((await DELETE(del(), PARAMS)).status).toBe(403);
    expect(mocks.removeTaskDependency).not.toHaveBeenCalled();
  });

  it("allows OWNER/ADMIN and denies non-members", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(context("owner", "user-b"));
    expect((await DELETE(del(), PARAMS)).status).toBe(200);

    mocks.resolveApiWorkspace.mockResolvedValue({
      context: null,
      error: Response.json({ error: "denied" }, { status: 404 })
    });
    expect((await DELETE(del(), PARAMS)).status).toBe(404);
  });

  it("returns 404 for missing/cross-tenant tasks and 409 for archived tasks", async () => {
    mocks.findResearchTaskForWrite.mockResolvedValue(null);
    expect((await DELETE(del(), PARAMS)).status).toBe(404);

    mocks.findResearchTaskForWrite.mockResolvedValue(task({ archivedAt: new Date() }));
    expect((await DELETE(del(), PARAMS)).status).toBe(409);
    expect(mocks.removeTaskDependency).not.toHaveBeenCalled();
  });

  it("maps a missing dependency from the service to the stable error shape", async () => {
    mocks.removeTaskDependency.mockRejectedValue(new Error("not found"));
    const response = await DELETE(del(), PARAMS);
    expect(response.status).toBe(404);
    expect(mocks.researchTaskErrorResponse).toHaveBeenCalledTimes(1);
  });
});
