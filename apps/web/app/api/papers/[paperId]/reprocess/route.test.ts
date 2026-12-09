import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireCurrentUser: vi.fn(),
  canProcessPaperForUser: vi.fn(),
  reprocessDocument: vi.fn()
}));

vi.mock("@/lib/auth", () => ({ requireCurrentUser: mocks.requireCurrentUser }));
vi.mock("@/lib/paper-access", () => ({ canProcessPaperForUser: mocks.canProcessPaperForUser }));
vi.mock("@/lib/documents/document-lifecycle", () => ({
  reprocessDocument: mocks.reprocessDocument
}));
vi.mock("@paper-viewer/db", () => ({ prisma: {} }));

const { POST } = await import("./route");

const params = { params: Promise.resolve({ paperId: "p-1" }) };

beforeEach(() => {
  vi.clearAllMocks();
});

function request(body: unknown = { force: true }): Request {
  return new Request("http://localhost/api/papers/p-1/reprocess", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("POST paper reprocess", () => {
  it("queues an authorized explicit reprocess and returns 202", async () => {
    mocks.requireCurrentUser.mockResolvedValue({ id: "u-1", workspaceId: "ws-1" });
    mocks.canProcessPaperForUser.mockResolvedValue({ ok: true });
    mocks.reprocessDocument.mockResolvedValue({
      state: "QUEUED",
      documentId: "d-1",
      documentVersionId: "v-1",
      paperFileId: "f-1",
      sha256: "sha",
      taskId: "t-1",
      taskStatus: "PENDING",
      extractionRunId: null,
      configHash: "config",
      versionCreated: false
    });

    const response = await POST(request(), params);
    expect(response.status).toBe(202);
    expect(response.headers.get("cache-control")).toContain("no-store");
    await expect(response.json()).resolves.toMatchObject({ ok: true, state: "QUEUED" });
    expect(mocks.reprocessDocument).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ workspaceId: "ws-1", paperId: "p-1", userId: "u-1", force: true })
    );
  });

  it("returns a deterministic conflict while an attempt is in progress", async () => {
    mocks.requireCurrentUser.mockResolvedValue({ id: "u-1", workspaceId: "ws-1" });
    mocks.canProcessPaperForUser.mockResolvedValue({ ok: true });
    mocks.reprocessDocument.mockResolvedValue({
      state: "IN_PROGRESS",
      documentId: "d-1",
      documentVersionId: "v-1",
      paperFileId: "f-1",
      sha256: "sha",
      taskId: "t-1",
      taskStatus: "RUNNING",
      extractionRunId: null,
      configHash: "config",
      versionCreated: false
    });

    const response = await POST(request(), params);
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      ok: false,
      error: "reprocess_in_progress"
    });
  });

  it("does not reveal a foreign or inaccessible paper", async () => {
    mocks.requireCurrentUser.mockResolvedValue({ id: "u-1", workspaceId: "ws-1" });
    mocks.canProcessPaperForUser.mockResolvedValue({ ok: false, status: 404, reason: "NOT_FOUND" });

    const response = await POST(request(), params);
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: "Paper not found" });
    expect(mocks.reprocessDocument).not.toHaveBeenCalled();
  });

  it("denies an ordinary WORKSPACE member with 403", async () => {
    mocks.requireCurrentUser.mockResolvedValue({ id: "u-1", workspaceId: "ws-1" });
    mocks.canProcessPaperForUser.mockResolvedValue({ ok: false, status: 403 });

    const response = await POST(request(), params);
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: "Forbidden" });
  });
});
