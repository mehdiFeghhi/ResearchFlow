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
 * T3-6/D-T36-06 — the dedicated processing authorization predicate.
 *
 * The existing `canMutatePaperForUser` is not sufficient for Document
 * Intelligence: it requires a WORKSPACE-scoped resource and therefore excludes
 * a member's PRIVATE resource. This predicate reuses the same L1a resolver but
 * keeps the two access scopes distinct:
 *
 * - WORKSPACE ACTIVE: any active member may read; OWNER/ADMIN may reprocess.
 * - WORKSPACE archived: read remains available; reprocess is denied.
 * - PRIVATE ACTIVE: only the owner may read or reprocess. OWNER/ADMIN has no
 *   implicit override.
 * - Missing/foreign/PRIVATE non-owner: indistinguishable from not found.
 */
export type ProcessPaperAction = "read" | "reprocess";

export type ProcessPaperAccess =
  | {
      ok: true;
      resource: {
        id: string;
        workspaceId: string;
        accessScope: string;
        state: string;
        ownerId: string | null;
      };
      role: string;
      canReprocess: boolean;
    }
  | {
      ok: false;
      /** All denial reasons render as 404 except a readable member's 403. */
      reason: "NOT_FOUND" | "ROLE_FORBIDDEN" | "WORKSPACE_READ_ONLY";
      status: 403 | 404;
    };

export async function canProcessPaperForUser(
  userId: string,
  workspaceId: string,
  paperId: string,
  action: ProcessPaperAction = "read",
  db: PrismaClient = prisma
): Promise<ProcessPaperAccess> {
  const access = await resolveLibraryResourceAccessForPaper(
    { userId, workspaceId, paperId, action: "read" },
    db
  );
  if (!access.ok) {
    return { ok: false, reason: "NOT_FOUND", status: 404 };
  }

  const { resource, membership, workspace } = access;
  const workspaceWritable = workspace.status === "ACTIVE" && workspace.deletedAt === null;
  const resourceActive = resource.state === "ACTIVE";

  let canReprocess = false;
  if (workspaceWritable && resourceActive) {
    if (resource.accessScope === "WORKSPACE") {
      canReprocess = membership.role === "owner" || membership.role === "admin";
    } else if (resource.accessScope === "PRIVATE") {
      canReprocess = resource.ownerId !== null && resource.ownerId === userId;
    }
  }

  if (action === "read") {
    return {
      ok: true,
      resource: {
        id: resource.id,
        workspaceId: resource.workspaceId,
        accessScope: resource.accessScope,
        state: resource.state,
        ownerId: resource.ownerId
      },
      role: membership.role,
      canReprocess
    };
  }

  if (canReprocess) {
    return {
      ok: true,
      resource: {
        id: resource.id,
        workspaceId: resource.workspaceId,
        accessScope: resource.accessScope,
        state: resource.state,
        ownerId: resource.ownerId
      },
      role: membership.role,
      canReprocess: true
    };
  }

  if (!workspaceWritable || !resourceActive) {
    return { ok: false, reason: "WORKSPACE_READ_ONLY", status: 403 };
  }
  if (resource.accessScope === "WORKSPACE" && membership.role === "member") {
    return { ok: false, reason: "ROLE_FORBIDDEN", status: 403 };
  }
  return { ok: false, reason: "NOT_FOUND", status: 404 };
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
