import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  findResearchTaskForWrite: vi.fn(),
  listResearchTaskDeliverables: vi.fn(),
  createTaskDeliverable: vi.fn(),
  researchTaskErrorResponse: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/research-tasks", () => ({
  findResearchTaskForWrite: mocks.findResearchTaskForWrite,
  listResearchTaskDeliverables: mocks.listResearchTaskDeliverables,
  createTaskDeliverable: mocks.createTaskDeliverable,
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
  return new Request("https://example.test/api/w/ws-1/research-tasks/task-1/deliverables", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("GET/POST /api/w/[workspaceId]/research-tasks/[taskId]/deliverables", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(context("member"));
    mocks.findResearchTaskForWrite.mockResolvedValue(task());
    mocks.listResearchTaskDeliverables.mockResolvedValue({ items: [] });
    mocks.createTaskDeliverable.mockResolvedValue({ id: "task-1", deliverables: [] });
    mocks.researchTaskErrorResponse.mockReturnValue(
      Response.json({ error: "anchor", code: "DELIVERABLE_ANCHOR_NOT_FOUND" }, { status: 404 })
    );
  });

  it("returns the bounded deliverable list for a member", async () => {
    const items = { items: [{ id: "del-1", kind: "TEXT", status: "ACTIVE" }] };
    mocks.listResearchTaskDeliverables.mockResolvedValue(items);
    const response = await GET(new Request("https://example.test/x"), PARAMS);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(items);
    expect(mocks.listResearchTaskDeliverables).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      taskId: "task-1"
    });
  });

  it("passes an explicit cursor/limit page and rejects malformed pagination", async () => {
    const page = {
      items: [],
      nextCursor: null,
      limit: 20,
      total: 25
    };
    mocks.listResearchTaskDeliverables.mockResolvedValue(page);
    const response = await GET(
      new Request("https://example.test/x?limit=20&cursor=cursor-1"),
      PARAMS
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(page);
    expect(mocks.listResearchTaskDeliverables).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      taskId: "task-1",
      limit: 20,
      cursor: "cursor-1"
    });

    for (const query of ["limit=0", "limit=101", "cursor="]) {
      const malformed = await GET(new Request(`https://example.test/x?${query}`), PARAMS);
      expect(malformed.status).toBe(400);
    }
  });

  it("allows the creator and current assignee to submit", async () => {
    const textBody = { kind: "TEXT", text: "Summary" };
    expect((await POST(post(textBody), PARAMS)).status).toBe(201);
    expect(mocks.createTaskDeliverable).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      taskId: "task-1",
      kind: "TEXT",
      text: "Summary",
      actor: { id: "user-a", email: "user-a@example.test", name: "user-a" }
    });

    mocks.resolveApiWorkspace.mockResolvedValue(context("member", "user-b"));
    mocks.findResearchTaskForWrite.mockResolvedValue(
      task({ assignments: [{ assigneeId: "user-b", removedAt: null }] })
    );
    expect((await POST(post(textBody), PARAMS)).status).toBe(201);
  });

  it("denies an unrelated member and a plain member who is only assigned someone else's task", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(context("member", "user-b"));
    expect((await POST(post({ kind: "TEXT", text: "No" }), PARAMS)).status).toBe(403);
    expect(mocks.createTaskDeliverable).not.toHaveBeenCalled();
  });

  it("allows OWNER/ADMIN and validates strict typed anchors", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(context("admin", "user-b"));
    expect(
      (await POST(post({ kind: "PAPER", paperId: "paper-1" }), PARAMS)).status
    ).toBe(201);

    const invalidBodies = [
      { kind: "UNKNOWN", text: "x" },
      { kind: "PAPER" },
      { kind: "PAPER", paperId: "paper-1", topicId: "topic-1" },
      { kind: "ANNOTATION", paperId: "paper-1" },
      { kind: "TOPIC", topicId: "" },
      { kind: "TEXT", text: "   " },
      { kind: "TEXT", text: "x", paperId: "paper-1" },
      { kind: "TEXT", text: "x", workspaceId: "ws-2" }
    ];
    for (const body of invalidBodies) {
      expect((await POST(post(body), PARAMS)).status).toBe(400);
    }
    expect(mocks.createTaskDeliverable).toHaveBeenCalledTimes(1);
  });

  it("returns 404 for a missing task and 409 for an archived task", async () => {
    mocks.findResearchTaskForWrite.mockResolvedValue(null);
    expect((await POST(post({ kind: "TEXT", text: "x" }), PARAMS)).status).toBe(404);

    mocks.findResearchTaskForWrite.mockResolvedValue(task({ archivedAt: new Date() }));
    expect((await POST(post({ kind: "TEXT", text: "x" }), PARAMS)).status).toBe(409);
    expect(mocks.createTaskDeliverable).not.toHaveBeenCalled();
  });

  it("propagates resolver failures and maps service anchor errors", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue({
      context: null,
      error: Response.json({ error: "denied" }, { status: 404 })
    });
    expect((await GET(new Request("https://example.test/x"), PARAMS)).status).toBe(404);

    mocks.resolveApiWorkspace.mockResolvedValue(context("member"));
    mocks.createTaskDeliverable.mockRejectedValue(new Error("anchor"));
    const response = await POST(post({ kind: "TOPIC", topicId: "topic-1" }), PARAMS);
    expect(response.status).toBe(404);
    expect(mocks.researchTaskErrorResponse).toHaveBeenCalledTimes(1);
  });
});
