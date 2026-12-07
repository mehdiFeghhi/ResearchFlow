import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  listResearchTaskActivity: vi.fn(),
  researchTaskErrorResponse: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/research-tasks", () => ({
  listResearchTaskActivity: mocks.listResearchTaskActivity,
  researchTaskErrorResponse: mocks.researchTaskErrorResponse
}));

import { GET } from "./route";

const PARAMS = { params: Promise.resolve({ workspaceId: "ws-1", taskId: "task-1" }) };

function context(role: "owner" | "admin" | "member" = "member") {
  return {
    error: null,
    context: {
      user: { id: "user-a", email: "user-a@example.test", name: "Alice" },
      workspaceId: "ws-1",
      role,
      writable: true
    }
  };
}

describe("GET /api/w/[workspaceId]/research-tasks/[taskId]/activity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(context());
    mocks.listResearchTaskActivity.mockResolvedValue({
      activities: [],
      nextCursor: null,
      limit: 20
    });
    mocks.researchTaskErrorResponse.mockReturnValue(
      Response.json({ error: "Task not found", code: "TASK_NOT_FOUND" }, { status: 404 })
    );
  });

  it("reads the bounded Workspace-scoped task history", async () => {
    const response = await GET(
      new Request(
        "https://example.test/api/w/ws-1/research-tasks/task-1/activity?limit=10&cursor=cursor-1"
      ),
      PARAMS
    );
    expect(response.status).toBe(200);
    expect(mocks.listResearchTaskActivity).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      taskId: "task-1",
      limit: 10,
      cursor: "cursor-1"
    });
  });

  it("uses the service defaults when no query is present", async () => {
    await GET(
      new Request("https://example.test/api/w/ws-1/research-tasks/task-1/activity"),
      PARAMS
    );
    expect(mocks.listResearchTaskActivity).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      taskId: "task-1"
    });
  });

  it.each(["limit=0", "limit=101", "limit=not-a-number", "cursor="])(
    "rejects malformed query %s",
    async (query) => {
      const response = await GET(
        new Request(
          `https://example.test/api/w/ws-1/research-tasks/task-1/activity?${query}`
        ),
        PARAMS
      );
      expect(response.status).toBe(400);
      expect(mocks.listResearchTaskActivity).not.toHaveBeenCalled();
    }
  );

  it("maps a missing or cross-workspace task through the service error shape", async () => {
    mocks.listResearchTaskActivity.mockRejectedValue(new Error("Task not found"));
    const response = await GET(
      new Request("https://example.test/api/w/ws-1/research-tasks/task-1/activity"),
      PARAMS
    );
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: "Task not found",
      code: "TASK_NOT_FOUND"
    });
  });

  it("returns the workspace resolution error without reading activity", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue({
      context: null,
      error: Response.json({ error: "Not found" }, { status: 404 })
    });
    const response = await GET(
      new Request("https://example.test/api/w/ws-1/research-tasks/task-1/activity"),
      PARAMS
    );
    expect(response.status).toBe(404);
    expect(mocks.listResearchTaskActivity).not.toHaveBeenCalled();
  });
});
