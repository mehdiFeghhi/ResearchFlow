import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  findResearchTaskForWrite: vi.fn(),
  listResearchTaskDependencies: vi.fn(),
  listResearchTaskDependencyPage: vi.fn(),
  addTaskDependency: vi.fn(),
  researchTaskErrorResponse: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/research-tasks", () => ({
  findResearchTaskForWrite: mocks.findResearchTaskForWrite,
  listResearchTaskDependencies: mocks.listResearchTaskDependencies,
  listResearchTaskDependencyPage: mocks.listResearchTaskDependencyPage,
  addTaskDependency: mocks.addTaskDependency,
  researchTaskErrorResponse: mocks.researchTaskErrorResponse
}));

import { GET, POST } from "./route";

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
  return new Request("https://example.test/api/w/ws-1/research-tasks/task-1/dependencies", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("GET/POST /api/w/[workspaceId]/research-tasks/[taskId]/dependencies", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(context("member"));
    mocks.findResearchTaskForWrite.mockResolvedValue(task());
    mocks.listResearchTaskDependencies.mockResolvedValue({ blockedBy: [], blocks: [] });
    mocks.listResearchTaskDependencyPage.mockResolvedValue({
      direction: "blockedBy",
      items: [],
      nextCursor: null,
      limit: 20,
      total: 0
    });
    mocks.addTaskDependency.mockResolvedValue({ id: "task-1", blockedBy: [], blocks: [] });
    mocks.researchTaskErrorResponse.mockReturnValue(
      Response.json({ error: "cycle", code: "TASK_DEPENDENCY_CYCLE" }, { status: 409 })
    );
  });

  it("returns the bounded dependency summary for a member", async () => {
    const summary = {
      blockedBy: [
        {
          dependencyId: "dep-1",
          task: { id: "task-2", title: "Prerequisite", status: "TODO", archived: false }
        }
      ],
      blocks: []
    };
    mocks.listResearchTaskDependencies.mockResolvedValue(summary);
    const response = await GET(new Request("https://example.test/x"), PARAMS);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(summary);
    expect(mocks.listResearchTaskDependencies).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      taskId: "task-1"
    });
  });

  it("returns an explicit dependency page when direction is requested", async () => {
    mocks.listResearchTaskDependencyPage.mockResolvedValue({
      direction: "blockedBy",
      items: [],
      nextCursor: "cursor-1",
      limit: 20,
      total: 25
    });
    const response = await GET(
      new Request(
        "https://example.test/x?direction=blockedBy&limit=20&cursor=cursor-0"
      ),
      PARAMS
    );
    expect(response.status).toBe(200);
    expect(mocks.listResearchTaskDependencyPage).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      taskId: "task-1",
      direction: "blockedBy",
      limit: 20,
      cursor: "cursor-0"
    });
    expect(mocks.listResearchTaskDependencies).not.toHaveBeenCalled();
  });

  it.each([
    "direction=sideways",
    "direction=blockedBy&limit=0",
    "direction=blockedBy&limit=101",
    "direction=blockedBy&cursor="
  ])("rejects malformed dependency page query %s", async (query) => {
    const response = await GET(new Request(`https://example.test/x?${query}`), PARAMS);
    expect(response.status).toBe(400);
    expect(mocks.listResearchTaskDependencyPage).not.toHaveBeenCalled();
  });

  it("propagates non-member and unauthenticated resolver responses", async () => {
    for (const status of [401, 404]) {
      mocks.resolveApiWorkspace.mockResolvedValue({
        context: null,
        error: Response.json({ error: "denied" }, { status })
      });
      expect((await GET(new Request("https://example.test/x"), PARAMS)).status).toBe(status);
      expect((await POST(post({ dependsOnTaskId: "task-2" }), PARAMS)).status).toBe(status);
    }
    expect(mocks.listResearchTaskDependencies).not.toHaveBeenCalled();
    expect(mocks.addTaskDependency).not.toHaveBeenCalled();
  });

  it("lets the creator or OWNER/ADMIN add a dependency", async () => {
    expect((await POST(post({ dependsOnTaskId: "task-2" }), PARAMS)).status).toBe(201);
    expect(mocks.addTaskDependency).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      taskId: "task-1",
      dependsOnTaskId: "task-2",
      actor: { id: "user-a", email: "user-a@example.test", name: "user-a" }
    });

    mocks.resolveApiWorkspace.mockResolvedValue(context("admin", "user-b"));
    expect((await POST(post({ dependsOnTaskId: "task-2" }), PARAMS)).status).toBe(201);
  });

  it("denies an unrelated member and an assignee who is not the creator", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(context("member", "user-b"));
    mocks.findResearchTaskForWrite.mockResolvedValue(
      task({ assignments: [{ assigneeId: "user-b", removedAt: null }] })
    );
    expect((await POST(post({ dependsOnTaskId: "task-2" }), PARAMS)).status).toBe(403);
    expect(mocks.addTaskDependency).not.toHaveBeenCalled();
  });

  it("rejects missing, empty and extra fields", async () => {
    expect((await POST(post({}), PARAMS)).status).toBe(400);
    expect((await POST(post({ dependsOnTaskId: "" }), PARAMS)).status).toBe(400);
    expect((await POST(post({ dependsOnTaskId: "task-2", workspaceId: "ws-2" }), PARAMS)).status).toBe(400);
    expect(mocks.addTaskDependency).not.toHaveBeenCalled();
  });

  it("returns 404 for a missing task and 409 for an archived task", async () => {
    mocks.findResearchTaskForWrite.mockResolvedValue(null);
    expect((await POST(post({ dependsOnTaskId: "task-2" }), PARAMS)).status).toBe(404);

    mocks.findResearchTaskForWrite.mockResolvedValue(task({ archivedAt: new Date() }));
    expect((await POST(post({ dependsOnTaskId: "task-2" }), PARAMS)).status).toBe(409);
    expect(mocks.addTaskDependency).not.toHaveBeenCalled();
  });

  it("maps cycle/duplicate service errors through the shared error shape", async () => {
    mocks.addTaskDependency.mockRejectedValue(new Error("cycle"));
    const response = await POST(post({ dependsOnTaskId: "task-2" }), PARAMS);
    expect(response.status).toBe(409);
    expect(mocks.researchTaskErrorResponse).toHaveBeenCalledTimes(1);
  });
});
