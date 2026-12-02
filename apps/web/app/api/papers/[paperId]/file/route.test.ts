import { beforeEach, describe, expect, it, vi } from "vitest";

const { getCurrentUser, canAccessPaperForUser, readWorkspacePdf, paperFindUnique } = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  canAccessPaperForUser: vi.fn(),
  readWorkspacePdf: vi.fn(),
  paperFindUnique: vi.fn()
}));

vi.mock("@/lib/auth", () => ({ getCurrentUser }));
vi.mock("@/lib/paper-access", () => ({ canAccessPaperForUser }));
vi.mock("@/lib/private-storage", () => ({ readWorkspacePdf }));
vi.mock("@paper-viewer/db", () => ({ prisma: { paper: { findUnique: paperFindUnique } } }));

const { GET } = await import("./route");
const params = { params: Promise.resolve({ paperId: "p1" }) };

beforeEach(() => {
  vi.clearAllMocks();
  getCurrentUser.mockResolvedValue({ id: "u1", workspaceId: "w1", role: "member", email: "u@x.test" });
  canAccessPaperForUser.mockResolvedValue(true);
  readWorkspacePdf.mockResolvedValue({ bytes: new Uint8Array([1, 2, 3]), fileName: "paper.pdf" });
  paperFindUnique.mockResolvedValue({ id: "p1", arxivId: null, pdfUrl: null });
});

describe("GET /api/papers/[paperId]/file", () => {
  it("rejects anonymous access", async () => {
    getCurrentUser.mockResolvedValue(null);
    const response = await GET(new Request("http://localhost/api/papers/p1/file"), params);
    expect(response.status).toBe(401);
    expect(readWorkspacePdf).not.toHaveBeenCalled();
  });

  it("returns 404 for a paper outside the resolved workspace", async () => {
    canAccessPaperForUser.mockResolvedValue(false);
    const response = await GET(new Request("http://localhost/api/papers/p1/file"), params);
    expect(response.status).toBe(404);
    expect(readWorkspacePdf).not.toHaveBeenCalled();
  });

  it("streams only workspace-owned private bytes with no-store caching", async () => {
    const response = await GET(new Request("http://localhost/api/papers/p1/file"), params);
    expect(response.status).toBe(200);
    expect(readWorkspacePdf).toHaveBeenCalledWith({ workspaceId: "w1", paperId: "p1" });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-disposition")).toContain("paper.pdf");
  });

  it("never queries the legacy global blobUrl column", async () => {
    readWorkspacePdf.mockResolvedValue(null);
    await GET(new Request("http://localhost/api/papers/p1/file"), params);
    expect(paperFindUnique).toHaveBeenCalledWith({
      where: { id: "p1" },
      select: { id: true, arxivId: true, pdfUrl: true }
    });
  });
});
