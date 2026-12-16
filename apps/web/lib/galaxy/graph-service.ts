/**
 * Galaxy graph read model and workspace-authorized query service.
 *
 * All reads resolve the route/workspace context at the route layer; this module
 * enforces paper visibility with the same Library access resolver used by the
 * rest of the workstation. Local derivations (shared author/venue/topic and
 * lexical similarity) are bounded to a small readable Library window.
 */

import { prisma } from "@paper-viewer/db";
import type { Prisma, PrismaClient } from "@prisma/client";
import { ensureLibraryResourceForWorkspacePaper } from "@paper-viewer/db/library-resources";
import {
  canReadLibraryResourceForPaper,
  libraryResourceReadScopeWhere
} from "../library-access";
import { findLibraryDuplicate } from "../library-dedup";
import { canonicalizeArxivId, canonicalizeDoi } from "../paper-identity";
import {
  deriveAndStoreSharedRelationships,
  deriveCitationRelationshipsForPaperSet,
  isGalaxyRelationshipType,
  lexicalCosineSimilarity,
  paperTextForSimilarity,
  roundScore
} from "./relationships";
import { deriveLexicalSemanticRelationships } from "./semantic";
import { resolveScholarlyRecord } from "./identity";
import { PROVIDER_DESCRIPTORS } from "./config";
import { createWorkspaceRegistry } from "./workspace-registry";
import { parseProviderSlug } from "./registry";
import { PROVIDER_SLUGS } from "./types";
import type { GalaxyRelationshipTypeValue } from "./relationships";
import type {
  GalaxyEdgeDto,
  GalaxyExplorationDto,
  GalaxyNeighborhoodDto,
  GalaxyPaperDto,
  GalaxySearchResponseDto,
  GalaxySearchResultDto,
  GalaxyTaskSummaryDto
} from "./dto";
import type { ScholarlyProviderId, ScholarlyRecord } from "./types";
import type { WorkspaceRegistryInput } from "./workspace-registry";

type Database = PrismaClient;

const MAX_LOCAL_LIBRARY_CANDIDATES = 80;
const MAX_RELATIONSHIPS_SCAN = 500;
const MAX_EDGES_IN_NEIGHBORHOOD = 600;

const RELATIONSHIP_PRIORITY: Record<GalaxyRelationshipTypeValue, number> = {
  CITES: 0,
  RELATED: 1,
  SEMANTIC_SIMILARITY: 2,
  BIBLIOGRAPHIC_COUPLING: 3,
  CO_CITATION: 4,
  SHARED_AUTHOR: 5,
  SHARED_TOPIC: 6,
  SHARED_VENUE: 7
};

type GraphPaperRow = {
  id: string;
  title: string;
  abstract: string | null;
  authors: unknown;
  source: string;
  sourceId: string | null;
  doi: string | null;
  arxivId: string | null;
  pdfUrl: string | null;
  externalUrl: string | null;
  publishedAt: Date | null;
  venue: string | null;
  citationCount: number | null;
  citationCountSource: string | null;
  galaxyIdentities: Array<{
    provider: string;
    externalId: string;
    doi: string | null;
    arxivId: string | null;
    matchMethod: string;
    confidence: number;
    provenance: unknown;
  }>;
  analyses: Array<{ keywords: string[] }>;
};

function graphPaperSelect(workspaceId: string) {
  return {
    id: true,
    title: true,
    abstract: true,
    authors: true,
    source: true,
    sourceId: true,
    doi: true,
    arxivId: true,
    pdfUrl: true,
    externalUrl: true,
    publishedAt: true,
    venue: true,
    citationCount: true,
    citationCountSource: true,
    galaxyIdentities: {
      select: {
        provider: true,
        externalId: true,
        doi: true,
        arxivId: true,
        matchMethod: true,
        confidence: true,
        provenance: true
      },
      orderBy: { updatedAt: "desc" }
    },
    analyses: {
      where: { workspaceId },
      orderBy: { createdAt: "desc" },
      take: 1,
      select: { keywords: true }
    }
  } satisfies Prisma.PaperSelect;
}

function extractAuthors(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const entry of value) {
    if (typeof entry === "string" && entry.trim()) out.push(entry.trim());
    else if (entry && typeof entry === "object") {
      const record = entry as { name?: unknown; display_name?: unknown };
      const name =
        typeof record.name === "string"
          ? record.name
          : typeof record.display_name === "string"
            ? record.display_name
            : null;
      if (name && name.trim()) out.push(name.trim());
    }
  }
  return out;
}

function provenanceTopics(provenance: unknown): string[] {
  if (!provenance || typeof provenance !== "object") return [];
  const topics = (provenance as { topics?: unknown }).topics;
  if (!Array.isArray(topics)) return [];
  return topics.filter((topic): topic is string => typeof topic === "string" && topic.length > 0);
}

function uniqueStringsLimited(values: readonly string[], limit: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
    if (out.length >= limit) break;
  }
  return out;
}

export function rowTopics(row: GraphPaperRow): string[] {
  return uniqueStringsLimited(
    [
      ...(row.analyses[0]?.keywords ?? []),
      ...row.galaxyIdentities.flatMap((identity) => provenanceTopics(identity.provenance))
    ],
    12
  );
}

export function rowAuthors(row: Pick<GraphPaperRow, "authors">): string[] {
  return extractAuthors(row.authors);
}

function rowToDto(row: GraphPaperRow, inLibrary: boolean): GalaxyPaperDto {
  const providers = uniqueStringsLimited(
    row.galaxyIdentities.map((identity) => identity.provider.toLowerCase()),
    8
  );
  return {
    id: row.id,
    title: row.title,
    authors: rowAuthors(row),
    year: row.publishedAt ? row.publishedAt.getUTCFullYear() : null,
    venue: row.venue,
    citationCount: row.citationCount,
    citationCountSource: row.citationCountSource,
    abstract: row.abstract,
    doi: row.doi,
    arxivId: row.arxivId,
    source: row.source,
    externalUrl: row.externalUrl,
    pdfUrl: row.pdfUrl,
    inLibrary,
    providers,
    identities: row.galaxyIdentities.map((identity) => ({
      provider: identity.provider,
      externalId: identity.externalId,
      matchMethod: identity.matchMethod,
      confidence: identity.confidence,
      doi: identity.doi,
      arxivId: identity.arxivId,
      topics: provenanceTopics(identity.provenance)
    })),
    topics: rowTopics(row)
  };
}

async function loadPaperRows(
  db: Database,
  workspaceId: string,
  paperIds: readonly string[]
): Promise<GraphPaperRow[]> {
  const ids = [...new Set(paperIds)].filter((id) => typeof id === "string" && id.length > 0);
  if (ids.length === 0) return [];
  const rows = await db.paper.findMany({
    where: { id: { in: ids } },
    select: graphPaperSelect(workspaceId)
  });
  return rows as GraphPaperRow[];
}

async function readableLibraryPaperSet(
  db: Database,
  workspaceId: string,
  userId: string,
  paperIds: readonly string[]
): Promise<Set<string>> {
  if (paperIds.length === 0) return new Set();
  const rows = await db.libraryResource.findMany({
    where: {
      workspaceId,
      paperId: { in: [...paperIds] },
      ...libraryResourceReadScopeWhere(userId)
    },
    select: { paperId: true }
  });
  return new Set(rows.map((row) => row.paperId));
}

export async function canViewGalaxyPaper(input: {
  db: Database;
  userId: string;
  workspaceId: string;
  paperId: string;
}): Promise<boolean> {
  const { db, userId, workspaceId, paperId } = input;
  if (!paperId) return false;
  const saved = await db.workspacePaper.findUnique({
    where: { workspaceId_paperId: { workspaceId, paperId } },
    select: { paperId: true }
  });
  if (saved) {
    try {
      return await canReadLibraryResourceForPaper(userId, workspaceId, paperId, db);
    } catch {
      return false;
    }
  }
  const paper = await db.paper.findFirst({
    where: {
      id: paperId,
      OR: [
        { galaxyIdentities: { some: {} } },
        { conferenceEntries: { some: {} } },
        { researcherPapers: { some: {} } }
      ]
    },
    select: { id: true }
  });
  if (paper) return true;
  const digest = await db.dailyDigest.findFirst({
    where: { workspaceId, paperIds: { has: paperId } },
    select: { id: true }
  });
  return Boolean(digest);
}

export type LocalLibraryPaper = {
  readonly id: string;
  readonly title: string;
  readonly abstract: string | null;
  readonly authors: readonly string[];
  readonly venue: string | null;
  readonly topics: readonly string[];
};

export async function loadReadableLibraryPapers(
  db: Database,
  workspaceId: string,
  userId: string,
  limit = MAX_LOCAL_LIBRARY_CANDIDATES
): Promise<LocalLibraryPaper[]> {
  const resources = await db.libraryResource.findMany({
    where: {
      workspaceId,
      state: "ACTIVE",
      ...libraryResourceReadScopeWhere(userId)
    },
    select: { paperId: true },
    orderBy: { updatedAt: "desc" },
    take: limit
  });
  const ids = resources.map((row) => row.paperId);
  if (ids.length === 0) return [];
  const rows = await loadPaperRows(db, workspaceId, ids);
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids
    .map((id) => byId.get(id))
    .filter((row): row is GraphPaperRow => Boolean(row))
    .map((row) => ({
      id: row.id,
      title: row.title,
      abstract: row.abstract,
      authors: rowAuthors(row),
      venue: row.venue,
      topics: rowTopics(row)
    }));
}

async function deriveLocalNeighborhood(
  db: Database,
  input: {
    workspaceId: string;
    userId: string;
    focal: GraphPaperRow;
  }
): Promise<void> {
  try {
    const candidates = await loadReadableLibraryPapers(
      db,
      input.workspaceId,
      input.userId,
      MAX_LOCAL_LIBRARY_CANDIDATES
    );
    const focusLite = {
      id: input.focal.id,
      authors: rowAuthors(input.focal),
      venue: input.focal.venue,
      topics: rowTopics(input.focal)
    };
    await deriveAndStoreSharedRelationships(db, {
      focus: focusLite,
      candidates: candidates.filter((candidate) => candidate.id !== input.focal.id)
    });
    await deriveLexicalSemanticRelationships(db, {
      focus: {
        id: input.focal.id,
        title: input.focal.title,
        abstract: input.focal.abstract
      },
      candidates: candidates.filter((candidate) => candidate.id !== input.focal.id)
    });
  } catch {
    // Local derivations are progressive enrichment; stored relationships and
    // the focal paper still render if a derivation query fails.
  }
}

function parseTaskSummary(task: {
  id: string;
  payload: unknown;
  status: string;
  progress: number;
  progressMessage: string | null;
  lastError: string | null;
  result: unknown;
  createdAt: Date;
  finishedAt: Date | null;
}): GalaxyTaskSummaryDto | null {
  if (!task.payload || typeof task.payload !== "object") return null;
  const payload = task.payload as { paperId?: unknown; modes?: unknown };
  if (typeof payload.paperId !== "string") return null;
  const modes = Array.isArray(payload.modes)
    ? payload.modes.filter((mode): mode is string => typeof mode === "string")
    : [];
  let result: GalaxyTaskSummaryDto["result"] = null;
  if (task.result && typeof task.result === "object") {
    const raw = task.result as Record<string, unknown>;
    const providerErrors = Array.isArray(raw.providerErrors)
      ? raw.providerErrors
          .filter((entry): entry is { provider: string; code: string } =>
            Boolean(entry && typeof entry === "object" && typeof (entry as { provider?: unknown }).provider === "string" && typeof (entry as { code?: unknown }).code === "string")
          )
          .map((entry) => ({ provider: entry.provider, code: entry.code }))
      : undefined;
    result = {
      ...(typeof raw.createdPapers === "number" ? { createdPapers: raw.createdPapers } : {}),
      ...(typeof raw.relationships === "number" ? { relationships: raw.relationships } : {}),
      ...(typeof raw.semanticMethod === "string" ? { semanticMethod: raw.semanticMethod } : {}),
      ...(providerErrors ? { providerErrors } : {})
    };
  }
  return {
    id: task.id,
    paperId: payload.paperId,
    modes,
    status: task.status,
    progress: task.progress,
    progressMessage: task.progressMessage,
    error: task.lastError,
    result,
    createdAt: task.createdAt.toISOString(),
    finishedAt: task.finishedAt ? task.finishedAt.toISOString() : null
  };
}

export type NeighborhoodOptions = {
  readonly db?: Database;
  readonly registryEnv?: WorkspaceRegistryInput["env"];
  readonly adapters?: Pick<WorkspaceRegistryInput, "fetchImpl" | "sleep" | "now" | "random" | "cache">;
};

export async function getGalaxyNeighborhood(input: {
  workspaceId: string;
  userId: string;
  paperId: string;
  limit?: number;
  portal?: boolean;
  deriveLocal?: boolean;
  options?: NeighborhoodOptions;
}): Promise<
  | { ok: true; data: GalaxyNeighborhoodDto }
  | { ok: false; reason: "NOT_FOUND" }
> {
  const db = input.options?.db ?? prisma;
  const allowed = await canViewGalaxyPaper({
    db,
    userId: input.userId,
    workspaceId: input.workspaceId,
    paperId: input.paperId
  });
  if (!allowed) return { ok: false, reason: "NOT_FOUND" };

  const limit = Math.max(1, Math.min(input.limit ?? (input.portal ? 8 : 45), 80));
  const focalRows = await loadPaperRows(db, input.workspaceId, [input.paperId]);
  const focal = focalRows[0];
  if (!focal) return { ok: false, reason: "NOT_FOUND" };

  if (input.deriveLocal !== false) {
    await deriveLocalNeighborhood(db, {
      workspaceId: input.workspaceId,
      userId: input.userId,
      focal
    });
  }

  const focusEdges = await db.paperRelationship.findMany({
    where: {
      OR: [{ sourcePaperId: input.paperId }, { targetPaperId: input.paperId }]
    },
    orderBy: [{ lastUpdatedAt: "desc" }],
    take: MAX_RELATIONSHIPS_SCAN
  });

  const sortedFocusEdges = [...focusEdges].sort((a, b) => {
    const pa = RELATIONSHIP_PRIORITY[a.type as GalaxyRelationshipTypeValue] ?? 99;
    const pb = RELATIONSHIP_PRIORITY[b.type as GalaxyRelationshipTypeValue] ?? 99;
    if (pa !== pb) return pa - pb;
    const scoreDiff = (b.score ?? -Infinity) - (a.score ?? -Infinity);
    if (Number.isFinite(scoreDiff) && scoreDiff !== 0) return scoreDiff;
    return b.lastUpdatedAt.getTime() - a.lastUpdatedAt.getTime();
  });

  const neighborIds: string[] = [];
  const seen = new Set<string>([input.paperId]);
  for (const edge of sortedFocusEdges) {
    const other = edge.sourcePaperId === input.paperId ? edge.targetPaperId : edge.sourcePaperId;
    if (!seen.has(other)) {
      seen.add(other);
      neighborIds.push(other);
      if (neighborIds.length >= limit) break;
    }
  }

  if (input.deriveLocal !== false && neighborIds.length > 0) {
    try {
      await deriveCitationRelationshipsForPaperSet(db, [input.paperId, ...neighborIds]);
    } catch {
      // Derived coupling/co-citation is optional enrichment.
    }
  }

  const nodeIds = [input.paperId, ...neighborIds];
  const rows = await loadPaperRows(db, input.workspaceId, nodeIds);
  const rowById = new Map(rows.map((row) => [row.id, row]));
  const orderedRows = nodeIds
    .map((id) => rowById.get(id))
    .filter((row): row is GraphPaperRow => Boolean(row));
  const inLibrary = await readableLibraryPaperSet(db, input.workspaceId, input.userId, nodeIds);

  const edges = await db.paperRelationship.findMany({
    where: {
      sourcePaperId: { in: nodeIds },
      targetPaperId: { in: nodeIds }
    },
    orderBy: [{ lastUpdatedAt: "desc" }],
    take: MAX_EDGES_IN_NEIGHBORHOOD
  });
  const edgeDtos: GalaxyEdgeDto[] = edges
    .filter((edge) => isGalaxyRelationshipType(edge.type))
    .map((edge) => ({
      id: edge.id,
      sourcePaperId: edge.sourcePaperId,
      targetPaperId: edge.targetPaperId,
      type: edge.type as GalaxyRelationshipTypeValue,
      score: edge.score,
      sourceProvider: edge.sourceProvider,
      derivationMethod: edge.derivationMethod,
      evidence:
        edge.evidence && typeof edge.evidence === "object" && !Array.isArray(edge.evidence)
          ? (edge.evidence as Record<string, unknown>)
          : {},
      lastUpdatedAt: edge.lastUpdatedAt.toISOString()
    }));

  const registry = await createWorkspaceRegistry({
    db,
    workspaceId: input.workspaceId,
    userId: input.userId,
    ...(input.options?.registryEnv ? { env: input.options.registryEnv } : {}),
    ...(input.options?.adapters ?? {})
  });

  const tasks = await db.backgroundTask.findMany({
    where: { workspaceId: input.workspaceId, type: "galaxy.expand" },
    orderBy: { createdAt: "desc" },
    take: 40,
    select: {
      id: true,
      payload: true,
      status: true,
      progress: true,
      progressMessage: true,
      lastError: true,
      result: true,
      createdAt: true,
      finishedAt: true
    }
  });
  const summaries = tasks
    .map(parseTaskSummary)
    .filter((task): task is GalaxyTaskSummaryDto => task !== null && task.paperId === input.paperId);
  const pendingTasks = summaries.filter((task) =>
    ["PENDING", "QUEUED", "RUNNING"].includes(task.status)
  );
  const recentTasks = summaries.slice(0, 5);

  const data: GalaxyNeighborhoodDto = {
    workspaceId: input.workspaceId,
    focalPaperId: input.paperId,
    nodes: orderedRows.map((row) => rowToDto(row, inLibrary.has(row.id))),
    edges: edgeDtos,
    providers: registry.listPublicStatuses(),
    pendingTasks,
    recentTasks,
    derivedAt: new Date().toISOString()
  };
  return { ok: true, data };
}

export async function searchGalaxy(input: {
  workspaceId: string;
  userId: string;
  query: string;
  scope: "library" | "scholarly";
  limit?: number;
  options?: NeighborhoodOptions;
}): Promise<GalaxySearchResponseDto> {
  const db = input.options?.db ?? prisma;
  const query = input.query.trim().slice(0, 300);
  const limit = Math.max(1, Math.min(input.limit ?? 12, 30));
  if (!query) return { scope: input.scope, query, results: [], providerErrors: [] };

  const registry = await createWorkspaceRegistry({
    db,
    workspaceId: input.workspaceId,
    userId: input.userId,
    ...(input.options?.registryEnv ? { env: input.options.registryEnv } : {}),
    ...(input.options?.adapters ?? {})
  });

  if (input.scope === "library") {
    const provider = registry.getProvider("INTERNAL");
    const records = provider ? await provider.search(query, { limit }).catch(() => []) : [];
    const results = records.map((record) => internalRecordToSearchResult(record, true, null));
    return { scope: input.scope, query, results, providerErrors: [] };
  }

  const { records, errors } = await registry.searchAll(query, limit, { includeInternal: true });
  const resolved = await annotateSearchRecords(db, input.workspaceId, input.userId, records);
  return {
    scope: input.scope,
    query,
    results: resolved.slice(0, limit * 2),
    providerErrors: errors.map((error) => ({
      provider: PROVIDER_SLUGS[error.provider],
      code: error.code
    }))
  };
}

function internalRecordToSearchResult(
  record: ScholarlyRecord,
  isInLibrary: boolean,
  paperId: string | null
): GalaxySearchResultDto {
  return {
    provider: "internal",
    externalId: record.externalId,
    title: record.title,
    authors: record.authors,
    year: record.year,
    venue: record.venue,
    doi: record.doi,
    arxivId: record.arxivId,
    citationCount: record.citationCount,
    url: record.url,
    isInLibrary,
    paperId: paperId ?? record.externalId,
    attribution: PROVIDER_DESCRIPTORS.INTERNAL.attribution
  };
}

async function annotateSearchRecords(
  db: Database,
  workspaceId: string,
  userId: string,
  records: readonly ScholarlyRecord[]
): Promise<GalaxySearchResultDto[]> {
  if (records.length === 0) return [];
  const external = records.filter((record) => record.provider !== "INTERNAL");
  const slugs = new Map(external.map((record) => [record, PROVIDER_SLUGS[record.provider]]));
  const identities = external.length
    ? await db.paperExternalIdentity.findMany({
        where: {
          OR: external.map((record) => ({
            provider: slugs.get(record)!,
            externalId: record.externalId
          }))
        },
        select: { provider: true, externalId: true, paperId: true }
      })
    : [];
  const linkMap = new Map(identities.map((row) => [`${row.provider}:${row.externalId}`, row.paperId]));
  const dois = uniqueStringsLimited(
    external.map((record) => canonicalizeDoi(record.doi) ?? "").filter(Boolean),
    100
  );
  const arxivIds = uniqueStringsLimited(
    external.map((record) => canonicalizeArxivId(record.arxivId) ?? "").filter(Boolean),
    100
  );
  const papers =
    dois.length > 0 || arxivIds.length > 0
      ? await db.paper.findMany({
          where: {
            OR: [
              ...(dois.length ? [{ doi: { in: dois, mode: "insensitive" as const } }] : []),
              ...(arxivIds.length ? [{ arxivId: { in: arxivIds, mode: "insensitive" as const } }] : [])
            ]
          },
          select: { id: true, doi: true, arxivId: true }
        })
      : [];
  const byDoi = new Map(
    papers
      .filter((paper) => paper.doi)
      .map((paper) => [canonicalizeDoi(paper.doi) ?? "", paper.id])
  );
  const byArxiv = new Map(
    papers
      .filter((paper) => paper.arxivId)
      .map((paper) => [canonicalizeArxivId(paper.arxivId) ?? "", paper.id])
  );
  const externalIdentitiesByDoi = dois.length
    ? await db.paperExternalIdentity.findMany({
        where: { doi: { in: dois } },
        select: { paperId: true, doi: true, arxivId: true }
      })
    : [];
  for (const row of externalIdentitiesByDoi) {
    if (row.doi && !byDoi.has(row.doi.toLowerCase())) byDoi.set(row.doi.toLowerCase(), row.paperId);
  }
  const allPaperIds = uniqueStringsLimited(
    [
      ...records
        .filter((record) => record.provider === "INTERNAL")
        .map((record) => record.externalId),
      ...linkMap.values(),
      ...byDoi.values(),
      ...byArxiv.values()
    ],
    200
  );
  const inLibrary = await readableLibraryPaperSet(db, workspaceId, userId, allPaperIds);

  const results: GalaxySearchResultDto[] = [];
  for (const record of records) {
    const descriptor = PROVIDER_DESCRIPTORS[record.provider];
    if (record.provider === "INTERNAL") {
      results.push(
        internalRecordToSearchResult(record, inLibrary.has(record.externalId), record.externalId)
      );
      continue;
    }
    const slug = slugs.get(record)!;
    const doi = canonicalizeDoi(record.doi);
    const arxivId = canonicalizeArxivId(record.arxivId);
    const paperId =
      linkMap.get(`${slug}:${record.externalId}`) ??
      (doi ? byDoi.get(doi) : undefined) ??
      (arxivId ? byArxiv.get(arxivId) : undefined) ??
      null;
    results.push({
      provider: slug,
      externalId: record.externalId,
      title: record.title,
      authors: record.authors,
      year: record.year,
      venue: record.venue,
      doi: record.doi,
      arxivId: record.arxivId,
      citationCount: record.citationCount,
      url: record.url,
      isInLibrary: paperId ? inLibrary.has(paperId) : false,
      paperId,
      attribution: descriptor.attribution
    });
  }
  return results;
}

export type ResolveExternalResult =
  | { ok: true; paperId: string; created: boolean; matchMethod: string; confidence: number }
  | { ok: false; status: number; error: string; code: string };

export async function resolveExternalGalaxyPaper(input: {
  workspaceId: string;
  userId: string;
  provider: string;
  externalId: string;
  options?: NeighborhoodOptions;
}): Promise<ResolveExternalResult> {
  const db = input.options?.db ?? prisma;
  const providerId: ScholarlyProviderId | null = parseProviderSlug(input.provider);
  if (!providerId) {
    return { ok: false, status: 400, error: "Unknown scholarly provider", code: "INVALID_PROVIDER" };
  }
  const externalId = input.externalId.trim().slice(0, 500);
  if (!externalId) {
    return { ok: false, status: 400, error: "External identifier is required", code: "INVALID_INPUT" };
  }
  const slug = PROVIDER_SLUGS[providerId];
  if (providerId === "INTERNAL") {
    const allowed = await canViewGalaxyPaper({
      db,
      userId: input.userId,
      workspaceId: input.workspaceId,
      paperId: externalId
    });
    if (!allowed) return { ok: false, status: 404, error: "Paper not found", code: "NOT_FOUND" };
    return { ok: true, paperId: externalId, created: false, matchMethod: "internal_paper", confidence: 1 };
  }

  const existingIdentity = await db.paperExternalIdentity.findUnique({
    where: { provider_externalId: { provider: slug, externalId } },
    select: { paperId: true, confidence: true, matchMethod: true }
  });
  if (existingIdentity) {
    return {
      ok: true,
      paperId: existingIdentity.paperId,
      created: false,
      matchMethod: existingIdentity.matchMethod,
      confidence: existingIdentity.confidence
    };
  }

  const registry = await createWorkspaceRegistry({
    db,
    workspaceId: input.workspaceId,
    userId: input.userId,
    ...(input.options?.registryEnv ? { env: input.options.registryEnv } : {}),
    ...(input.options?.adapters ?? {})
  });
  let record: ScholarlyRecord | null;
  try {
    record = await registry.getPaper(providerId, { externalId });
  } catch (error) {
    const code = error instanceof Error && "code" in error ? String((error as { code: unknown }).code) : "UPSTREAM";
    return { ok: false, status: 503, error: "Scholarly provider is unavailable.", code };
  }
  if (!record) return { ok: false, status: 404, error: "Scholarly record not found", code: "NOT_FOUND" };
  const resolved = await resolveScholarlyRecord({ record, db });
  if (resolved.status !== "resolved") {
    return { ok: false, status: 409, error: resolved.message, code: resolved.reason.toUpperCase() };
  }
  return {
    ok: true,
    paperId: resolved.paper.id,
    created: resolved.created,
    matchMethod: resolved.matchMethod,
    confidence: resolved.confidence
  };
}

export type SaveGalaxyPaperResult =
  | { ok: true; saved: true; duplicate: false }
  | { ok: true; saved: false; duplicate: true; existingPaperId: string }
  | { ok: false; status: number; error: string; code?: string };

export async function saveGalaxyPaperToLibrary(input: {
  workspaceId: string;
  userId: string;
  paperId: string;
  db?: Database;
}): Promise<SaveGalaxyPaperResult> {
  const db = input.db ?? prisma;
  const allowed = await canViewGalaxyPaper({
    db,
    userId: input.userId,
    workspaceId: input.workspaceId,
    paperId: input.paperId
  });
  if (!allowed) return { ok: false, status: 404, error: "Paper not found" };
  const paper = await db.paper.findUnique({
    where: { id: input.paperId },
    select: { id: true, title: true, doi: true, arxivId: true }
  });
  if (!paper) return { ok: false, status: 404, error: "Paper not found" };

  const existing = await db.workspacePaper.findUnique({
    where: { workspaceId_paperId: { workspaceId: input.workspaceId, paperId: input.paperId } },
    select: { paperId: true }
  });
  if (existing) {
    const readable = await readableLibraryPaperSet(db, input.workspaceId, input.userId, [
      input.paperId
    ]);
    return readable.has(input.paperId)
      ? { ok: true, saved: true, duplicate: false }
      : { ok: false, status: 404, error: "Paper not found" };
  }

  const duplicateId = await findLibraryDuplicate(input.userId, input.workspaceId, paper, db);
  if (duplicateId) {
    return { ok: true, saved: false, duplicate: true, existingPaperId: duplicateId };
  }

  try {
    await db.$transaction(async (tx) => {
      await tx.workspacePaper.create({
        data: {
          workspaceId: input.workspaceId,
          paperId: input.paperId,
          importedById: input.userId,
          tags: []
        }
      });
      await ensureLibraryResourceForWorkspacePaper(tx, {
        workspaceId: input.workspaceId,
        paperId: input.paperId,
        syncState: true
      });
    });
  } catch (error) {
    if (!(typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002")) {
      throw error;
    }
    return { ok: true, saved: true, duplicate: false };
  }
  return { ok: true, saved: true, duplicate: false };
}

export function findGraphEdgeBetween(
  edges: readonly GalaxyEdgeDto[],
  sourcePaperId: string,
  targetPaperId: string
): GalaxyEdgeDto[] {
  return edges.filter(
    (edge) =>
      (edge.sourcePaperId === sourcePaperId && edge.targetPaperId === targetPaperId) ||
      (edge.sourcePaperId === targetPaperId && edge.targetPaperId === sourcePaperId)
  );
}

export function localLexicalScore(a: { title: string; abstract: string | null }, b: { title: string; abstract: string | null }): number {
  return roundScore(
    lexicalCosineSimilarity(
      paperTextForSimilarity(a.title, a.abstract),
      paperTextForSimilarity(b.title, b.abstract)
    )
  );
}

export async function listGalaxyExplorations(input: {
  workspaceId: string;
  userId: string;
  db?: Database;
  limit?: number;
}): Promise<GalaxyExplorationDto[]> {
  const db = input.db ?? prisma;
  const rows = await db.galaxyExploration.findMany({
    where: { workspaceId: input.workspaceId, userId: input.userId },
    orderBy: [{ lastAccessedAt: "desc" }, { updatedAt: "desc" }],
    take: Math.max(1, Math.min(input.limit ?? 20, 50)),
    include: { focalPaper: { select: { title: true } } }
  });
  return rows.map((row) => ({
    id: row.id,
    workspaceId: row.workspaceId,
    name: row.name,
    focalPaperId: row.focalPaperId,
    focalTitle: row.focalPaper?.title ?? null,
    expandedPaperIds: row.expandedPaperIds,
    filters:
      row.filters && typeof row.filters === "object" && !Array.isArray(row.filters)
        ? (row.filters as Record<string, unknown>)
        : null,
    lastAccessedAt: row.lastAccessedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }));
}

export async function createGalaxyExploration(input: {
  workspaceId: string;
  userId: string;
  name: string;
  focalPaperId: string;
  expandedPaperIds?: readonly string[];
  filters?: Record<string, unknown> | null;
  db?: Database;
}): Promise<GalaxyExplorationDto | { ok: false; status: number; error: string }> {
  const db = input.db ?? prisma;
  const allowed = await canViewGalaxyPaper({
    db,
    userId: input.userId,
    workspaceId: input.workspaceId,
    paperId: input.focalPaperId
  });
  if (!allowed) return { ok: false, status: 404, error: "Paper not found" };
  const row = await db.galaxyExploration.create({
    data: {
      workspaceId: input.workspaceId,
      userId: input.userId,
      name: input.name.trim().slice(0, 160) || "Exploration",
      focalPaperId: input.focalPaperId,
      expandedPaperIds: [...new Set(input.expandedPaperIds ?? [])].slice(0, 200),
      filters: (input.filters ?? undefined) as never
    },
    include: { focalPaper: { select: { title: true } } }
  });
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    name: row.name,
    focalPaperId: row.focalPaperId,
    focalTitle: row.focalPaper?.title ?? null,
    expandedPaperIds: row.expandedPaperIds,
    filters:
      row.filters && typeof row.filters === "object" && !Array.isArray(row.filters)
        ? (row.filters as Record<string, unknown>)
        : null,
    lastAccessedAt: row.lastAccessedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
}

export async function deleteGalaxyExploration(input: {
  workspaceId: string;
  userId: string;
  explorationId: string;
  db?: Database;
}): Promise<boolean> {
  const db = input.db ?? prisma;
  const result = await db.galaxyExploration.deleteMany({
    where: { id: input.explorationId, workspaceId: input.workspaceId, userId: input.userId }
  });
  return result.count > 0;
}

export async function touchGalaxyExploration(input: {
  workspaceId: string;
  userId: string;
  explorationId: string;
  focalPaperId?: string;
  expandedPaperIds?: readonly string[];
  filters?: Record<string, unknown> | null;
  db?: Database;
}): Promise<GalaxyExplorationDto | null> {
  const db = input.db ?? prisma;
  const existing = await db.galaxyExploration.findFirst({
    where: { id: input.explorationId, workspaceId: input.workspaceId, userId: input.userId }
  });
  if (!existing) return null;
  const row = await db.galaxyExploration.update({
    where: { id: existing.id },
    data: {
      ...(input.focalPaperId ? { focalPaperId: input.focalPaperId } : {}),
      ...(input.expandedPaperIds ? { expandedPaperIds: [...new Set(input.expandedPaperIds)].slice(0, 200) } : {}),
      ...(input.filters !== undefined ? { filters: (input.filters ?? undefined) as never } : {}),
      lastAccessedAt: new Date()
    },
    include: { focalPaper: { select: { title: true } } }
  });
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    name: row.name,
    focalPaperId: row.focalPaperId,
    focalTitle: row.focalPaper?.title ?? null,
    expandedPaperIds: row.expandedPaperIds,
    filters:
      row.filters && typeof row.filters === "object" && !Array.isArray(row.filters)
        ? (row.filters as Record<string, unknown>)
        : null,
    lastAccessedAt: row.lastAccessedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
}
