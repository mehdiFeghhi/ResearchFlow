import { createHash } from "node:crypto";
import { del, get, list, put } from "@vercel/blob";
import { prisma } from "@paper-viewer/db";
import {
  createPdfObjectKey,
  createS3Client,
  deletePdfObject,
  getPdfObject,
  getPdfObjectAcl,
  headPdfBucket,
  headPdfObject,
  putPdfObject
} from "@paper-viewer/storage/pdf-storage";
import { getEnv, getS3Config } from "./env";
import type { ByteRange } from "./pdf-http";
import { createLogger } from "./logging/logger";
import { LOG_EVENTS } from "./logging/types";

const log = createLogger({ category: "FILE_STORAGE", subsystem: "PDF_STORAGE" });

/**
 * P1/D-06 (approved 2026-11-22): Workspace-owned PDF bytes are PRIVATE.
 *
 * - S3/MinIO objects use the existing workspace-prefixed key and are served only
 *   through authenticated application routes; no signed URLs are persisted.
 * - Vercel Blob objects are written with `access: "private"` under a
 *   workspace-prefixed pathname. Only the opaque pathname is stored, in
 *   WorkspacePaper.blobUrl — never a public URL, never in Paper.blobUrl.
 *
 * Every reference is checked against the requesting workspace before bytes are
 * read. Legacy public URLs (http/https) are rejected outright.
 */

export type StoredPdf =
  | { backend: "s3"; objectKey: string }
  | { backend: "blob"; reference: string };

export class PrivateStorageNotConfiguredError extends Error {
  constructor() {
    super("No private storage backend configured");
    this.name = "PrivateStorageNotConfiguredError";
  }
}

export function createPrivateBlobPath(workspaceId: string, paperId: string, sha256: string): string {
  return `workspaces/${workspaceId}/papers/${paperId}/${sha256}.pdf`;
}

/**
 * Whether this deployment has a private object store. Checked before a route
 * creates any database state, so a missing backend is an actionable 503 rather
 * than an orphaned Paper row. Actual write failures are still fail-closed in
 * `storePrivatePdf`.
 */
export function isPrivateStorageConfigured(): boolean {
  if (getS3Config()) {
    return true;
  }
  return Boolean(getEnv().BLOB_READ_WRITE_TOKEN);
}


export type PrivateStorageHealth = {
  configured: boolean;
  backend: "s3" | "vercel-blob" | "none";
  reachable: boolean | null;
  latencyMs: number | null;
};

const STORAGE_HEALTH_TIMEOUT_MS = 3_000;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("storage-health-timeout")), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

/**
 * Measure actual object-storage reachability when a backend is configured.
 * Never returns error details (endpoints/credentials must not leak into Admin).
 */
export async function probePrivateStorageHealth(
  timeoutMs: number = STORAGE_HEALTH_TIMEOUT_MS
): Promise<PrivateStorageHealth> {
  const s3 = getS3Config();
  if (s3) {
    const startedAt = Date.now();
    try {
      await withTimeout(
        headPdfBucket({
          client: createS3Client(s3),
          bucket: s3.bucket,
          abortSignal: AbortSignal.timeout(timeoutMs)
        }),
        timeoutMs + 250
      );
      return { configured: true, backend: "s3", reachable: true, latencyMs: Date.now() - startedAt };
    } catch {
      return { configured: true, backend: "s3", reachable: false, latencyMs: Date.now() - startedAt };
    }
  }
  const token = getEnv().BLOB_READ_WRITE_TOKEN;
  if (token) {
    const startedAt = Date.now();
    try {
      await withTimeout(list({ limit: 1, token }), timeoutMs);
      return { configured: true, backend: "vercel-blob", reachable: true, latencyMs: Date.now() - startedAt };
    } catch {
      return { configured: true, backend: "vercel-blob", reachable: false, latencyMs: Date.now() - startedAt };
    }
  }
  return { configured: false, backend: "none", reachable: null, latencyMs: null };
}

export function assertPrivateStorageConfigured(): void {
  if (!isPrivateStorageConfigured()) {
    log.error(LOG_EVENTS.STORAGE_CONFIGURATION_MISSING, {
      message: "No private PDF storage backend is configured",
      error: new PrivateStorageNotConfiguredError(),
      metadata: { backends: ["s3", "vercel-blob"] }
    });
    throw new PrivateStorageNotConfiguredError();
  }
}

export class LegacyPublicUrlError extends Error {
  constructor() {
    super("legacy-public-url");
    this.name = "LegacyPublicUrlError";
  }
}

export class CrossWorkspaceReferenceError extends Error {
  constructor() {
    super("cross-workspace-reference");
    this.name = "CrossWorkspaceReferenceError";
  }
}

/** Reject http(s) URLs: persisted public URLs are never a storage reference. */
export function assertPrivateReference(reference: string): void {
  if (/^https?:\/\//i.test(reference)) {
    throw new LegacyPublicUrlError();
  }
  if (!/^workspaces\/[^/]+\/papers\/[^/]+\//.test(reference)) {
    throw new CrossWorkspaceReferenceError();
  }
}

export function referenceWorkspaceId(reference: string): string | null {
  const match = /^workspaces\/([^/]+)\//.exec(reference);
  return match?.[1] ?? null;
}

/** Object ownership check required before any private byte is served. */
export function assertReferenceInWorkspace(reference: string, workspaceId: string): void {
  assertPrivateReference(reference);
  if (referenceWorkspaceId(reference) !== workspaceId) {
    throw new CrossWorkspaceReferenceError();
  }
}

export type PrivacyVerification = { ok: true } | { ok: false; reason: string; indeterminate?: boolean };

/** Credential-free GET. A redirect to a public resource counts as public too. */
export async function anonymousReadSucceeds(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { method: "GET", redirect: "manual", cache: "no-store" });
    return response.ok || (response.status >= 300 && response.status < 400);
  } catch {
    return false;
  }
}

/** HTTP status of a credential-free GET, or null when the check itself failed. */
async function anonymousReadStatus(url: string): Promise<number | null> {
  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(5_000)
    });
    return response.status;
  } catch {
    return null;
  }
}

/**
 * P1-T10-C: verify the NEW private object after a write, before any legacy
 * original may be revoked. A definitive privacy failure is fatal; a provider
 * that cannot report ACLs is "indeterminate" and must be treated as a blocker
 * by the migration operator, never as proof of privacy.
 */
export async function verifyStoredPdfPrivacy(stored: StoredPdf, sha256: string): Promise<PrivacyVerification> {
  if (stored.backend === "s3") {
    const s3 = getS3Config();
    if (!s3) return { ok: false, reason: "S3 config unavailable", indeterminate: true };
    const client = createS3Client(s3);
    let head;
    try {
      head = await headPdfObject({ client, bucket: s3.bucket, key: stored.objectKey });
    } catch {
      return { ok: false, reason: "private object not readable via HeadObject", indeterminate: true };
    }
    if (!head) return { ok: false, reason: "private object missing after write" };
    try {
      const acl = await getPdfObjectAcl({ client, bucket: s3.bucket, key: stored.objectKey });
      const publicGrant = (acl.Grants ?? []).some((grant) => {
        const uri = grant.Grantee?.URI ?? "";
        return (uri.includes("AllUsers") || uri.includes("AuthenticatedUsers")) && Boolean(grant.Permission);
      });
      if (publicGrant) return { ok: false, reason: "private object has a public ACL grant" };
    } catch {
      // MinIO and several S3-compatible stores do not implement object ACLs and
      // deny `GetObjectAcl` to a least-privilege identity. Falling back to a
      // credential-free GET is a stronger practical check: a private bucket
      // must answer 401/403, while a public object is 2xx/3xx.
      const root = s3.endpoint.replace(/\/$/, "");
      const encodedKey = stored.objectKey.split("/").map(encodeURIComponent).join("/");
      const status = await anonymousReadStatus(`${root}/${encodeURIComponent(s3.bucket)}/${encodedKey}`);
      if (status === null) {
        return { ok: false, reason: "S3 ACL and anonymous read could not be verified", indeterminate: true };
      }
      if (status >= 200 && status < 400) {
        return { ok: false, reason: "private object is anonymously readable" };
      }
      if (status !== 401 && status !== 403) {
        return {
          ok: false,
          reason: `anonymous read returned unexpected HTTP ${status}`,
          indeterminate: true
        };
      }
    }
    return { ok: true };
  }

  // Blob: read back with the private token and compare the content digest,
  // then make a credential-free request to the provider URL if it is exposed.
  const workspaceId = referenceWorkspaceId(stored.reference);
  if (!workspaceId) return { ok: false, reason: "unrecognized private reference" };
  const bytes = await readBlobPdf(stored.reference, workspaceId);
  if (!bytes) return { ok: false, reason: "private object missing after write" };
  if (createHash("sha256").update(bytes).digest("hex") !== sha256) {
    return { ok: false, reason: "private object digest mismatch" };
  }
  const token = getEnv().BLOB_READ_WRITE_TOKEN;
  if (!token) return { ok: false, reason: "Blob token unavailable", indeterminate: true };
  try {
    const listed = await list({ prefix: stored.reference, token });
    const url = listed.blobs.find((blob) => blob.pathname === stored.reference)?.url;
    if (!url) return { ok: false, reason: "private object not listed", indeterminate: true };
    if (await anonymousReadSucceeds(url)) {
      return { ok: false, reason: "private object is anonymously readable" };
    }
  } catch {
    return { ok: false, reason: "Blob access configuration could not be verified", indeterminate: true };
  }
  return { ok: true };
}

export type IntegrityVerification =
  | { ok: true; byteLength: number }
  | { ok: false; reason: string; indeterminate?: boolean };

/**
 * P1-T12: prove that the bytes at a private destination are the bytes we think
 * they are. `verifyStoredPdfPrivacy` only proves access control; migration must
 * also prove content (byte count + SHA-256) before it may point metadata at the
 * object or delete a legacy source.
 *
 * An unreadable object is "indeterminate" and must be treated as a failure by
 * the migration. It is never a pass.
 */
export async function verifyStoredPdfIntegrity(
  stored: StoredPdf,
  expected: { sha256: string; byteLength?: number }
): Promise<IntegrityVerification> {
  if (stored.backend === "s3") {
    const s3 = getS3Config();
    if (!s3) return { ok: false, reason: "S3 config unavailable", indeterminate: true };
    let bytes: Uint8Array | null = null;
    try {
      const object = await getPdfObject({
        client: createS3Client(s3),
        bucket: s3.bucket,
        key: stored.objectKey
      });
      bytes = (await object.Body?.transformToByteArray()) ?? null;
    } catch {
      return { ok: false, reason: "private object not readable", indeterminate: true };
    }
    if (!bytes) return { ok: false, reason: "private object missing" };
    if (expected.byteLength !== undefined && bytes.byteLength !== expected.byteLength) {
      return { ok: false, reason: "private object byte length mismatch" };
    }
    if (createHash("sha256").update(bytes).digest("hex") !== expected.sha256) {
      return { ok: false, reason: "private object digest mismatch" };
    }
    return { ok: true, byteLength: bytes.byteLength };
  }

  const workspaceId = referenceWorkspaceId(stored.reference);
  if (!workspaceId) return { ok: false, reason: "unrecognized private reference" };
  const bytes = await readBlobPdf(stored.reference, workspaceId);
  if (!bytes) return { ok: false, reason: "private object missing" };
  if (expected.byteLength !== undefined && bytes.byteLength !== expected.byteLength) {
    return { ok: false, reason: "private object byte length mismatch" };
  }
  if (createHash("sha256").update(bytes).digest("hex") !== expected.sha256) {
    return { ok: false, reason: "private object digest mismatch" };
  }
  return { ok: true, byteLength: bytes.byteLength };
}

async function readStream(stream: ReadableStream<Uint8Array> | null): Promise<Uint8Array | null> {
  if (!stream) {
    return null;
  }
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    if (value) {
      chunks.push(value);
    }
  }
  return chunks.length > 0 ? Buffer.concat(chunks) : null;
}

/** Write bytes to private storage. The caller persists the returned reference. */
export async function storePrivatePdf(params: {
  workspaceId: string;
  paperId: string;
  sha256: string;
  bytes: Uint8Array;
}): Promise<StoredPdf> {
  const startedAt = Date.now();
  const base = {
    workspaceId: params.workspaceId,
    resourceType: "Paper",
    resourceId: params.paperId,
    operation: "storePrivatePdf",
    metadata: { byteLength: params.bytes.byteLength }
  };

  try {
    assertPrivateStorageConfigured();
    const s3 = getS3Config();
    log.info(LOG_EVENTS.STORAGE_UPLOAD_STARTED, {
      ...base,
      message: "Private PDF storage operation started",
      metadata: { ...base.metadata, backend: s3 ? "s3" : "vercel-blob" }
    });

    if (s3) {
      const objectKey = createPdfObjectKey({
        workspaceId: params.workspaceId,
        paperId: params.paperId,
        sha256: params.sha256
      });
      await putPdfObject({
        client: createS3Client(s3),
        bucket: s3.bucket,
        key: objectKey,
        body: params.bytes,
        contentType: "application/pdf"
      });
      const stored: StoredPdf = { backend: "s3", objectKey };
      await assertVerifiedPrivateCopy(stored, params.sha256, params.bytes.byteLength);
      log.info(LOG_EVENTS.STORAGE_UPLOAD_COMPLETED, {
        ...base,
        message: "Private PDF stored and verified",
        durationMs: Date.now() - startedAt,
        metadata: { ...base.metadata, backend: "s3", verified: true }
      });
      return stored;
    }

    const token = getEnv().BLOB_READ_WRITE_TOKEN;
    if (!token) {
      throw new PrivateStorageNotConfiguredError();
    }
    const reference = createPrivateBlobPath(params.workspaceId, params.paperId, params.sha256);
    await put(reference, Buffer.from(params.bytes), {
      access: "private",
      contentType: "application/pdf",
      token,
      addRandomSuffix: false,
      allowOverwrite: true,
      cacheControlMaxAge: 0
    });
    const stored: StoredPdf = { backend: "blob", reference };
    await assertVerifiedPrivateCopy(stored, params.sha256, params.bytes.byteLength);
    log.info(LOG_EVENTS.STORAGE_UPLOAD_COMPLETED, {
      ...base,
      message: "Private PDF stored and verified",
      durationMs: Date.now() - startedAt,
      metadata: { ...base.metadata, backend: "vercel-blob", verified: true }
    });
    return stored;
  } catch (error) {
    log.error(LOG_EVENTS.PRIVATE_PDF_STORAGE_FAILED, {
      ...base,
      message: "Private PDF storage operation failed",
      durationMs: Date.now() - startedAt,
      error
    });
    throw error;
  }
}

/**
 * P1-T13: every caller of storePrivatePdf (upload, arXiv download, snapshot,
 * migration) gets the same fail-closed guarantee. P1-T10-C already said an
 * indeterminate privacy check is a blocker, never a pass; before this helper,
 * only the migration re-checked, so an upload could persist a reference to an
 * unverified object.
 *
 * A failed verification throws and no caller receives a reference. The object
 * is deliberately NOT deleted: the key is content-addressed and a concurrent
 * writer may be using the same key. Retaining it is recoverable; deleting a
 * concurrent writer's object is data loss. Operators/reconciliation must
 * handle retained objects.
 */
async function assertVerifiedPrivateCopy(
  stored: StoredPdf,
  sha256: string,
  byteLength: number
): Promise<void> {
  const integrity = await verifyStoredPdfIntegrity(stored, { sha256, byteLength });
  if (!integrity.ok) {
    throw new Error(
      `Private storage integrity verification failed: ${integrity.reason}${integrity.indeterminate ? " (indeterminate)" : ""}`
    );
  }
  const privacy = await verifyStoredPdfPrivacy(stored, sha256);
  if (!privacy.ok) {
    throw new Error(
      `Private storage verification failed: ${privacy.reason}${privacy.indeterminate ? " (indeterminate)" : ""}`
    );
  }
}

export async function readS3Pdf(objectKey: string, workspaceId: string): Promise<Uint8Array | null> {
  assertReferenceInWorkspace(objectKey, workspaceId);
  const s3 = getS3Config();
  if (!s3) {
    return null;
  }
  const object = await getPdfObject({ client: createS3Client(s3), bucket: s3.bucket, key: objectKey });
  return (await object.Body?.transformToByteArray()) ?? null;
}

export async function readBlobPdf(reference: string, workspaceId: string): Promise<Uint8Array | null> {
  assertReferenceInWorkspace(reference, workspaceId);
  const token = getEnv().BLOB_READ_WRITE_TOKEN;
  if (!token) {
    return null;
  }
  const result = await get(reference, { access: "private", token, useCache: false });
  return readStream(result?.stream ?? null);
}

/**
 * Resolve and read exactly one workspace-owned PDF. Always filter by
 * ownerWorkspaceId; a bare paperId lookup would cross a tenant boundary.
 */
/**
 * T3-4a — read exactly the bytes pinned by one `DocumentVersion.paperFileId`.
 *
 * This deliberately does NOT look up the latest `PaperFile` for a paper: a
 * version's extraction provenance is only valid against the file it references.
 * The row is filtered by Workspace and Paper, and the content-addressed object
 * key is re-checked against the same Workspace before the read.
 */
export async function readPinnedPaperFileBytes(params: {
  workspaceId: string;
  paperId: string;
  paperFileId: string;
}): Promise<{ bytes: Uint8Array; fileName: string; sha256: string; byteLength: number } | null> {
  const file = await prisma.paperFile.findFirst({
    where: {
      id: params.paperFileId,
      ownerWorkspaceId: params.workspaceId,
      paperId: params.paperId
    },
    select: {
      id: true,
      objectKey: true,
      fileName: true,
      sha256: true,
      byteLength: true
    }
  });
  if (!file) return null;

  assertReferenceInWorkspace(file.objectKey, params.workspaceId);
  const bytes = await readS3Pdf(file.objectKey, params.workspaceId);
  if (!bytes) return null;

  return {
    bytes,
    fileName: file.fileName,
    sha256: file.sha256,
    byteLength: file.byteLength
  };
}

export async function readWorkspacePdf(params: {
  workspaceId: string;
  paperId: string;
}): Promise<{ bytes: Uint8Array; fileName: string } | null> {
  const startedAt = Date.now();
  const base = {
    workspaceId: params.workspaceId,
    resourceType: "Paper",
    resourceId: params.paperId,
    operation: "readWorkspacePdf"
  };

  try {
    const file = await prisma.paperFile.findFirst({
      where: { ownerWorkspaceId: params.workspaceId, paperId: params.paperId },
      orderBy: { createdAt: "desc" }
    });
    if (file) {
      const bytes = await readS3Pdf(file.objectKey, params.workspaceId);
      if (bytes) {
        log.info(LOG_EVENTS.STORAGE_DOWNLOAD_COMPLETED, {
          ...base,
          message: "Private PDF read from S3",
          durationMs: Date.now() - startedAt,
          metadata: { backend: "s3", byteLength: bytes.byteLength }
        });
        return { bytes, fileName: file.fileName };
      }
      return null;
    }

    const link = await prisma.workspacePaper.findUnique({
      where: { workspaceId_paperId: { workspaceId: params.workspaceId, paperId: params.paperId } }
    });
    if (link?.blobUrl) {
      // A legacy http(s) value is treated as "not found", never fetched.
      try {
        const bytes = await readBlobPdf(link.blobUrl, params.workspaceId);
        if (bytes) {
          log.info(LOG_EVENTS.STORAGE_DOWNLOAD_COMPLETED, {
            ...base,
            message: "Private PDF read from Blob",
            durationMs: Date.now() - startedAt,
            metadata: { backend: "vercel-blob", byteLength: bytes.byteLength }
          });
        }
        return bytes ? { bytes, fileName: `${params.paperId}.pdf` } : null;
      } catch (error) {
        if (error instanceof LegacyPublicUrlError || error instanceof CrossWorkspaceReferenceError) {
          log.warn(LOG_EVENTS.STORAGE_DOWNLOAD_FAILED, {
            ...base,
            message: "Rejected a non-private or cross-workspace storage reference",
            durationMs: Date.now() - startedAt,
            error
          });
          return null;
        }
        throw error;
      }
    }
    return null;
  } catch (error) {
    log.error(LOG_EVENTS.STORAGE_DOWNLOAD_FAILED, {
      ...base,
      message: "Private PDF read failed",
      durationMs: Date.now() - startedAt,
      error
    });
    throw error;
  }
}

/**
 * M7 — resolve the canonical source for a workspace-owned paper PDF without
 * reading its bytes. The row is always filtered by `ownerWorkspaceId`; the
 * content-addressed key is re-checked against the same workspace before it can
 * be used. A legacy Blob fallback is read once here so its length is known.
 */
export type WorkspacePdfSource =
  | {
      backend: "s3";
      fileName: string;
      byteLength: number;
      sha256: string;
      objectKey: string;
    }
  | {
      backend: "blob";
      fileName: string;
      byteLength: number;
      reference: string;
      bytes?: Uint8Array;
    };

export async function resolveWorkspacePdfSource(
  params: {
    workspaceId: string;
    paperId: string;
  },
  db: typeof prisma = prisma
): Promise<WorkspacePdfSource | null> {
  const file = await db.paperFile.findFirst({
    where: { ownerWorkspaceId: params.workspaceId, paperId: params.paperId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      objectKey: true,
      fileName: true,
      byteLength: true,
      sha256: true
    }
  });
  if (file) {
    try {
      assertReferenceInWorkspace(file.objectKey, params.workspaceId);
    } catch (error) {
      log.warn(LOG_EVENTS.STORAGE_DOWNLOAD_FAILED, {
        workspaceId: params.workspaceId,
        resourceType: "Paper",
        resourceId: params.paperId,
        operation: "resolveWorkspacePdfSource",
        message: "Rejected a non-private or cross-workspace storage reference",
        error
      });
      return null;
    }
    return {
      backend: "s3",
      fileName: file.fileName,
      byteLength: file.byteLength,
      sha256: file.sha256,
      objectKey: file.objectKey
    };
  }

  const link = await db.workspacePaper.findUnique({
    where: {
      workspaceId_paperId: { workspaceId: params.workspaceId, paperId: params.paperId }
    },
    select: { blobUrl: true }
  });
  if (!link?.blobUrl) return null;

  try {
    const bytes = await readBlobPdf(link.blobUrl, params.workspaceId);
    if (!bytes) return null;
    return {
      backend: "blob",
      fileName: `${params.paperId}.pdf`,
      byteLength: bytes.byteLength,
      reference: link.blobUrl,
      bytes
    };
  } catch (error) {
    if (
      error instanceof LegacyPublicUrlError ||
      error instanceof CrossWorkspaceReferenceError
    ) {
      log.warn(LOG_EVENTS.STORAGE_DOWNLOAD_FAILED, {
        workspaceId: params.workspaceId,
        resourceType: "Paper",
        resourceId: params.paperId,
        operation: "resolveWorkspacePdfSource",
        message: "Rejected a non-private or cross-workspace storage reference",
        error
      });
      return null;
    }
    throw error;
  }
}

export type OpenedWorkspacePdf = {
  stream: ReadableStream<Uint8Array>;
  fileName: string;
  totalLength: number;
  range?: ByteRange;
};

/**
 * M7 — open the resolved private object for delivery, optionally only one
 * inclusive byte range. Authorization and range validation happen in the
 * route before this is called; this function performs the storage read and
 * returns a web stream so a large PDF is not buffered in application memory.
 */
export async function openWorkspacePdf(params: {
  workspaceId: string;
  paperId: string;
  source: WorkspacePdfSource;
  range?: ByteRange;
}): Promise<OpenedWorkspacePdf | null> {
  const startedAt = Date.now();
  const base = {
    workspaceId: params.workspaceId,
    resourceType: "Paper",
    resourceId: params.paperId,
    operation: "openWorkspacePdf"
  };

  try {
    if (params.source.backend === "s3") {
      const s3 = getS3Config();
      if (!s3) return null;
      const object = await getPdfObject({
        client: createS3Client(s3),
        bucket: s3.bucket,
        key: params.source.objectKey,
        ...(params.range
          ? { range: `bytes=${params.range.start}-${params.range.end}` }
          : {})
      });
      const body = object.Body;
      if (!body) return null;
      log.info(LOG_EVENTS.STORAGE_DOWNLOAD_COMPLETED, {
        ...base,
        message: "Private PDF opened from S3",
        durationMs: Date.now() - startedAt,
        metadata: {
          backend: "s3",
          byteLength: params.source.byteLength,
          partial: Boolean(params.range)
        }
      });
      return {
        stream: body.transformToWebStream() as ReadableStream<Uint8Array>,
        fileName: params.source.fileName,
        totalLength: params.source.byteLength,
        ...(params.range ? { range: params.range } : {})
      };
    }

    const bytes =
      params.source.bytes ??
      (await readBlobPdf(params.source.reference, params.workspaceId));
    if (!bytes) return null;
    const slice = params.range
      ? bytes.subarray(params.range.start, params.range.end + 1)
      : bytes;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(slice);
        controller.close();
      }
    });
    log.info(LOG_EVENTS.STORAGE_DOWNLOAD_COMPLETED, {
      ...base,
      message: "Private PDF opened from Blob",
      durationMs: Date.now() - startedAt,
      metadata: {
        backend: "vercel-blob",
        byteLength: bytes.byteLength,
        partial: Boolean(params.range)
      }
    });
    return {
      stream,
      fileName: params.source.fileName,
      totalLength: bytes.byteLength,
      ...(params.range ? { range: params.range } : {})
    };
  } catch (error) {
    log.error(LOG_EVENTS.STORAGE_DOWNLOAD_FAILED, {
      ...base,
      message: "Private PDF open failed",
      durationMs: Date.now() - startedAt,
      error
    });
    throw error;
  }
}

export async function deletePrivatePdf(stored: StoredPdf): Promise<void> {
  if (stored.backend === "s3") {
    const s3 = getS3Config();
    if (s3) {
      await deletePdfObject({ client: createS3Client(s3), bucket: s3.bucket, key: stored.objectKey });
      log.info(LOG_EVENTS.STORAGE_OBJECT_DELETED, {
        message: "Private PDF object deleted",
        operation: "deletePrivatePdf",
        metadata: { backend: "s3" }
      });
    }
    return;
  }
  assertPrivateReference(stored.reference);
  const token = getEnv().BLOB_READ_WRITE_TOKEN;
  if (token) {
    await del(stored.reference, { token });
    log.info(LOG_EVENTS.STORAGE_OBJECT_DELETED, {
      message: "Private PDF object deleted",
      operation: "deletePrivatePdf",
      metadata: { backend: "vercel-blob" }
    });
  }
}
