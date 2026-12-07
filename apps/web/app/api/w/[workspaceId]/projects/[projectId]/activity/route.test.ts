import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  listProjectActivity: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/projects", () => ({
  listProjectActivity: mocks.listProjectActivity,
  ProjectError: class ProjectError extends Error {
    constructor(
      message: string,
      readonly status: number,
      readonly code: string
    ) {
      super(message);
    }
  }
}));

import { GET } from "./route";

const PARAMS = { params: Promise.resolve({ workspaceId: "ws-1", projectId: "project-1" }) };

function allowed() {
  return {
    error: null,
    context: {
      user: { id: "user-a", email: "a@example.test", name: "Alice" },
      workspaceId: "ws-1",
      role: "member",
      writable: true
    }
  };
}

describe("GET /api/w/[workspaceId]/projects/[projectId]/activity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(allowed());
    mocks.listProjectActivity.mockResolvedValue({
      activities: [],
      nextCursor: null,
      limit: 50
    });
  });

  it("returns the bounded Project activity feed", async () => {
    mocks.listProjectActivity.mockResolvedValue({
      activities: [{ id: "a-1", type: "PROJECT_CREATED" }],
      nextCursor: "next",
      limit: 20
    });
    const response = await GET(
      new Request("https://example.test/x?limit=20&cursor=abc"),
      PARAMS
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      activities: [{ id: "a-1", type: "PROJECT_CREATED" }],
      nextCursor: "next",
      limit: 20
    });
    expect(mocks.listProjectActivity).toHaveBeenCalledWith(expect.anything(), {
      workspaceId: "ws-1",
      projectId: "project-1",
      limit: 20,
      cursor: "abc"
    });
  });

  it("rejects invalid pagination before reading activity", async () => {
    expect(
      (await GET(new Request("https://example.test/x?limit=0"), PARAMS)).status
    ).toBe(400);
    expect(
      (await GET(new Request("https://example.test/x?cursor="), PARAMS)).status
    ).toBe(400);
    expect(mocks.listProjectActivity).not.toHaveBeenCalled();
  });
});
