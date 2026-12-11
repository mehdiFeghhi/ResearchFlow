/**
 * M9-B — read-only resource authorization helpers.
 *
 * Every helper reuses the existing Library/Paper/Topic/Project/Task services
 * and policies. None of them accepts an authorization decision from the model;
 * the viewer and Workspace always come from the Tool Gateway execution context.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { canAccessPaperForUser } from "../../paper-access";
import { libraryResourceReadScopeWhere } from "../../library-access";

type Db = PrismaClient;

export const MAX_PAPER_SEARCH_RESULTS = 20;
export const MAX_PAPER_METADATA_BYTES = 12_000;
const AUTHOR_LOOKUP_LIMIT = 200;

const LIST_READABLE_RESOURCE: Prisma.LibraryResourceWhereInput = {
  state: "ACTIVE"
};

function readableResourceWhere(userId: string): Prisma.LibraryResourceWhereInput {
  return {
    AND: [LIST_READABLE_RESOURCE, libraryResourceReadScopeWhere(userId)]
  };
}

export type AccessiblePaper = {
  id: string;
  title: string;
  authors: string[];
  abstract: string | null;
  doi: string | null;
  arxivId: string | null;
  source: string;
  externalUrl: string | null;
  publishedAt: Date | null;
  hasPdf: boolean;
  projectId: string | null;
  projectName: string | null;
  resourceAccessScope: string;
  resourceState: string;
  topics: Array<{ id: string; name: string }>;
  extraction: {
    documentId: string | null;
    documentVersionId: string | null;
    status: string | null;
    chunkSetId: string | null;
    pageCount: number | null;
    extractor: string | null;
  };
};

function authorList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string").slice(0, 50);
}

function normalizeQuery(query: string): string {
  return query.trim().slice(0, 200);
}

async function authorMatchedPaperIds(
  db: Db,
  workspaceId: string,
  userId: string,
  query: string
): Promise<string[]> {
  if (!query) return [];
  // `Paper.authors` is a JSON array, so Prisma cannot substring-match one
  // element. This bounded lookup only returns candidate ids; the final query
  // still applies the authoritative read predicate.
  const rows = await db.$queryRaw<Array<{ paperId: string }>>(Prisma.sql`
    SELECT wp."paperId" AS "paperId"
    FROM "WorkspacePaper" wp
    JOIN "Paper" p ON p."id" = wp."paperId"
    JOIN "LibraryResource" lr
      ON lr."workspaceId" = wp."workspaceId" AND lr."paperId" = wp."paperId"
    WHERE wp."workspaceId" = ${workspaceId}
      AND wp."state" = 'visible'
      AND lr."state" = 'ACTIVE'
      AND (lr."accessScope" = 'WORKSPACE' OR (lr."accessScope" = 'PRIVATE' AND lr."ownerId" = ${userId}))
      AND p."authors"::text ILIKE ${`%${query}%`}
    LIMIT ${AUTHOR_LOOKUP_LIMIT}
  `);
  return rows.map((row) => row.paperId);
}

/**
 * Search saved, readable papers by title, author, DOI, arXiv id, source or
 * abstract. Sorted by most recently saved. Archived Library resources are not
 * returned by list surfaces (direct paper reads may still open them).
 */
export async function searchAccessiblePapers(input: {
  db: Db;
  workspaceId: string;
  userId: string;
  query?: string;
  projectId?: string | null;
  limit?: number;
}): Promise<AccessiblePaper[]> {
  const query = normalizeQuery(input.query ?? "");
  const limit = Math.min(Math.max(input.limit ?? 8, 1), MAX_PAPER_SEARCH_RESULTS);
  const authorIds = await authorMatchedPaperIds(input.db, input.workspaceId, input.userId, query);

  const textWhere: Prisma.PaperWhereInput | null = query
    ? {
        OR: [
          { title: { contains: query, mode: "insensitive" } },
          { doi: { contains: query, mode: "insensitive" } },
          { arxivId: { contains: query, mode: "insensitive" } },
          { abstract: { contains: query, mode: "insensitive" } },
          { source: { contains: query, mode: "insensitive" } }
        ]
      }
    : null;

  const paperFilter: Prisma.WorkspacePaperWhereInput[] = [];
  if (textWhere) paperFilter.push({ paper: { is: textWhere } });
  if (authorIds.length > 0) paperFilter.push({ paperId: { in: authorIds } });

  const rows = await input.db.workspacePaper.findMany({
    where: {
      workspaceId: input.workspaceId,
      state: "visible",
      libraryResource: { is: readableResourceWhere(input.userId) },
      ...(input.projectId ? { projectId: input.projectId } : {}),
      ...(paperFilter.length > 0 ? { OR: paperFilter } : {})
    },
    select: {
      paperId: true,
      project: { select: { id: true, name: true } },
      libraryResource: { select: { accessScope: true, state: true } },
      topicLinks: {
        select: { topic: { select: { id: true, name: true } } },
        take: 8
      },
      paper: {
        select: {
          title: true,
          authors: true,
          abstract: true,
          doi: true,
          arxivId: true,
          source: true,
          externalUrl: true,
          publishedAt: true,
          files: { select: { id: true }, take: 1 },
          blobUrl: true
        }
      }
    },
    orderBy: [{ createdAt: "desc" }, { paperId: "asc" }],
    take: Math.min(limit * 3, 100)
  });

  const selected = rows.slice(0, limit);
  const documentRows = selected.length
    ? await input.db.document.findMany({
        where: {
          workspaceId: input.workspaceId,
          paperId: { in: selected.map((row) => row.paperId) }
        },
        select: {
          id: true,
          paperId: true,
          currentVersion: {
            select: {
              id: true,
              status: true,
              pageCount: true,
              extractor: true,
              activeChunkSetId: true
            }
          }
        }
      })
    : [];
  const documentByPaper = new Map(documentRows.map((row) => [row.paperId, row] as const));

  return selected.map((row) => {
    const document = documentByPaper.get(row.paperId);
    return {
      id: row.paperId,
      title: row.paper.title,
      authors: authorList(row.paper.authors),
      abstract: row.paper.abstract,
      doi: row.paper.doi,
      arxivId: row.paper.arxivId,
      source: row.paper.source,
      externalUrl: row.paper.externalUrl,
      publishedAt: row.paper.publishedAt,
      hasPdf: row.paper.files.length > 0 || Boolean(row.paper.blobUrl),
      projectId: row.project?.id ?? null,
      projectName: row.project?.name ?? null,
      resourceAccessScope: row.libraryResource?.accessScope ?? "WORKSPACE",
      resourceState: row.libraryResource?.state ?? "ACTIVE",
      topics: row.topicLinks.map((link) => link.topic),
      extraction: {
        documentId: document?.id ?? null,
        documentVersionId: document?.currentVersion?.id ?? null,
        status: document?.currentVersion?.status ?? null,
        chunkSetId: document?.currentVersion?.activeChunkSetId ?? null,
        pageCount: document?.currentVersion?.pageCount ?? null,
        extractor: document?.currentVersion?.extractor ?? null
      }
    };
  });
}

/**
 * Read one saved paper's metadata. A saved but inaccessible paper is
 * indistinguishable from a missing one (uniform `null`).
 */
export async function getAccessiblePaper(input: {
  db: Db;
  workspaceId: string;
  userId: string;
  paperId: string;
}): Promise<AccessiblePaper | null> {
  const canRead = await canAccessPaperForUser(
    input.userId,
    input.workspaceId,
    input.paperId,
    input.db
  );
  if (!canRead) return null;

  const row = await input.db.workspacePaper.findUnique({
    where: {
      workspaceId_paperId: { workspaceId: input.workspaceId, paperId: input.paperId }
    },
    select: {
      paperId: true,
      state: true,
      project: { select: { id: true, name: true } },
      libraryResource: { select: { accessScope: true, state: true } },
      topicLinks: {
        select: { topic: { select: { id: true, name: true } } },
        orderBy: { topic: { name: "asc" } },
        take: 20
      },
      paper: {
        select: {
          title: true,
          authors: true,
          abstract: true,
          doi: true,
          arxivId: true,
          source: true,
          externalUrl: true,
          publishedAt: true,
          files: { select: { id: true }, take: 1 },
          blobUrl: true
        }
      }
    }
  });
  if (!row) {
    // Digest/catalog preview: readable but not saved to the library.
    const paper = await input.db.paper.findUnique({
      where: { id: input.paperId },
      select: {
        title: true,
        authors: true,
        abstract: true,
        doi: true,
        arxivId: true,
        source: true,
        externalUrl: true,
        publishedAt: true,
        files: { select: { id: true }, take: 1 },
        blobUrl: true
      }
    });
    if (!paper) return null;
    return {
      id: input.paperId,
      title: paper.title,
      authors: authorList(paper.authors),
      abstract: paper.abstract,
      doi: paper.doi,
      arxivId: paper.arxivId,
      source: paper.source,
      externalUrl: paper.externalUrl,
      publishedAt: paper.publishedAt,
      hasPdf: paper.files.length > 0 || Boolean(paper.blobUrl),
      projectId: null,
      projectName: null,
      resourceAccessScope: "WORKSPACE",
      resourceState: "ACTIVE",
      topics: [],
      extraction: {
        documentId: null,
        documentVersionId: null,
        status: null,
        chunkSetId: null,
        pageCount: null,
        extractor: null
      }
    };
  }

  const document = await input.db.document.findUnique({
    where: {
      workspaceId_paperId: { workspaceId: input.workspaceId, paperId: input.paperId }
    },
    select: {
      id: true,
      currentVersion: {
        select: {
          id: true,
          status: true,
          pageCount: true,
          extractor: true,
          activeChunkSetId: true
        }
      }
    }
  });

  return {
    id: row.paperId,
    title: row.paper.title,
    authors: authorList(row.paper.authors),
    abstract: row.paper.abstract,
    doi: row.paper.doi,
    arxivId: row.paper.arxivId,
    source: row.paper.source,
    externalUrl: row.paper.externalUrl,
    publishedAt: row.paper.publishedAt,
    hasPdf: row.paper.files.length > 0 || Boolean(row.paper.blobUrl),
    projectId: row.project?.id ?? null,
    projectName: row.project?.name ?? null,
    resourceAccessScope: row.libraryResource?.accessScope ?? "WORKSPACE",
    resourceState: row.libraryResource?.state ?? "ACTIVE",
    topics: row.topicLinks.map((link) => link.topic),
    extraction: {
      documentId: document?.id ?? null,
      documentVersionId: document?.currentVersion?.id ?? null,
      status: document?.currentVersion?.status ?? null,
      chunkSetId: document?.currentVersion?.activeChunkSetId ?? null,
      pageCount: document?.currentVersion?.pageCount ?? null,
      extractor: document?.currentVersion?.extractor ?? null
    }
  };
}
