import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  list,
  del,
  prismaMock,
  getEnv,
  safeFetchUrl,
  storePrivatePdf,
  enqueuePaperFileProcessing
} = vi.hoisted(() => ({
  list: vi.fn(),
  del: vi.fn(),
  prismaMock: {
    paper: { findUnique: vi.fn() },
    paperFile: { findFirst: vi.fn(), create: vi.fn() },
    workspacePaper: { findUnique: vi.fn(), update: vi.fn() }
  },
  getEnv: vi.fn(),
  safeFetchUrl: vi.fn(),
  storePrivatePdf: vi.fn(),
  enqueuePaperFileProcessing: vi.fn()
}));

vi.mock("@vercel/blob", () => ({ list, del, put: vi.fn() }));
vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));
vi.mock("@/lib/env", () => ({ getEnv, getS3Config: () => null }));
vi.mock("@/lib/safe-fetch-url", () => ({ safeFetchUrl }));
vi.mock("@/lib/private-storage", () => ({ storePrivatePdf }));
vi.mock("@/lib/documents/document-lifecycle", () => ({ enqueuePaperFileProcessing }));

const { ensurePdfSnapshot } = await import("./pdf-snapshot");

const encoder = new TextEncoder();
const validPdf = encoder.encode(
  `%PDF-1.7\n%âãÏÓ\n1 0 obj\n<< /Type /Catalog >>\nendobj\n${"x".repeat(1200)}\n%%EOF`
);
const html = encoder.encode(`<!doctype html><html>${"x".repeat(1200)}</html>`);
const malformedPdf = encoder.encode(`%PDF-x.y\n${"x".repeat(1200)}`);

function streamOf(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    }
  });
}

function responseOf(bytes: Uint8Array, contentType = "application/pdf") {
  return {
    ok: true,
    status: 200,
    headers: new Headers({ "content-type": contentType }),
    body: streamOf(bytes)
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  getEnv.mockReturnValue({ BLOB_READ_WRITE_TOKEN: "blob-token", MAX_PDF_UPLOAD_MB: 1 });
  prismaMock.paper.findUnique.mockResolvedValue({
    arxivId: "2401.00001",
    pdfUrl: null
  });
  prismaMock.paperFile.findFirst.mockResolvedValue(null);
  prismaMock.workspacePaper.findUnique.mockResolvedValue({ blobUrl: null });
  prismaMock.paperFile.create.mockResolvedValue({ id: "file-1" });
  prismaMock.workspacePaper.update.mockResolvedValue({});
  storePrivatePdf.mockResolvedValue({
    backend: "blob",
    reference: "workspaces/w1/papers/p1/sha.pdf"
  });
  enqueuePaperFileProcessing.mockResolvedValue({ state: "QUEUED" });
});

describe("ensurePdfSnapshot — F-05 PDF content validation", () => {
  it("stores a valid downloaded PDF snapshot", async () => {
    safeFetchUrl.mockResolvedValue(responseOf(validPdf));

    await expect(ensurePdfSnapshot("p1", "w1", "u1")).resolves.toBe(true);

    expect(safeFetchUrl).toHaveBeenCalledWith(
      "https://arxiv.org/pdf/2401.00001",
      expect.any(Object),
      expect.objectContaining({ maxResponseBytes: 1024 * 1024 })
    );
    expect(storePrivatePdf).toHaveBeenCalledTimes(1);
    expect(prismaMock.workspacePaper.update).toHaveBeenCalledWith({
      where: { workspaceId_paperId: { workspaceId: "w1", paperId: "p1" } },
      data: { blobUrl: "workspaces/w1/papers/p1/sha.pdf" }
    });
  });

  it("rejects HTML bytes even when the upstream claims application/pdf", async () => {
    safeFetchUrl.mockResolvedValue(responseOf(html, "application/pdf"));

    await expect(ensurePdfSnapshot("p1", "w1", "u1")).resolves.toBe(false);

    expect(storePrivatePdf).not.toHaveBeenCalled();
    expect(prismaMock.paperFile.create).not.toHaveBeenCalled();
    expect(prismaMock.workspacePaper.update).not.toHaveBeenCalled();
  });

  it("rejects malformed PDF headers without persisting a snapshot", async () => {
    safeFetchUrl.mockResolvedValue(responseOf(malformedPdf));

    await expect(ensurePdfSnapshot("p1", "w1", "u1")).resolves.toBe(false);

    expect(storePrivatePdf).not.toHaveBeenCalled();
    expect(prismaMock.workspacePaper.update).not.toHaveBeenCalled();
  });

  it("rejects downloaded bytes above the configured size limit", async () => {
    const oversized = new Uint8Array(1024 * 1024 + 1);
    oversized.set(validPdf);
    safeFetchUrl.mockResolvedValue(responseOf(oversized));

    await expect(ensurePdfSnapshot("p1", "w1", "u1")).resolves.toBe(false);

    expect(storePrivatePdf).not.toHaveBeenCalled();
  });

  it("rejects tiny/truncated payloads without persisting a snapshot", async () => {
    safeFetchUrl.mockResolvedValue(responseOf(encoder.encode("%PDF-1.7")));

    await expect(ensurePdfSnapshot("p1", "w1", "u1")).resolves.toBe(false);

    expect(storePrivatePdf).not.toHaveBeenCalled();
  });
});
