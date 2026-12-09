import { createHash } from "node:crypto";
import { del, list } from "@vercel/blob";
import { prisma } from "@paper-viewer/db";
import { getEnv, getS3Config } from "@/lib/env";
import { storePrivatePdf } from "@/lib/private-storage";
import { enqueuePaperFileProcessing } from "@/lib/documents/document-lifecycle";
import { safeFetchUrl } from "@/lib/safe-fetch-url";

const MIN_PDF_BYTES = 1024;
const PDF_MAGIC = "%PDF";

function looksLikePdf(bytes: Uint8Array, contentType: string | null): boolean {
  const hasMagic = Buffer.from(bytes.subarray(0, PDF_MAGIC.length)).toString("latin1") === PDF_MAGIC;
  if (hasMagic) {
    return true;
  }
  // Without the magic number, only trust a response header that explicitly says
  // pdf (some mirror sites forget to send the header)
  return contentType ? contentType.toLowerCase().includes("pdf") : false;
}

async function readAllBytes(body: ReadableStream<Uint8Array> | null): Promise<Uint8Array> {
  if (!body) {
    return new Uint8Array();
  }
  const reader = body.getReader();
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
  return Buffer.concat(chunks);
}

async function downloadPdf(sourceUrl: string): Promise<Uint8Array | null> {
  // P1-T03: paper.pdfUrl may originate from a user-supplied import URL or the
  // conference feed, so the download is validated, pinned and redirected only
  // through re-validated hops. safeFetchUrl never touches Next's fetch cache,
  // so the old `cache: "no-store"` is implicit.
  const res = await safeFetchUrl(
    sourceUrl,
    {
      headers: { "User-Agent": "PaperViewer/1.0" },
      redirect: "follow",
      // A hung download must fail (snapshotting is best-effort) rather than eat
      // the serverless function's whole time budget.
      signal: AbortSignal.timeout(60_000)
    },
    { timeoutMs: 60_000 }
  );
  if (!res.ok) {
    return null;
  }

  // Read chunk by chunk rather than via res.arrayBuffer(): the latter triggers
  // "Maximum call stack size exceeded" on responses of a few MB during Next dev's
  // RSC rendering and breaks the HTML stream.
  const bytes = await readAllBytes(res.body);
  if (bytes.byteLength < MIN_PDF_BYTES) {
    return null;
  }
  if (!looksLikePdf(bytes, res.headers.get("content-type"))) {
    return null;
  }
  return bytes;
}

/**
 * Resolve a stable Workspace actor for a system-triggered snapshot handoff.
 * The explicit upload/save path passes the requesting user; this fallback is
 * only for digest/scheduled callers where no human request exists.
 */
async function resolveProcessingActor(workspaceId: string): Promise<string | null> {
  const membership = await prisma.workspaceMembership.findFirst({
    where: {
      workspaceId,
      status: "ACTIVE",
      role: { in: ["owner", "admin"] }
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { userId: true }
  });
  return membership?.userId ?? null;
}

/**
 * Ensure the paper has a pinned PDF snapshot (so annotation anchors do not drift
 * when arXiv publishes an update).
 * Priority: existing snapshot (PaperFile or blobUrl) → Blob (production) →
 * S3/MinIO (local) → give up (fall back to the arXiv proxy).
 * Idempotent, so it is safe to call when the page opens.
 * The caller must first verify the paper belongs to the current workspace — this
 * function only looks data up by paperId.
 * The return value says whether the paper has a usable snapshot once the call ends.
 */
export async function ensurePdfSnapshot(
  paperId: string,
  workspaceId: string,
  actorId?: string
): Promise<boolean> {
  const paper = await prisma.paper.findUnique({
    where: { id: paperId },
    select: { arxivId: true, pdfUrl: true }
  });
  if (!paper) {
    return false;
  }
  // P1/D-06: only this workspace's private bytes count as an existing snapshot.
  const [existingFile, existingLink] = await Promise.all([
    prisma.paperFile.findFirst({
      where: { ownerWorkspaceId: workspaceId, paperId },
      select: { id: true }
    }),
    prisma.workspacePaper.findUnique({
      where: { workspaceId_paperId: { workspaceId, paperId } },
      select: { blobUrl: true }
    })
  ]);
  if (existingFile || existingLink?.blobUrl) {
    return true;
  }
  // Private objects need a workspace owner and a library association. Unsaved
  // digest papers fall back to the authenticated live proxy instead.
  if (!existingLink) {
    return false;
  }

  const sourceUrl = paper.arxivId ? `https://arxiv.org/pdf/${paper.arxivId}` : paper.pdfUrl;
  if (!sourceUrl) {
    return false;
  }

  const env = getEnv();
  const s3 = getS3Config();
  // With neither backend configured there is no point wasting a download
  if (!env.BLOB_READ_WRITE_TOKEN && !s3) {
    return false;
  }

  const bytes = await downloadPdf(sourceUrl);
  if (!bytes) {
    return false;
  }
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const stored = await storePrivatePdf({ workspaceId, paperId, sha256, bytes });

  if (stored.backend === "s3") {
    const createdFile = await prisma.paperFile.create({
      data: {
        paperId,
        ownerWorkspaceId: workspaceId,
        objectKey: stored.objectKey,
        fileName: `${paper.arxivId ?? paperId}.pdf`,
        contentType: "application/pdf",
        byteLength: bytes.byteLength,
        sha256,
        status: "ready"
      }
    });

    // T3-6 — the snapshot is a durable source of canonical bytes. Hand it to
    // the same lifecycle service as an explicit upload. A failure here does not
    // fail the snapshot; the bounded backfill remains the recovery path.
    const processingActor = actorId ?? (await resolveProcessingActor(workspaceId));
    if (processingActor) {
      await enqueuePaperFileProcessing(prisma, {
        workspaceId,
        paperId,
        paperFileId: createdFile.id,
        createdById: processingActor
      }).catch(() => undefined);
    }
  } else {
    // Private pathname, never a public URL and never the global Paper.blobUrl.
    await prisma.workspacePaper.update({
      where: { workspaceId_paperId: { workspaceId, paperId } },
      data: { blobUrl: stored.reference }
    });
  }
  return true;
}

/**
 * A snapshot of a paper no workspace has saved is only a cache: nothing anchors
 * to it, and the viewer reads the live copy without it. It is kept as long as
 * the Today page lists a digest (7 days), so a digest paper saved from there is
 * already pinned; an older one is pinned again on its next open or save.
 */
const UNSAVED_SNAPSHOT_DAYS = 7;
const SNAPSHOT_PREFIX = "papers/";
/** URLs per del() call; each one still counts against Blob's operation rate limit. */
const DELETE_BATCH = 100;

export type SnapshotBlob = { url: string; pathname: string; size: number; uploadedAt: Date };

/** The paper a blob belongs to: snapshots and uploads are both stored at papers/{paperId}/{sha256}.pdf. */
export function snapshotPaperId(pathname: string): string | null {
  return /^papers\/([^/]+)\/[^/]+\.pdf$/.exec(pathname)?.[1] ?? null;
}

/**
 * The snapshots to delete: older than the window, of a paper no workspace has
 * saved. An archived row counts as saved, since its annotations still anchor
 * to the bytes and the paper can be put back. A blob not named like a snapshot
 * is never touched.
 */
export function expiredSnapshots(
  blobs: SnapshotBlob[],
  savedPaperIds: ReadonlySet<string>,
  now: Date
): SnapshotBlob[] {
  const cutoff = now.getTime() - UNSAVED_SNAPSHOT_DAYS * 86_400_000;
  return blobs.filter((blob) => {
    const paperId = snapshotPaperId(blob.pathname);
    return paperId !== null && !savedPaperIds.has(paperId) && blob.uploadedAt.getTime() < cutoff;
  });
}

async function listSnapshots(token: string): Promise<SnapshotBlob[]> {
  const blobs: SnapshotBlob[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: SNAPSHOT_PREFIX, token, ...(cursor ? { cursor } : {}) });
    blobs.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return blobs;
}

export type PruneResult = { listed: number; deleted: number; freedBytes: number };

/**
 * Delete the expired snapshots (see expiredSnapshots). Papers let go of a URL
 * before its blob goes, so a failed delete leaves an orphan that the next run
 * lists and deletes again, never a paper pointing at a missing file.
 * Null when this deployment has no Blob store.
 */
export async function pruneSnapshots(now = new Date()): Promise<PruneResult | null> {
  const env = getEnv();
  // P1-T10-C: never prune during a legacy migration cutover. Both the pruner and
  // the migration enumerate the `papers/` prefix; deleting an object here can
  // destroy the only verified copy before it has been migrated.
  if (env.P1_LEGACY_MIGRATION_CUTOVER === "true") {
    return null;
  }
  const token = env.BLOB_READ_WRITE_TOKEN;
  if (!token) {
    return null;
  }

  const blobs = await listSnapshots(token);
  const paperIds = [...new Set(blobs.map((blob) => snapshotPaperId(blob.pathname)).filter((id) => id !== null))];
  const saved = await prisma.workspacePaper.findMany({
    where: { paperId: { in: paperIds } },
    select: { paperId: true },
    distinct: ["paperId"]
  });
  const expired = expiredSnapshots(blobs, new Set(saved.map((row) => row.paperId)), now);

  for (let start = 0; start < expired.length; start += DELETE_BATCH) {
    const urls = expired.slice(start, start + DELETE_BATCH).map((blob) => blob.url);
    await prisma.paper.updateMany({ where: { blobUrl: { in: urls } }, data: { blobUrl: null } });
    await del(urls, { token });
  }
  return {
    listed: blobs.length,
    deleted: expired.length,
    freedBytes: expired.reduce((sum, blob) => sum + blob.size, 0)
  };
}
