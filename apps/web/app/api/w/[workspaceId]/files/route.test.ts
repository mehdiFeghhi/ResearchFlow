import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, resolveApiWorkspace, canMutatePaperForUser, storePrivatePdf, deletePrivatePdf, persistS3PaperFileReplacement, enqueuePaperFileProcessing } =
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
      enqueuePaperFileProcessing: vi.fn()
    };
  });

vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));
vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace }));
vi.mock("@/lib/paper-access", () => ({ canMutatePaperForUser }));
vi.mock("@/lib/private-storage", () => ({ storePrivatePdf, deletePrivatePdf }));
vi.mock("@/lib/paper-file-replacement", () => ({ persistS3PaperFileReplacement }));
vi.mock("@/lib/documents/document-lifecycle", () => ({ enqueuePaperFileProcessing }));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ MAX_PDF_UPLOAD_MB: 50 }) }));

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

function uploadRequest(): Request {
  const formData = new FormData();
  formData.append("paperId", "p1");
  formData.append("file", new File([toArrayBuffer(pdf)], "paper.pdf", { type: "application/pdf" }));
  return new Request("http://localhost/api/w/w1/files", { method: "POST", body: formData });
}

beforeEach(() => {
  vi.clearAllMocks();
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
});
