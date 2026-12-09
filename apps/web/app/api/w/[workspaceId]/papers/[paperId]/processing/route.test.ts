import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  canProcessPaperForUser: vi.fn(),
  getPaperProcessingStatus: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/paper-access", () => ({ canProcessPaperForUser: mocks.canProcessPaperForUser }));
vi.mock("@/lib/documents/document-processing-status", () => ({
  getPaperProcessingStatus: mocks.getPaperProcessingStatus
}));

const { GET } = await import("./route");

const params = { params: Promise.resolve({ workspaceId: "ws-1", paperId: "p-1" }) };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("GET paper processing status", () => {
  it("returns the read-only aggregation with no-store semantics", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue({
      context: { user: { id: "u-1" } },
      error: null
    });
    mocks.canProcessPaperForUser.mockResolvedValue({ ok: true, canReprocess: true });
    mocks.getPaperProcessingStatus.mockResolvedValue({
      documentId: "d-1",
      paperId: "p-1",
      usable: true,
      state: "READY",
      currentVersion: null,
      latestVersion: null,
      latestExtractionRun: null,
      activeExtractionRun: null,
      activeChunkSet: null,
      latestTask: null,
      embedding: null
    });

    const response = await GET(new Request("http://localhost"), params);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    await expect(response.json()).resolves.toMatchObject({
      state: "READY",
      permissions: { canReprocess: true }
    });
  });

  it("returns 404 for a foreign or inaccessible paper without leaking it", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue({
      context: { user: { id: "u-1" } },
      error: null
    });
    mocks.canProcessPaperForUser.mockResolvedValue({ ok: false, status: 404, reason: "NOT_FOUND" });

    const response = await GET(new Request("http://localhost"), params);
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: "Paper not found" });
    expect(mocks.getPaperProcessingStatus).not.toHaveBeenCalled();
  });
});
