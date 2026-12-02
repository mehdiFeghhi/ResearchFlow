import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  listResearchTasks: vi.fn(),
  parseResearchTaskQuery: vi.fn(),
  createResearchTask: vi.fn(),
  researchTaskErrorResponse: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/research-tasks", () => ({
  listResearchTasks: mocks.listResearchTasks,
  parseResearchTaskQuery: mocks.parseResearchTaskQuery,
  createResearchTask: mocks.createResearchTask,
  researchTaskErrorResponse: mocks.researchTaskErrorResponse
}));

import { GET, POST } from "./route";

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

function denied(status: number) {
  return { context: null, error: Response.json({ error: "denied" }, { status }) };
}

function post(body: unknown) {
  return new Request("https://example.test/api/w/ws-1/research-tasks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("GET/POST /api/w/[workspaceId]/research-tasks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(allowedContext());
    mocks.parseResearchTaskQuery.mockReturnValue({ includeArchived: false, limit: 50 });
    mocks.listResearchTasks.mockResolvedValue({ items: [], nextCursor: null, limit: 50 });
    mocks.createResearchTask.mockResolvedValue({ id: "task-1", title: "Read paper" });
    mocks.researchTaskErrorResponse.mockReturnValue(
      Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 })
    );
  });

  it("lists tasks for an active member using the route workspace id", async () => {
    const page = { items: [{ id: "task-1" }], nextCursor: "next", limit: 50 };
    mocks.listResearchTasks.mockResolvedValue(page);
    const response = await GET(
      new Request("https://example.test/api/w/ws-other/research-tasks?workspaceId=spoofed"),
      PARAMS
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(page);
    expect(mocks.listResearchTasks).toHaveBeenCalledWith({
      includeArchived: false,
      limit: 50,
      workspaceId: "ws-1",
      viewerId: "user-a"
    });
  });

  it("passes the parsed assignee filter and viewer identity to the service", async () => {
    mocks.parseResearchTaskQuery.mockReturnValue({
      includeArchived: false,
      limit: 50,
      assigneeId: "me"
    });
    await GET(new Request("https://example.test/x?assigneeId=me"), PARAMS);
    expect(mocks.listResearchTasks).toHaveBeenCalledWith({
      includeArchived: false,
      limit: 50,
      assigneeId: "me",
      workspaceId: "ws-1",
      viewerId: "user-a"
    });
  });

  it("allows reads in an archived workspace but not writes", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(allowedContext({ writable: false }));
    expect((await GET(new Request("https://example.test/x"), PARAMS)).status).toBe(200);
    expect(mocks.resolveApiWorkspace).toHaveBeenCalledWith("ws-1");

    mocks.resolveApiWorkspace.mockResolvedValue(denied(403));
    const write = await POST(post({ title: "Read paper" }), PARAMS);
    expect(write.status).toBe(403);
    expect(mocks.resolveApiWorkspace).toHaveBeenLastCalledWith("ws-1", { writable: true });
  });

  it.each([
    ["unauthenticated", 401],
    ["non-member", 404]
  ])("propagates the resolver response for %s", async (_label, status) => {
    mocks.resolveApiWorkspace.mockResolvedValue(denied(status));
    expect((await GET(new Request("https://example.test/x"), PARAMS)).status).toBe(status);
    expect(mocks.listResearchTasks).not.toHaveBeenCalled();
  });

  it("creates a task from a valid body and ignores any client workspace id", async () => {
    const response = await POST(
      post({ title: "  Read paper  ", priority: "HIGH", dueAt: "2026-12-31T23:59:59.000Z" }),
      PARAMS
    );
    expect(response.status).toBe(201);
    expect(mocks.createResearchTask).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      actor: { id: "user-a", email: "a@example.test", name: "Alice" },
      title: "Read paper",
      priority: "HIGH",
      dueAt: new Date("2026-12-31T23:59:59.000Z")
    });
  });

  it("rejects invalid or unexpected fields with a 400 and does not create", async () => {
    expect((await POST(post({ title: "" }), PARAMS)).status).toBe(400);
    expect((await POST(post({ title: "Task", workspaceId: "ws-2" }), PARAMS)).status).toBe(400);
    expect((await POST(post({ title: "Task", status: "DONE" }), PARAMS)).status).toBe(400);
    expect(mocks.createResearchTask).not.toHaveBeenCalled();
  });

  it("maps a query validation error to the shared error response", async () => {
    mocks.parseResearchTaskQuery.mockImplementation(() => {
      throw new Error("Validation failed");
    });
    const response = await GET(new Request("https://example.test/x?status=NOPE"), PARAMS);
    expect(response.status).toBe(400);
    expect(mocks.researchTaskErrorResponse).toHaveBeenCalledTimes(1);
  });
});
