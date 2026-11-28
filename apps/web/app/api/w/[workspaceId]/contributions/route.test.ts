import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  listContributions: vi.fn(),
  parseContributionQuery: vi.fn(),
  topicErrorResponse: vi.fn(),
  ContributionValidationError: class ContributionValidationError extends Error {
    readonly status = 400;
    readonly code = "INVALID_INPUT";
  },
  TopicGraphError: class TopicGraphError extends Error {}
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/contributions", () => ({
  ContributionValidationError: mocks.ContributionValidationError,
  listContributions: mocks.listContributions,
  parseContributionQuery: mocks.parseContributionQuery
}));
vi.mock("@/lib/topic-service", () => ({ topicErrorResponse: mocks.topicErrorResponse }));
vi.mock("@paper-viewer/db/topic-graph", () => ({ TopicGraphError: mocks.TopicGraphError }));

import { GET } from "./route";

const PARAMS = { params: Promise.resolve({ workspaceId: "ws-1" }) };

function allowedContext(overrides: Record<string, unknown> = {}) {
  return {
    error: null,
    context: {
      user: { id: "viewer", email: "v@example.test", name: "Viewer" },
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

describe("GET /api/w/[workspaceId]/contributions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(allowedContext());
    mocks.parseContributionQuery.mockReturnValue({ limit: 50 });
    mocks.listContributions.mockResolvedValue({ items: [], nextCursor: null, limit: 50 });
    mocks.topicErrorResponse.mockReturnValue(
      Response.json({ error: "Topic not found", code: "TOPIC_NOT_FOUND" }, { status: 404 })
    );
  });

  it("returns the contribution page for an active member with server-side context", async () => {
    const page = { items: [{ id: "a", artifactType: "annotation" }], nextCursor: "next", limit: 50 };
    mocks.listContributions.mockResolvedValue(page);
    const response = await GET(
      new Request("https://example.test/api/w/ws-other/contributions?workspaceId=spoofed"),
      PARAMS
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(page);
    expect(mocks.listContributions).toHaveBeenCalledWith({
      limit: 50,
      workspaceId: "ws-1",
      viewerId: "viewer"
    });
  });

  it.each([
    ["unauthenticated", 401],
    ["non-member", 404],
    ["cross-workspace", 404]
  ])("propagates the resolver response for %s", async (_label, status) => {
    mocks.resolveApiWorkspace.mockResolvedValue(denied(status));
    const response = await GET(new Request("https://example.test/api/w/ws-1/contributions"), PARAMS);
    expect(response.status).toBe(status);
    expect(mocks.listContributions).not.toHaveBeenCalled();
  });

  it("allows reads in an archived workspace (writable false)", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(allowedContext({ writable: false, role: "owner" }));
    const response = await GET(new Request("https://example.test/api/w/ws-1/contributions"), PARAMS);
    expect(response.status).toBe(200);
    expect(mocks.resolveApiWorkspace).toHaveBeenCalledWith("ws-1");
  });

  it("returns 400 for validation errors without calling the query", async () => {
    mocks.parseContributionQuery.mockImplementation(() => {
      throw new mocks.ContributionValidationError("Validation failed");
    });
    const response = await GET(new Request("https://example.test/api/w/ws-1/contributions?limit=0"), PARAMS);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Validation failed", code: "INVALID_INPUT" });
    expect(mocks.listContributions).not.toHaveBeenCalled();
  });

  it("maps a missing topic to the standard topic error response", async () => {
    mocks.listContributions.mockImplementation(() => {
      throw new mocks.TopicGraphError("Topic not found");
    });
    const response = await GET(new Request("https://example.test/api/w/ws-1/contributions?topicId=missing"), PARAMS);
    expect(response.status).toBe(404);
    expect(mocks.topicErrorResponse).toHaveBeenCalledTimes(1);
  });

  it("rethrows unexpected errors", async () => {
    mocks.listContributions.mockRejectedValue(new Error("db down"));
    await expect(GET(new Request("https://example.test/api/w/ws-1/contributions"), PARAMS)).rejects.toThrow("db down");
  });

  it("does not export write handlers", async () => {
    const module = await import("./route");
    expect(Object.keys(module)).toEqual(["GET"]);
  });
});
