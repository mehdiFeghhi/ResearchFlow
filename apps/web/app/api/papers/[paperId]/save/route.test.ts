import { describe, expect, it, vi } from "vitest";

const ensurePdfSnapshot = vi.fn();
const canRunDeferredWorkspaceWrite = vi.fn(async () => true);
const scheduled: (() => Promise<void>)[] = [];

const mocks = vi.hoisted(() => {
  const prisma = {
    workspacePaper: {
      findUnique: vi.fn(async () => null),
      create: vi.fn(async () => ({})),
      update: vi.fn(async () => ({}))
    },
    paper: {
      findUnique: vi.fn(async () => ({ title: "A paper", doi: null, arxivId: "2610.00001" }))
    },
    paperAnalysis: { findFirst: vi.fn(async () => ({ id: "analysis" })) },
    $transaction: vi.fn()
  };
  return {
    prisma,
    ensureLibraryResourceForWorkspacePaper: vi.fn(async () => ({})),
    syncLibraryResourceState: vi.fn(async () => ({}))
  };
});

mocks.prisma.$transaction.mockImplementation(async (fn: (tx: typeof mocks.prisma) => unknown) =>
  fn(mocks.prisma)
);

vi.mock("next/server", () => ({ after: (task: () => Promise<void>) => scheduled.push(task) }));
vi.mock("@/lib/auth", () => ({ requireCurrentUser: async () => ({ id: "u-1", workspaceId: "ws-1" }) }));
vi.mock("@/lib/paper-access", () => ({ canAccessPaperForUser: async () => true }));
vi.mock("@/lib/library-dedup", () => ({ findLibraryDuplicate: async () => null }));
vi.mock("@/lib/pdf-snapshot", () => ({ ensurePdfSnapshot }));
vi.mock("@/lib/background/workspace-guard", () => ({ canRunDeferredWorkspaceWrite }));
vi.mock("@/lib/daily-digest", () => ({
  analysisTags: async () => [],
  analyzePaperOnDemand: vi.fn(),
  isUniqueViolation: () => false
}));
vi.mock("@paper-viewer/db", () => ({ prisma: mocks.prisma }));
vi.mock("@paper-viewer/db/library-resources", () => ({
  ensureLibraryResourceForWorkspacePaper: mocks.ensureLibraryResourceForWorkspacePaper,
  syncLibraryResourceState: mocks.syncLibraryResourceState
}));

const { POST } = await import("./route");

describe("saving a paper", () => {
  it("pins its PDF once the response is out, so its first open needs no live copy", async () => {
    const response = await POST(new Request("http://localhost/api/papers/p-1/save", { method: "POST" }), {
      params: Promise.resolve({ paperId: "p-1" })
    });

    await expect(response.json()).resolves.toEqual({ saved: true });
    expect(mocks.ensureLibraryResourceForWorkspacePaper).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ workspaceId: "ws-1", paperId: "p-1" })
    );
    expect(ensurePdfSnapshot).not.toHaveBeenCalled();

    await Promise.all(scheduled.map((task) => task()));
    expect(ensurePdfSnapshot).toHaveBeenCalledWith("p-1", "ws-1", "u-1");
  });

  it("does not revive an archived resource through save", async () => {
    mocks.prisma.$transaction.mockClear();
    mocks.prisma.workspacePaper.findUnique.mockResolvedValueOnce({ state: "archived" } as never);
    const response = await POST(new Request("http://localhost/api/papers/p-3/save", { method: "POST" }), {
      params: Promise.resolve({ paperId: "p-3" })
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "This Library resource is archived. Restore it from the management page.",
      code: "ARCHIVED_RESOURCE"
    });
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("skips the deferred write when the workspace became non-writable after the response", async () => {
    canRunDeferredWorkspaceWrite.mockResolvedValueOnce(false);
    ensurePdfSnapshot.mockClear();
    const before = scheduled.length;
    await POST(new Request("http://localhost/api/papers/p-2/save", { method: "POST" }), {
      params: Promise.resolve({ paperId: "p-2" })
    });
    await Promise.all(scheduled.slice(before).map((task) => task()));
    expect(canRunDeferredWorkspaceWrite).toHaveBeenCalledWith("ws-1", "p-2", "u-1");
    expect(ensurePdfSnapshot).not.toHaveBeenCalled();
  });
});
