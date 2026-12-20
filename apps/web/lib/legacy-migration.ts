import { createHash } from "node:crypto";
import { del, list } from "@vercel/blob";
import { validatePdfBytes } from "@paper-viewer/core/upload-validation";
import { prisma } from "@paper-viewer/db";
import {
  createPdfObjectKey,
  createS3Client,
  deletePdfObject,
  getPdfObject,
  listPdfObjects
} from "@paper-viewer/storage/pdf-storage";
import { getEnv, getS3Config } from "./env";
import { createLogger } from "./logging/logger";
import { LOG_EVENTS } from "./logging/types";
import {
  anonymousReadSucceeds,
  storePrivatePdf,
  verifyStoredPdfIntegrity,
  verifyStoredPdfPrivacy,
  type StoredPdf
} from "./private-storage";
import { safeFetchUrl } from "./safe-fetch-url";
import {
  CUTOVER_ISSUE_ID,
  finishCutoverMarker,
  migrationIssueId,
  observeMigrationIssue,
  resolveIssueWithEvidence,
  resolveVerifiedIssue,
  startCutoverMarker
} from "./migration-issue";

const log = createLogger({ category: "FILE_STORAGE", subsystem: "OBJECT_STORAGE" });

function maxPdfBytes(): number {
  return (getEnv().MAX_PDF_UPLOAD_MB ?? 50) * 1024 * 1024;
}

type S3ClientLike = ReturnType<typeof createS3Client>;
type S3ConfigLike = NonNullable<ReturnType<typeof getS3Config>>;

export type MigrationReport = {
  papersScanned: number;
  objectsMigrated: number;
  objectsReused: number;
  objectsRevoked: number;
  /** Ownership/bytes/verification failures. Blocks cutover completion. */
  ambiguous: number;
  /** Legacy sources kept because invalidation was deliberately disabled. */
  legacySourcesPreserved: number;
  anonymousStillSucceeds: string[];
  cutoverComplete: boolean;
};

export type LegacyMigrationOptions = {
  /** Explicit, separate gate. Never derived from anything else. */
  s3InvalidateLegacy: boolean;
  now?: () => Date;
};

function emptyReport(): MigrationReport {
  return {
    papersScanned: 0,
    objectsMigrated: 0,
    objectsReused: 0,
    objectsRevoked: 0,
    ambiguous: 0,
    legacySourcesPreserved: 0,
    anonymousStillSucceeds: [],
    cutoverComplete: false
  };
}

function pathnameFromLegacyUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    const path = decodeURIComponent(parsed.pathname).replace(/^\//, "");
    return path.startsWith("papers/") ? path : null;
  } catch {
    return null;
  }
}

/** Only a genuine Vercel Blob URL may be deleted through the Blob SDK. */
function isVercelBlobUrl(url: string): boolean {
  try {
    return new URL(url).hostname.endsWith(".blob.vercel-storage.com");
  } catch {
    return false;
  }
}

function isS3Url(url: string, s3: S3ConfigLike | null): boolean {
  if (!s3) return false;
  try {
    return new URL(url).host === new URL(s3.endpoint).host;
  } catch {
    return false;
  }
}

/**
 * A preserved public source must stay findable for the operator, but a signed
 * URL's query string can contain a credential. Keep only origin + path.
 */
function sanitizeUrlForDiagnostics(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return "<unparseable-url>";
  }
}

type Failure = { reason: string; indeterminate?: boolean | undefined };

function privacyFailure(integrity: Awaited<ReturnType<typeof verifyStoredPdfIntegrity>>, privacy: Awaited<ReturnType<typeof verifyStoredPdfPrivacy>>): Failure | null {
  if (!integrity.ok) return { reason: integrity.reason, indeterminate: integrity.indeterminate };
  if (!privacy.ok) return { reason: privacy.reason, indeterminate: privacy.indeterminate };
  return null;
}

// ---------------------------------------------------------------------------
// Blob / public legacy URL path (P1-D06c, hardened in P1-T10-C and P1-T12)
// ---------------------------------------------------------------------------

async function migrateBlobObjects(
  report: MigrationReport,
  processedPaperIds: ReadonlySet<string>
): Promise<void> {
  const token = getEnv().BLOB_READ_WRITE_TOKEN;
  if (!token) {
    log.warn(LOG_EVENTS.STORAGE_CONFIGURATION_MISSING, {
      message: "Legacy Blob objects cannot be migrated: BLOB_READ_WRITE_TOKEN is not set",
      metadata: { backend: "vercel-blob", operation: "migrateLegacyBlobObjects" }
    });
    return;
  }

  const legacy: { url: string; pathname: string }[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: "papers/", token, ...(cursor ? { cursor } : {}) });
    for (const blob of page.blobs) {
      legacy.push({ url: blob.url, pathname: blob.pathname });
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  await resolveVerifiedIssue({
    entityType: "BlobObject",
    entityId: "list",
    resolutionReason: "Blob enumeration completed"
  });

  for (const object of legacy) {
    const paperId = /^papers\/([^/]+)\//.exec(object.pathname)?.[1];
    if (!paperId) {
      await observeMigrationIssue({
        entityType: "BlobObject",
        entityId: object.pathname,
        reason: "UNRECOGNIZED_LEGACY_KEY",
        detail: "path"
      });
      report.ambiguous += 1;
      continue;
    }
    if (processedPaperIds.has(paperId)) {
      continue; // already handled through Paper.blobUrl
    }
    await migrateOne({ report, paperId, legacyUrl: object.url, legacyPathname: object.pathname, token });
  }
}

async function migrateOne(params: {
  report: MigrationReport;
  paperId: string;
  legacyUrl: string;
  legacyPathname: string | null;
  token: string;
}): Promise<void> {
  const { report, paperId, legacyUrl, legacyPathname, token } = params;

  const owners = await prisma.workspacePaper.findMany({
    where: { paperId, workspace: { deletedAt: null, status: "ACTIVE" } },
    select: { workspaceId: true }
  });
  if (owners.length === 0) {
    await observeMigrationIssue({
      entityType: "Paper",
      entityId: paperId,
      reason: "AMBIGUOUS_LEGACY_OWNER",
      detail: "no active workspace library row"
    });
    report.ambiguous += 1;
    return;
  }

  let bytes: Uint8Array | null = null;
  const maxBytes = maxPdfBytes();
  try {
    const response = await safeFetchUrl(
      legacyUrl,
      { redirect: "follow" },
      { timeoutMs: 60_000, maxResponseBytes: maxBytes }
    );
    if (response.ok) {
      bytes = new Uint8Array(await response.arrayBuffer());
    }
  } catch {
    bytes = null;
  }
  if (!bytes || bytes.byteLength === 0) {
    await observeMigrationIssue({
      entityType: "Paper",
      entityId: paperId,
      reason: "LEGACY_BYTES_UNAVAILABLE",
      detail: `legacy bytes unreadable: ${sanitizeUrlForDiagnostics(legacyUrl)}`
    });
    report.ambiguous += 1;
    return;
  }

  const validation = validatePdfBytes({ bytes, maxBytes });
  if (!validation.ok) {
    await observeMigrationIssue({
      entityType: "Paper",
      entityId: paperId,
      reason: "LEGACY_SOURCE_INVALID_PDF",
      detail: validation.reason
    });
    report.ambiguous += 1;
    return;
  }

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  let allPrivateCopiesVerified = true;

  for (const owner of owners) {
    let stored: StoredPdf;
    try {
      stored = await storePrivatePdf({ workspaceId: owner.workspaceId, paperId, sha256, bytes });
    } catch (error) {
      allPrivateCopiesVerified = false;
      await observeMigrationIssue({
        entityType: "Paper",
        entityId: `${paperId}:${owner.workspaceId}`,
        reason: "PRIVATE_DESTINATION_UNVERIFIED",
        detail: error instanceof Error ? error.message : "upload failed"
      });
      continue;
    }

    const integrity = await verifyStoredPdfIntegrity(stored, { sha256, byteLength: bytes.byteLength });
    const privacy = await verifyStoredPdfPrivacy(stored, sha256);
    const failure = privacyFailure(integrity, privacy);
    if (failure) {
      allPrivateCopiesVerified = false;
      await observeMigrationIssue({
        entityType: "Paper",
        entityId: `${paperId}:${owner.workspaceId}`,
        reason: integrity.ok ? "PRIVATE_DESTINATION_UNVERIFIED" : "PRIVATE_DESTINATION_CHECKSUM_MISMATCH",
        detail: `${failure.reason}${failure.indeterminate ? " (indeterminate)" : ""}`
      });
      continue;
    }

    // P1-T12: persist references only after the destination is verified.
    if (stored.backend === "s3") {
      await prisma.paperFile.upsert({
        where: { objectKey: stored.objectKey },
        update: { ownerWorkspaceId: owner.workspaceId, status: "ready", sha256, byteLength: bytes.byteLength },
        create: {
          paperId,
          ownerWorkspaceId: owner.workspaceId,
          objectKey: stored.objectKey,
          fileName: `${paperId}.pdf`,
          contentType: "application/pdf",
          byteLength: bytes.byteLength,
          sha256,
          status: "ready"
        }
      });
      await prisma.workspacePaper.update({
        where: { workspaceId_paperId: { workspaceId: owner.workspaceId, paperId } },
        data: { blobUrl: null }
      });
    } else {
      await prisma.workspacePaper.update({
        where: { workspaceId_paperId: { workspaceId: owner.workspaceId, paperId } },
        data: { blobUrl: stored.reference }
      });
    }
    report.objectsMigrated += 1;
  }

  if (allPrivateCopiesVerified) {
    // A stale extraction is a stale private byte cache, but only drop it once
    // every required copy exists; a partial failure must not destroy it.
    await prisma.paperFileExtract.deleteMany({ where: { paperId } });
    await resolveVerifiedIssue({
      entityType: "Paper",
      entityId: paperId,
      resolutionReason: "verified private copy for every active owning workspace"
    });
    for (const owner of owners) {
      await resolveVerifiedIssue({
        entityType: "Paper",
        entityId: `${paperId}:${owner.workspaceId}`,
        resolutionReason: "verified private copy for this workspace"
      });
    }

    // A legacy S3 source is deleted by the S3 pass, never through the Blob SDK.
    const s3 = getS3Config();
    let revocationAttempted = false;
    if (legacyPathname && isVercelBlobUrl(legacyUrl) && token) {
      await del(legacyPathname, { token });
      report.objectsRevoked += 1;
      revocationAttempted = true;
    } else if (legacyPathname && isVercelBlobUrl(legacyUrl)) {
      await observeMigrationIssue({
        entityType: "Paper",
        entityId: paperId,
        reason: "LEGACY_OBJECT_PRESERVED",
        detail: `BLOB_READ_WRITE_TOKEN unavailable; public object still at ${sanitizeUrlForDiagnostics(legacyUrl)}`
      });
      report.ambiguous += 1;
    } else if (legacyPathname && isS3Url(legacyUrl, s3)) {
      // Handled by migrateS3LegacyObject, which verifies every destination again.
    } else if (legacyPathname) {
      await observeMigrationIssue({
        entityType: "Paper",
        entityId: paperId,
        reason: "LEGACY_OBJECT_PRESERVED",
        detail: `unknown legacy storage backend; revoke manually: ${sanitizeUrlForDiagnostics(legacyUrl)}`
      });
      report.ambiguous += 1;
    }

    // Only a source we actually tried to revoke can prove that anonymous
    // access still works. A source deliberately preserved under a documented
    // gate is a separate `legacySourcesPreserved` blocker, not proof that a
    // private destination leaked.
    if (revocationAttempted && (await anonymousReadSucceeds(legacyUrl))) {
      report.anonymousStillSucceeds.push(paperId);
    }

    // Only clear the legacy pointer after verified copies exist, so a retry can
    // still find the source if a later step fails.
    await prisma.paper.updateMany({
      where: { id: paperId, blobUrl: legacyUrl },
      data: { blobUrl: null }
    });
  } else {
    await observeMigrationIssue({
      entityType: "Paper",
      entityId: paperId,
      reason: "LEGACY_OBJECT_PRESERVED",
      detail: "private destination unverified"
    });
    report.ambiguous += 1;
  }
}

// ---------------------------------------------------------------------------
// Legacy S3 byte migration (P1-T12)
// ---------------------------------------------------------------------------

async function readS3Source(
  client: S3ClientLike,
  bucket: string,
  key: string
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; reason: "missing" | "unreadable" }> {
  try {
    const object = await getPdfObject({ client, bucket, key });
    const bytes = await object.Body?.transformToByteArray();
    if (!bytes || bytes.byteLength === 0) {
      return { ok: false, reason: "missing" };
    }
    return { ok: true, bytes };
  } catch (error) {
    const name = (error as { name?: string })?.name ?? "";
    const status = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
    if (name === "NoSuchKey" || name === "NotFound" || status === 404) {
      return { ok: false, reason: "missing" };
    }
    // Never log the provider error itself: it can contain endpoint/credential
    // fragments. The caller records only the category.
    return { ok: false, reason: "unreadable" };
  }
}

async function findVerifiedExistingCopy(params: {
  paperId: string;
  workspaceId: string;
  sha256: string;
  byteLength: number;
}): Promise<string | null> {
  const files = await prisma.paperFile.findMany({
    where: {
      paperId: params.paperId,
      ownerWorkspaceId: params.workspaceId,
      objectKey: { startsWith: "workspaces/" }
    },
    select: { objectKey: true }
  });

  for (const file of files) {
    const integrity = await verifyStoredPdfIntegrity(
      { backend: "s3", objectKey: file.objectKey },
      { sha256: params.sha256, byteLength: params.byteLength }
    );
    if (!integrity.ok) continue;
    const privacy = await verifyStoredPdfPrivacy({ backend: "s3", objectKey: file.objectKey }, params.sha256);
    if (privacy.ok) return file.objectKey;
  }
  return null;
}

export async function migrateS3LegacyObject(params: {
  report: MigrationReport;
  client: S3ClientLike;
  bucket: string;
  key: string;
  invalidateLegacy: boolean;
}): Promise<void> {
  const { report, client, bucket, key, invalidateLegacy } = params;

  const paperId = /^papers\/([^/]+)\//.exec(key)?.[1];
  if (!paperId) {
    await observeMigrationIssue({
      entityType: "S3Object",
      entityId: key,
      reason: "UNRECOGNIZED_LEGACY_KEY",
      detail: "key"
    });
    report.ambiguous += 1;
    return;
  }

  const paper = await prisma.paper.findUnique({
    where: { id: paperId },
    select: { id: true, blobUrl: true }
  });
  if (!paper) {
    await observeMigrationIssue({
      entityType: "S3Object",
      entityId: key,
      reason: "LEGACY_PAPER_MISSING",
      detail: paperId
    });
    report.ambiguous += 1;
    return;
  }

  const owners = await prisma.workspacePaper.findMany({
    where: { paperId, workspace: { deletedAt: null, status: "ACTIVE" } },
    select: { workspaceId: true }
  });
  if (owners.length === 0) {
    await observeMigrationIssue({
      entityType: "S3Object",
      entityId: key,
      reason: "AMBIGUOUS_LEGACY_OWNER",
      detail: "no active workspace library row"
    });
    report.ambiguous += 1;
    return;
  }

  const source = await readS3Source(client, bucket, key);
  if (!source.ok) {
    await observeMigrationIssue({
      entityType: "S3Object",
      entityId: key,
      reason: source.reason === "missing" ? "LEGACY_SOURCE_MISSING" : "LEGACY_SOURCE_UNREADABLE",
      detail: source.reason
    });
    report.ambiguous += 1;
    return;
  }

  const validation = validatePdfBytes({ bytes: source.bytes, maxBytes: maxPdfBytes() });
  if (!validation.ok) {
    await observeMigrationIssue({
      entityType: "S3Object",
      entityId: key,
      reason: "LEGACY_SOURCE_INVALID_PDF",
      detail: validation.reason
    });
    report.ambiguous += 1;
    return;
  }

  const sha256 = createHash("sha256").update(source.bytes).digest("hex");
  const byteLength = source.bytes.byteLength;
  let allVerified = true;

  for (const owner of owners) {
    const objectKey = createPdfObjectKey({ workspaceId: owner.workspaceId, paperId, sha256 });

    // Idempotency: reuse only a copy whose bytes and privacy are re-verified.
    // A key alone is never proof of a valid private copy.
    const existing = await findVerifiedExistingCopy({
      paperId,
      workspaceId: owner.workspaceId,
      sha256,
      byteLength
    });

    if (existing) {
      await prisma.paperFile.upsert({
        where: { objectKey: existing },
        update: { status: "ready", sha256, byteLength },
        create: {
          paperId,
          ownerWorkspaceId: owner.workspaceId,
          objectKey: existing,
          fileName: `${paperId}.pdf`,
          contentType: "application/pdf",
          byteLength,
          sha256,
          status: "ready"
        }
      });
      await prisma.workspacePaper.update({
        where: { workspaceId_paperId: { workspaceId: owner.workspaceId, paperId } },
        data: { blobUrl: null }
      });
      report.objectsReused += 1;
      continue;
    }

    let stored: StoredPdf;
    try {
      stored = await storePrivatePdf({
        workspaceId: owner.workspaceId,
        paperId,
        sha256,
        bytes: source.bytes
      });
    } catch (error) {
      allVerified = false;
      await observeMigrationIssue({
        entityType: "Paper",
        entityId: `${paperId}:${owner.workspaceId}`,
        reason: "PRIVATE_DESTINATION_UNVERIFIED",
        detail: error instanceof Error ? error.message : "upload failed"
      });
      continue;
    }

    const integrity = await verifyStoredPdfIntegrity(stored, { sha256, byteLength });
    const privacy = await verifyStoredPdfPrivacy(stored, sha256);
    const failure = privacyFailure(integrity, privacy);
    if (failure) {
      allVerified = false;
      await observeMigrationIssue({
        entityType: "Paper",
        entityId: `${paperId}:${owner.workspaceId}`,
        reason: integrity.ok ? "PRIVATE_DESTINATION_UNVERIFIED" : "PRIVATE_DESTINATION_CHECKSUM_MISMATCH",
        detail: `${failure.reason}${failure.indeterminate ? " (indeterminate)" : ""}`
      });
      continue;
    }

    await prisma.paperFile.upsert({
      where: { objectKey },
      update: { ownerWorkspaceId: owner.workspaceId, status: "ready", sha256, byteLength },
      create: {
        paperId,
        ownerWorkspaceId: owner.workspaceId,
        objectKey,
        fileName: `${paperId}.pdf`,
        contentType: "application/pdf",
        byteLength,
        sha256,
        status: "ready"
      }
    });
    await prisma.workspacePaper.update({
      where: { workspaceId_paperId: { workspaceId: owner.workspaceId, paperId } },
      data: { blobUrl: null }
    });
    report.objectsMigrated += 1;
  }

  if (!allVerified) {
    await observeMigrationIssue({
      entityType: "S3Object",
      entityId: key,
      reason: "LEGACY_OBJECT_PRESERVED",
      detail: "not every required private destination verified"
    });
    report.ambiguous += 1;
    return;
  }

  // Only now is it safe to touch the extraction cache or the legacy source.
  await prisma.paperFileExtract.deleteMany({ where: { paperId } });
  await resolveVerifiedIssue({
    entityType: "S3Object",
    entityId: key,
    resolutionReason: "verified private copy for every active owning workspace"
  });
  await resolveVerifiedIssue({
    entityType: "Paper",
    entityId: paperId,
    resolutionReason: "verified private copy for every active owning workspace"
  });
  for (const owner of owners) {
    await resolveVerifiedIssue({
      entityType: "Paper",
      entityId: `${paperId}:${owner.workspaceId}`,
      resolutionReason: "verified private copy for this workspace"
    });
  }

  if (paper.blobUrl && pathnameFromLegacyUrl(paper.blobUrl) === key) {
    await prisma.paper.updateMany({ where: { id: paperId }, data: { blobUrl: null } });
  }

  if (invalidateLegacy) {
    await deletePdfObject({ client, bucket, key });
    report.objectsRevoked += 1;
    await resolveIssueWithEvidence({
      id: migrationIssueId("S3Object", key),
      allowedReasons: ["LEGACY_PUBLIC_KEY", "LEGACY_OBJECT_PRESERVED"],
      resolutionReason: "legacy object deleted after every destination was verified"
    });
  } else {
    // Safe default: the source is still public. This does not block migration
    // completion, but it does block multi-workspace enablement and the CLI
    // exits non-zero.
    await observeMigrationIssue({
      entityType: "S3Object",
      entityId: key,
      reason: "LEGACY_PUBLIC_KEY",
      detail: "invalidation disabled; operator must revoke or re-run with P1_S3_INVALIDATE_LEGACY=true"
    });
    report.legacySourcesPreserved += 1;
  }
}

async function migrateS3LegacyObjects(
  report: MigrationReport,
  invalidateLegacy: boolean
): Promise<void> {
  const s3 = getS3Config();
  if (!s3) return;
  const client = createS3Client(s3);
  const keys = await listPdfObjects({ client, bucket: s3.bucket, prefix: "papers/" });
  await resolveVerifiedIssue({
    entityType: "S3Object",
    entityId: "list",
    resolutionReason: "legacy S3 enumeration completed"
  });
  for (const key of keys) {
    try {
      await migrateS3LegacyObject({ report, client, bucket: s3.bucket, key, invalidateLegacy });
    } catch {
      // One bad object must not abort the run. The source is preserved because
      // deletion is the last step; the next run retries this key.
      await observeMigrationIssue({
        entityType: "S3Object",
        entityId: key,
        reason: "MIGRATION_FAILED",
        detail: "see operator logs"
      });
      report.ambiguous += 1;
    }
  }
}

/**
 * Audit the private prefix separately from migration. This never writes or
 * deletes; it only flags keys that cannot belong to a live workspace.
 */
async function auditPrivateS3Objects(report: MigrationReport): Promise<void> {
  const s3 = getS3Config();
  if (!s3) return;
  const client = createS3Client(s3);
  const keys = await listPdfObjects({ client, bucket: s3.bucket, prefix: "workspaces/" });
  for (const key of keys) {
    const workspaceId = /^workspaces\/([^/]+)\//.exec(key)?.[1];
    if (!workspaceId) {
      await observeMigrationIssue({
        entityType: "S3Object",
        entityId: key,
        reason: "UNRECOGNIZED_PRIVATE_KEY",
        detail: "key"
      });
      report.ambiguous += 1;
      continue;
    }
    const exists = await prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: { id: true }
    });
    if (!exists) {
      await observeMigrationIssue({
        entityType: "S3Object",
        entityId: key,
        reason: "ORPHAN_PRIVATE_OBJECT",
        detail: "key"
      });
      report.ambiguous += 1;
    }
  }
  await resolveVerifiedIssue({
    entityType: "S3Object",
    entityId: "audit",
    resolutionReason: "private prefix audit completed"
  });
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

export async function runLegacyMigration(options: LegacyMigrationOptions): Promise<MigrationReport> {
  const report = emptyReport();
  const now = options.now ?? (() => new Date());

  await startCutoverMarker(now());

  const legacyPapers = await prisma.paper.findMany({
    where: { blobUrl: { not: null } },
    select: { id: true, blobUrl: true }
  });
  report.papersScanned = legacyPapers.length;

  const processedPaperIds = new Set<string>();
  for (const paper of legacyPapers) {
    if (!paper.blobUrl) continue;
    processedPaperIds.add(paper.id);
    const pathname = pathnameFromLegacyUrl(paper.blobUrl);
    if (!pathname) {
      await observeMigrationIssue({
        entityType: "Paper",
        entityId: paper.id,
        reason: "LEGACY_PUBLIC_URL_UNRECOGNIZED",
        detail: `not a papers/ public URL: ${sanitizeUrlForDiagnostics(paper.blobUrl)}`
      });
      report.ambiguous += 1;
      continue;
    }
    try {
      await migrateOne({
        report,
        paperId: paper.id,
        legacyUrl: paper.blobUrl,
        legacyPathname: pathname,
        token: getEnv().BLOB_READ_WRITE_TOKEN ?? ""
      });
    } catch {
      await observeMigrationIssue({
        entityType: "Paper",
        entityId: paper.id,
        reason: "MIGRATION_FAILED",
        detail: "see operator logs"
      });
      report.ambiguous += 1;
    }
  }

  try {
    await migrateBlobObjects(report, processedPaperIds);
  } catch {
    await observeMigrationIssue({
      entityType: "BlobObject",
      entityId: "list",
      reason: "MIGRATION_FAILED",
      detail: "Blob enumeration failed"
    });
    report.ambiguous += 1;
  }

  try {
    await migrateS3LegacyObjects(report, options.s3InvalidateLegacy);
  } catch {
    await observeMigrationIssue({
      entityType: "S3Object",
      entityId: "list",
      reason: "MIGRATION_FAILED",
      detail: "S3 enumeration failed"
    });
    report.ambiguous += 1;
  }

  try {
    await auditPrivateS3Objects(report);
  } catch {
    await observeMigrationIssue({
      entityType: "S3Object",
      entityId: "audit",
      reason: "S3_AUDIT_FAILED",
      detail: "private prefix audit failed"
    });
    report.ambiguous += 1;
  }

  // Preserved-but-public sources are a separate confidentiality blocker; they
  // do not mean the byte migration itself failed. An issue is non-blocking only
  // when it is *solely* about a preserved public source.
  const unresolved = await prisma.migrationIssue.findMany({
    where: { resolvedAt: null, id: { not: CUTOVER_ISSUE_ID } },
    select: { reason: true, firstReason: true }
  });
  const unresolvedBlockingIssues = unresolved.filter(
    (issue) =>
      !(
        issue.reason === "LEGACY_PUBLIC_KEY" &&
        (issue.firstReason === null || issue.firstReason === "LEGACY_PUBLIC_KEY")
      )
  ).length;

  report.cutoverComplete = await finishCutoverMarker({
    ambiguous: report.ambiguous,
    anonymousStillSucceeds: report.anonymousStillSucceeds.length,
    unresolvedBlockingIssues,
    now: now()
  });

  return report;
}
