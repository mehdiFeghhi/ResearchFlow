import { beforeEach, describe, expect, it, vi } from "vitest";
import { ActivityError } from "@/lib/activity/types";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  startActivity: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/activity/service", () => ({ startActivity: mocks.startActivity }));

import { POST } from "./route";

const PARAMS = { params: Promise.resolve({ workspaceId: "ws-1" }) };

function allowed(role: "owner" | "admin" | "member" = "member", writable = true) {
  return {
    error: null,
    context: {
      user: { id: "user-a", email: "a@example.test", name: "Alice" },
      workspaceId: "ws-1",
      role,
      writable
    }
  };
}

function post(body: unknown) {
  return new Request("https://example.test/api/w/ws-1/activity/timer/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("POST /api/w/[workspaceId]/activity/timer/start", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(allowed());
    mocks.startActivity.mockResolvedValue({ id: "session-1", state: "RUNNING" });
  });

  it("returns the workspace resolution error unchanged", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue({
      context: null,
      error: Response.json({ error: "denied" }, { status: 403 })
    });
    const response = await POST(post({ description: "x" }), PARAMS);
    expect(response.status).toBe(403);
    expect(mocks.startActivity).not.toHaveBeenCalled();
  });

  it("rejects a client-supplied user or actor identity", async () => {
    for (const body of [
      { description: "x", userId: "someone-else" },
      { description: "x", actorType: "AGENT" },
      { description: "x", workspaceId: "ws-other" }
    ]) {
      const response = await POST(post(body), PARAMS);
      expect(response.status).toBe(400);
    }
    expect(mocks.startActivity).not.toHaveBeenCalled();
  });

  it("passes only the authenticated identity and validated fields", async () => {
    const response = await POST(
      post({
        description: "Reading",
        projectId: "project-1",
        taskId: "task-1",
        timezone: "Asia/Shanghai"
      }),
      PARAMS
    );
    expect(response.status).toBe(201);
    expect(mocks.startActivity).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      actor: { id: "user-a", email: "a@example.test", name: "Alice" },
      role: "member",
      input: {
        description: "Reading",
        projectId: "project-1",
        taskId: "task-1",
        timezone: "Asia/Shanghai"
      }
    });
  });

  it("maps a duplicate active timer to a safe 409", async () => {
    mocks.startActivity.mockRejectedValue(
      new ActivityError("TIMER_ALREADY_RUNNING", "A timer is already running.", 409)
    );
    const response = await POST(post({}), PARAMS);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "TIMER_ALREADY_RUNNING" });
  });
});
