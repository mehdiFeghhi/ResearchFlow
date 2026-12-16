/**
 * Internal Library provider callbacks. Uses the existing Library catalog read
 * path so provider-style search obeys the same workspace access rules.
 */

import type { PrismaClient } from "@prisma/client";
import { listLibraryCatalog } from "../library-catalog";
import { libraryResourceReadScopeWhere } from "../library-access";
import { canonicalizeArxivId, canonicalizeDoi } from "../paper-identity";
import type { ScholarlyRecord } from "./types";

type PaperLike = {
  id: string;
  title: string;
  abstract: string | null;
  authors: unknown;
  doi: string | null;
  arxivId: string | null;
  source: string;
  sourceId: string | null;
  externalUrl: string | null;
  pdfUrl: string | null;
  publishedAt: Date | null;
  venue?: string | null;
  citationCount?: number | null;
};

export function paperToInternalRecord(paper: PaperLike): ScholarlyRecord {
  const authors = Array.isArray(paper.authors)
    ? paper.authors.filter((author): author is string => typeof author === "string")
    : [];
  return {
    provider: "INTERNAL",
    externalId: paper.id,
    title: paper.title,
    abstract: paper.abstract,
    authors,
    year: paper.publishedAt ? paper.publishedAt.getUTCFullYear() : null,
    venue: paper.venue ?? null,
    doi: canonicalizeDoi(paper.doi),
    arxivId: canonicalizeArxivId(paper.arxivId),
    citationCount: paper.citationCount ?? null,
    url: paper.externalUrl ?? paper.pdfUrl,
    pdfUrl: paper.pdfUrl,
    topics: [],
    provenance: `internal.library:${paper.source}`
  };
}

export async function searchInternalLibrary(input: {
  workspaceId: string;
  userId: string;
  query: string;
  limit: number;
  db: PrismaClient;
}): Promise<ScholarlyRecord[]> {
  const result = await listLibraryCatalog(
    {
      userId: input.userId,
      workspaceId: input.workspaceId,
      query: input.query,
      shelf: "ACTIVE",
      page: 1,
      pageSize: Math.max(1, Math.min(input.limit, 50))
    },
    input.db
  );
  if (!result.ok) return [];
  if (result.rows.length === 0) return [];
  const papers = await input.db.paper.findMany({
    where: { id: { in: result.rows.map((row) => row.paperId) } },
    select: {
      id: true,
      title: true,
      abstract: true,
      authors: true,
      doi: true,
      arxivId: true,
      source: true,
      sourceId: true,
      externalUrl: true,
      pdfUrl: true,
      publishedAt: true,
      venue: true,
      citationCount: true
    }
  });
  const byId = new Map(papers.map((paper) => [paper.id, paper]));
  return result.rows
    .map((row) => byId.get(row.paperId))
    .filter((paper): paper is NonNullable<typeof paper> => Boolean(paper))
    .map(paperToInternalRecord);
}

export async function lookupInternalLibraryPaper(input: {
  workspaceId: string;
  userId: string;
  ref: { externalId?: string | null; doi?: string | null; arxivId?: string | null; title?: string | null };
  db: PrismaClient;
}): Promise<ScholarlyRecord | null> {
  const scope = libraryResourceReadScopeWhere(input.userId);
  const paperId = input.ref.externalId?.trim();
  if (paperId) {
    const resource = await input.db.libraryResource.findFirst({
      where: { workspaceId: input.workspaceId, paperId, ...scope },
      select: { paperId: true }
    });
    if (!resource) return null;
    const paper = await input.db.paper.findUnique({
      where: { id: resource.paperId },
      select: {
        id: true,
        title: true,
        abstract: true,
        authors: true,
        doi: true,
        arxivId: true,
        source: true,
        sourceId: true,
        externalUrl: true,
        pdfUrl: true,
        publishedAt: true,
        venue: true,
        citationCount: true
      }
    });
    return paper ? paperToInternalRecord(paper) : null;
  }
  const doi = canonicalizeDoi(input.ref.doi);
  const arxivId = canonicalizeArxivId(input.ref.arxivId);
  if (!doi && !arxivId) return null;
  const resource = await input.db.libraryResource.findFirst({
    where: {
      workspaceId: input.workspaceId,
      ...scope,
      workspacePaper: {
        is: {
          paper: {
            is: {
              ...(doi ? { doi: { equals: doi, mode: "insensitive" } } : {}),
              ...(arxivId ? { arxivId: { equals: arxivId, mode: "insensitive" } } : {})
            }
          }
        }
      }
    },
    select: { paperId: true }
  });
  if (!resource) return null;
  const paper = await input.db.paper.findUnique({
    where: { id: resource.paperId },
    select: {
      id: true,
      title: true,
      abstract: true,
      authors: true,
      doi: true,
      arxivId: true,
      source: true,
      sourceId: true,
      externalUrl: true,
      pdfUrl: true,
      publishedAt: true,
      venue: true,
      citationCount: true
    }
  });
  return paper ? paperToInternalRecord(paper) : null;
}
