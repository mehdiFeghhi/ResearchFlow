import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  listResearchFindings: vi.fn(),
  createResearchFinding: vi.fn(),
  parseResearchFindingQuery: vi.fn(),
  researchOutputErrorResponse: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/research-outputs", () => ({
  listResearchFindings: mocks.listResearchFindings,
  createResearchFinding: mocks.createResearchFinding,
  parseResearchFindingQuery: mocks.parseResearchFindingQuery,
  researchOutputErrorResponse: mocks.researchOutputErrorResponse
}));

import { GET, POST } from "./route";

const PARAMS = { params: Promise.resolve({ workspaceId: "ws-1" }) };

function allowed(writable = true) {
  return {
    error: null,
    context: {
      user: { id: "user-a", email: "a@example.test", name: "Alice" },
      workspaceId: "ws-1",
      workspace: { id: "ws-1", name: "Workspace one", status: "ACTIVE", deletedAt: null },
      role: "member",
      writable
    }
  };
}

function post(body: unknown) {
  return new Request("https://example.test/api/w/ws-1/findings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("GET/POST /api/w/[workspaceId]/findings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(allowed());
    mocks.parseResearchFindingQuery.mockReturnValue({ includeArchived: false, limit: 20 });
    mocks.listResearchFindings.mockResolvedValue({ items: [], nextCursor: null, limit: 20 });
    mocks.createResearchFinding.mockResolvedValue({ id: "finding-1" });
    mocks.researchOutputErrorResponse.mockReturnValue(
      Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 })
    );
  });

  it("lists findings with the parsed report filter", async () => {
    mocks.parseResearchFindingQuery.mockReturnValue({
      includeArchived: false,
      limit: 20,
      reportId: "report-1"
    });
    await GET(
      new Request("https://example.test/api/w/ws-1/findings?reportId=report-1"),
      PARAMS
    );
    expect(mocks.listResearchFindings).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      viewerId: "user-a",
      filters: { includeArchived: false, limit: 20, reportId: "report-1" }
    });
  });

  it("creates an AI-assisted finding with an explicit provenance", async () => {
    const response = await POST(
      post({
        statement: "  The result holds.  ",
        detail: "Evidence",
        confidence: 0.7,
        provenance: "AI_ASSISTED",
        visibility: "WORKSPACE"
      }),
      PARAMS
    );
    expect(response.status).toBe(201);
    expect(mocks.createResearchFinding).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      actor: { id: "user-a", email: "a@example.test", name: "Alice", role: "member" },
      statement: "The result holds.",
      detail: "Evidence",
      confidence: 0.7,
      provenance: "AI_ASSISTED",
      visibility: "WORKSPACE"
    });
  });

  it("rejects confidence outside 0–1 and unknown fields", async () => {
    expect((await POST(post({ statement: "Claim", confidence: 1.1 }), PARAMS)).status).toBe(400);
    expect((await POST(post({ statement: "Claim", graph: true }), PARAMS)).status).toBe(400);
    expect(mocks.createResearchFinding).not.toHaveBeenCalled();
  });

  it("rejects invalid queries through the shared error shape", async () => {
    mocks.parseResearchFindingQuery.mockImplementation(() => {
      throw new Error("Validation failed");
    });
    const response = await GET(
      new Request("https://example.test/api/w/ws-1/findings?status=NOPE"),
      PARAMS
    );
    expect(response.status).toBe(400);
    expect(mocks.researchOutputErrorResponse).toHaveBeenCalledTimes(1);
  });
});
