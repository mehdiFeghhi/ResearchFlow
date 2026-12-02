import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  findResearchTaskForWrite: vi.fn(),
  findTaskDeliverableForWrite: vi.fn(),
  withdrawTaskDeliverable: vi.fn(),
  researchTaskErrorResponse: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/research-tasks", () => ({
  findResearchTaskForWrite: mocks.findResearchTaskForWrite,
  findTaskDeliverableForWrite: mocks.findTaskDeliverableForWrite,
  withdrawTaskDeliverable: mocks.withdrawTaskDeliverable,
  researchTaskErrorResponse: mocks.researchTaskErrorResponse
}));

import { POST } from "./route";

const PARAMS = {
  params: Promise.resolve({ workspaceId: "ws-1", taskId: "task-1", deliverableId: "del-1" })
};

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

function post(body: unknown = {}) {
  return new Request(
    "https://example.test/api/w/ws-1/research-tasks/task-1/deliverables/del-1/withdraw",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }
  );
}

describe("POST .../deliverables/[deliverableId]/withdraw", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(context("member", "user-b"));
    mocks.findResearchTaskForWrite.mockResolvedValue(task({ createdById: "user-a" }));
    mocks.findTaskDeliverableForWrite.mockResolvedValue({
      id: "del-1",
      status: "ACTIVE",
      submittedById: "user-b"
    });
    mocks.withdrawTaskDeliverable.mockResolvedValue({ id: "task-1", deliverables: [] });
    mocks.researchTaskErrorResponse.mockReturnValue(
      Response.json({ error: "not found", code: "DELIVERABLE_NOT_FOUND" }, { status: 404 })
    );
  });

  it("lets the submitter withdraw and is idempotent at the service boundary", async () => {
    expect((await POST(post(), PARAMS)).status).toBe(200);
    expect(mocks.withdrawTaskDeliverable).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      taskId: "task-1",
      deliverableId: "del-1",
      actor: { id: "user-b", email: "user-b@example.test", name: "user-b" }
    });
  });

  it("lets the task creator and OWNER/ADMIN withdraw", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(context("member", "user-a"));
    expect((await POST(post(), PARAMS)).status).toBe(200);

    mocks.resolveApiWorkspace.mockResolvedValue(context("admin", "user-c"));
    expect((await POST(post(), PARAMS)).status).toBe(200);
  });

  it("denies an unrelated member, a non-member and a stale deliverable", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(context("member", "user-c"));
    expect((await POST(post(), PARAMS)).status).toBe(403);

    mocks.resolveApiWorkspace.mockResolvedValue({
      context: null,
      error: Response.json({ error: "denied" }, { status: 404 })
    });
    expect((await POST(post(), PARAMS)).status).toBe(404);

    mocks.resolveApiWorkspace.mockResolvedValue(context("member", "user-b"));
    mocks.findTaskDeliverableForWrite.mockResolvedValue(null);
    expect((await POST(post(), PARAMS)).status).toBe(404);
    expect(mocks.withdrawTaskDeliverable).not.toHaveBeenCalled();
  });

  it("rejects archived tasks, unknown fields and maps service errors", async () => {
    mocks.findResearchTaskForWrite.mockResolvedValue(task({ archivedAt: new Date() }));
    expect((await POST(post(), PARAMS)).status).toBe(409);

    mocks.findResearchTaskForWrite.mockResolvedValue(task());
    expect((await POST(post({ force: true }), PARAMS)).status).toBe(400);

    mocks.withdrawTaskDeliverable.mockRejectedValue(new Error("not found"));
    expect((await POST(post(), PARAMS)).status).toBe(404);
    expect(mocks.researchTaskErrorResponse).toHaveBeenCalledTimes(1);
  });
});
