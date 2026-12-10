/**
 * T3-7 — canonical retrieval scope and eligibility resolution.
 *
 * This is the authorization and currentness foundation of the pipeline:
 *   - the Workspace is always server-derived from the authenticated route;
 *   - Paper visibility reuses the authoritative Library read resolver;
 *   - only the current `DocumentVersion`, its active `ChunkSet`, a successful
 *     `ExtractionRun` and the current READY `EmbeddingGeneration` are eligible;
 *   - Qdrant is never consulted for scope or currentness.
 *
 * Workspace and Project scopes are resolved with deterministic keyset
 * pagination. The previous fixed 25-paper window silently omitted authorized
 * papers; the explicit operational ceiling in `types.ts` is observable through
 * `scopeComplete` and the `scope-truncated` degradation code.
 */

import { prisma } from "@paper-viewer/db";
import {
  collectionNameForFingerprint,
  computeConfigFingerprint
} from "@paper-viewer/db/embedding-identity";
import type {
  EmbeddingGenerationStatus,
  Prisma,
  PrismaClient
} from "@prisma/client";
import {
  evaluateLibraryResourcePolicy,
  libraryResourceReadScopeWhere,
  resolveLibraryWorkspaceAccess,
  type LibraryAccessMembership,
  type LibraryAccessWorkspace
} from "../library-access";
import { canAccessPaperForUser } from "../paper-access";
import {
  RETRIEVAL_V2_MAX_SCOPE_PAPERS,
  RETRIEVAL_V2_SCOPE_PAGE_SIZE,
  RETRIEVAL_V2_SCOPES,
  RetrievalV2Error,
  type RetrievalV2Filters,
  type RetrievalV2Scope
} from "./types";
import { resolveEmbeddingContract, type EmbeddingContract } from "../embedding/config";
import { withBoundedTransaction } from "./bounded-db";

export type RetrievalV2Db = PrismaClient;

export type AuthorizedPaper = { id: string; title: string };

export type DenseGeneration = {
  id: string;
  documentVersionId: string;
  chunkSetId: string;
  collectionName: string;
  dimensions: number;
  distanceMetric: string;
  normalization: string;
  configFingerprint: string;
};

export type EligibleDocument = {
  paperId: string;
  paperTitle: string;
  documentId: string;
  documentVersionId: string;
  documentVersion: number;
  chunkSetId: string;
  generation: DenseGeneration | null;
};

export type RetrievalEligibility = {
  workspaceId: string;
  viewerId: string;
  scope: { kind: RetrievalV2Scope; id: string | null };
  membership: LibraryAccessMembership;
  workspace: LibraryAccessWorkspace;
  papers: AuthorizedPaper[];
  /** False when the explicit operational paper ceiling was reached. */
  scopeComplete: boolean;
  eligibleDocuments: EligibleDocument[];
  activeContract: EmbeddingContract | null;
  activeFingerprint: string | null;
  collectionName: string | null;
  embeddingConfigurationError: boolean;
  chunkSetIds: string[];
  generations: DenseGeneration[];
};

const READY_GENERATION_STATUS: EmbeddingGenerationStatus = "READY";

/**
 * M4 — keep every `IN` predicate bounded. The scope ceiling already caps the
 * authorized paper set, but batching also prevents a single statement from
 * receiving a large parameter list when the ceiling is raised later.
 */
const IN_BATCH_SIZE = 250;

function batchIds(values: readonly string[], size = IN_BATCH_SIZE): string[][] {
  const unique = [...new Set(values.filter((value) => value.length > 0))];
  const batches: string[][] = [];
  for (let index = 0; index < unique.length; index += size) {
    batches.push(unique.slice(index, index + size));
  }
  return batches;
}

async function loadInBatches<TRow>(
  values: readonly string[],
  load: (batch: readonly string[]) => Promise<TRow[]>
): Promise<TRow[]> {
  const rows: TRow[] = [];
  for (const batch of batchIds(values)) {
    rows.push(...(await load(batch)));
  }
  return rows;
}

export type ScopeListing = {
  papers: AuthorizedPaper[];
  complete: boolean;
};

type PaperCursor = { createdAt: Date; paperId: string };

type WorkspacePaperRow = {
  paperId: string;
  createdAt: Date;
  paper: { title: string };
};

function normalizedPaperFilter(filters: RetrievalV2Filters | undefined): string[] {
  if (!filters?.paperIds) return [];
  const unique = new Set<string>();
  for (const paperId of filters.paperIds) {
    const trimmed = paperId.trim();
    if (trimmed.length > 0) unique.add(trimmed);
  }
  return [...unique].sort();
}

function intersectPaperFilter(
  papers: readonly AuthorizedPaper[],
  paperFilter: readonly string[],
  scope: RetrievalV2Scope,
  scopeId: string | null
): AuthorizedPaper[] {
  if (paperFilter.length === 0) return [...papers];
  if (scope === "paper") {
    // A direct paper scope may only confirm its own id; it can never widen or
    // silently select a different paper.
    if (paperFilter.length !== 1 || paperFilter[0] !== scopeId) {
      throw new RetrievalV2Error(
        "INVALID_FILTER",
        "paperIds must be omitted or equal the paper scope id.",
        400
      );
    }
    return [...papers];
  }
  const allowed = new Set(paperFilter);
  return papers.filter((paper) => allowed.has(paper.id));
}

/**
 * `LibraryResource` list projection with an explicit lifecycle filter. Archived
 * resources remain readable through direct paper scope (approved policy) but
 * are not part of list scopes.
 */
function activeReadableLibraryWhere(viewerId: string): Prisma.LibraryResourceWhereInput {
  return {
    AND: [{ state: "ACTIVE" }, libraryResourceReadScopeWhere(viewerId)]
  };
}

type ListOptions = {
  pageSize?: number;
  maxPapers?: number;
};

/**
 * Deterministic keyset pagination over visible WorkspacePapers.
 *
 * Order is `(createdAt desc, paperId asc)`. The composite cursor advances
 * strictly past the last row, so pages can neither duplicate nor omit records
 * within one stable dataset.
 */
export async function listAuthorizedWorkspacePapers(
  db: RetrievalV2Db,
  input: { workspaceId: string; viewerId: string },
  options: ListOptions = {}
): Promise<ScopeListing> {
  const pageSize = Math.max(1, options.pageSize ?? RETRIEVAL_V2_SCOPE_PAGE_SIZE);
  const maxPapers = Math.max(1, options.maxPapers ?? RETRIEVAL_V2_MAX_SCOPE_PAPERS);
  const papers: AuthorizedPaper[] = [];
  const seen = new Set<string>();
  let cursor: PaperCursor | null = null;

  for (;;) {
    const remaining = maxPapers - papers.length;
    if (remaining <= 0) return { papers, complete: false };
    const take = Math.min(pageSize, remaining);
    const rows: WorkspacePaperRow[] = await db.workspacePaper.findMany({
      where: {
        workspaceId: input.workspaceId,
        state: "visible",
        libraryResource: { is: activeReadableLibraryWhere(input.viewerId) },
        ...(cursor
          ? {
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, paperId: { gt: cursor.paperId } }
              ]
            }
          : {})
      },
      select: {
        paperId: true,
        createdAt: true,
        paper: { select: { title: true } }
      },
      orderBy: [{ createdAt: "desc" }, { paperId: "asc" }],
      take: take + 1
    });

    if (rows.length === 0) return { papers, complete: true };
    const page: WorkspacePaperRow[] = rows.slice(0, take);
    for (const row of page) {
      if (seen.has(row.paperId)) continue;
      seen.add(row.paperId);
      papers.push({ id: row.paperId, title: row.paper.title });
    }
    const hasMore = rows.length > take;
    if (!hasMore) return { papers, complete: true };
    const last: WorkspacePaperRow = page[page.length - 1]!;
    cursor = { createdAt: last.createdAt, paperId: last.paperId };
  }
}

/** Deterministic keyset pagination over visible Project papers. */
export async function listAuthorizedProjectPapers(
  db: RetrievalV2Db,
  input: { workspaceId: string; projectId: string; viewerId: string },
  options: ListOptions = {}
): Promise<ScopeListing | null> {
  const project = await db.project.findFirst({
    where: { id: input.projectId, workspaceId: input.workspaceId },
    select: { id: true }
  });
  if (!project) return null;

  const pageSize = Math.max(1, options.pageSize ?? RETRIEVAL_V2_SCOPE_PAGE_SIZE);
  const maxPapers = Math.max(1, options.maxPapers ?? RETRIEVAL_V2_MAX_SCOPE_PAPERS);
  const papers: AuthorizedPaper[] = [];
  const seen = new Set<string>();
  let cursor: PaperCursor | null = null;

  for (;;) {
    const remaining = maxPapers - papers.length;
    if (remaining <= 0) return { papers, complete: false };
    const take = Math.min(pageSize, remaining);
    const rows: WorkspacePaperRow[] = await db.workspacePaper.findMany({
      where: {
        workspaceId: input.workspaceId,
        projectId: input.projectId,
        state: "visible",
        libraryResource: { is: activeReadableLibraryWhere(input.viewerId) },
        ...(cursor
          ? {
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, paperId: { gt: cursor.paperId } }
              ]
            }
          : {})
      },
      select: {
        paperId: true,
        createdAt: true,
        paper: { select: { title: true } }
      },
      orderBy: [{ createdAt: "desc" }, { paperId: "asc" }],
      take: take + 1
    });

    if (rows.length === 0) return { papers, complete: true };
    const page: WorkspacePaperRow[] = rows.slice(0, take);
    for (const row of page) {
      if (seen.has(row.paperId)) continue;
      seen.add(row.paperId);
      papers.push({ id: row.paperId, title: row.paper.title });
    }
    const hasMore = rows.length > take;
    if (!hasMore) return { papers, complete: true };
    const last: WorkspacePaperRow = page[page.length - 1]!;
    cursor = { createdAt: last.createdAt, paperId: last.paperId };
  }
}

async function resolveAuthorizedPapers(
  db: RetrievalV2Db,
  workspaceId: string,
  viewerId: string,
  scope: RetrievalV2Scope,
  scopeId: string | null
): Promise<ScopeListing> {
  if (scope === "paper") {
    const paper = await db.paper.findUnique({
      where: { id: scopeId! },
      select: { id: true, title: true }
    });
    if (!paper) {
      throw new RetrievalV2Error("PAPER_NOT_FOUND", "Paper not found", 404);
    }
    // Retrieval only operates on Workspace-owned canonical documents. Requiring
    // the WorkspacePaper association keeps direct paper scope on the same
    // uniform-404 contract as every other unauthorized paper. Catalog/digest
    // previews are a separate surface and are not canonical retrieval scope.
    const link = await db.workspacePaper.findUnique({
      where: { workspaceId_paperId: { workspaceId, paperId: paper.id } },
      select: { workspaceId: true }
    });
    if (!link) {
      throw new RetrievalV2Error("PAPER_NOT_FOUND", "Paper not found", 404);
    }
    if (!(await canAccessPaperForUser(viewerId, workspaceId, paper.id, db))) {
      // Uniform 404: no existence oracle for another tenant or PRIVATE resource.
      throw new RetrievalV2Error("PAPER_NOT_FOUND", "Paper not found", 404);
    }
    return { papers: [paper], complete: true };
  }

  if (scope === "project") {
    const listing = await listAuthorizedProjectPapers(db, {
      workspaceId,
      projectId: scopeId!,
      viewerId
    });
    if (!listing) {
      throw new RetrievalV2Error("PROJECT_NOT_FOUND", "Project not found", 404);
    }
    return listing;
  }

  return listAuthorizedWorkspacePapers(db, { workspaceId, viewerId });
}

function chooseGeneration(
  rows: readonly {
    id: string;
    documentVersionId: string;
    chunkSetId: string;
    collectionName: string;
    dimensions: number;
    distanceMetric: string;
    normalization: string;
    configFingerprint: string;
    qdrantSyncedAt: Date | null;
  }[]
): Map<string, DenseGeneration> {
  const ranked = [...rows].sort((left, right) => {
    const leftTime = left.qdrantSyncedAt?.getTime() ?? 0;
    const rightTime = right.qdrantSyncedAt?.getTime() ?? 0;
    return rightTime - leftTime || left.id.localeCompare(right.id);
  });
  const byVersion = new Map<string, DenseGeneration>();
  for (const row of ranked) {
    if (byVersion.has(row.documentVersionId)) continue;
    byVersion.set(row.documentVersionId, {
      id: row.id,
      documentVersionId: row.documentVersionId,
      chunkSetId: row.chunkSetId,
      collectionName: row.collectionName,
      dimensions: row.dimensions,
      distanceMetric: row.distanceMetric,
      normalization: row.normalization,
      configFingerprint: row.configFingerprint
    });
  }
  return byVersion;
}

async function resolveEligibleDocuments(
  db: RetrievalV2Db,
  workspaceId: string,
  papers: readonly AuthorizedPaper[],
  activeContract: EmbeddingContract | null,
  activeFingerprint: string | null
): Promise<{
  eligibleDocuments: EligibleDocument[];
  generations: DenseGeneration[];
}> {
  if (papers.length === 0) {
    return { eligibleDocuments: [], generations: [] };
  }
  const titleById = new Map(papers.map((paper) => [paper.id, paper.title] as const));

  const documents = await loadInBatches(papers.map((paper) => paper.id), (batch) =>
    db.document.findMany({
      where: {
        workspaceId,
        paperId: { in: [...batch] },
        currentVersionId: { not: null }
      },
      select: { id: true, paperId: true, currentVersionId: true }
    })
  );
  if (documents.length === 0) {
    return { eligibleDocuments: [], generations: [] };
  }

  const versionIds = documents
    .map((document) => document.currentVersionId)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
  if (versionIds.length === 0) {
    return { eligibleDocuments: [], generations: [] };
  }

  const versions = await loadInBatches(versionIds, (batch) =>
    db.documentVersion.findMany({
      where: { workspaceId, id: { in: [...batch] } },
      select: {
        id: true,
        documentId: true,
        paperId: true,
        version: true,
        status: true,
        activeChunkSetId: true,
        activeExtractionRunId: true
      }
    })
  );
  const versionById = new Map(versions.map((version) => [version.id, version] as const));

  const chunkSetIds = versions
    .map((version) => version.activeChunkSetId)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
  const chunkSets = await loadInBatches(chunkSetIds, (batch) =>
    db.chunkSet.findMany({
      where: { workspaceId, id: { in: [...batch] } },
      select: {
        id: true,
        documentVersionId: true,
        extractionRunId: true,
        status: true
      }
    })
  );
  const chunkSetById = new Map(chunkSets.map((chunkSet) => [chunkSet.id, chunkSet] as const));

  const runIds = chunkSets
    .map((chunkSet) => chunkSet.extractionRunId)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
  const runs = await loadInBatches(runIds, (batch) =>
    db.extractionRun.findMany({
      where: { workspaceId, id: { in: [...batch] } },
      select: { id: true, documentVersionId: true, status: true }
    })
  );
  const runById = new Map(runs.map((run) => [run.id, run] as const));

  const eligible: Array<{
    paperId: string;
    documentId: string;
    documentVersionId: string;
    documentVersion: number;
    chunkSetId: string;
  }> = [];

  for (const document of documents) {
    const versionId = document.currentVersionId;
    if (!versionId) continue;
    const version = versionById.get(versionId);
    if (
      !version ||
      version.documentId !== document.id ||
      version.paperId !== document.paperId ||
      version.status !== "READY" ||
      !version.activeChunkSetId ||
      !version.activeExtractionRunId
    ) {
      continue;
    }
    const chunkSet = chunkSetById.get(version.activeChunkSetId);
    if (
      !chunkSet ||
      chunkSet.status !== "READY" ||
      chunkSet.documentVersionId !== version.id ||
      chunkSet.extractionRunId !== version.activeExtractionRunId
    ) {
      continue;
    }
    const run = runById.get(chunkSet.extractionRunId);
    if (!run || run.status !== "SUCCEEDED" || run.documentVersionId !== version.id) {
      continue;
    }
    eligible.push({
      paperId: document.paperId,
      documentId: document.id,
      documentVersionId: version.id,
      documentVersion: version.version,
      chunkSetId: chunkSet.id
    });
  }

  if (eligible.length === 0) {
    return { eligibleDocuments: [], generations: [] };
  }

  let generationByVersion = new Map<string, DenseGeneration>();
  if (activeContract && activeFingerprint) {
    const rows = await loadInBatches(
      eligible.map((document) => document.documentVersionId),
      (batch) =>
        db.embeddingGeneration.findMany({
          where: {
            workspaceId,
            documentVersionId: { in: [...batch] },
            configFingerprint: activeFingerprint,
            representationType: activeContract.representationType,
            status: READY_GENERATION_STATUS
          },
          select: {
            id: true,
            documentVersionId: true,
            chunkSetId: true,
            collectionName: true,
            dimensions: true,
            distanceMetric: true,
            normalization: true,
            configFingerprint: true,
            qdrantSyncedAt: true
          }
        })
    );
    generationByVersion = chooseGeneration(rows);
  }

  const eligibleDocuments: EligibleDocument[] = [];
  for (const entry of eligible) {
    const generation = generationByVersion.get(entry.documentVersionId) ?? null;
    // A generation is current only when it was built from the active chunk set.
    const compatibleGeneration =
      generation && generation.chunkSetId === entry.chunkSetId ? generation : null;
    eligibleDocuments.push({
      ...entry,
      paperTitle: titleById.get(entry.paperId) ?? "",
      generation: compatibleGeneration
    });
  }

  const generations = [
    ...new Map(
      eligibleDocuments
        .map((document) => document.generation)
        .filter((generation): generation is DenseGeneration => generation !== null)
        .map((generation) => [generation.id, generation] as const)
    ).values()
  ].sort((left, right) => left.id.localeCompare(right.id));

  return { eligibleDocuments, generations };
}

/**
 * Resolve the authenticated scope, current canonical pointers and the active
 * embedding contract. Throws `RetrievalV2Error` for authorization failures.
 */
export async function resolveRetrievalEligibility(
  input: {
    workspaceId: string;
    viewerId: string;
    scope: RetrievalV2Scope;
    scopeId: string | null;
    filters?: RetrievalV2Filters;
    /** Remaining overall request budget; enables a PostgreSQL statement timeout. */
    timeoutMs?: number;
  },
  db: RetrievalV2Db = prisma
): Promise<RetrievalEligibility> {
  if (!(RETRIEVAL_V2_SCOPES as readonly string[]).includes(input.scope)) {
    throw new RetrievalV2Error("INVALID_SCOPE", "Invalid retrieval scope.", 400);
  }

  const run = async (client: RetrievalV2Db): Promise<RetrievalEligibility> => {
    const access = await resolveLibraryWorkspaceAccess(input.viewerId, input.workspaceId, client);
    if (!access) {
      throw new RetrievalV2Error("WORKSPACE_NOT_FOUND", "Workspace not found", 404);
    }

    const scopeId = input.scope === "workspace" ? null : input.scopeId;
    if (input.scope !== "workspace" && (!scopeId || scopeId.trim().length === 0)) {
      throw new RetrievalV2Error("INVALID_SCOPE", "This scope requires scopeId.", 400);
    }

    const authorized = await resolveAuthorizedPapers(
      client,
      input.workspaceId,
      input.viewerId,
      input.scope,
      scopeId
    );
    const papers = intersectPaperFilter(
      authorized.papers,
      normalizedPaperFilter(input.filters),
      input.scope,
      scopeId
    );

    let activeContract: EmbeddingContract | null = null;
    let activeFingerprint: string | null = null;
    let collectionName: string | null = null;
    let embeddingConfigurationError = false;
    try {
      activeContract = await resolveEmbeddingContract(input.workspaceId, client);
      if (activeContract) {
        activeFingerprint = computeConfigFingerprint({
          ...activeContract,
          representationType: activeContract.representationType
        });
        collectionName = collectionNameForFingerprint(activeFingerprint);
      }
    } catch {
      // A malformed Workspace config disables only the dense channel. Lexical
      // retrieval and authorization remain independent and safe.
      activeContract = null;
      activeFingerprint = null;
      collectionName = null;
      embeddingConfigurationError = true;
    }

    const { eligibleDocuments, generations } = await resolveEligibleDocuments(
      client,
      input.workspaceId,
      papers,
      activeContract,
      activeFingerprint
    );

    return {
      workspaceId: input.workspaceId,
      viewerId: input.viewerId,
      scope: { kind: input.scope, id: scopeId },
      membership: access.membership,
      workspace: access.workspace,
      papers,
      scopeComplete: authorized.complete,
      eligibleDocuments,
      activeContract,
      activeFingerprint,
      collectionName,
      embeddingConfigurationError,
      chunkSetIds: [...new Set(eligibleDocuments.map((document) => document.chunkSetId))].sort(),
      generations
    };
  };

  if (input.timeoutMs === undefined) return run(db);
  return withBoundedTransaction(db, input.timeoutMs, (client) =>
    run(client as unknown as RetrievalV2Db)
  );
}

/**
 * Revalidate membership, Workspace state, Library resources and list-scope
 * visibility immediately before materialization.
 *
 * Request-start membership/Workspace values are deliberately not trusted here:
 * both are re-read from PostgreSQL. A revoked membership or a deleted
 * Workspace drops every candidate; an archived Workspace remains readable per
 * the approved policy. No result is returned from a stale authorization
 * snapshot alone.
 */
export async function revalidateReadablePaperIds(
  input: {
    workspaceId: string;
    viewerId: string;
    scope: RetrievalV2Scope;
    /** Required for project scope; re-checked against the current filing. */
    scopeId?: string | null;
    paperIds: readonly string[];
    /** Remaining overall request budget; enables a PostgreSQL statement timeout. */
    timeoutMs?: number;
  },
  db: RetrievalV2Db = prisma
): Promise<Set<string>> {
  const unique = [...new Set(input.paperIds.filter((id) => id.length > 0))];
  if (unique.length === 0) return new Set();

  const run = async (client: RetrievalV2Db): Promise<Set<string>> => {
    const access = await resolveLibraryWorkspaceAccess(input.viewerId, input.workspaceId, client);
    if (!access) return new Set();

    const [resources, workspacePapers] = await Promise.all([
      client.libraryResource.findMany({
        where: { workspaceId: input.workspaceId, paperId: { in: unique } },
        select: {
          id: true,
          workspaceId: true,
          paperId: true,
          accessScope: true,
          state: true,
          ownerId: true
        }
      }),
      client.workspacePaper.findMany({
        where: { workspaceId: input.workspaceId, paperId: { in: unique } },
        select: { paperId: true, state: true, projectId: true }
      })
    ]);

    const linkByPaper = new Map(workspacePapers.map((row) => [row.paperId, row] as const));
    const readable = new Set<string>();
    for (const resource of resources) {
      const link = linkByPaper.get(resource.paperId);
      // Direct paper scope still requires the Workspace link; removal during a
      // request is a revocation. List scopes additionally require visibility.
      if (!link) continue;
      if (input.scope !== "paper" && link.state !== "visible") continue;
      // Project scope must re-check the current filing. A paper moved to another
      // project (or back to the library root) during the request is no longer
      // in scope, even if it remains readable in the Workspace.
      if (input.scope === "project") {
        if (!input.scopeId || link.projectId !== input.scopeId) continue;
      }
      const policy = evaluateLibraryResourcePolicy({
        resource,
        membership: access.membership,
        workspace: access.workspace
      });
      if (!policy.ok || !policy.permissions.read) continue;
      readable.add(resource.paperId);
    }
    return readable;
  };

  if (input.timeoutMs === undefined) return run(db);
  return withBoundedTransaction(db, input.timeoutMs, (client) =>
    run(client as unknown as RetrievalV2Db)
  );
}
