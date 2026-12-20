import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  prismaMock,
  requireCurrentUser,
  canMutatePaperForUser,
  getEnv,
  safeFetchUrl,
  storePrivatePdf,
  enqueuePaperFileProcessing
} = vi.hoisted(() => ({
  prismaMock: {
    paperFile: { findFirst: vi.fn(), create: vi.fn() },
    workspacePaper: { findUnique: vi.fn(), update: vi.fn() }
  },
  requireCurrentUser: vi.fn(),
  canMutatePaperForUser: vi.fn(),
  getEnv: vi.fn(),
  safeFetchUrl: vi.fn(),
  storePrivatePdf: vi.fn(),
  enqueuePaperFileProcessing: vi.fn()
}));

vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));
vi.mock("@/lib/auth", () => ({ requireCurrentUser }));
vi.mock("@/lib/paper-access", () => ({ canMutatePaperForUser }));
vi.mock("@/lib/env", () => ({ getEnv }));
vi.mock("@/lib/safe-fetch-url", () => ({ safeFetchUrl }));
vi.mock("@/lib/private-storage", () => ({ storePrivatePdf }));
vi.mock("@/lib/documents/document-lifecycle", () => ({ enqueuePaperFileProcessing }));

const { POST } = await import("./route");

const encoder = new TextEncoder();
const validPdf = encoder.encode(
  "%PDF-1.7\n%âãÏÓ\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF"
);
const html = encoder.encode("<!doctype html><html><body>upstream error</body></html>");
const malformedPdf = encoder.encode("%PDF-x.y\nnot a valid PDF header");

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

function request(): Request {
  return new Request("http://localhost/api/papers/p1/download", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ arxivId: "2401.00001" })
  });
}

function post() {
  return POST(request(), { params: Promise.resolve({ paperId: "p1" }) });
}

beforeEach(() => {
  vi.clearAllMocks();
  requireCurrentUser.mockResolvedValue({ id: "u1", workspaceId: "w1" });
  canMutatePaperForUser.mockResolvedValue(true);
  getEnv.mockReturnValue({ MAX_PDF_UPLOAD_MB: 1 });
  prismaMock.workspacePaper.findUnique.mockResolvedValue({
    workspaceId: "w1",
    paperId: "p1",
    blobUrl: null
  });
  prismaMock.paperFile.findFirst.mockResolvedValue(null);
  prismaMock.paperFile.create.mockResolvedValue({ id: "f1" });
  prismaMock.workspacePaper.update.mockResolvedValue({});
  storePrivatePdf.mockResolvedValue({
    backend: "s3",
    objectKey: "workspaces/w1/papers/p1/files/abc.pdf"
  });
  enqueuePaperFileProcessing.mockResolvedValue({ state: "QUEUED" });
});

describe("POST /api/papers/[paperId]/download — F-05 PDF content validation", () => {
  it("stores a valid downloaded PDF and returns ok", async () => {
    safeFetchUrl.mockResolvedValue({
      ok: true,
      status: 200,
      arrayBuffer: async () => toArrayBuffer(validPdf)
    });

    const response = await post();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      documentProcessing: { state: "QUEUED" }
    });
    expect(safeFetchUrl).toHaveBeenCalledWith(
      "https://arxiv.org/pdf/2401.00001",
      {},
      expect.objectContaining({ maxResponseBytes: 1024 * 1024 })
    );
    expect(storePrivatePdf).toHaveBeenCalledTimes(1);
    expect(prismaMock.paperFile.create).toHaveBeenCalledTimes(1);
  });

  it("rejects HTML content even when the upstream claims PDF", async () => {
    safeFetchUrl.mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ "content-type": "application/pdf" }),
      arrayBuffer: async () => toArrayBuffer(html)
    });

    const response = await post();

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      error: "Downloaded content is not a valid PDF."
    });
    expect(storePrivatePdf).not.toHaveBeenCalled();
    expect(prismaMock.paperFile.create).not.toHaveBeenCalled();
    expect(prismaMock.workspacePaper.update).not.toHaveBeenCalled();
  });

  it("rejects malformed PDF headers and persists nothing", async () => {
    safeFetchUrl.mockResolvedValue({
      ok: true,
      status: 200,
      arrayBuffer: async () => toArrayBuffer(malformedPdf)
    });

    const response = await post();

    expect(response.status).toBe(502);
    expect(storePrivatePdf).not.toHaveBeenCalled();
    expect(prismaMock.paperFile.create).not.toHaveBeenCalled();
    expect(prismaMock.workspacePaper.update).not.toHaveBeenCalled();
  });

  it("rejects downloaded bytes above the configured PDF size limit", async () => {
    const oversized = new Uint8Array(1024 * 1024 + 1);
    oversized.set(validPdf);
    safeFetchUrl.mockResolvedValue({
      ok: true,
      status: 200,
      arrayBuffer: async () => toArrayBuffer(oversized)
    });

    const response = await post();

    expect(response.status).toBe(502);
    expect(storePrivatePdf).not.toHaveBeenCalled();
  });

  it("returns 502 without persisting when the download throws", async () => {
    safeFetchUrl.mockRejectedValue(new Error("network failure"));

    const response = await post();

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({ error: "Failed to download PDF" });
    expect(storePrivatePdf).not.toHaveBeenCalled();
  });

  it("returns 502 without persisting when upstream is not ok", async () => {
    safeFetchUrl.mockResolvedValue({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) });

    const response = await post();

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({ error: "Failed to download PDF: 404" });
    expect(storePrivatePdf).not.toHaveBeenCalled();
  });
});
