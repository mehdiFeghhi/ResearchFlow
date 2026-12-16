/**
 * Canonical scholarly identity resolution.
 *
 * Maps external provider records onto the existing global `Paper` model and
 * records provider-specific identifiers in `PaperExternalIdentity`. Strong
 * identifiers (DOI / arXiv / provider identity link) win. Title fallback never
 * merges solely on a similar title: it requires an exact normalized title, a
 * compatible publication year and at least one matching normalized author, and
 * still refuses any candidate with conflicting strong identifiers.
 */

import type { PrismaClient } from "@prisma/client";
import { PaperIdentityConflictError, resolveOrCreatePaper } from "../paper-publication";
import {
  canonicalizeArxivId,
  canonicalizeDoi,
  normalizeTitle
} from "../paper-identity";
import { firstAuthorSurname, normalizedRecordTitle, parseYear } from "./normalize";
import { PROVIDER_SLUGS } from "./types";
import type { ScholarlyProviderId, ScholarlyRecord } from "./types";

export type ResolvedIdentityPaper = {
  id: string;
  title: string;
  doi: string | null;
  arxivId: string | null;
  source: string;
  sourceId: string | null;
  venue: string | null;
  citationCount: number | null;
};

export type IdentityResolutionResult =
  | {
      readonly status: "resolved";
      readonly paper: ResolvedIdentityPaper;
      readonly created: boolean;
      readonly matchMethod: string;
      readonly confidence: number;
      readonly uncertainty: string | null;
    }
  | {
      readonly status: "conflict";
      readonly reason: "conflicting_strong_identifiers" | "identifier_mismatch" | "creation_conflict";
      readonly candidatePaperIds: string[];
      readonly message: string;
    };

type PaperRow = ResolvedIdentityPaper & {
  abstract: string | null;
  authors: unknown;
  externalUrl: string | null;
  pdfUrl: string | null;
  publishedAt: Date | null;
  citationCountSource: string | null;
  blobUrl: string | null;
};

type CandidatePaper = {
  id: string;
  title: string;
  doi: string | null;
  arxivId: string | null;
  authors: unknown;
  publishedAt: Date | null;
};

export const FALLBACK_MATCH_CONFIDENCE = 0.82;

export function normalizedAuthorSet(authors: unknown): Set<string> {
  if (!Array.isArray(authors)) return new Set();
  const set = new Set<string>();
  for (const value of authors) {
    if (typeof value !== "string") continue;
    const normalized = value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (normalized) set.add(normalized);
  }
  return set;
}

export function hasIdentifierConflict(
  record: Pick<ScholarlyRecord, "doi" | "arxivId">,
  paper: Pick<CandidatePaper, "doi" | "arxivId">
): boolean {
  const recordDoi = canonicalizeDoi(record.doi);
  const paperDoi = canonicalizeDoi(paper.doi);
  if (recordDoi && paperDoi && recordDoi !== paperDoi) return true;
  const recordArxiv = canonicalizeArxivId(record.arxivId);
  const paperArxiv = canonicalizeArxivId(paper.arxivId);
  if (recordArxiv && paperArxiv && recordArxiv !== paperArxiv) return true;
  return false;
}

export type FallbackEvaluation = {
  readonly matched: boolean;
  readonly reasons: string[];
};

/**
 * Pure fallback-match evaluation. All three conditions are mandatory:
 * exact normalized title, publication year within ±1, and author overlap.
 */
export function evaluateFallbackMatch(
  record: Pick<ScholarlyRecord, "title" | "year" | "authors" | "doi" | "arxivId">,
  paper: Pick<CandidatePaper, "title" | "doi" | "arxivId" | "authors" | "publishedAt">
): FallbackEvaluation {
  const reasons: string[] = [];
  const recordTitle = normalizedRecordTitle(record.title);
  const paperTitle = normalizeTitle(paper.title);
  if (!recordTitle || recordTitle !== paperTitle) reasons.push("title_mismatch");
  if (hasIdentifierConflict(record, paper)) reasons.push("identifier_conflict");
  const paperYear = paper.publishedAt ? parseYear(paper.publishedAt.getUTCFullYear()) : null;
  const recordYear = parseYear(record.year);
  if (
    recordYear === null ||
    paperYear === null ||
    Math.abs(recordYear - paperYear) > 1
  ) {
    reasons.push("year_mismatch");
  }
  const recordAuthors = normalizedAuthorSet(record.authors);
  const paperAuthors = normalizedAuthorSet(paper.authors);
  let sharedAuthor = false;
  for (const author of recordAuthors) {
    if (paperAuthors.has(author)) {
      sharedAuthor = true;
      break;
    }
  }
  if (recordAuthors.size === 0 || paperAuthors.size === 0 || !sharedAuthor) {
    reasons.push("author_mismatch");
  }
  return { matched: reasons.length === 0, reasons };
}

function recordYearDate(year: number | null): Date | null {
  return year && Number.isInteger(year) ? new Date(Date.UTC(year, 0, 1)) : null;
}

function pickPaper(row: PaperRow): ResolvedIdentityPaper {
  return {
    id: row.id,
    title: row.title,
    doi: row.doi,
    arxivId: row.arxivId,
    source: row.source,
    sourceId: row.sourceId,
    venue: row.venue,
    citationCount: row.citationCount
  };
}

const PAPER_SELECT = {
  id: true,
  title: true,
  doi: true,
  arxivId: true,
  source: true,
  sourceId: true,
  venue: true,
  citationCount: true,
  abstract: true,
  authors: true,
  externalUrl: true,
  pdfUrl: true,
  blobUrl: true,
  publishedAt: true,
  citationCountSource: true
} as const;

async function findStrongMatches(
  db: PrismaClient,
  record: ScholarlyRecord,
  providerSlug: string
): Promise<{ papers: PaperRow[]; methods: Map<string, string> }> {
  const doi = canonicalizeDoi(record.doi);
  const arxivId = canonicalizeArxivId(record.arxivId);
  const paperIds = new Map<string, string>();
  const identityRows = await db.paperExternalIdentity.findMany({
    where: {
      OR: [
        { doi: record.externalId },
        { arxivId: record.externalId },
        ...(doi ? [{ doi }] : []),
        ...(arxivId ? [{ arxivId }] : [])
      ]
    },
    select: { paperId: true, doi: true, arxivId: true }
  });
  for (const row of identityRows) {
    if (doi && row.doi?.toLowerCase() === doi) paperIds.set(row.paperId, "doi");
    if (arxivId && row.arxivId?.toLowerCase() === arxivId) {
      if (!paperIds.has(row.paperId)) paperIds.set(row.paperId, "arxiv");
    }
  }

  const paperQueries = [];
  if (doi) {
    paperQueries.push(
      db.paper.findFirst({
        where: { doi: { equals: doi, mode: "insensitive" } },
        select: PAPER_SELECT
      })
    );
  }
  if (arxivId) {
    paperQueries.push(
      db.paper.findFirst({
        where: { arxivId: { equals: arxivId, mode: "insensitive" } },
        select: PAPER_SELECT
      })
    );
  }
  const found = await Promise.all(paperQueries);
  for (const paper of found) {
    if (!paper) continue;
    if (!paperIds.has(paper.id)) {
      paperIds.set(paper.id, doi && canonicalizeDoi(paper.doi) === doi ? "doi" : "arxiv");
    }
  }

  // A provider record may already be linked to a canonical paper even when the
  // provider identifier is opaque (e.g. OpenAlex W-id / S2 paperId).
  const existingLink = await db.paperExternalIdentity.findUnique({
    where: { provider_externalId: { provider: providerSlug, externalId: record.externalId } },
    select: { paperId: true }
  });
  if (existingLink && !paperIds.has(existingLink.paperId)) {
    paperIds.set(existingLink.paperId, "provider_identity");
  }

  if (paperIds.size === 0) return { papers: [], methods: new Map() };
  const papers = await db.paper.findMany({
    where: { id: { in: [...paperIds.keys()] } },
    select: PAPER_SELECT
  });
  return { papers, methods: paperIds };
}

async function upsertIdentity(
  db: PrismaClient,
  input: {
    paperId: string;
    providerSlug: string;
    record: ScholarlyRecord;
    matchMethod: string;
    confidence: number;
    provenance: Record<string, unknown>;
  }
): Promise<void> {
  const doi = canonicalizeDoi(input.record.doi);
  const arxivId = canonicalizeArxivId(input.record.arxivId);
  const normalizedTitle = normalizedRecordTitle(input.record.title);
  const firstAuthor = firstAuthorSurname(input.record.authors);
  await db.paperExternalIdentity.upsert({
    where: {
      provider_externalId: {
        provider: input.providerSlug,
        externalId: input.record.externalId
      }
    },
    create: {
      paperId: input.paperId,
      provider: input.providerSlug,
      externalId: input.record.externalId,
      doi,
      arxivId,
      matchMethod: input.matchMethod,
      confidence: input.confidence,
      provenance: input.provenance as never,
      normalizedTitle,
      publicationYear: input.record.year,
      firstAuthor
    },
    update: {
      paperId: input.paperId,
      doi,
      arxivId,
      matchMethod: input.matchMethod,
      confidence: input.confidence,
      provenance: input.provenance as never,
      normalizedTitle,
      publicationYear: input.record.year,
      firstAuthor
    }
  });
}

function identityProvenance(record: ScholarlyRecord): Record<string, unknown> {
  return {
    provider: record.provider,
    recordProvenance: record.provenance,
    sourceUrl: record.url,
    topics: record.topics.slice(0, 12),
    citationCount: record.citationCount,
    resolvedAt: new Date().toISOString()
  };
}

/**
 * Resolve one scholarly record to one canonical Paper without duplicating or
 * force-merging identities. Conflicts are returned as explicit results.
 */
export async function resolveScholarlyRecord(input: {
  record: ScholarlyRecord;
  db: PrismaClient;
  provider?: ScholarlyProviderId;
}): Promise<IdentityResolutionResult> {
  const { record, db } = input;
  const provider = input.provider ?? record.provider;
  const providerSlug = PROVIDER_SLUGS[provider];

  if (provider === "INTERNAL") {
    const paper = await db.paper.findUnique({
      where: { id: record.externalId },
      select: PAPER_SELECT
    });
    if (!paper) {
      return {
        status: "conflict",
        reason: "identifier_mismatch",
        candidatePaperIds: [],
        message: "Internal library paper no longer exists."
      };
    }
    return {
      status: "resolved",
      paper: pickPaper(paper),
      created: false,
      matchMethod: "internal_paper",
      confidence: 1,
      uncertainty: null
    };
  }

  const strong = await findStrongMatches(db, record, providerSlug);
  if (strong.papers.length > 1) {
    return {
      status: "conflict",
      reason: "conflicting_strong_identifiers",
      candidatePaperIds: strong.papers.map((paper) => paper.id),
      message: "Identifiers point at different existing canonical papers; no merge was performed."
    };
  }

  if (strong.papers.length === 1) {
    const existing = strong.papers[0]!;
    const matchMethod = strong.methods.get(existing.id) ?? "strong_identifier";
    if (hasIdentifierConflict(record, existing)) {
      return {
        status: "conflict",
        reason: "identifier_mismatch",
        candidatePaperIds: [existing.id],
        message: "Existing canonical paper carries a conflicting strong identifier; no merge was performed."
      };
    }
    const updates: Record<string, unknown> = {};
    const recordDoi = canonicalizeDoi(record.doi);
    const recordArxiv = canonicalizeArxivId(record.arxivId);
    if (!existing.doi && recordDoi) updates.doi = recordDoi;
    if (!existing.arxivId && recordArxiv) updates.arxivId = recordArxiv;
    if (!existing.abstract && record.abstract) updates.abstract = record.abstract;
    if (!existing.venue && record.venue) updates.venue = record.venue;
    if (record.citationCount !== null) {
      updates.citationCount = record.citationCount;
      updates.citationCountSource = providerSlug;
    }
    if (!existing.externalUrl && record.url) updates.externalUrl = record.url;
    if (!existing.pdfUrl && record.pdfUrl) updates.pdfUrl = record.pdfUrl;
    if (record.year && !existing.publishedAt) updates.publishedAt = recordYearDate(record.year);
    const updated =
      Object.keys(updates).length > 0
        ? await db.paper.update({
            where: { id: existing.id },
            data: updates as never,
            select: PAPER_SELECT
          })
        : existing;
    await upsertIdentity(db, {
      paperId: existing.id,
      providerSlug,
      record,
      matchMethod,
      confidence: matchMethod === "provider_identity" ? 1 : 1,
      provenance: { ...identityProvenance(record), matchMethod }
    });
    return {
      status: "resolved",
      paper: pickPaper(updated),
      created: false,
      matchMethod,
      confidence: 1,
      uncertainty: null
    };
  }

  // Fallback evidence: exact normalized title + compatible year + author overlap.
  const titleKey = normalizedRecordTitle(record.title);
  const year = parseYear(record.year);
  const candidates = new Map<string, CandidatePaper>();
  const identityCandidates = titleKey
    ? await db.paperExternalIdentity.findMany({
        where: {
          normalizedTitle: titleKey,
          ...(year ? { publicationYear: { gte: year - 1, lte: year + 1 } } : {})
        },
        select: { paperId: true },
        take: 20
      })
    : [];
  const titleCandidates = await db.paper.findMany({
    where: { title: { equals: record.title.trim(), mode: "insensitive" } },
    select: { id: true, title: true, doi: true, arxivId: true, authors: true, publishedAt: true },
    take: 20
  });
  for (const candidate of titleCandidates) candidates.set(candidate.id, candidate);
  // Titles with differing punctuation ("!" vs none, curly quotes, etc.) are not
  // caught by exact SQL equality; search a bounded prefix and let the strict
  // normalized-title+year+author evaluator decide.
  const titleWords = titleKey.split(" ").filter(Boolean);
  const containsQuery = titleWords.slice(0, 4).join(" ");
  if (containsQuery.length >= 4) {
    const fuzzyCandidates = await db.paper.findMany({
      where: { title: { contains: containsQuery, mode: "insensitive" } },
      select: { id: true, title: true, doi: true, arxivId: true, authors: true, publishedAt: true },
      take: 20
    });
    for (const candidate of fuzzyCandidates) {
      if (!candidates.has(candidate.id)) candidates.set(candidate.id, candidate);
    }
  }
  const candidateIds = identityCandidates
    .map((row) => row.paperId)
    .filter((id) => !candidates.has(id));
  if (candidateIds.length > 0) {
    const rows = await db.paper.findMany({
      where: { id: { in: candidateIds } },
      select: { id: true, title: true, doi: true, arxivId: true, authors: true, publishedAt: true }
    });
    for (const row of rows) candidates.set(row.id, row);
  }
  const matchedCandidates = [...candidates.values()].filter(
    (candidate) => evaluateFallbackMatch(record, candidate).matched
  );

  if (matchedCandidates.length === 1) {
    const candidate = matchedCandidates[0]!;
    const full = await db.paper.findUnique({ where: { id: candidate.id }, select: PAPER_SELECT });
    if (!full) {
      return {
        status: "conflict",
        reason: "creation_conflict",
        candidatePaperIds: [candidate.id],
        message: "Matched candidate disappeared during resolution."
      };
    }
    const updates: Record<string, unknown> = {};
    const recordDoi = canonicalizeDoi(record.doi);
    const recordArxiv = canonicalizeArxivId(record.arxivId);
    if (!full.doi && recordDoi) updates.doi = recordDoi;
    if (!full.arxivId && recordArxiv) updates.arxivId = recordArxiv;
    if (!full.abstract && record.abstract) updates.abstract = record.abstract;
    if (!full.venue && record.venue) updates.venue = record.venue;
    if (record.citationCount !== null) {
      updates.citationCount = record.citationCount;
      updates.citationCountSource = providerSlug;
    }
    if (!full.externalUrl && record.url) updates.externalUrl = record.url;
    if (!full.pdfUrl && record.pdfUrl) updates.pdfUrl = record.pdfUrl;
    if (record.year && !full.publishedAt) updates.publishedAt = recordYearDate(record.year);
    const updated =
      Object.keys(updates).length > 0
        ? await db.paper.update({
            where: { id: full.id },
            data: updates as never,
            select: PAPER_SELECT
          })
        : full;
    const provenance = {
      ...identityProvenance(record),
      matchEvidence: {
        method: "exact_normalized_title_year_author",
        title: titleKey,
        year
      }
    };
    await upsertIdentity(db, {
      paperId: full.id,
      providerSlug,
      record,
      matchMethod: "title_author_year",
      confidence: FALLBACK_MATCH_CONFIDENCE,
      provenance
    });
    return {
      status: "resolved",
      paper: pickPaper(updated),
      created: false,
      matchMethod: "title_author_year",
      confidence: FALLBACK_MATCH_CONFIDENCE,
      uncertainty: null
    };
  }

  // No reliable match: create a distinct canonical Paper through the existing
  // authoritative publication service (advisory locks + unique retry).
  const ambiguous = matchedCandidates.length > 1;
  let resolution;
  try {
    resolution = await resolveOrCreatePaper({
      db,
      identity: {
        title: record.title,
        doi: record.doi,
        arxivId: record.arxivId,
        source: providerSlug,
        sourceId: record.externalId
      },
      metadata: {
        abstract: record.abstract,
        authors: [...record.authors],
        pdfUrl: record.pdfUrl,
        externalUrl: record.url,
        publishedAt: recordYearDate(record.year),
        venue: record.venue,
        citationCount: record.citationCount,
        citationCountSource: record.citationCount === null ? null : providerSlug
      }
    });
  } catch (error) {
    if (error instanceof PaperIdentityConflictError) {
      return {
        status: "conflict",
        reason: "identifier_mismatch",
        candidatePaperIds: error.details.paperIds,
        message: error.message
      };
    }
    throw error;
  }

  const confidence = ambiguous ? 0.5 : 1;
  await upsertIdentity(db, {
    paperId: resolution.paper.id,
    providerSlug,
    record,
    matchMethod: ambiguous ? "distinct_ambiguous_title" : "new_canonical_record",
    confidence,
    provenance: {
      ...identityProvenance(record),
      ...(ambiguous
        ? { ambiguity: { candidatePaperIds: matchedCandidates.map((candidate) => candidate.id) } }
        : {})
    }
  });

  const full = await db.paper.findUnique({
    where: { id: resolution.paper.id },
    select: PAPER_SELECT
  });
  if (!full) {
    return {
      status: "conflict",
      reason: "creation_conflict",
      candidatePaperIds: [resolution.paper.id],
      message: "Canonical paper could not be reloaded after creation."
    };
  }

  return {
    status: "resolved",
    paper: pickPaper(full),
    created: resolution.created,
    matchMethod: resolution.created
      ? ambiguous
        ? "distinct_ambiguous_title"
        : "new_canonical_record"
      : (resolution.matchedBy ?? "source_identity"),
    confidence,
    uncertainty: ambiguous ? "ambiguous_title_fallback_kept_distinct" : null
  };
}
