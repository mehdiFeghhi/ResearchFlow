import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  getCurrentUser,
  canAccessPaperForUser,
  resolveWorkspacePdfSource,
  openWorkspacePdf,
  paperFindUnique
} = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  canAccessPaperForUser: vi.fn(),
  resolveWorkspacePdfSource: vi.fn(),
  openWorkspacePdf: vi.fn(),
  paperFindUnique: vi.fn()
}));

vi.mock("@/lib/auth", () => ({ getCurrentUser }));
vi.mock("@/lib/paper-access", () => ({ canAccessPaperForUser }));
vi.mock("@/lib/private-storage", () => ({
  resolveWorkspacePdfSource,
  openWorkspacePdf
}));
vi.mock("@paper-viewer/db", () => ({ prisma: { paper: { findUnique: paperFindUnique } } }));

const { GET, HEAD } = await import("./route");
const params = { params: Promise.resolve({ paperId: "p1" }) };

function streamOf(bytes: number[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(bytes));
      controller.close();
    }
  });
}

function s3Source(byteLength = 100) {
  return {
    backend: "s3" as const,
    fileName: "paper.pdf",
    byteLength,
    sha256: "abc",
    objectKey: "workspaces/w1/papers/p1/files/abc.pdf"
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  getCurrentUser.mockResolvedValue({ id: "u1", workspaceId: "w1", role: "member", email: "u@x.test" });
  canAccessPaperForUser.mockResolvedValue(true);
  resolveWorkspacePdfSource.mockResolvedValue(s3Source());
  openWorkspacePdf.mockResolvedValue({
    stream: streamOf([1, 2, 3]),
    fileName: "paper.pdf",
    totalLength: 100
  });
  paperFindUnique.mockResolvedValue({ id: "p1", arxivId: null, pdfUrl: null });
});

describe("GET /api/papers/[paperId]/file", () => {
  it("rejects anonymous access", async () => {
    getCurrentUser.mockResolvedValue(null);
    const response = await GET(new Request("http://localhost/api/papers/p1/file"), params);
    expect(response.status).toBe(401);
    expect(resolveWorkspacePdfSource).not.toHaveBeenCalled();
  });

  it("returns 404 for a paper outside the resolved workspace", async () => {
    canAccessPaperForUser.mockResolvedValue(false);
    const response = await GET(
      new Request("http://localhost/api/papers/p1/file", { headers: { Range: "bytes=0-1" } }),
      params
    );
    expect(response.status).toBe(404);
    expect(openWorkspacePdf).not.toHaveBeenCalled();
  });

  it("streams the full private object with range-advertising headers", async () => {
    const response = await GET(new Request("http://localhost/api/papers/p1/file"), params);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("accept-ranges")).toBe("bytes");
    expect(response.headers.get("content-length")).toBe("100");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-disposition")).toContain("paper.pdf");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect(openWorkspacePdf).toHaveBeenCalledWith({
      workspaceId: "w1",
      paperId: "p1",
      source: expect.objectContaining({ backend: "s3" })
    });
  });

  it("answers a satisfiable range with 206 and a precise Content-Range", async () => {
    openWorkspacePdf.mockResolvedValue({
      stream: streamOf([50, 51, 52]),
      fileName: "paper.pdf",
      totalLength: 100,
      range: { start: 50, end: 52 }
    });

    const response = await GET(
      new Request("http://localhost/api/papers/p1/file", { headers: { Range: "bytes=50-52" } }),
      params
    );

    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 50-52/100");
    expect(response.headers.get("content-length")).toBe("3");
    expect(response.headers.get("accept-ranges")).toBe("bytes");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([50, 51, 52]));
    expect(openWorkspacePdf).toHaveBeenCalledWith({
      workspaceId: "w1",
      paperId: "p1",
      source: expect.objectContaining({ backend: "s3" }),
      range: { start: 50, end: 52 }
    });
  });

  it("clamps an open-ended range to the object length", async () => {
    openWorkspacePdf.mockResolvedValue({
      stream: streamOf([90, 91]),
      fileName: "paper.pdf",
      totalLength: 100,
      range: { start: 90, end: 99 }
    });

    const response = await GET(
      new Request("http://localhost/api/papers/p1/file", { headers: { Range: "bytes=90-" } }),
      params
    );

    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 90-99/100");
    expect(openWorkspacePdf).toHaveBeenCalledWith(
      expect.objectContaining({ range: { start: 90, end: 99 } })
    );
  });

  it("rejects an unsatisfiable range with 416 before touching storage", async () => {
    const response = await GET(
      new Request("http://localhost/api/papers/p1/file", { headers: { Range: "bytes=100-" } }),
      params
    );
    expect(response.status).toBe(416);
    expect(response.headers.get("content-range")).toBe("bytes */100");
    expect(openWorkspacePdf).not.toHaveBeenCalled();
  });

  it("rejects a malformed or multi-range request with 416", async () => {
    for (const value of ["bytes=5-2", "bytes=abc", "bytes=0-1,4-5"]) {
      const response = await GET(
        new Request("http://localhost/api/papers/p1/file", { headers: { Range: value } }),
        params
      );
      expect(response.status, value).toBe(416);
    }
    expect(openWorkspacePdf).not.toHaveBeenCalled();
  });

  it("advertises the full representation for HEAD without a body", async () => {
    const response = await HEAD(
      new Request("http://localhost/api/papers/p1/file", { headers: { Range: "bytes=0-1" } }),
      params
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-length")).toBe("100");
    expect(response.headers.get("accept-ranges")).toBe("bytes");
    expect(response.body).toBeNull();
    expect(openWorkspacePdf).not.toHaveBeenCalled();
  });

  it("returns a safe 503 when private storage fails", async () => {
    openWorkspacePdf.mockRejectedValue(new Error("connect ECONNREFUSED 127.0.0.1:9000"));
    const response = await GET(new Request("http://localhost/api/papers/p1/file"), params);
    expect(response.status).toBe(503);
    const body = await response.text();
    expect(body).not.toContain("9000");
    expect(body).not.toContain("ECONNREFUSED");
  });

  it("returns 404 when the private object is missing", async () => {
    const missing = Object.assign(new Error("missing"), { name: "NoSuchKey" });
    openWorkspacePdf.mockRejectedValue(missing);
    const response = await GET(new Request("http://localhost/api/papers/p1/file"), params);
    expect(response.status).toBe(404);
  });

  it("falls back to the live proxy when no private copy exists", async () => {
    resolveWorkspacePdfSource.mockResolvedValue(null);
    paperFindUnique.mockResolvedValue({ id: "p1", arxivId: "2401.00001", pdfUrl: null });
    const response = await GET(new Request("http://localhost/api/papers/p1/file"), params);
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("/api/papers/p1/arxiv-pdf");
    expect(openWorkspacePdf).not.toHaveBeenCalled();
  });
});
