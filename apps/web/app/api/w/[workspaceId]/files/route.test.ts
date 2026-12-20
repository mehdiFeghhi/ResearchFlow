import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, resolveApiWorkspace, canMutatePaperForUser, storePrivatePdf, deletePrivatePdf, persistS3PaperFileReplacement, enqueuePaperFileProcessing, getEnvMock } =
  vi.hoisted(() => {
    const prismaMock = {
      workspacePaper: { findUnique: vi.fn(), update: vi.fn() },
      paperFile: {
        findFirst: vi.fn(),
        create: vi.fn(),
        deleteMany: vi.fn()
      },
      paperFileExtract: { deleteMany: vi.fn() },
      documentVersion: { count: vi.fn() },
      $transaction: vi.fn()
    };
    return {
      prismaMock,
      resolveApiWorkspace: vi.fn(),
      canMutatePaperForUser: vi.fn(),
      storePrivatePdf: vi.fn(),
      deletePrivatePdf: vi.fn(),
      persistS3PaperFileReplacement: vi.fn(),
      enqueuePaperFileProcessing: vi.fn(),
      getEnvMock: vi.fn()
    };
  });

vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));
vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace }));
vi.mock("@/lib/paper-access", () => ({ canMutatePaperForUser }));
vi.mock("@/lib/private-storage", () => ({ storePrivatePdf, deletePrivatePdf }));
vi.mock("@/lib/paper-file-replacement", () => ({ persistS3PaperFileReplacement }));
vi.mock("@/lib/documents/document-lifecycle", () => ({ enqueuePaperFileProcessing }));
vi.mock("@/lib/env", () => ({ getEnv: getEnvMock }));

const { POST } = await import("./route");
const callPost = (request: Request) =>
  POST(request, { params: Promise.resolve({ workspaceId: "w1" }) });

const pdf = new TextEncoder().encode(
  "%PDF-1.7\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\n%%EOF"
);

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

function uploadRequest(
  bytes: Uint8Array = pdf,
  options: { name?: string; type?: string } = {}
): Request {
  const formData = new FormData();
  formData.append("paperId", "p1");
  formData.append(
    "file",
    new File([toArrayBuffer(bytes)], options.name ?? "paper.pdf", {
      type: options.type ?? "application/pdf"
    })
  );
  return new Request("http://localhost/api/w/w1/files", { method: "POST", body: formData });
}

const encoder = new TextEncoder();

function streamingUploadRequest(
  bytes: Uint8Array,
  options: {
    fileName?: string;
    contentType?: string;
    chunkSize?: number;
    headers?: Record<string, string>;
  } = {}
): Request {
  const boundary = "----rf-replacement-boundary";
  const prefix = encoder.encode(
    `--${boundary}\r\nContent-Disposition: form-data; name="paperId"\r\n\r\np1\r\n` +
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${options.fileName ?? "paper.pdf"}"\r\n` +
      `Content-Type: ${options.contentType ?? "application/pdf"}\r\n\r\n`
  );
  const suffix = encoder.encode(`\r\n--${boundary}--\r\n`);
  const chunks: Uint8Array[] = [];
  const chunkSize = options.chunkSize ?? 64 * 1024;
  for (let offset = 0; offset < prefix.byteLength; offset += chunkSize) {
    chunks.push(prefix.slice(offset, offset + chunkSize));
  }
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
    chunks.push(bytes.slice(offset, offset + chunkSize));
  }
  for (let offset = 0; offset < suffix.byteLength; offset += chunkSize) {
    chunks.push(suffix.slice(offset, offset + chunkSize));
  }
  let index = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index >= chunks.length) {
        controller.close();
        return;
      }
      controller.enqueue(chunks[index]!);
      index += 1;
    }
  }, { highWaterMark: 0 });
  return new Request("http://localhost/api/w/w1/files", {
    method: "POST",
    headers: {
      "content-type": `multipart/form-data; boundary=${boundary}`,
      ...options.headers
    },
    body: stream,
    duplex: "half"
  } as RequestInit);
}

beforeEach(() => {
  vi.clearAllMocks();
  getEnvMock.mockReturnValue({ MAX_PDF_UPLOAD_MB: 50 });
  resolveApiWorkspace.mockResolvedValue({
    context: { role: "owner", user: { id: "u1" } }
  });
  canMutatePaperForUser.mockResolvedValue(true);
  prismaMock.workspacePaper.findUnique.mockResolvedValue({
    workspaceId: "w1",
    paperId: "p1",
    blobUrl: "workspaces/w1/papers/p1/old-hash.pdf"
  });
  prismaMock.workspacePaper.update.mockResolvedValue({});
  prismaMock.paperFile.findFirst.mockResolvedValue(null);
  prismaMock.paperFile.create.mockResolvedValue({ id: "new-file" });
  prismaMock.paperFile.deleteMany.mockResolvedValue({ count: 0 });
  prismaMock.paperFileExtract.deleteMany.mockResolvedValue({ count: 0 });
  prismaMock.$transaction.mockImplementation(
    async (callback: (tx: typeof prismaMock) => Promise<unknown>) => callback(prismaMock)
  );
  storePrivatePdf.mockResolvedValue({
    backend: "s3",
    objectKey: "workspaces/w1/papers/p1/files/hash.pdf"
  });
  deletePrivatePdf.mockResolvedValue(undefined);
  prismaMock.documentVersion.count.mockResolvedValue(0);
  enqueuePaperFileProcessing.mockResolvedValue({
    state: "QUEUED",
    documentId: "d1",
    documentVersionId: "v1",
    paperFileId: "file-hash",
    sha256: "sha",
    taskId: "t1",
    taskStatus: "PENDING",
    versionCreated: true,
    deduplicated: false
  });
  persistS3PaperFileReplacement.mockResolvedValue({
    paperFileId: "file-hash",
    objectKey: "workspaces/w1/papers/p1/files/hash.pdf",
    reused: true,
    extractionCacheInvalidated: false
  });
});

describe("POST /api/w/[workspaceId]/files — content-addressed replacement", () => {
  it("delegates S3 metadata to the idempotent content-addressed replacement", async () => {
    const response = await callPost(uploadRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      paperFileId: "file-hash",
      documentProcessing: expect.objectContaining({ state: "QUEUED" })
    });
    expect(persistS3PaperFileReplacement).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "w1",
        paperId: "p1",
        objectKey: "workspaces/w1/papers/p1/files/hash.pdf",
        fileName: "paper.pdf",
        contentType: "application/pdf",
        status: "ready"
      })
    );
    // Physical object deletion remains out of scope for the upload path.
    expect(deletePrivatePdf).not.toHaveBeenCalled();
  });

  it("keeps a Blob reference when identical bytes replace the current file", async () => {
    storePrivatePdf.mockResolvedValue({
      backend: "blob",
      reference: "workspaces/w1/papers/p1/hash.pdf"
    });
    prismaMock.workspacePaper.findUnique.mockResolvedValue({
      workspaceId: "w1",
      paperId: "p1",
      blobUrl: "workspaces/w1/papers/p1/hash.pdf"
    });

    const response = await callPost(uploadRequest());

    expect(response.status).toBe(200);
    expect(prismaMock.workspacePaper.update).toHaveBeenCalledWith({
      where: { workspaceId_paperId: { workspaceId: "w1", paperId: "p1" } },
      data: { blobUrl: "workspaces/w1/papers/p1/hash.pdf" }
    });
    // Identical content keeps its valid extraction cache.
    expect(prismaMock.paperFileExtract.deleteMany).not.toHaveBeenCalled();
    expect(deletePrivatePdf).not.toHaveBeenCalled();
  });

  it("invalidates the Blob extraction cache when content changes", async () => {
    storePrivatePdf.mockResolvedValue({
      backend: "blob",
      reference: "workspaces/w1/papers/p1/new-hash.pdf"
    });

    const response = await callPost(uploadRequest());

    expect(response.status).toBe(200);
    expect(prismaMock.paperFileExtract.deleteMany).toHaveBeenCalledWith({
      where: { ownerWorkspaceId: "w1", paperId: "p1" }
    });
    expect(deletePrivatePdf).not.toHaveBeenCalled();
  });

  it("does not delete the object when metadata persistence fails", async () => {
    persistS3PaperFileReplacement.mockRejectedValue(new Error("concurrent metadata failure"));

    await expect(callPost(uploadRequest())).rejects.toThrow("concurrent metadata failure");
    expect(deletePrivatePdf).not.toHaveBeenCalled();
  });

  it("preserves workspace authorization checks", async () => {
    canMutatePaperForUser.mockResolvedValue(false);

    const response = await callPost(uploadRequest());

    expect(response.status).toBe(404);
    expect(storePrivatePdf).not.toHaveBeenCalled();
    expect(persistS3PaperFileReplacement).not.toHaveBeenCalled();
  });


  it("rejects HTML renamed to .pdf before storage or database mutation", async () => {
    const html = encoder.encode("<!doctype html><html><body>not a pdf</body></html>");

    const response = await callPost(uploadRequest(html));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "The uploaded file is not a valid PDF." });
    expect(storePrivatePdf).not.toHaveBeenCalled();
    expect(persistS3PaperFileReplacement).not.toHaveBeenCalled();
    expect(prismaMock.workspacePaper.update).not.toHaveBeenCalled();
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("rejects a valid PDF when the declared MIME type is not application/pdf", async () => {
    const response = await callPost(uploadRequest(pdf, { type: "text/html" }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Only PDF files are supported." });
    expect(storePrivatePdf).not.toHaveBeenCalled();
  });

  it("rejects a truncated or malformed PDF header", async () => {
    for (const bytes of [encoder.encode("%PDF-"), encoder.encode("%PDF-x.y\nbody")]) {
      const response = await callPost(uploadRequest(bytes));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "The uploaded file is not a valid PDF." });
    }
    expect(storePrivatePdf).not.toHaveBeenCalled();
  });

  it("rejects an oversized PDF before storage", async () => {
    getEnvMock.mockReturnValue({ MAX_PDF_UPLOAD_MB: 1 });
    const oversized = new Uint8Array(1024 * 1024 + 1);
    oversized.set(encoder.encode("%PDF-1.7\n"));

    const response = await callPost(uploadRequest(oversized));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "PDF exceeds the configured size limit." });
    expect(storePrivatePdf).not.toHaveBeenCalled();
    expect(persistS3PaperFileReplacement).not.toHaveBeenCalled();
  });

  it("returns 413 for a chunked replacement upload above the configured body limit", async () => {
    getEnvMock.mockReturnValue({ MAX_PDF_UPLOAD_MB: 1 });
    const oversized = new Uint8Array(2 * 1024 * 1024 + 1024);
    oversized.set(encoder.encode("%PDF-1.7\n"));
    const request = streamingUploadRequest(oversized);
    expect(request.headers.get("content-length")).toBeNull();

    const response = await callPost(request);

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "Request body too large" });
    expect(storePrivatePdf).not.toHaveBeenCalled();
    expect(prismaMock.workspacePaper.update).not.toHaveBeenCalled();
  });

  it("returns 413 for a declared oversized replacement upload before parsing", async () => {
    const request = streamingUploadRequest(pdf, { headers: { "content-length": "99999999" } });

    const response = await callPost(request);

    expect(response.status).toBe(413);
    expect(storePrivatePdf).not.toHaveBeenCalled();
  });

  it("accepts a legitimate large PDF upload within the configured limit and preserves SHA-256", async () => {
    const largePdf = new Uint8Array(1024 * 1024);
    largePdf.set(encoder.encode("%PDF-1.7\n"));
    const request = streamingUploadRequest(largePdf);
    expect(request.headers.get("content-length")).toBeNull();

    const response = await callPost(request);

    expect(response.status).toBe(200);
    const expectedSha = createHash("sha256").update(largePdf).digest("hex");
    const stored = storePrivatePdf.mock.calls[0]?.[0] as {
      workspaceId: string;
      paperId: string;
      sha256: string;
      bytes: Uint8Array;
    };
    expect(stored.workspaceId).toBe("w1");
    expect(stored.paperId).toBe("p1");
    expect(stored.sha256).toBe(expectedSha);
    expect(stored.bytes.byteLength).toBe(largePdf.byteLength);
    expect(createHash("sha256").update(stored.bytes).digest("hex")).toBe(expectedSha);
    expect(persistS3PaperFileReplacement).toHaveBeenCalledWith(
      expect.objectContaining({
        byteLength: largePdf.byteLength,
        sha256: expectedSha,
        contentType: "application/pdf"
      })
    );
  });

  it("does not mutate the database when the storage write fails", async () => {
    storePrivatePdf.mockRejectedValue(new Error("storage unavailable"));

    await expect(callPost(uploadRequest())).rejects.toThrow("storage unavailable");
    expect(persistS3PaperFileReplacement).not.toHaveBeenCalled();
    expect(prismaMock.workspacePaper.update).not.toHaveBeenCalled();
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(deletePrivatePdf).not.toHaveBeenCalled();
  });

  it("does not partially update the Blob path when the database transaction fails", async () => {
    storePrivatePdf.mockResolvedValue({
      backend: "blob",
      reference: "workspaces/w1/papers/p1/hash.pdf"
    });
    prismaMock.$transaction.mockRejectedValueOnce(new Error("db transaction failed"));

    await expect(callPost(uploadRequest())).rejects.toThrow("db transaction failed");
    expect(prismaMock.workspacePaper.update).not.toHaveBeenCalled();
    expect(prismaMock.paperFile.deleteMany).not.toHaveBeenCalled();
    expect(deletePrivatePdf).not.toHaveBeenCalled();
  });
});
