import { prisma } from "@paper-viewer/db";
import type { PrismaClient } from "@prisma/client";
import {
  canReadLibraryResourceForPaper,
  resolveLibraryResourceAccessForPaper
} from "./library-access";

/**
 * Whether a user may see a paper.
 *
 * Saved WorkspacePaper rows are authoritative Library resources and must pass
 * the L1a-03 resolver. Digest/catalog preview remains available only when no
 * WorkspacePaper exists. A saved paper with a missing LibraryResource fails
 * closed; callers must not fall back after a catalog-row miss.
 *
 * The optional client lets retrieval and tests inject a database client.
 */
export async function canAccessPaperForUser(
  userId: string,
  workspaceId: string,
  paperId: string,
  db: PrismaClient = prisma
): Promise<boolean> {
  const saved = await db.workspacePaper.findUnique({
    where: { workspaceId_paperId: { workspaceId, paperId } },
    select: { workspaceId: true }
  });
  if (saved) {
    return canReadLibraryResourceForPaper(userId, workspaceId, paperId, db);
  }
  const digest = await db.dailyDigest.findFirst({
    where: { workspaceId, paperIds: { has: paperId } },
    select: { id: true }
  });
  if (digest) {
    return true;
  }
  const shared = await db.paper.findFirst({
    where: {
      id: paperId,
      OR: [{ conferenceEntries: { some: {} } }, { researcherPapers: { some: {} } }]
    },
    select: { id: true }
  });
  return shared !== null;
}

/**
 * Narrow check for features that operate on the workspace's saved library.
 *
 * Embedding tasks load a WorkspacePaper row in the worker, so creation first
 * requires the join row and then the Library read resolver. This prevents an
 * ADMIN from queuing work against another member's PRIVATE resource and keeps
 * TASK_PARTICIPANTS fail-closed.
 */
export async function canUsePaperForEmbedding(
  userId: string,
  workspaceId: string,
  paperId: string,
  db: PrismaClient = prisma
): Promise<boolean> {
  const saved = await db.workspacePaper.findUnique({
    where: { workspaceId_paperId: { workspaceId, paperId } },
    select: { workspaceId: true }
  });
  if (!saved) return false;
  const access = await resolveLibraryResourceAccessForPaper(
    { userId, workspaceId, paperId, action: "read" },
    db
  );
  // Background embedding is a write/derivation surface: archived resources are
  // read-only, and a stale/narrowed row must not enqueue new work.
  return access.ok && access.resource.state === "ACTIVE";
}

/**
 * L1a-09 — writable-paper gate for content mutations.
 *
 * Read access deliberately still allows an archived resource so the read-only
 * preview/PDF remains available. Mutations (annotations, comments, labels,
 * reading state, chat, analysis, uploads, topic/project curation) must also
 * require the paper link to be visible, the resource to be ACTIVE, and the
 * WORKSPACE-only release scope.
 */
export async function canMutatePaperForUser(
  userId: string,
  workspaceId: string,
  paperId: string,
  db: PrismaClient = prisma
): Promise<boolean> {
  const link = await db.workspacePaper.findUnique({
    where: { workspaceId_paperId: { workspaceId, paperId } },
    select: { state: true }
  });
  if (!link || link.state !== "visible") return false;
  const access = await resolveLibraryResourceAccessForPaper(
    { userId, workspaceId, paperId, action: "read" },
    db
  );
  return (
    access.ok &&
    access.resource.state === "ACTIVE" &&
    access.resource.accessScope === "WORKSPACE"
  );
}

/**
 * Whether this workspace met the paper through a daily digest. The digest run
 * writes an intro for every paper it picks, so a digest paper with no intro
 * means the run failed on it — which is a different thing to say than "save it
 * to the library and one will be generated".
 */
export async function isDigestPaper(workspaceId: string, paperId: string): Promise<boolean> {
  const digest = await prisma.dailyDigest.findFirst({
    where: { workspaceId, paperIds: { has: paperId } },
    select: { id: true }
  });
  return digest !== null;
}
