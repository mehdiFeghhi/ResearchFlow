import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  prismaMock,
  requireCurrentUser,
  getEnv,
  resolveLlmConfig,
  getExistingTopics,
  assignTopics,
  storePrivatePdf,
  assertPrivateStorageConfigured,
  deletePrivatePdf,
  findLibraryDuplicate,
  fetchArxivMetadata,
  extractPdfText,
  safeFetchUrl,
  ensureLibraryResourceForWorkspacePaper,
  syncPaperTopicsInTransaction,
  recordAuditSafe,
  enqueuePaperFileProcessing,
  SafeFetchError
} = vi.hoisted(() => {
  const prismaMock = {
    paper: {
      create: vi.fn(),
      delete: vi.fn(),
      update: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn()
    },
    paperFile: { create: vi.fn(), findFirst: vi.fn() },
    workspacePaper: {
      create: vi.fn(),
      update: vi.fn(),
      findUnique: vi.fn()
    },
    paperAnalysis: { create: vi.fn() },
    $queryRaw: vi.fn(),
    $transaction: vi.fn()
  };

  class SafeFetchError extends Error {
    code: string;
    constructor(code: string) {
      super(code);
      this.code = code;
      this.name = "SafeFetchError";
    }
  }

  return {
    prismaMock,
    requireCurrentUser: vi.fn(),
    getEnv: vi.fn(),
    resolveLlmConfig: vi.fn(),
    getExistingTopics: vi.fn(),
    assignTopics: vi.fn(),
    storePrivatePdf: vi.fn(),
    assertPrivateStorageConfigured: vi.fn(),
    deletePrivatePdf: vi.fn(),
    findLibraryDuplicate: vi.fn(),
    fetchArxivMetadata: vi.fn(),
    extractPdfText: vi.fn(),
    safeFetchUrl: vi.fn(),
    ensureLibraryResourceForWorkspacePaper: vi.fn(),
    syncPaperTopicsInTransaction: vi.fn(),
    recordAuditSafe: vi.fn(),
    enqueuePaperFileProcessing: vi.fn(),
    SafeFetchError
  };
});

vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));
vi.mock("@paper-viewer/db/library-resources", () => ({ ensureLibraryResourceForWorkspacePaper }));
vi.mock("@/lib/auth", () => ({ requireCurrentUser }));
vi.mock("@/lib/env", () => ({ getEnv }));
vi.mock("@/lib/llm-config", () => ({ resolveLlmConfig }));
vi.mock("@/lib/topics", () => ({ getExistingTopics, assignTopics }));
vi.mock("@/lib/paper-topics", () => ({ syncPaperTopicsInTransaction }));
vi.mock("@/lib/private-storage", () => ({
  storePrivatePdf,
  assertPrivateStorageConfigured,
  deletePrivatePdf
}));
vi.mock("@/lib/library-dedup", () => ({ findLibraryDuplicate }));
vi.mock("@/lib/arxiv", () => ({ fetchArxivMetadata }));
vi.mock("@/lib/pdf-extract", () => ({ extractPdfText }));
vi.mock("@/lib/safe-fetch-url", () => ({ SafeFetchError, safeFetchUrl }));
vi.mock("@/lib/audit", () => ({ recordAuditSafe }));
vi.mock("@/lib/documents/document-lifecycle", () => ({ enqueuePaperFileProcessing }));

const { POST } = await import("./route");
const callPost = (request: Request) => POST(request, undefined);

const encoder = new TextEncoder();
const validPdf = encoder.encode("%PDF-1.7\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\n%%EOF");
const html = encoder.encode("<!doctype html><html><body>upstream error</body></html>");

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

function uploadRequest(
  bytes: Uint8Array = validPdf,
  options: { name?: string; type?: string } = {}
): Request {
  const formData = new FormData();
  formData.append(
    "pdf",
    new File([toArrayBuffer(bytes)], options.name ?? "paper.pdf", {
      type: options.type ?? "application/pdf"
    })
  );
  return new Request("http://localhost/api/papers", { method: "POST", body: formData });
}

function streamingUploadRequest(
  bytes: Uint8Array,
  options: { chunkSize?: number; headers?: Record<string, string> } = {}
): Request {
  const boundary = "----rf-papers-boundary";
  const prefix = encoder.encode(
    `--${boundary}\r\nContent-Disposition: form-data; name="pdf"; filename="paper.pdf"\r\n` +
      `Content-Type: application/pdf\r\n\r\n`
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
  return new Request("http://localhost/api/papers", {
    method: "POST",
    headers: {
      "content-type": `multipart/form-data; boundary=${boundary}`,
      ...options.headers
    },
    body: stream,
    duplex: "half"
  } as RequestInit);
}

function urlRequest(url = "https://arxiv.org/pdf/2307.08691"): Request {
  return new Request("http://localhost/api/papers", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url })
  });
}

async function json(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

beforeEach(() => {
  vi.clearAllMocks();
  requireCurrentUser.mockResolvedValue({ id: "u1", workspaceId: "w1", role: "owner" });
  getEnv.mockReturnValue({ MAX_PDF_UPLOAD_MB: 50 });
  resolveLlmConfig.mockResolvedValue(null);
  getExistingTopics.mockResolvedValue([]);
  assertPrivateStorageConfigured.mockReturnValue(undefined);
  storePrivatePdf.mockResolvedValue({
    backend: "s3",
    objectKey: "workspaces/w1/papers/generated/files/hash.pdf"
  });
  deletePrivatePdf.mockResolvedValue(undefined);
  recordAuditSafe.mockResolvedValue(undefined);
  enqueuePaperFileProcessing.mockResolvedValue({
    state: "QUEUED",
    documentId: "d1",
    documentVersionId: "v1",
    paperFileId: "f1",
    sha256: "sha",
    taskId: "t1",
    taskStatus: "PENDING",
    versionCreated: true,
    deduplicated: false
  });
  findLibraryDuplicate.mockResolvedValue(null);
  fetchArxivMetadata.mockResolvedValue(null);
  extractPdfText.mockResolvedValue("text");
  ensureLibraryResourceForWorkspacePaper.mockResolvedValue(undefined);
  syncPaperTopicsInTransaction.mockResolvedValue(undefined);

  prismaMock.paper.create.mockImplementation(
    async ({ data }: { data: { id: string } }) => ({ id: data.id })
  );
  prismaMock.paper.delete.mockResolvedValue({ id: "never" });
  prismaMock.paper.update.mockResolvedValue({ id: "p-existing" });
  prismaMock.paper.findUnique.mockResolvedValue(null);
  prismaMock.paper.findFirst.mockResolvedValue(null);
  prismaMock.paperFile.create.mockResolvedValue({ id: "f1" });
  prismaMock.paperFile.findFirst.mockResolvedValue(null);
  prismaMock.workspacePaper.create.mockResolvedValue({ id: "wp1" });
  prismaMock.workspacePaper.update.mockResolvedValue({});
  prismaMock.workspacePaper.findUnique.mockResolvedValue(null);
  prismaMock.paperAnalysis.create.mockResolvedValue({});
  prismaMock.$queryRaw.mockResolvedValue([{ lock: "1" }]);
  prismaMock.$transaction.mockImplementation(
    async (callback: (tx: typeof prismaMock) => Promise<unknown>) => callback(prismaMock)
  );

  safeFetchUrl.mockResolvedValue(
    new Response(validPdf, {
      status: 200,
      headers: { "content-type": "application/pdf" }
    })
  );
});

describe("POST /api/papers — local multipart upload", () => {
  it("stores bytes before publishing the Paper and succeeds only after metadata persistence", async () => {
    const response = await callPost(uploadRequest());

    expect(response.status).toBe(200);
    const stored = storePrivatePdf.mock.calls[0]![0] as { paperId: string };
    expect(storePrivatePdf).toHaveBeenCalledWith({
      workspaceId: "w1",
      paperId: expect.any(String),
      sha256: expect.any(String),
      bytes: validPdf
    });
    expect(prismaMock.paper.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ id: stored.paperId })
      })
    );
    expect(prismaMock.paperFile.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        paperId: stored.paperId,
        ownerWorkspaceId: "w1",
        fileName: "paper.pdf",
        contentType: "application/pdf",
        byteLength: validPdf.byteLength,
        sha256: expect.any(String),
        status: "ready"
      })
    });
    expect(await json(response)).toEqual({
      ok: true,
      paperId: stored.paperId,
      documentProcessing: expect.objectContaining({ state: "QUEUED" })
    });
  });

  it("stores the Blob reference on WorkspacePaper inside the same transaction", async () => {
    storePrivatePdf.mockResolvedValue({
      backend: "blob",
      reference: "workspaces/w1/papers/generated/hash.pdf"
    });

    const response = await callPost(uploadRequest());

    expect(response.status).toBe(200);
    expect(prismaMock.paper.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ id: expect.any(String) })
      })
    );
    // The global Paper no longer nests Workspace rows; the association is
    // created by the route callback with the private Blob reference.
    expect(prismaMock.workspacePaper.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        workspaceId: "w1",
        blobUrl: "workspaces/w1/papers/generated/hash.pdf"
      })
    });
    expect(prismaMock.paperFile.create).not.toHaveBeenCalled();
  });

  it("publishes no Paper while storage is pending, so another request cannot adopt it", async () => {
    const started = deferred<void>();
    const storedObject = deferred<{ backend: "s3"; objectKey: string }>();

    storePrivatePdf.mockImplementationOnce(() => {
      started.resolve();
      return storedObject.promise;
    });
    storePrivatePdf.mockResolvedValueOnce({
      backend: "s3",
      objectKey: "workspaces/w1/papers/other/files/hash.pdf"
    });

    const requestA = callPost(uploadRequest());
    await started.promise;
    expect(prismaMock.paper.create).not.toHaveBeenCalled();

    const responseB = await callPost(uploadRequest());
    expect(responseB.status).toBe(200);
    expect(prismaMock.paper.create).toHaveBeenCalledTimes(1);

    storedObject.reject(new Error("storage failed after delay"));
    const responseA = await requestA;

    expect(responseA.status).toBe(502);
    expect((await json(responseA)).error).toBe("storage_failed");
    expect(prismaMock.paper.delete).not.toHaveBeenCalled();
    expect(prismaMock.paper.create).toHaveBeenCalledTimes(1);
  });

  it("fails without creating or deleting a Paper when storage fails before publication", async () => {
    storePrivatePdf.mockRejectedValue(new Error("s3 credentials rejected"));

    const response = await callPost(uploadRequest());
    const body = await json(response);

    expect(response.status).toBe(502);
    expect(body.error).toBe("storage_failed");
    expect(body.message).not.toContain("s3 credentials");
    expect(body.correlationId).toEqual(expect.any(String));
    expect(prismaMock.paper.create).not.toHaveBeenCalled();
    expect(prismaMock.paper.delete).not.toHaveBeenCalled();
    expect(prismaMock.paperFile.create).not.toHaveBeenCalled();
  });

  it("fails before creating a Paper when no storage backend is configured", async () => {
    assertPrivateStorageConfigured.mockImplementation(() => {
      throw new Error("No private storage backend configured");
    });

    const response = await callPost(uploadRequest());
    const body = await json(response);

    expect(response.status).toBe(503);
    expect(body.error).toBe("storage_unavailable");
    expect(prismaMock.paper.create).not.toHaveBeenCalled();
    expect(storePrivatePdf).not.toHaveBeenCalled();
  });

  it("rejects an HTML page renamed to .pdf before any database write", async () => {
    const response = await callPost(uploadRequest(html));

    expect(response.status).toBe(400);
    expect(await response.text()).toBe("The uploaded file is not a valid PDF.");
    expect(prismaMock.paper.create).not.toHaveBeenCalled();
    expect(storePrivatePdf).not.toHaveBeenCalled();
  });

  it("retains the object and deletes nothing when metadata persistence fails after storage", async () => {
    prismaMock.paperFile.create.mockRejectedValue(new Error("metadata write failed"));

    const response = await callPost(uploadRequest());
    const body = await json(response);

    expect(response.status).toBe(500);
    expect(body.error).toBe("paper_persist_failed");
    expect(prismaMock.paper.delete).not.toHaveBeenCalled();
    expect(deletePrivatePdf).not.toHaveBeenCalled();
  });

  it("returns 413 for a chunked multipart upload above the configured body limit", async () => {
    getEnv.mockReturnValue({ MAX_PDF_UPLOAD_MB: 1 });
    const oversized = new Uint8Array(2 * 1024 * 1024 + 1024);
    oversized.set(encoder.encode("%PDF-1.7\n"));
    const request = streamingUploadRequest(oversized);
    expect(request.headers.get("content-length")).toBeNull();

    const response = await callPost(request);

    expect(response.status).toBe(413);
    expect(await json(response)).toEqual({ error: "Request body too large" });
    expect(storePrivatePdf).not.toHaveBeenCalled();
    expect(prismaMock.paper.create).not.toHaveBeenCalled();
  });

  it("returns 413 for a declared oversized multipart upload before parsing", async () => {
    const request = streamingUploadRequest(validPdf, {
      headers: { "content-length": "99999999" }
    });

    const response = await callPost(request);

    expect(response.status).toBe(413);
    expect(storePrivatePdf).not.toHaveBeenCalled();
    expect(prismaMock.paper.create).not.toHaveBeenCalled();
  });

  it("accepts a legitimate large PDF upload within the configured limit", async () => {
    const largePdf = new Uint8Array(1024 * 1024);
    largePdf.set(encoder.encode("%PDF-1.7\n"));
    const request = streamingUploadRequest(largePdf);
    expect(request.headers.get("content-length")).toBeNull();

    const response = await callPost(request);

    expect(response.status).toBe(200);
    const stored = storePrivatePdf.mock.calls.at(-1)?.[0] as {
      workspaceId: string;
      paperId: string;
      sha256: string;
      bytes: Uint8Array;
    };
    expect(stored.workspaceId).toBe("w1");
    expect(stored.paperId).toEqual(expect.any(String));
    expect(stored.bytes.byteLength).toBe(largePdf.byteLength);
    expect(createHash("sha256").update(stored.bytes).digest("hex")).toBe(stored.sha256);
  });
});

describe("POST /api/papers — URL ingestion", () => {
  it("stores the downloaded PDF and keeps arXiv provenance", async () => {
    const response = await callPost(urlRequest());

    expect(response.status).toBe(200);
    expect(storePrivatePdf).toHaveBeenCalledWith({
      workspaceId: "w1",
      paperId: expect.any(String),
      sha256: expect.any(String),
      bytes: validPdf
    });
    expect(prismaMock.paper.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          arxivId: "2307.08691",
          pdfUrl: "https://arxiv.org/pdf/2307.08691.pdf"
        })
      })
    );
    expect(prismaMock.paperFile.create).toHaveBeenCalled();
  });

  it("propagates storage failure instead of relying on the remote fallback", async () => {
    storePrivatePdf.mockRejectedValue(new Error("backend unavailable"));

    const response = await callPost(urlRequest());
    const body = await json(response);

    expect(response.status).toBe(502);
    expect(body.error).toBe("storage_failed");
    expect(prismaMock.paper.create).not.toHaveBeenCalled();
    expect(prismaMock.paper.delete).not.toHaveBeenCalled();
  });

  it("rejects a remote HTML response", async () => {
    safeFetchUrl.mockResolvedValue(
      new Response(html, { status: 200, headers: { "content-type": "text/html" } })
    );

    const response = await callPost(urlRequest());

    expect(response.status).toBe(400);
    expect(await response.text()).toBe("The uploaded file is not a valid PDF.");
    expect(prismaMock.paper.create).not.toHaveBeenCalled();
  });
});

describe("POST /api/papers — duplicate handling", () => {
  it("does not re-store when the duplicate already has workspace-owned bytes", async () => {
    findLibraryDuplicate.mockResolvedValue("p-existing");
    prismaMock.paper.findUnique.mockResolvedValue({
      pdfUrl: null,
      arxivId: null,
      files: [{ id: "f-existing" }],
      workspacePapers: [{ blobUrl: null }]
    });

    const response = await callPost(uploadRequest());

    expect(response.status).toBe(200);
    expect(await json(response)).toEqual({
      ok: true,
      paperId: "p-existing",
      duplicate: true,
      documentProcessing: expect.objectContaining({ state: "QUEUED" })
    });
    expect(storePrivatePdf).not.toHaveBeenCalled();
  });

  it("does not delete an existing Paper when attachment storage fails", async () => {
    findLibraryDuplicate.mockResolvedValue("p-existing");
    prismaMock.paper.findUnique.mockResolvedValue({
      pdfUrl: null,
      arxivId: null,
      files: [],
      workspacePapers: [{ blobUrl: null }]
    });
    storePrivatePdf.mockRejectedValue(new Error("storage unavailable"));

    const response = await callPost(uploadRequest());

    expect(response.status).toBe(502);
    expect(prismaMock.paper.delete).not.toHaveBeenCalled();
    expect(prismaMock.paper.update).not.toHaveBeenCalled();
    expect(prismaMock.paperFile.create).not.toHaveBeenCalled();
  });

  it("attaches bytes when the duplicate has only remote provenance", async () => {
    findLibraryDuplicate.mockResolvedValue("p-existing");
    prismaMock.paper.findUnique.mockResolvedValue({
      pdfUrl: "https://arxiv.org/pdf/2307.08691",
      arxivId: "2307.08691",
      files: [],
      workspacePapers: [{ blobUrl: null }]
    });

    const response = await callPost(uploadRequest());

    expect(response.status).toBe(200);
    expect(storePrivatePdf).toHaveBeenCalledWith({
      workspaceId: "w1",
      paperId: "p-existing",
      sha256: expect.any(String),
      bytes: validPdf
    });
    expect(prismaMock.paperFile.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ paperId: "p-existing", ownerWorkspaceId: "w1" })
    });
  });

  it("does not let a failed concurrent attachment remove another request's success", async () => {
    findLibraryDuplicate.mockResolvedValue("p-existing");
    prismaMock.paper.findUnique.mockResolvedValue({
      pdfUrl: null,
      arxivId: null,
      files: [],
      workspacePapers: [{ blobUrl: null }]
    });

    const firstStarted = deferred<void>();
    const firstStore = deferred<{ backend: "s3"; objectKey: string }>();
    storePrivatePdf
      .mockImplementationOnce(() => {
        firstStarted.resolve();
        return firstStore.promise;
      })
      .mockResolvedValueOnce({
        backend: "s3",
        objectKey: "workspaces/w1/papers/p-existing/files/hash.pdf"
      });

    const failed = callPost(uploadRequest());
    await firstStarted.promise;
    const succeeded = await callPost(uploadRequest());

    expect(succeeded.status).toBe(200);
    expect(prismaMock.paperFile.create).toHaveBeenCalledTimes(1);

    firstStore.reject(new Error("concurrent storage failure"));
    const failedResponse = await failed;

    expect(failedResponse.status).toBe(502);
    expect(prismaMock.paper.delete).not.toHaveBeenCalled();
    expect(prismaMock.paperFile.create).toHaveBeenCalledTimes(1);
  });

  it("keeps the object available for a retry after metadata failure", async () => {
    findLibraryDuplicate.mockResolvedValue("p-existing");
    prismaMock.paper.findUnique.mockResolvedValue({
      pdfUrl: null,
      arxivId: null,
      files: [],
      workspacePapers: [{ blobUrl: null }]
    });
    prismaMock.paperFile.create
      .mockRejectedValueOnce(new Error("metadata write failed"))
      .mockResolvedValueOnce({ id: "f-retry" });

    const first = await callPost(uploadRequest());
    const second = await callPost(uploadRequest());

    expect(first.status).toBe(500);
    expect((await json(first)).error).toBe("paper_persist_failed");
    expect(second.status).toBe(200);
    expect(prismaMock.paper.delete).not.toHaveBeenCalled();
    expect(deletePrivatePdf).not.toHaveBeenCalled();
    expect(prismaMock.paperFile.create).toHaveBeenCalledTimes(2);
  });
});

describe("POST /api/papers — B-3 concurrent publication", () => {
  it("publishes exactly one Paper identity and gives both requests a consistent outcome", async () => {
    let publishedPaperId: string | null = null;
    let initialChecks = 0;
    const bothChecked = deferred<void>();

    // Both requests pass the pre-storage duplicate check before either is
    // allowed to publish. The in-transaction check then sees the winner.
    findLibraryDuplicate.mockImplementation(
      async (_userId: string, _workspaceId: string, _identity: unknown, db?: unknown) => {
        if (!db) {
          initialChecks += 1;
          if (initialChecks === 2) {
            bothChecked.resolve();
          }
          await bothChecked.promise;
          return null;
        }
        return publishedPaperId;
      }
    );

    prismaMock.paper.create.mockImplementation(async ({ data }: { data: { id: string } }) => {
      publishedPaperId = data.id;
      return { id: data.id };
    });

    // PostgreSQL serializes the transaction callbacks on the advisory lock.
    // This queue models that guarantee without any sleeps.
    let tail = Promise.resolve();
    prismaMock.$transaction.mockImplementation(
      (callback: (tx: typeof prismaMock) => Promise<unknown>) => {
        const result = tail.then(() => callback(prismaMock));
        tail = result.then(
          () => undefined,
          () => undefined
        );
        return result;
      }
    );

    const [first, second] = await Promise.all([
      callPost(uploadRequest()),
      callPost(uploadRequest())
    ]);
    const [firstBody, secondBody] = await Promise.all([json(first), json(second)]);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(prismaMock.paper.create).toHaveBeenCalledTimes(1);
    const createdId = publishedPaperId!;
    expect(firstBody.paperId).toBe(createdId);
    expect(secondBody.paperId).toBe(createdId);
    const duplicates = [firstBody.duplicate, secondBody.duplicate].filter(
      (value) => value === true
    );
    const created = [firstBody, secondBody].filter((body) => body.duplicate !== true);
    expect(duplicates).toHaveLength(1);
    expect(created).toHaveLength(1);
    expect(recordAuditSafe).toHaveBeenCalledTimes(2);
    expect(prismaMock.paper.delete).not.toHaveBeenCalled();
    expect(deletePrivatePdf).not.toHaveBeenCalled();
  });
});
