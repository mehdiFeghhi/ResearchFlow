import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  listActivities: vi.fn(),
  createManualActivity: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/activity/service", () => ({
  listActivities: mocks.listActivities,
  createManualActivity: mocks.createManualActivity
}));

import { GET, POST } from "./route";

const PARAMS = { params: Promise.resolve({ workspaceId: "ws-1" }) };

function allowed(role: "owner" | "admin" | "member" = "member") {
  return {
    error: null,
    context: {
      user: { id: "user-a", email: "a@example.test", name: "Alice" },
      workspaceId: "ws-1",
      role,
      writable: true
    }
  };
}

function post(body: unknown) {
  return new Request("https://example.test/api/w/ws-1/activity/sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("GET/POST /api/w/[workspaceId]/activity/sessions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(allowed());
    mocks.listActivities.mockResolvedValue({ items: [], nextCursor: null, limit: 25 });
    mocks.createManualActivity.mockResolvedValue({ id: "session-1" });
  });

  it("bounds the list and ignores a client-supplied workspace", async () => {
    await GET(
      new Request(
        "https://example.test/api/w/ws-1/activity/sessions?workspaceId=ws-other&limit=999&reviewStatus=CONFIRMED"
      ),
      PARAMS
    );
    expect(mocks.listActivities).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "ws-1",
        filters: expect.objectContaining({ limit: 100, reviewStatus: "CONFIRMED" })
      })
    );
  });

  it("rejects an unknown source filter", async () => {
    const response = await GET(
      new Request("https://example.test/api/w/ws-1/activity/sessions?source=HACKED"),
      PARAMS
    );
    expect(response.status).toBe(400);
    expect(mocks.listActivities).not.toHaveBeenCalled();
  });

  it("creates a manual entry in duration mode", async () => {
    const response = await POST(
      post({
        mode: "duration",
        startedAt: "2026-12-11T09:00:00.000Z",
        durationSeconds: 1800,
        description: "Manual work",
        taskId: "task-1"
      }),
      PARAMS
    );
    expect(response.status).toBe(201);
    expect(mocks.createManualActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "ws-1",
        input: expect.objectContaining({
          mode: "duration",
          durationSeconds: 1800,
          startedAt: new Date("2026-12-11T09:00:00.000Z")
        })
      })
    );
  });

  it("forwards a range payload and lets the service validate the end time", async () => {
    const response = await POST(
      post({ mode: "range", startedAt: "2026-12-11T09:00:00.000Z" }),
      PARAMS
    );
    expect(mocks.createManualActivity).toHaveBeenCalled();
    // The service is authoritative for the missing end; this test only proves
    // the route forwards a valid shape and the service decides.
    expect(response.status).toBe(201);
  });
});
