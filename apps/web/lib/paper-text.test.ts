import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, readWorkspacePdf, extractPdfText } = vi.hoisted(() => ({
  prismaMock: {
    paperFileExtract: { findUnique: vi.fn(), upsert: vi.fn() },
    paper: { findUnique: vi.fn() }
  },
  readWorkspacePdf: vi.fn(),
  extractPdfText: vi.fn()
}));

vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));
vi.mock("@/lib/private-storage", () => ({ readWorkspacePdf }));
vi.mock("@/lib/pdf-extract", () => ({ extractPdfText }));
vi.mock("@/lib/safe-fetch-url", () => ({ safeFetchUrl: vi.fn() }));

const { getPaperText } = await import("./paper-text");

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.paperFileExtract.findUnique.mockResolvedValue(null);
  prismaMock.paper.findUnique.mockResolvedValue({ arxivId: null });
  readWorkspacePdf.mockResolvedValue({ bytes: new Uint8Array([1, 2, 3]), fileName: "p.pdf" });
  extractPdfText.mockResolvedValue("extracted text");
  prismaMock.paperFileExtract.upsert.mockResolvedValue({ id: "e1" });
});

describe("getPaperText workspace isolation", () => {
  it("requires a workspaceId and returns null without one", async () => {
    await expect(getPaperText("p1", "")).resolves.toBeNull();
    expect(prismaMock.paperFileExtract.findUnique).not.toHaveBeenCalled();
  });

  it("looks up the cache by (ownerWorkspaceId, paperId), never by bare paperId", async () => {
    prismaMock.paperFileExtract.findUnique.mockResolvedValue({ textContent: "cached" });
    await expect(getPaperText("p1", "w1")).resolves.toBe("cached");
    expect(prismaMock.paperFileExtract.findUnique).toHaveBeenCalledWith({
      where: { ownerWorkspaceId_paperId: { ownerWorkspaceId: "w1", paperId: "p1" } }
    });
    expect(readWorkspacePdf).not.toHaveBeenCalled();
  });

  it("reads only workspace-owned bytes and writes a workspace-scoped cache row", async () => {
    await expect(getPaperText("p1", "w1")).resolves.toBe("extracted text");
    expect(readWorkspacePdf).toHaveBeenCalledWith({ workspaceId: "w1", paperId: "p1" });
    expect(prismaMock.paperFileExtract.upsert).toHaveBeenCalledWith({
      where: { ownerWorkspaceId_paperId: { ownerWorkspaceId: "w1", paperId: "p1" } },
      update: { textContent: "extracted text" },
      create: { paperId: "p1", ownerWorkspaceId: "w1", textContent: "extracted text" }
    });
  });

  it("never uses a legacy global blob URL as a byte source", async () => {
    await getPaperText("p1", "w1");
    expect(prismaMock.paper.findUnique).toHaveBeenCalledWith({
      where: { id: "p1" },
      select: { arxivId: true }
    });
  });
});
