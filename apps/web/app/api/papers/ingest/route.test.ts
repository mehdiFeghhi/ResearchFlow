import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const paper = {
    findUnique: vi.fn(async () => null),
    findFirst: vi.fn(async () => null),
    update: vi.fn(async () => ({})),
    create: vi.fn(async () => ({
      id: "p-1",
      title: "Ingest Paper",
      source: "hermes",
      sourceId: null,
      doi: null,
      arxivId: null
    }))
  };
  const tx = {
    $queryRaw: vi.fn(async () => [{ lock: "1" }]),
    paper,
    workspacePaper: {
      upsert: vi.fn(async () => ({})),
      findUnique: vi.fn(async () => null),
      findMany: vi.fn(async () => [])
    },
    paperAnalysis: { create: vi.fn(async () => ({})) }
  };
  const prisma = {
    workspace: {
      findUnique: vi.fn(async () => ({ id: "ws-1", status: "ACTIVE", deletedAt: null })),
      findFirst: vi.fn(async () => ({ id: "ws-1", status: "ACTIVE", deletedAt: null })),
      count: vi.fn(async () => 1)
    },
    ...tx,
    $transaction: vi.fn(async (fn: (tx: any) => unknown) => fn(tx))
  };
  return {
    prisma,
    ensureLibraryResourceForWorkspacePaper: vi.fn(async () => ({}))
  };
});

vi.mock("@/lib/env", () => ({
  getEnv: () => ({
    INGEST_API_KEY: "test-ingest-key",
    INGEST_WORKSPACE_ID: "ws-1"
  })
}));
vi.mock("@/lib/llm-config", () => ({ resolveLlmConfig: async () => null }));
vi.mock("@/lib/topics", () => ({
  getExistingTopics: async () => [],
  assignTopics: vi.fn()
}));
vi.mock("@/lib/paper-topics", () => ({
  syncPaperTopicsInTransaction: vi.fn(async () => undefined)
}));
vi.mock("@paper-viewer/db", () => ({ prisma: mocks.prisma }));
vi.mock("@paper-viewer/db/library-resources", () => ({
  ensureLibraryResourceForWorkspacePaper: mocks.ensureLibraryResourceForWorkspacePaper
}));

const { POST } = await import("./route");

describe("ingesting a paper", () => {
  it("upserts WorkspacePaper and its LibraryResource in the same transaction", async () => {
    const response = await POST(
      new Request("http://localhost/api/papers/ingest", {
        method: "POST",
        headers: {
          authorization: "Bearer test-ingest-key",
          "content-type": "application/json"
        },
        body: JSON.stringify({
          date: "2026-12-01",
          papers: [
            {
              title: "Ingest Paper",
              authors: ["Author"],
              summary: "Summary",
              keywords: ["keyword"]
            }
          ]
        })
      })
    );

    expect(response.status).toBe(200);
    expect(mocks.prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(mocks.prisma.paper.create).toHaveBeenCalledTimes(1);
    expect(mocks.prisma.$transaction).toHaveBeenCalledWith(expect.any(Function));
    expect(mocks.ensureLibraryResourceForWorkspacePaper).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ workspaceId: "ws-1", paperId: "p-1" })
    );
  });
});
