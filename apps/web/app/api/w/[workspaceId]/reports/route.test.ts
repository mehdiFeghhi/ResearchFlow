import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  listReadingReports: vi.fn(),
  createReadingReport: vi.fn(),
  parseReadingReportQuery: vi.fn(),
  researchOutputErrorResponse: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/research-outputs", () => ({
  listReadingReports: mocks.listReadingReports,
  createReadingReport: mocks.createReadingReport,
  parseReadingReportQuery: mocks.parseReadingReportQuery,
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
  return new Request("https://example.test/api/w/ws-1/reports", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("GET/POST /api/w/[workspaceId]/reports", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(allowed());
    mocks.parseReadingReportQuery.mockReturnValue({ includeArchived: false, limit: 20 });
    mocks.listReadingReports.mockResolvedValue({ items: [], nextCursor: null, limit: 20 });
    mocks.createReadingReport.mockResolvedValue({ id: "report-1" });
    mocks.researchOutputErrorResponse.mockReturnValue(
      Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 })
    );
  });

  it("lists reports for the authoritative route workspace", async () => {
    const page = { items: [{ id: "report-1" }], nextCursor: null, limit: 20 };
    mocks.listReadingReports.mockResolvedValue(page);
    const response = await GET(
      new Request("https://example.test/api/w/ws-other/reports?workspaceId=spoofed"),
      PARAMS
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(page);
    expect(mocks.listReadingReports).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      viewerId: "user-a",
      filters: { includeArchived: false, limit: 20 }
    });
  });

  it("creates a report from a valid body and ignores client workspace ids", async () => {
    const response = await POST(
      post({
        title: "  Reading report  ",
        body: "Body",
        paperId: null,
        visibility: "PERSONAL"
      }),
      PARAMS
    );
    expect(response.status).toBe(201);
    expect(mocks.createReadingReport).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      actor: { id: "user-a", email: "a@example.test", name: "Alice", role: "member" },
      title: "Reading report",
      body: "Body",
      paperId: null,
      visibility: "PERSONAL"
    });
  });

  it("rejects unknown fields and empty titles", async () => {
    expect((await POST(post({ title: "" }), PARAMS)).status).toBe(400);
    expect((await POST(post({ title: "Report", workspaceId: "ws-2" }), PARAMS)).status).toBe(400);
    expect(mocks.createReadingReport).not.toHaveBeenCalled();
  });

  it.each([
    ["unauthenticated", 401],
    ["non-member", 404]
  ])("propagates resolver failures for %s", async (_label, status) => {
    mocks.resolveApiWorkspace.mockResolvedValue({
      context: null,
      error: Response.json({ error: "denied" }, { status })
    });
    expect((await GET(new Request("https://example.test/x"), PARAMS)).status).toBe(status);
    expect(mocks.listReadingReports).not.toHaveBeenCalled();
  });
});
