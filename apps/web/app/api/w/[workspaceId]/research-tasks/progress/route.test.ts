import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  getResearchTaskProgress: vi.fn(),
  parseResearchTaskQuery: vi.fn(),
  researchTaskErrorResponse: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/research-tasks", () => ({
  getResearchTaskProgress: mocks.getResearchTaskProgress,
  parseResearchTaskQuery: mocks.parseResearchTaskQuery,
  researchTaskErrorResponse: mocks.researchTaskErrorResponse
}));

import { GET } from "./route";

const PARAMS = { params: Promise.resolve({ workspaceId: "ws-1" }) };

function allowedContext(overrides: Record<string, unknown> = {}) {
  return {
    error: null,
    context: {
      user: { id: "user-a", email: "a@example.test", name: "Alice" },
      workspaceId: "ws-1",
      role: "member",
      writable: true,
      ...overrides
    }
  };
}

const PROGRESS = {
  totals: {
    tasks: 3,
    active: 2,
    completed: 1,
    blocked: 0,
    cancelled: 0,
    overdue: 1,
    unassigned: 0
  },
  byStatus: { TODO: 1, IN_PROGRESS: 1, BLOCKED: 0, DONE: 1, CANCELLED: 0 },
  byAssignee: [],
  archivedExcluded: 0,
  generatedAt: "2026-11-29T12:00:00.000Z"
};

describe("GET /api/w/[workspaceId]/research-tasks/progress", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(allowedContext());
    mocks.parseResearchTaskQuery.mockReturnValue({ includeArchived: false, limit: 50 });
    mocks.getResearchTaskProgress.mockResolvedValue(PROGRESS);
    mocks.researchTaskErrorResponse.mockReturnValue(
      Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 })
    );
  });

  it("returns rollups for the route workspace, ignoring a spoofed query workspace", async () => {
    const response = await GET(
      new Request("https://example.test/api/w/ws-1/research-tasks/progress?workspaceId=ws-2"),
      PARAMS
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ progress: PROGRESS });
    expect(mocks.getResearchTaskProgress).toHaveBeenCalledWith({
      includeArchived: false,
      limit: 50,
      workspaceId: "ws-1",
      viewerId: "user-a"
    });
  });

  it("passes the shared assignee/overdue filters and viewer identity", async () => {
    mocks.parseResearchTaskQuery.mockReturnValue({
      includeArchived: false,
      limit: 50,
      assigneeId: "me",
      overdue: true
    });
    await GET(
      new Request("https://example.test/api/w/ws-1/research-tasks/progress?assigneeId=me&overdue=true"),
      PARAMS
    );
    expect(mocks.getResearchTaskProgress).toHaveBeenCalledWith({
      includeArchived: false,
      limit: 50,
      assigneeId: "me",
      overdue: true,
      workspaceId: "ws-1",
      viewerId: "user-a"
    });
  });

  it.each([
    ["unauthenticated", 401],
    ["non-member", 404]
  ])("propagates the resolver response for %s", async (_label, status) => {
    mocks.resolveApiWorkspace.mockResolvedValue({
      context: null,
      error: Response.json({ error: "denied" }, { status })
    });
    const response = await GET(
      new Request("https://example.test/api/w/ws-1/research-tasks/progress"),
      PARAMS
    );
    expect(response.status).toBe(status);
    expect(mocks.getResearchTaskProgress).not.toHaveBeenCalled();
  });

  it("maps query validation failures to the shared error response", async () => {
    mocks.parseResearchTaskQuery.mockImplementation(() => {
      throw new Error("Validation failed");
    });
    const response = await GET(
      new Request("https://example.test/api/w/ws-1/research-tasks/progress?overdue=maybe"),
      PARAMS
    );
    expect(response.status).toBe(400);
    expect(mocks.researchTaskErrorResponse).toHaveBeenCalledTimes(1);
  });
});
