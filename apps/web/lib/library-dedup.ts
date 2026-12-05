import { prisma } from "@paper-viewer/db";
import type { Prisma, PrismaClient } from "@prisma/client";
import { canonicalizeArxivId, canonicalizeDoi, normalizeTitle } from "./paper-identity";
import { libraryResourceReadScopeWhere } from "./library-access";

type Database = PrismaClient | Prisma.TransactionClient;

export type PaperIdentity = {
  title: string;
  doi?: string | null;
  arxivId?: string | null;
};

export type LibraryRow = {
  paperId: string;
  paper: { title: string; doi: string | null; arxivId: string | null };
};

/**
 * The same article often exists as several Paper rows because sources disagree
 * on identifiers (an arXiv row, a conference row without ids, a manual upload).
 * A library must hold it at most once, whichever door it comes through — this
 * matcher is shared by every entry path (save button, PDF upload, URL import).
 *
 * Both sides are canonicalized, so a legacy row stored as
 * `https://doi.org/10.…` or `arXiv:2307.…v2` still matches the canonical form
 * used for new writes. The comparison is still Workspace-scoped: this helper is
 * a duplicate *hint*, not global Paper identity.
 */
export function matchDuplicate(rows: LibraryRow[], identity: PaperIdentity): string | null {
  const wantedTitle = normalizeTitle(identity.title);
  const wantedDoi = canonicalizeDoi(identity.doi);
  const wantedArxiv = canonicalizeArxivId(identity.arxivId);
  const hit = rows.find(
    (entry) =>
      (wantedDoi && canonicalizeDoi(entry.paper.doi) === wantedDoi) ||
      (wantedArxiv && canonicalizeArxivId(entry.paper.arxivId) === wantedArxiv) ||
      (wantedTitle.length > 0 && normalizeTitle(entry.paper.title) === wantedTitle)
  );
  return hit?.paperId ?? null;
}

/**
 * Find a visible library row holding the same article. Archived rows do not
 * count: a paper the team removed must not block bringing it back later.
 */
export async function findLibraryDuplicate(
  userId: string,
  workspaceId: string,
  identity: PaperIdentity,
  db: Database = prisma
): Promise<string | null> {
  const rows = await db.workspacePaper.findMany({
    where: {
      workspaceId,
      state: "visible",
      libraryResource: { is: libraryResourceReadScopeWhere(userId) }
    },
    select: {
      paperId: true,
      paper: { select: { title: true, doi: true, arxivId: true } }
    }
  });
  return matchDuplicate(rows, identity);
}

/**
 * Machine-ingest duplicate lookup: the batch credential has no user, so there is
 * no per-user resource visibility to apply. It still must not attach a second
 * WorkspacePaper for the same article within the bound Workspace. Archived rows
 * count here because the ingest path (unlike the save button) must not create a
 * twin global Paper just because the Workspace association is archived.
 */
export async function findWorkspacePaperDuplicate(
  workspaceId: string,
  identity: PaperIdentity,
  db: Database = prisma
): Promise<string | null> {
  const rows = await db.workspacePaper.findMany({
    where: { workspaceId },
    select: {
      paperId: true,
      paper: { select: { title: true, doi: true, arxivId: true } }
    }
  });
  return matchDuplicate(rows, identity);
}
