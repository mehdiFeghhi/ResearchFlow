import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakePrisma } from "./test-support/migration-fake";

const fake = createFakePrisma();

const storageMock = {
  createPdfObjectKey: (input: { workspaceId: string; paperId: string; sha256: string }) =>
    `workspaces/${input.workspaceId}/papers/${input.paperId}/files/${input.sha256}.pdf`,
  createS3Client: vi.fn(() => ({})),
  getPdfObject: vi.fn(async (args: { key: string }) => {
    if (fake.state.sourceUnreadable) {
      const error = new Error("access denied");
      (error as { name: string }).name = "AccessDenied";
      throw error;
    }
    const bytes = fake.state.s3Objects.get(args.key);
    if (!bytes) {
      const error = new Error("missing");
      (error as { name: string }).name = "NoSuchKey";
      throw error;
    }
    return { Body: { transformToByteArray: async () => bytes } };
  }),
  listPdfObjects: vi.fn(async (args: { prefix: string }) =>
    fake.state.s3Keys.filter((key) => key.startsWith(args.prefix))
  ),
  deletePdfObject: vi.fn(async (args: { key: string }) => {
    fake.state.s3Objects.delete(args.key);
    fake.state.s3Keys = fake.state.s3Keys.filter((key) => key !== args.key);
    fake.state.calls.deletePdfObject.push(args.key);
  }),
  headPdfObject: vi.fn(),
  getPdfObjectAcl: vi.fn(),
  putPdfObject: vi.fn()
};

const storePrivatePdf = vi.fn(
  async (args: { workspaceId: string; paperId: string; sha256: string; bytes: Uint8Array }) => {
    const failure = fake.state.storeFailure;
    if (failure && (!failure.workspaceId || failure.workspaceId === args.workspaceId)) {
      throw failure.error;
    }
    if (!fake.state.s3Config) {
      const reference = `workspaces/${args.workspaceId}/papers/${args.paperId}/${args.sha256}.pdf`;
      fake.state.privateBlobBytes.set(reference, args.bytes);
      fake.state.calls.storePrivatePdf.push({
        workspaceId: args.workspaceId,
        paperId: args.paperId,
        objectKey: reference
      });
      return { backend: "blob" as const, reference };
    }
    const objectKey = storageMock.createPdfObjectKey(args);
    fake.state.s3Objects.set(objectKey, args.bytes);
    if (!fake.state.s3Keys.includes(objectKey)) {
      fake.state.s3Keys.push(objectKey);
    }
    fake.state.calls.storePrivatePdf.push({
      workspaceId: args.workspaceId,
      paperId: args.paperId,
      objectKey
    });
    return { backend: "s3" as const, objectKey };
  }
);

const verifyStoredPdfIntegrity = vi.fn(
  async (
    stored: { objectKey?: string; reference?: string },
    expected: { sha256: string; byteLength?: number }
  ) => {
    if (fake.state.integrityOverride) return fake.state.integrityOverride;
    const key = stored.objectKey ?? stored.reference ?? "";
    const bytes = fake.state.s3Objects.get(key) ?? fake.state.privateBlobBytes.get(key);
    if (!bytes) return { ok: false, reason: "private object missing" };
    if (expected.byteLength !== undefined && bytes.byteLength !== expected.byteLength) {
      return { ok: false, reason: "private object byte length mismatch" };
    }
    if (createHash("sha256").update(bytes).digest("hex") !== expected.sha256) {
      return { ok: false, reason: "private object digest mismatch" };
    }
    return { ok: true, byteLength: bytes.byteLength };
  }
);

const verifyStoredPdfPrivacy = vi.fn(async (stored: { objectKey?: string; reference?: string }) => {
  const failure = fake.state.privacyFailure;
  if (failure) {
    const key = stored.objectKey ?? stored.reference ?? "";
    if (!failure.keyIncludes || key.includes(failure.keyIncludes)) {
      return { ok: false, reason: failure.reason, indeterminate: failure.indeterminate };
    }
  }
  return { ok: true };
});

const anonymousReadSucceeds = vi.fn(async () => fake.state.anonymousReads);
const getS3Config = vi.fn(() => fake.state.s3Config);
const getEnv = vi.fn(() => ({ BLOB_READ_WRITE_TOKEN: fake.state.blobToken }));

const blobList = vi.fn(async (args: { prefix: string }) => ({
  blobs: fake.state.blobObjects
    .filter((blob) => blob.pathname.startsWith(args.prefix))
    .map((blob) => ({ url: blob.url, pathname: blob.pathname })),
  hasMore: false
}));
const blobDel = vi.fn(async (pathname: string) => {
  fake.state.blobObjects = fake.state.blobObjects.filter(
    (blob) => blob.pathname !== pathname && blob.url !== pathname
  );
});

const safeFetchUrl = vi.fn(async () => {
  const response = fake.state.fetchResponse;
  if (!response) throw new Error("network");
  return {
    ok: response.ok,
    arrayBuffer: async () => response.bytes ?? new Uint8Array()
  };
});

vi.mock("@paper-viewer/db", () => ({ prisma: fake.prisma }));
vi.mock("@paper-viewer/storage/pdf-storage", () => storageMock);
vi.mock("@vercel/blob", () => ({ del: blobDel, list: blobList, get: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/private-storage", () => ({
  storePrivatePdf,
  verifyStoredPdfIntegrity,
  verifyStoredPdfPrivacy,
  anonymousReadSucceeds
}));
vi.mock("@/lib/env", () => ({ getS3Config, getEnv }));
vi.mock("@/lib/safe-fetch-url", () => ({ safeFetchUrl }));

const { runLegacyMigration } = await import("./legacy-migration");

const s3Config = {
  endpoint: "https://s3.example.invalid",
  region: "us-east-1",
  accessKeyId: "test",
  secretAccessKey: "test",
  bucket: "test-bucket",
  forcePathStyle: true
};

function addPaper(id: string, blobUrl: string | null = null) {
  fake.state.papers.push({ id, blobUrl });
}

function addOwner(paperId: string, workspaceId: string, active = true) {
  fake.state.workspacePapers.push({ paperId, workspaceId, active, blobUrl: null });
  fake.state.workspaces.add(workspaceId);
}

function addS3Object(key: string, bytes: Uint8Array) {
  fake.state.s3Objects.set(key, bytes);
  fake.state.s3Keys.push(key);
}

function addExistingFile(params: {
  paperId: string;
  workspaceId: string;
  objectKey: string;
  bytes: Uint8Array;
}) {
  fake.state.files.push({
    paperId: params.paperId,
    ownerWorkspaceId: params.workspaceId,
    objectKey: params.objectKey,
    fileName: `${params.paperId}.pdf`,
    contentType: "application/pdf",
    byteLength: params.bytes.byteLength,
    sha256: createHash("sha256").update(params.bytes).digest("hex"),
    status: "ready"
  });
}

function issue(id: string) {
  return fake.state.issues.get(id);
}

function issuesByReason(reason: string) {
  return [...fake.state.issues.values()].filter((row) => row.reason === reason);
}

function bytesOf(text: string) {
  return new TextEncoder().encode(`%PDF-1.7 ${text}`);
}

beforeEach(() => {
  fake.reset();
  vi.clearAllMocks();
  fake.state.s3Config = { ...s3Config };
  fake.state.blobToken = "blob-token";
});

describe("legacy S3 byte migration (P1-T12)", () => {
  it("migrates a single-owner object into a workspace-scoped private destination", async () => {
    const bytes = bytesOf("single");
    addPaper("p1");
    addOwner("p1", "w1");
    addS3Object("papers/p1/legacy.pdf", bytes);

    const report = await runLegacyMigration({ s3InvalidateLegacy: false });

    expect(report).toMatchObject({
      objectsMigrated: 1,
      objectsReused: 0,
      objectsRevoked: 0,
      ambiguous: 0,
      legacySourcesPreserved: 1,
      cutoverComplete: true
    });
    expect(fake.state.calls.storePrivatePdf).toEqual([
      {
        workspaceId: "w1",
        paperId: "p1",
        objectKey: `workspaces/w1/papers/p1/files/${createHash("sha256").update(bytes).digest("hex")}.pdf`
      }
    ]);
    expect(fake.state.files).toHaveLength(1);
    expect(fake.state.files[0]).toMatchObject({
      paperId: "p1",
      ownerWorkspaceId: "w1",
      status: "ready",
      sha256: createHash("sha256").update(bytes).digest("hex")
    });
    // Safe default: the source is preserved and flagged, never deleted.
    expect(fake.state.s3Objects.has("papers/p1/legacy.pdf")).toBe(true);
    expect(issuesByReason("LEGACY_PUBLIC_KEY")).toHaveLength(1);
  });

  it("creates one isolated copy per valid owner for a multi-workspace paper", async () => {
    addPaper("p1");
    addOwner("p1", "w1");
    addOwner("p1", "w2");
    addS3Object("papers/p1/legacy.pdf", bytesOf("multi"));

    const report = await runLegacyMigration({ s3InvalidateLegacy: false });

    expect(report.objectsMigrated).toBe(2);
    expect(fake.state.calls.storePrivatePdf.map((call) => call.workspaceId).sort()).toEqual(["w1", "w2"]);
    expect(fake.state.files.map((file) => file.ownerWorkspaceId).sort()).toEqual(["w1", "w2"]);
    expect(new Set(fake.state.files.map((file) => file.objectKey)).size).toBe(2);
  });

  it("preserves an object with no valid owner and records an actionable issue", async () => {
    addPaper("p1");
    addS3Object("papers/p1/legacy.pdf", bytesOf("orphan"));

    const report = await runLegacyMigration({ s3InvalidateLegacy: false });

    expect(report.ambiguous).toBe(1);
    expect(report.objectsMigrated).toBe(0);
    expect(fake.state.calls.storePrivatePdf).toHaveLength(0);
    expect(fake.state.files).toHaveLength(0);
    expect(fake.state.s3Objects.has("papers/p1/legacy.pdf")).toBe(true);
    expect(issue("s3object-papers/p1/legacy.pdf")).toMatchObject({
      reason: "AMBIGUOUS_LEGACY_OWNER",
      resolvedAt: null
    });
  });

  it("treats a legacy key whose Paper row is missing as ambiguous", async () => {
    addS3Object("papers/ghost/legacy.pdf", bytesOf("ghost"));

    const report = await runLegacyMigration({ s3InvalidateLegacy: false });

    expect(report.ambiguous).toBe(1);
    expect(issue("s3object-papers/ghost/legacy.pdf")?.reason).toBe("LEGACY_PAPER_MISSING");
    expect(fake.state.calls.storePrivatePdf).toHaveLength(0);
  });

  it("handles a missing source object without creating a destination", async () => {
    addPaper("p1");
    addOwner("p1", "w1");
    fake.state.s3Keys.push("papers/p1/legacy.pdf");

    const report = await runLegacyMigration({ s3InvalidateLegacy: false });

    expect(report.ambiguous).toBe(1);
    expect(issue("s3object-papers/p1/legacy.pdf")?.reason).toBe("LEGACY_SOURCE_MISSING");
    expect(fake.state.calls.storePrivatePdf).toHaveLength(0);
  });

  it("handles a provider read failure as unreadable, not as success", async () => {
    addPaper("p1");
    addOwner("p1", "w1");
    addS3Object("papers/p1/legacy.pdf", bytesOf("denied"));
    fake.state.sourceUnreadable = true;

    const report = await runLegacyMigration({ s3InvalidateLegacy: false });

    expect(report.ambiguous).toBe(1);
    expect(issue("s3object-papers/p1/legacy.pdf")?.reason).toBe("LEGACY_SOURCE_UNREADABLE");
    expect(fake.state.calls.storePrivatePdf).toHaveLength(0);
  });

  it("rejects an S3 legacy source with non-PDF bytes and preserves it", async () => {
    addPaper("p1");
    addOwner("p1", "w1");
    const html = new TextEncoder().encode("<!doctype html><html>not a pdf</html>");
    addS3Object("papers/p1/legacy.pdf", html);

    const report = await runLegacyMigration({ s3InvalidateLegacy: true });

    expect(report.ambiguous).toBe(1);
    expect(report.objectsMigrated).toBe(0);
    expect(fake.state.calls.storePrivatePdf).toHaveLength(0);
    expect(fake.state.calls.deletePdfObject).toHaveLength(0);
    expect(fake.state.files).toHaveLength(0);
    expect(fake.state.s3Objects.has("papers/p1/legacy.pdf")).toBe(true);
    expect(issue("s3object-papers/p1/legacy.pdf")).toMatchObject({
      reason: "LEGACY_SOURCE_INVALID_PDF",
      resolvedAt: null
    });
  });

  it("rejects a malformed S3 legacy PDF header without persisting it", async () => {
    addPaper("p1");
    addOwner("p1", "w1");
    addS3Object("papers/p1/legacy.pdf", new TextEncoder().encode("%PDF-x.y body"));

    const report = await runLegacyMigration({ s3InvalidateLegacy: false });

    expect(report.ambiguous).toBe(1);
    expect(fake.state.calls.storePrivatePdf).toHaveLength(0);
    expect(issue("s3object-papers/p1/legacy.pdf")?.reason).toBe("LEGACY_SOURCE_INVALID_PDF");
  });

  it("records a destination upload failure and preserves the source", async () => {
    addPaper("p1");
    addOwner("p1", "w1");
    addS3Object("papers/p1/legacy.pdf", bytesOf("upload-fail"));
    fake.state.storeFailure = { workspaceId: "w1", error: new Error("upload failed") };

    const report = await runLegacyMigration({ s3InvalidateLegacy: false });

    expect(report.ambiguous).toBe(1);
    expect(fake.state.files).toHaveLength(0);
    expect(fake.state.s3Objects.has("papers/p1/legacy.pdf")).toBe(true);
    expect(issuesByReason("PRIVATE_DESTINATION_UNVERIFIED")).toHaveLength(1);
    expect(issuesByReason("LEGACY_OBJECT_PRESERVED")).toHaveLength(1);
  });

  it("rejects a destination whose checksum does not match", async () => {
    addPaper("p1");
    addOwner("p1", "w1");
    addS3Object("papers/p1/legacy.pdf", bytesOf("checksum"));
    fake.state.integrityOverride = { ok: false, reason: "private object digest mismatch" };

    const report = await runLegacyMigration({ s3InvalidateLegacy: false });

    expect(report.ambiguous).toBe(1);
    expect(fake.state.files).toHaveLength(0);
    expect(issuesByReason("PRIVATE_DESTINATION_CHECKSUM_MISMATCH")).toHaveLength(1);
  });

  it("treats a definitive privacy failure as a blocker", async () => {
    addPaper("p1");
    addOwner("p1", "w1");
    addS3Object("papers/p1/legacy.pdf", bytesOf("public-acl"));
    fake.state.privacyFailure = { reason: "private object has a public ACL grant" };

    const report = await runLegacyMigration({ s3InvalidateLegacy: false });

    expect(report.ambiguous).toBe(1);
    expect(fake.state.files).toHaveLength(0);
    expect(issuesByReason("PRIVATE_DESTINATION_UNVERIFIED")[0]?.detail).toContain("public ACL");
  });

  it("treats indeterminate verification as failure, never as privacy", async () => {
    addPaper("p1");
    addOwner("p1", "w1");
    addS3Object("papers/p1/legacy.pdf", bytesOf("indeterminate"));
    fake.state.privacyFailure = {
      reason: "S3 ACL could not be verified",
      indeterminate: true
    };

    const report = await runLegacyMigration({ s3InvalidateLegacy: false });

    expect(report.ambiguous).toBe(1);
    expect(fake.state.files).toHaveLength(0);
    expect(issuesByReason("PRIVATE_DESTINATION_UNVERIFIED")[0]?.detail).toContain("(indeterminate)");
  });

  it("reuses an existing destination only after re-verifying its bytes and privacy", async () => {
    const bytes = bytesOf("existing-valid");
    const sha = createHash("sha256").update(bytes).digest("hex");
    const objectKey = `workspaces/w1/papers/p1/files/${sha}.pdf`;
    addPaper("p1");
    addOwner("p1", "w1");
    addS3Object("papers/p1/legacy.pdf", bytes);
    fake.state.s3Objects.set(objectKey, bytes);
    fake.state.s3Keys.push(objectKey);
    addExistingFile({ paperId: "p1", workspaceId: "w1", objectKey, bytes });

    const report = await runLegacyMigration({ s3InvalidateLegacy: false });

    expect(report.objectsReused).toBe(1);
    expect(report.objectsMigrated).toBe(0);
    expect(fake.state.calls.storePrivatePdf).toHaveLength(0);
  });

  it("rewrites an existing destination whose bytes are invalid", async () => {
    const bytes = bytesOf("existing-invalid");
    const sha = createHash("sha256").update(bytes).digest("hex");
    const objectKey = `workspaces/w1/papers/p1/files/${sha}.pdf`;
    addPaper("p1");
    addOwner("p1", "w1");
    addS3Object("papers/p1/legacy.pdf", bytes);
    fake.state.s3Objects.set(objectKey, bytesOf("corrupt"));
    fake.state.s3Keys.push(objectKey);
    addExistingFile({ paperId: "p1", workspaceId: "w1", objectKey, bytes });

    const report = await runLegacyMigration({ s3InvalidateLegacy: false });

    expect(report.objectsMigrated).toBe(1);
    expect(report.objectsReused).toBe(0);
    expect(fake.state.calls.storePrivatePdf).toHaveLength(1);
  });

  it("isolates a partial success across owners and preserves the source", async () => {
    addPaper("p1");
    addOwner("p1", "w1");
    addOwner("p1", "w2");
    addS3Object("papers/p1/legacy.pdf", bytesOf("partial"));
    fake.state.storeFailure = { workspaceId: "w2", error: new Error("w2 unavailable") };

    const report = await runLegacyMigration({ s3InvalidateLegacy: true });

    expect(report.objectsMigrated).toBe(1);
    expect(report.ambiguous).toBe(1);
    expect(fake.state.files.map((file) => file.ownerWorkspaceId)).toEqual(["w1"]);
    expect(fake.state.calls.deletePdfObject).toHaveLength(0);
    expect(fake.state.s3Objects.has("papers/p1/legacy.pdf")).toBe(true);
  });

  it("retries after a partial failure, reuses the good copy, and only then deletes the source", async () => {
    addPaper("p1");
    addOwner("p1", "w1");
    addOwner("p1", "w2");
    addS3Object("papers/p1/legacy.pdf", bytesOf("retry"));
    fake.state.storeFailure = { workspaceId: "w2", error: new Error("w2 unavailable") };

    const first = await runLegacyMigration({ s3InvalidateLegacy: true });
    expect(first.cutoverComplete).toBe(false);
    expect(fake.state.calls.deletePdfObject).toHaveLength(0);

    fake.state.storeFailure = null;
    const second = await runLegacyMigration({ s3InvalidateLegacy: true });

    expect(second.objectsReused).toBe(1);
    expect(second.objectsMigrated).toBe(1);
    expect(second.ambiguous).toBe(0);
    expect(second.cutoverComplete).toBe(true);
    expect(fake.state.calls.deletePdfObject).toEqual(["papers/p1/legacy.pdf"]);
    expect(fake.state.s3Objects.has("papers/p1/legacy.pdf")).toBe(false);
    // The previously unresolved destination failure is closed by evidence.
    expect(issue("paper-p1:w2")?.resolvedAt).toBeInstanceOf(Date);
    expect(issue("s3object-papers/p1/legacy.pdf")?.resolvedAt).toBeInstanceOf(Date);
  });

  it("is idempotent on a repeated run: no duplicate objects and no repeated uploads", async () => {
    addPaper("p1");
    addOwner("p1", "w1");
    addS3Object("papers/p1/legacy.pdf", bytesOf("idempotent"));

    const first = await runLegacyMigration({ s3InvalidateLegacy: false });
    const second = await runLegacyMigration({ s3InvalidateLegacy: false });

    expect(first.objectsMigrated).toBe(1);
    expect(second.objectsMigrated).toBe(0);
    expect(second.objectsReused).toBe(1);
    expect(fake.state.calls.storePrivatePdf).toHaveLength(1);
    expect(fake.state.files).toHaveLength(1);
    expect(fake.state.s3Keys.filter((key) => key.startsWith("workspaces/"))).toHaveLength(1);
    expect(second.cutoverComplete).toBe(true);
  });

  it("never auto-resolves an ambiguous owner on a later run", async () => {
    addPaper("p1");
    addS3Object("papers/p1/legacy.pdf", bytesOf("orphan-repeat"));

    await runLegacyMigration({ s3InvalidateLegacy: false });
    const second = await runLegacyMigration({ s3InvalidateLegacy: false });

    const row = issue("s3object-papers/p1/legacy.pdf");
    expect(second.ambiguous).toBe(1);
    expect(row).toMatchObject({
      reason: "AMBIGUOUS_LEGACY_OWNER",
      firstReason: "AMBIGUOUS_LEGACY_OWNER",
      observationCount: 2,
      resolvedAt: null
    });
    expect(fake.state.files).toHaveLength(0);
  });

  it("deletes the source only when invalidation is explicitly enabled and every copy verified", async () => {
    addPaper("p1");
    addOwner("p1", "w1");
    addS3Object("papers/p1/legacy.pdf", bytesOf("invalidate"));

    const report = await runLegacyMigration({ s3InvalidateLegacy: true });

    expect(report.objectsRevoked).toBe(1);
    expect(report.legacySourcesPreserved).toBe(0);
    expect(report.ambiguous).toBe(0);
    expect(fake.state.calls.deletePdfObject).toEqual(["papers/p1/legacy.pdf"]);
    expect(fake.state.s3Objects.has("papers/p1/legacy.pdf")).toBe(false);
  });

  it("never deletes a source when invalidation is disabled, even after full success", async () => {
    addPaper("p1");
    addOwner("p1", "w1");
    addS3Object("papers/p1/legacy.pdf", bytesOf("keep"));

    const report = await runLegacyMigration({ s3InvalidateLegacy: false });

    expect(report.objectsRevoked).toBe(0);
    expect(report.legacySourcesPreserved).toBe(1);
    expect(fake.state.calls.deletePdfObject).toHaveLength(0);
    expect(fake.state.s3Objects.has("papers/p1/legacy.pdf")).toBe(true);
  });
});

describe("legacy Blob regression (P1-D06c behaviour preserved)", () => {
  it("migrates a genuine Vercel Blob URL, verifies the copy, then revokes the public object", async () => {
    fake.state.s3Config = null;
    const bytes = bytesOf("blob");
    addPaper("p1", "https://store.public.blob.vercel-storage.com/papers/p1/legacy.pdf");
    addOwner("p1", "w1");
    fake.state.blobObjects.push({
      url: "https://store.public.blob.vercel-storage.com/papers/p1/legacy.pdf",
      pathname: "papers/p1/legacy.pdf"
    });
    fake.state.fetchResponse = { ok: true, bytes };

    const report = await runLegacyMigration({ s3InvalidateLegacy: false });

    expect(report.objectsMigrated).toBe(1);
    expect(report.objectsRevoked).toBe(1);
    expect(report.ambiguous).toBe(0);
    expect(fake.state.calls.storePrivatePdf).toHaveLength(1);
    expect(blobDel).toHaveBeenCalledWith("papers/p1/legacy.pdf", { token: "blob-token" });
    expect(fake.state.papers[0]?.blobUrl).toBeNull();
  });

  it("keeps the legacy URL and revokes nothing when the private copy fails verification", async () => {
    const bytes = bytesOf("blob-invalid");
    const legacyUrl = "https://store.public.blob.vercel-storage.com/papers/p1/legacy.pdf";
    addPaper("p1", legacyUrl);
    addOwner("p1", "w1");
    fake.state.blobObjects.push({ url: legacyUrl, pathname: "papers/p1/legacy.pdf" });
    fake.state.fetchResponse = { ok: true, bytes };
    fake.state.integrityOverride = { ok: false, reason: "private object digest mismatch" };

    const report = await runLegacyMigration({ s3InvalidateLegacy: false });

    expect(report.ambiguous).toBe(1);
    expect(report.objectsMigrated).toBe(0);
    expect(fake.state.papers[0]?.blobUrl).toBe(legacyUrl);
    expect(blobDel).not.toHaveBeenCalled();
    expect(issuesByReason("PRIVATE_DESTINATION_CHECKSUM_MISMATCH")).toHaveLength(1);
  });

  it("rejects a legacy Blob source with non-PDF bytes and keeps the public URL", async () => {
    const legacyUrl = "https://store.public.blob.vercel-storage.com/papers/p1/legacy.pdf";
    addPaper("p1", legacyUrl);
    addOwner("p1", "w1");
    fake.state.blobObjects.push({ url: legacyUrl, pathname: "papers/p1/legacy.pdf" });
    fake.state.fetchResponse = {
      ok: true,
      bytes: new TextEncoder().encode("<!doctype html><html>not a pdf</html>")
    };

    const report = await runLegacyMigration({ s3InvalidateLegacy: false });

    expect(report.ambiguous).toBe(1);
    expect(report.objectsMigrated).toBe(0);
    expect(fake.state.calls.storePrivatePdf).toHaveLength(0);
    expect(fake.state.papers[0]?.blobUrl).toBe(legacyUrl);
    expect(blobDel).not.toHaveBeenCalled();
    expect(issue("paper-p1")).toMatchObject({
      reason: "LEGACY_SOURCE_INVALID_PDF",
      resolvedAt: null
    });
  });

  it("does not treat a preserved S3 source as an anonymous private leak", async () => {
    const url = "https://s3.example.invalid/papers/p1/legacy.pdf";
    addPaper("p1", url);
    addOwner("p1", "w1");
    addS3Object("papers/p1/legacy.pdf", bytesOf("preserved-s3"));
    fake.state.fetchResponse = { ok: true, bytes: bytesOf("preserved-s3") };
    fake.state.anonymousReads = true;

    const report = await runLegacyMigration({ s3InvalidateLegacy: false });

    // The legacy source is deliberately preserved, which blocks enablement and
    // makes the CLI exit non-zero — but it proves nothing about the private copy.
    expect(report.legacySourcesPreserved).toBe(1);
    expect(report.anonymousStillSucceeds).toEqual([]);
    expect(report.cutoverComplete).toBe(true);
    expect(anonymousReadSucceeds).not.toHaveBeenCalled();
  });

  it("verifies anonymous denial after it actually revoked a public Blob source", async () => {
    const url = "https://store.public.blob.vercel-storage.com/papers/p1/legacy.pdf";
    addPaper("p1", url);
    addOwner("p1", "w1");
    fake.state.blobObjects.push({ url, pathname: "papers/p1/legacy.pdf" });
    fake.state.fetchResponse = { ok: true, bytes: bytesOf("revoked") };
    fake.state.anonymousReads = true;

    const report = await runLegacyMigration({ s3InvalidateLegacy: false });

    expect(report.objectsRevoked).toBe(1);
    expect(report.anonymousStillSucceeds).toEqual(["p1"]);
    expect(report.cutoverComplete).toBe(false);
  });

  it("preserves a Vercel Blob source when no Blob token is available to revoke it", async () => {
    const bytes = bytesOf("no-token");
    addPaper("p1", "https://store.public.blob.vercel-storage.com/papers/p1/legacy.pdf");
    addOwner("p1", "w1");
    fake.state.blobToken = undefined;
    fake.state.fetchResponse = { ok: true, bytes };

    const report = await runLegacyMigration({ s3InvalidateLegacy: false });

    expect(report.objectsMigrated).toBe(1);
    expect(report.objectsRevoked).toBe(0);
    expect(report.ambiguous).toBe(1);
    expect(blobDel).not.toHaveBeenCalled();
    expect(issuesByReason("LEGACY_OBJECT_PRESERVED")[0]?.detail).toContain("BLOB_READ_WRITE_TOKEN");
  });

  it("preserves an unknown legacy backend instead of deleting through the Blob SDK", async () => {
    fake.state.s3Config = null;
    const bytes = bytesOf("unknown");
    addPaper("p1", "https://blob.example.invalid/papers/p1/legacy.pdf");
    addOwner("p1", "w1");
    fake.state.fetchResponse = { ok: true, bytes };

    const report = await runLegacyMigration({ s3InvalidateLegacy: false });

    expect(report.objectsMigrated).toBe(1);
    expect(report.objectsRevoked).toBe(0);
    expect(report.ambiguous).toBe(1);
    expect(blobDel).not.toHaveBeenCalled();
    expect(issuesByReason("LEGACY_OBJECT_PRESERVED")).toHaveLength(1);
  });
});
