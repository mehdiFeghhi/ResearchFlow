import { prisma } from "@paper-viewer/db";

/**
 * Whether a workspace may see a paper at all: it was saved to the library
 * (WorkspacePaper exists), one of the workspace's digests surfaced it, or it
 * is shared content: in the conference catalog or a tracked researcher's
 * papers. Unsaved papers are readable in preview only, so PDF-serving routes
 * and the paper page share this check.
 */
export async function canAccessPaper(workspaceId: string, paperId: string): Promise<boolean> {
  const saved = await prisma.workspacePaper.findUnique({
    where: { workspaceId_paperId: { workspaceId, paperId } },
    select: { workspaceId: true }
  });
  if (saved) {
    return true;
  }
  const digest = await prisma.dailyDigest.findFirst({
    where: { workspaceId, paperIds: { has: paperId } },
    select: { id: true }
  });
  if (digest) {
    return true;
  }
  const shared = await prisma.paper.findFirst({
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
 * `canAccessPaper` deliberately also accepts digest/shared catalog papers, but
 * `embedding.generate` loads a `WorkspacePaper` row in the worker. Requiring
 * that same relationship at creation time prevents tasks that are accepted by
 * the API and then fail permanently during execution. It never weakens tenant
 * isolation: the join row is keyed by (workspaceId, paperId).
 */
export async function canUsePaperForEmbedding(workspaceId: string, paperId: string): Promise<boolean> {
  const saved = await prisma.workspacePaper.findUnique({
    where: { workspaceId_paperId: { workspaceId, paperId } },
    select: { workspaceId: true }
  });
  return saved !== null;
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
