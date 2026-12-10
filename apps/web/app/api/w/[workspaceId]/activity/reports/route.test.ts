import { beforeEach, describe, expect, it, vi } from "vitest";
import { ActivityError } from "@/lib/activity/types";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  getActivityReport: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/activity/reports", () => ({ getActivityReport: mocks.getActivityReport }));

import { GET } from "./route";

const PARAMS = { params: Promise.resolve({ workspaceId: "ws-1" }) };

function allowed(role: "owner" | "admin" | "member" = "member") {
  return {
    error: null,
    context: {
      user: { id: "user-a", email: "a@example.test", name: "Alice" },
      workspaceId: "ws-1",
      role,
      writable: false
    }
  };
}

describe("GET /api/w/[workspaceId]/activity/reports", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(allowed());
    mocks.getActivityReport.mockResolvedValue({ totals: { recordedSeconds: 0 } });
  });

  it("passes the resolved workspace and report filters", async () => {
    await GET(
      new Request(
        "https://example.test/api/w/ws-1/activity/reports?scope=project&preset=this_month&projectId=p1&source=TIMER&reviewStatus=PENDING_REVIEW&workspaceId=spoofed"
      ),
      PARAMS
    );
    expect(mocks.getActivityReport).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "ws-1",
        scope: "project",
        preset: "this_month",
        filters: expect.objectContaining({
          projectId: "p1",
          source: "TIMER",
          reviewStatus: "PENDING_REVIEW"
        })
      })
    );
  });

  it("rejects an unknown scope before calling the service", async () => {
    const response = await GET(
      new Request("https://example.test/api/w/ws-1/activity/reports?scope=global"),
      PARAMS
    );
    expect(response.status).toBe(400);
    expect(mocks.getActivityReport).not.toHaveBeenCalled();
  });

  it("maps a workspace-report authorization error to 403", async () => {
    mocks.getActivityReport.mockRejectedValue(
      new ActivityError("INVALID_INPUT", "Workspace reports require OWNER/ADMIN.", 403)
    );
    const response = await GET(
      new Request("https://example.test/api/w/ws-1/activity/reports?scope=workspace"),
      PARAMS
    );
    expect(response.status).toBe(403);
  });
});
