import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, blobGet, blobPut, blobDel, blobList, getS3Config, getEnv } = vi.hoisted(() => ({
  prismaMock: {
    paperFile: { findFirst: vi.fn() },
    workspacePaper: { findUnique: vi.fn() }
  },
  blobGet: vi.fn(),
  blobPut: vi.fn(),
  blobDel: vi.fn(),
  blobList: vi.fn(),
  getS3Config: vi.fn(),
  getEnv: vi.fn()
}));

vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));
vi.mock("@vercel/blob", () => ({ get: blobGet, put: blobPut, del: blobDel, list: blobList }));
vi.mock("@/lib/env", () => ({ getS3Config, getEnv }));
vi.mock("@paper-viewer/storage/pdf-storage", () => ({
  createPdfObjectKey: (input: { workspaceId: string; paperId: string; sha256: string }) =>
    `workspaces/${input.workspaceId}/papers/${input.paperId}/files/${input.sha256}.pdf`,
  createS3Client: vi.fn(),
  getPdfObject: vi.fn(),
  putPdfObject: vi.fn(),
  deletePdfObject: vi.fn(),
  headPdfObject: vi.fn(),
  getPdfObjectAcl: vi.fn()
}));

const {
  assertPrivateReference,
  assertReferenceInWorkspace,
  LegacyPublicUrlError,
  CrossWorkspaceReferenceError,
  readWorkspacePdf,
  resolveWorkspacePdfSource,
  openWorkspacePdf,
  anonymousReadSucceeds,
  verifyStoredPdfPrivacy,
  verifyStoredPdfIntegrity,
  storePrivatePdf,
  isPrivateStorageConfigured,
  assertPrivateStorageConfigured,
  PrivateStorageNotConfiguredError
} = await import("./private-storage");

const { headPdfObject, getPdfObjectAcl, getPdfObject, putPdfObject, deletePdfObject } = await import(
  "@paper-viewer/storage/pdf-storage"
);

beforeEach(() => {
  vi.clearAllMocks();
  getS3Config.mockReturnValue(null);
  getEnv.mockReturnValue({ BLOB_READ_WRITE_TOKEN: "token" });
  prismaMock.paperFile.findFirst.mockResolvedValue(null);
  prismaMock.workspacePaper.findUnique.mockResolvedValue(null);
});

describe("private reference validation", () => {
  it("accepts a workspace-prefixed private pathname", () => {
    expect(() => assertPrivateReference("workspaces/w1/papers/p1/abc.pdf")).not.toThrow();
    expect(() => assertReferenceInWorkspace("workspaces/w1/papers/p1/abc.pdf", "w1")).not.toThrow();
  });

  it("rejects a legacy public URL", () => {
    expect(() => assertPrivateReference("https://blob.example/papers/p1/abc.pdf")).toThrow(
      LegacyPublicUrlError
    );
  });

  it("rejects a private reference belonging to another workspace", () => {
    expect(() => assertReferenceInWorkspace("workspaces/w2/papers/p1/abc.pdf", "w1")).toThrow(
      CrossWorkspaceReferenceError
    );
  });
});

describe("readWorkspacePdf", () => {
  it("only selects files with the requesting workspace owner", async () => {
    await readWorkspacePdf({ workspaceId: "w1", paperId: "p1" });
    expect(prismaMock.paperFile.findFirst).toHaveBeenCalledWith({
      where: { ownerWorkspaceId: "w1", paperId: "p1" },
      orderBy: { createdAt: "desc" }
    });
  });

  it("returns null for a legacy public URL instead of fetching it", async () => {
    prismaMock.workspacePaper.findUnique.mockResolvedValue({ blobUrl: "https://blob.example/public.pdf" });
    await expect(readWorkspacePdf({ workspaceId: "w1", paperId: "p1" })).resolves.toBeNull();
    expect(blobGet).not.toHaveBeenCalled();
  });

  it("returns null for a cross-workspace private reference", async () => {
    prismaMock.workspacePaper.findUnique.mockResolvedValue({
      blobUrl: "workspaces/w2/papers/p1/abc.pdf"
    });
    await expect(readWorkspacePdf({ workspaceId: "w1", paperId: "p1" })).resolves.toBeNull();
    expect(blobGet).not.toHaveBeenCalled();
  });
});

describe("private destination verification (P1-T10-C)", () => {
  const s3Config = {
    endpoint: "http://localhost:9000", region: "us-east-1",
    accessKeyId: "a", secretAccessKey: "b", bucket: "papers", forcePathStyle: true
  };

  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 403 })));
  });

  it("accepts an S3 object with no public ACL grant", async () => {
    getS3Config.mockReturnValue(s3Config);
    vi.mocked(headPdfObject).mockResolvedValue({} as never);
    vi.mocked(getPdfObjectAcl).mockResolvedValue({ Grants: [] } as never);
    await expect(
      verifyStoredPdfPrivacy({ backend: "s3", objectKey: "workspaces/w1/papers/p1/files/abc.pdf" }, "abc")
    ).resolves.toEqual({ ok: true });
  });

  it("rejects an S3 object with an AllUsers grant", async () => {
    getS3Config.mockReturnValue(s3Config);
    vi.mocked(headPdfObject).mockResolvedValue({} as never);
    vi.mocked(getPdfObjectAcl).mockResolvedValue({
      Grants: [{ Grantee: { URI: "http://acs.amazonaws.com/groups/global/AllUsers" }, Permission: "READ" }]
    } as never);
    await expect(
      verifyStoredPdfPrivacy({ backend: "s3", objectKey: "workspaces/w1/papers/p1/files/abc.pdf" }, "abc")
    ).resolves.toMatchObject({ ok: false, reason: expect.stringContaining("public ACL") });
  });

  it("falls back to an anonymous GET when the store denies ACL reads", async () => {
    getS3Config.mockReturnValue(s3Config);
    vi.mocked(headPdfObject).mockResolvedValue({} as never);
    vi.mocked(getPdfObjectAcl).mockRejectedValue(new Error("ACLs not supported"));
    await expect(
      verifyStoredPdfPrivacy({ backend: "s3", objectKey: "workspaces/w1/papers/p1/files/abc.pdf" }, "abc")
    ).resolves.toEqual({ ok: true });
  });

  it("never treats an unverifiable anonymous read as private", async () => {
    getS3Config.mockReturnValue(s3Config);
    vi.mocked(headPdfObject).mockResolvedValue({} as never);
    vi.mocked(getPdfObjectAcl).mockRejectedValue(new Error("ACLs not supported"));
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("network down");
    }));
    await expect(
      verifyStoredPdfPrivacy({ backend: "s3", objectKey: "workspaces/w1/papers/p1/files/abc.pdf" }, "abc")
    ).resolves.toMatchObject({ ok: false, indeterminate: true });
  });

  it("rejects a Blob object whose provider URL is anonymously readable", async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const { createHash } = await import("node:crypto");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const reference = `workspaces/w1/papers/p1/${sha256}.pdf`;
    blobGet.mockResolvedValue({
      stream: new ReadableStream({ start(controller) { controller.enqueue(bytes); controller.close(); } })
    });
    blobList.mockResolvedValue({ blobs: [{ pathname: reference, url: "https://store.example/public" }] });
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200 })));
    await expect(verifyStoredPdfPrivacy({ backend: "blob", reference }, sha256)).resolves.toMatchObject({
      ok: false, reason: expect.stringContaining("anonymously readable")
    });
  });

  it("detects anonymous access including a redirect", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 302 })));
    await expect(anonymousReadSucceeds("https://store.example/legacy")).resolves.toBe(true);
  });
});

describe("private destination byte integrity (P1-T12)", () => {
  const s3Config = {
    endpoint: "http://localhost:9000", region: "us-east-1",
    accessKeyId: "a", secretAccessKey: "b", bucket: "papers", forcePathStyle: true
  };

  function sha(bytes: Uint8Array) {
    return createHash("sha256").update(bytes).digest("hex");
  }

  function s3Body(bytes: Uint8Array) {
    return { Body: { transformToByteArray: async () => bytes } };
  }

  beforeEach(() => {
    getS3Config.mockReturnValue(s3Config);
  });

  it("accepts an S3 object when byte length and SHA-256 match", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    vi.mocked(getPdfObject).mockResolvedValue(s3Body(bytes) as never);

    await expect(
      verifyStoredPdfIntegrity(
        { backend: "s3", objectKey: "workspaces/w1/papers/p1/files/a.pdf" },
        { sha256: sha(bytes), byteLength: bytes.byteLength }
      )
    ).resolves.toEqual({ ok: true, byteLength: 4 });
  });

  it("rejects an S3 object whose byte length differs", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    vi.mocked(getPdfObject).mockResolvedValue(s3Body(bytes) as never);

    await expect(
      verifyStoredPdfIntegrity(
        { backend: "s3", objectKey: "workspaces/w1/papers/p1/files/a.pdf" },
        { sha256: sha(bytes), byteLength: 5 }
      )
    ).resolves.toMatchObject({ ok: false, reason: expect.stringContaining("byte length") });
  });

  it("rejects an S3 object whose digest differs", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    vi.mocked(getPdfObject).mockResolvedValue(s3Body(bytes) as never);

    await expect(
      verifyStoredPdfIntegrity(
        { backend: "s3", objectKey: "workspaces/w1/papers/p1/files/a.pdf" },
        { sha256: "deadbeef" }
      )
    ).resolves.toMatchObject({ ok: false, reason: expect.stringContaining("digest") });
  });

  it("treats an unreadable S3 object as an indeterminate failure", async () => {
    vi.mocked(getPdfObject).mockRejectedValue(new Error("access denied"));

    await expect(
      verifyStoredPdfIntegrity(
        { backend: "s3", objectKey: "workspaces/w1/papers/p1/files/a.pdf" },
        { sha256: "deadbeef" }
      )
    ).resolves.toMatchObject({ ok: false, indeterminate: true });
  });

  it("rejects an S3 response with no body", async () => {
    vi.mocked(getPdfObject).mockResolvedValue({ Body: undefined } as never);

    await expect(
      verifyStoredPdfIntegrity(
        { backend: "s3", objectKey: "workspaces/w1/papers/p1/files/a.pdf" },
        { sha256: "deadbeef" }
      )
    ).resolves.toMatchObject({ ok: false, reason: expect.stringContaining("missing") });
  });

  it("accepts a private Blob object only when its bytes match", async () => {
    getS3Config.mockReturnValue(null);
    const bytes = new Uint8Array([9, 8, 7]);
    const reference = `workspaces/w1/papers/p1/${sha(bytes)}.pdf`;
    blobGet.mockResolvedValue({
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        }
      })
    });

    await expect(
      verifyStoredPdfIntegrity({ backend: "blob", reference }, { sha256: sha(bytes) })
    ).resolves.toEqual({ ok: true, byteLength: 3 });
  });

  it("rejects a private Blob object whose digest differs", async () => {
    getS3Config.mockReturnValue(null);
    const bytes = new Uint8Array([9, 8, 7]);
    const reference = "workspaces/w1/papers/p1/abc.pdf";
    blobGet.mockResolvedValue({
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        }
      })
    });

    await expect(
      verifyStoredPdfIntegrity({ backend: "blob", reference }, { sha256: "deadbeef" })
    ).resolves.toMatchObject({ ok: false, reason: expect.stringContaining("digest") });
  });
});

describe("storePrivatePdf fail-closed guarantee (P1-T13)", () => {
  const s3Config = {
    endpoint: "http://localhost:9000", region: "us-east-1",
    accessKeyId: "a", secretAccessKey: "b", bucket: "papers", forcePathStyle: true
  };
  const bytes = new Uint8Array([5, 6, 7, 8]);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const objectKey = `workspaces/w1/papers/p1/files/${sha256}.pdf`;

  function s3Body(body: Uint8Array) {
    return { Body: { transformToByteArray: async () => body } };
  }

  beforeEach(() => {
    getS3Config.mockReturnValue(s3Config);
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 403 })));
    vi.mocked(putPdfObject).mockResolvedValue({ key: objectKey, contentType: "application/pdf", byteLength: 4 });
    vi.mocked(getPdfObject).mockResolvedValue(s3Body(bytes) as never);
    vi.mocked(headPdfObject).mockResolvedValue({} as never);
    vi.mocked(getPdfObjectAcl).mockResolvedValue({ Grants: [] } as never);
  });

  it("returns only after both byte integrity and privacy verification pass", async () => {
    await expect(
      storePrivatePdf({ workspaceId: "w1", paperId: "p1", sha256, bytes })
    ).resolves.toEqual({ backend: "s3", objectKey });
    expect(putPdfObject).toHaveBeenCalled();
    expect(headPdfObject).toHaveBeenCalled();
  });

  it("throws but retains the object when privacy is indeterminate", async () => {
    vi.mocked(getPdfObjectAcl).mockRejectedValue(new Error("ACLs unsupported"));
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("network down");
    }));

    await expect(
      storePrivatePdf({ workspaceId: "w1", paperId: "p1", sha256, bytes })
    ).rejects.toThrow(/indeterminate/);
    expect(deletePdfObject).not.toHaveBeenCalled();
  });

  it("rejects and retains the object when the fallback anonymous GET is readable", async () => {
    vi.mocked(getPdfObjectAcl).mockRejectedValue(new Error("ACLs unsupported"));
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200 })));

    await expect(
      storePrivatePdf({ workspaceId: "w1", paperId: "p1", sha256, bytes })
    ).rejects.toThrow(/anonymously readable/);
    expect(deletePdfObject).not.toHaveBeenCalled();
  });

  it("throws but retains the object when the written bytes do not match", async () => {
    vi.mocked(getPdfObject).mockResolvedValue(s3Body(new Uint8Array([0, 0, 0, 0])) as never);

    await expect(
      storePrivatePdf({ workspaceId: "w1", paperId: "p1", sha256, bytes })
    ).rejects.toThrow(/integrity verification failed/);
    expect(deletePdfObject).not.toHaveBeenCalled();
  });

  it("refuses to write when no private backend is configured", async () => {
    getS3Config.mockReturnValue(null);
    getEnv.mockReturnValue({});

    await expect(
      storePrivatePdf({ workspaceId: "w1", paperId: "p1", sha256, bytes })
    ).rejects.toThrow(/No private storage backend/);
  });
});

describe("private storage configuration detection", () => {
  it("reports unconfigured when neither backend is present", () => {
    getS3Config.mockReturnValue(null);
    getEnv.mockReturnValue({});
    expect(isPrivateStorageConfigured()).toBe(false);
    expect(() => assertPrivateStorageConfigured()).toThrow(PrivateStorageNotConfiguredError);
  });

  it("reports configured when S3 settings are present", () => {
    getS3Config.mockReturnValue({
      endpoint: "http://localhost:9000",
      region: "us-east-1",
      accessKeyId: "a",
      secretAccessKey: "b",
      bucket: "papers",
      forcePathStyle: true
    });
    getEnv.mockReturnValue({});
    expect(isPrivateStorageConfigured()).toBe(true);
    expect(() => assertPrivateStorageConfigured()).not.toThrow();
  });

  it("reports configured when a Blob token is present", () => {
    getS3Config.mockReturnValue(null);
    getEnv.mockReturnValue({ BLOB_READ_WRITE_TOKEN: "token" });
    expect(isPrivateStorageConfigured()).toBe(true);
  });
});

describe("M7 ranged private delivery", () => {
  const s3Config = {
    endpoint: "http://127.0.0.1:9000",
    region: "us-east-1",
    accessKeyId: "a",
    secretAccessKey: "b",
    bucket: "papers",
    forcePathStyle: true
  };

  function webStream(bytes: number[]): ReadableStream<Uint8Array> {
    return new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(bytes));
        controller.close();
      }
    });
  }

  async function readAll(stream: ReadableStream<Uint8Array>): Promise<number[]> {
    const reader = stream.getReader();
    const chunks: number[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(...value);
    }
    return chunks;
  }

  it("resolves the newest workspace-owned PaperFile without reading bytes", async () => {
    prismaMock.paperFile.findFirst.mockResolvedValue({
      objectKey: "workspaces/w1/papers/p1/files/a.pdf",
      fileName: "a.pdf",
      byteLength: 12,
      sha256: "a"
    });

    const source = await resolveWorkspacePdfSource({ workspaceId: "w1", paperId: "p1" });

    expect(source).toEqual({
      backend: "s3",
      fileName: "a.pdf",
      byteLength: 12,
      sha256: "a",
      objectKey: "workspaces/w1/papers/p1/files/a.pdf"
    });
    expect(prismaMock.paperFile.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { ownerWorkspaceId: "w1", paperId: "p1" },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }]
      })
    );
  });

  it("refuses a PaperFile key owned by another workspace", async () => {
    prismaMock.paperFile.findFirst.mockResolvedValue({
      objectKey: "workspaces/w2/papers/p1/files/a.pdf",
      fileName: "a.pdf",
      byteLength: 12,
      sha256: "a"
    });
    await expect(
      resolveWorkspacePdfSource({ workspaceId: "w1", paperId: "p1" })
    ).resolves.toBeNull();
  });

  it("passes an inclusive Range to S3 and streams only that body", async () => {
    getS3Config.mockReturnValue(s3Config);
    vi.mocked(getPdfObject).mockResolvedValue({
      Body: { transformToWebStream: () => webStream([10, 11, 12]) }
    } as never);

    const opened = await openWorkspacePdf({
      workspaceId: "w1",
      paperId: "p1",
      source: {
        backend: "s3",
        fileName: "a.pdf",
        byteLength: 100,
        sha256: "a",
        objectKey: "workspaces/w1/papers/p1/files/a.pdf"
      },
      range: { start: 10, end: 12 }
    });

    expect(opened?.range).toEqual({ start: 10, end: 12 });
    expect(opened?.totalLength).toBe(100);
    expect(await readAll(opened!.stream)).toEqual([10, 11, 12]);
    expect(getPdfObject).toHaveBeenCalledWith(
      expect.objectContaining({ range: "bytes=10-12" })
    );
  });

  it("returns null rather than reading when S3 is not configured", async () => {
    getS3Config.mockReturnValue(null);
    const opened = await openWorkspacePdf({
      workspaceId: "w1",
      paperId: "p1",
      source: {
        backend: "s3",
        fileName: "a.pdf",
        byteLength: 100,
        sha256: "a",
        objectKey: "workspaces/w1/papers/p1/files/a.pdf"
      }
    });
    expect(opened).toBeNull();
    expect(getPdfObject).not.toHaveBeenCalled();
  });

  it("slices a legacy Blob fallback without an S3 call", async () => {
    getS3Config.mockReturnValue(null);
    const opened = await openWorkspacePdf({
      workspaceId: "w1",
      paperId: "p1",
      source: {
        backend: "blob",
        fileName: "a.pdf",
        byteLength: 6,
        reference: "workspaces/w1/papers/p1/a.pdf",
        bytes: new Uint8Array([0, 1, 2, 3, 4, 5])
      },
      range: { start: 2, end: 4 }
    });

    expect(await readAll(opened!.stream)).toEqual([2, 3, 4]);
    expect(getPdfObject).not.toHaveBeenCalled();
  });
});
