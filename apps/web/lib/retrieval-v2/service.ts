/**
 * T3-7 — canonical hybrid retrieval orchestration.
 *
 * Flow:
 *   authenticated scope → current canonical eligibility → independent lexical
 *   and dense candidate generation → canonical PostgreSQL revalidation →
 *   Reciprocal Rank Fusion → deterministic ordering → provenance DTO.
 *
 * Qdrant never authorizes and never proves currentness. Every candidate id is
 * resolved back to a current canonical `DocumentChunk` before it can appear in
 * the response, and every dense candidate's generation is re-read from
 * PostgreSQL rather than trusted from the request-start snapshot.
 *
 * The overall deadline is request-scoped and hard at the orchestration boundary:
 * no success response is returned after it expires. Individual channel budgets
 * only degrade that channel. See `deadline.ts` for the exact cancellation
 * guarantees and the unavoidable limitations.
 */

import { prisma } from "@paper-viewer/db";
import type { QdrantClient } from "../qdrant/client";
import { QdrantError } from "../qdrant/client";
import { createQdrantClient } from "../qdrant/client";
import { resolveQdrantConfig } from "../qdrant/config";
import { createLogger } from "../logging/logger";
import { LOG_EVENTS } from "../logging/types";
import { loadCanonicalChunks, matchesChunkFilters, type CanonicalChunk } from "./canonical";
import { buildRetrievalCitation } from "./citation";
import {
  decodeRetrievalCursor,
  encodeRetrievalCursor,
  type RetrievalCursorBinding
} from "./cursor";
import { createRetrievalDeadline } from "./deadline";
import {
  searchDense,
  validateDenseHits,
  type DenseCandidate
} from "./dense";
import { fuseRetrievalCandidates, fusedCandidateCursorKey } from "./fusion";
import { searchLexical, type LexicalCandidate } from "./lexical";
import { embedRetrievalQuery, QueryEmbeddingError } from "./query-embedding";
import {
  revalidateReadablePaperIds,
  resolveRetrievalEligibility,
  type RetrievalEligibility,
  type RetrievalV2Db
} from "./scope";
import {
  RETRIEVAL_V2_BLOCK_KINDS,
  RETRIEVAL_V2_DENSE_BUDGET_MS,
  RETRIEVAL_V2_DENSE_SEARCH_LIMIT,
  RETRIEVAL_V2_DENSE_VALIDATED_DEPTH,
  RETRIEVAL_V2_LEXICAL_BUDGET_MS,
  RETRIEVAL_V2_LEXICAL_DEPTH,
  RETRIEVAL_V2_MAX_CURSOR_LENGTH,
  RETRIEVAL_V2_MAX_PAPER_FILTERS,
  RETRIEVAL_V2_MAX_QUERY_LENGTH,
  RETRIEVAL_V2_MAX_SCOPE_ID_LENGTH,
  RETRIEVAL_V2_OVERALL_BUDGET_MS,
  RETRIEVAL_V2_PER_PAPER_CAP,
  RETRIEVAL_V2_SCHEMA_VERSION,
  RETRIEVAL_V2_SCOPES,
  RetrievalV2Error,
  clampRetrievalLimit,
  truncateRetrievalText,
  type RetrievalV2Coverage,
  type RetrievalV2Degradation,
  type RetrievalV2DegradationCode,
  type RetrievalV2Filters,
  type RetrievalV2Mode,
  type RetrievalV2Pagination,
  type RetrievalV2Request,
  type RetrievalV2Result
} from "./types";

const log = createLogger({ category: "AI_AND_LLM", subsystem: "RETRIEVAL" });

export type RetrievalV2ServiceRequest = RetrievalV2Request & {
  workspaceId: string;
  viewerId: string;
  /** Request cancellation, normally `request.signal` from the route. */
  signal?: AbortSignal;
};

export type RetrievalV2Dependencies = {
  resolveEligibility?: typeof resolveRetrievalEligibility;
  lexicalSearch?: typeof searchLexical;
  embedQuery?: typeof embedRetrievalQuery;
  denseSearch?: typeof searchDense;
  validateDense?: typeof validateDenseHits;
  loadChunks?: typeof loadCanonicalChunks;
  revalidatePapers?: typeof revalidateReadablePaperIds;
  getQdrantClient?: () => { client: QdrantClient | null; configurationError: boolean };
  now?: () => number;
  /** Test seam; production always uses the published overall budget. */
  overallBudgetMs?: number;
  /** Test seam; production resolves `AUTH_SECRET`. */
  cursorSecret?: string;
};

function defaultQdrantClient(): { client: QdrantClient | null; configurationError: boolean } {
  try {
    const config = resolveQdrantConfig();
    return config
      ? {
          client: createQdrantClient(config, { retryDelaysMs: [] }),
          configurationError: false
        }
      : { client: null, configurationError: false };
  } catch {
    return { client: null, configurationError: true };
  }
}

function invalid(code: "INVALID_QUERY" | "QUERY_TOO_LONG" | "INVALID_SCOPE" | "INVALID_FILTER", message: string): never {
  throw new RetrievalV2Error(code, message, 400);
}

function validateRequest(request: RetrievalV2ServiceRequest): {
  query: string;
  limit: number;
  cursor: string | null;
} {
  if (!(RETRIEVAL_V2_SCOPES as readonly string[]).includes(String(request.scope))) {
    invalid("INVALID_SCOPE", "Invalid retrieval scope.");
  }

  const rawQuery = typeof request.query === "string" ? request.query : "";
  const query = rawQuery.trim();
  if (query.length === 0) invalid("INVALID_QUERY", "Query must not be empty.");
  if (query.length > RETRIEVAL_V2_MAX_QUERY_LENGTH) {
    invalid("QUERY_TOO_LONG", "Query is too long.");
  }

  if (request.scopeId !== undefined && request.scopeId !== null && typeof request.scopeId !== "string") {
    invalid("INVALID_SCOPE", "Invalid scope id.");
  }
  const scopeId = typeof request.scopeId === "string" ? request.scopeId.trim() : null;
  if (request.scope !== "workspace" && !scopeId) {
    invalid("INVALID_SCOPE", "This scope requires scopeId.");
  }
  if (request.scope === "workspace" && scopeId) {
    invalid("INVALID_SCOPE", "Workspace scope must not include scopeId.");
  }
  if (scopeId && scopeId.length > RETRIEVAL_V2_MAX_SCOPE_ID_LENGTH) {
    invalid("INVALID_SCOPE", "Invalid scope id.");
  }

  let cursor: string | null = null;
  if (request.cursor !== undefined && request.cursor !== null) {
    if (
      typeof request.cursor !== "string" ||
      request.cursor.length === 0 ||
      request.cursor.length > RETRIEVAL_V2_MAX_CURSOR_LENGTH
    ) {
      throw new RetrievalV2Error("INVALID_CURSOR", "Invalid retrieval cursor.", 400);
    }
    cursor = request.cursor;
  }

  const filters = request.filters;
  if (
    filters !== undefined &&
    (typeof filters !== "object" || filters === null || Array.isArray(filters))
  ) {
    invalid("INVALID_FILTER", "Invalid filters.");
  }
  if (filters?.paperIds !== undefined) {
    if (!Array.isArray(filters.paperIds) || filters.paperIds.length > RETRIEVAL_V2_MAX_PAPER_FILTERS) {
      invalid("INVALID_FILTER", "Too many paper filters.");
    }
    for (const paperId of filters.paperIds) {
      if (
        typeof paperId !== "string" ||
        paperId.trim().length === 0 ||
        paperId.length > RETRIEVAL_V2_MAX_SCOPE_ID_LENGTH
      ) {
        invalid("INVALID_FILTER", "Invalid paper filter.");
      }
    }
  }
  if (filters?.pageRange !== undefined) {
    const range = filters.pageRange;
    if (
      typeof range !== "object" ||
      range === null ||
      !Number.isInteger(range.from) ||
      !Number.isInteger(range.to) ||
      range.from < 1 ||
      range.to < range.from
    ) {
      invalid("INVALID_FILTER", "Invalid page range.");
    }
  }
  if (filters?.blockKinds !== undefined) {
    if (
      !Array.isArray(filters.blockKinds) ||
      filters.blockKinds.length > RETRIEVAL_V2_BLOCK_KINDS.length
    ) {
      invalid("INVALID_FILTER", "Invalid block-kind filter.");
    }
    for (const kind of filters.blockKinds) {
      if (!(RETRIEVAL_V2_BLOCK_KINDS as readonly string[]).includes(String(kind))) {
        invalid("INVALID_FILTER", "Invalid block-kind filter.");
      }
    }
  }

  return { query, limit: clampRetrievalLimit(request.limit), cursor };
}

function mapEmbeddingFailure(error: QueryEmbeddingError): RetrievalV2Degradation {
  if (error.code === "embeddings-not-configured") {
    return { code: "embeddings-not-configured", retriever: "dense" };
  }
  if (error.code === "embedding-config-error") {
    return { code: "dense-config-error", retriever: "dense" };
  }
  return { code: "embedding-failed", retriever: "dense" };
}

function mapQdrantFailure(error: QdrantError): RetrievalV2DegradationCode {
  if (error.code === "timeout") return "dense-timeout";
  if (error.code === "collection-incompatible") return "dense-incompatible";
  if (error.code === "collection-missing") return "dense-collection-missing";
  if (error.code === "invalid-request") return "dense-config-error";
  if (error.code === "http-error" && (error.status === 401 || error.status === 403)) {
    return "dense-config-error";
  }
  if (error.code === "http-error" && error.status === 404) return "dense-collection-missing";
  return "dense-unavailable";
}

function elapsed(startedAt: number, now: () => number): number {
  return Math.max(0, now() - startedAt);
}

type LexicalOutcome =
  | { ok: true; candidates: LexicalCandidate[]; durationMs: number }
  | { ok: false; durationMs: number };

type DenseOutcome =
  | {
      ok: true;
      candidates: DenseCandidate[];
      rawCandidateCount: number;
      /** Number of canonical-validated candidates before the depth slice. */
      validatedTotal: number;
      staleHitsDropped: number;
      crossWorkspaceHitsDropped: number;
      durationMs: number;
    }
  | {
      ok: false;
      rawCandidateCount: number;
      staleHitsDropped: number;
      crossWorkspaceHitsDropped: number;
      degradation: RetrievalV2Degradation;
      durationMs: number;
    };

function emptyCounts(eligibility: RetrievalEligibility) {
  return {
    authorizedPapers: eligibility.papers.length,
    eligibleDocuments: eligibility.eligibleDocuments.length,
    denseGenerations: eligibility.generations.length,
    lexicalCandidates: 0,
    denseCandidates: 0,
    denseValidated: 0,
    staleDenseHitsDropped: 0,
    invalidCandidatesDropped: 0
  };
}

function denseCoverage(eligibility: RetrievalEligibility): RetrievalV2Coverage["dense"] {
  const eligibleDocuments = eligibility.eligibleDocuments.length;
  const coveredDocuments = eligibility.eligibleDocuments.filter(
    (document) => document.generation !== null
  ).length;
  const status: RetrievalV2Coverage["dense"]["status"] =
    eligibleDocuments === 0
      ? "empty"
      : coveredDocuments === 0
        ? "none"
        : coveredDocuments === eligibleDocuments
          ? "full"
          : "partial";
  return { eligibleDocuments, coveredDocuments, status };
}

export async function retrieveCanonicalV2(
  request: RetrievalV2ServiceRequest,
  db: RetrievalV2Db = prisma,
  dependencies: RetrievalV2Dependencies = {}
): Promise<RetrievalV2Result> {
  const now = dependencies.now ?? Date.now;
  const startedAt = now();
  const { query, limit, cursor } = validateRequest(request);
  const filters: RetrievalV2Filters | undefined = request.filters;
  const scopeId = request.scopeId?.trim() ?? null;
  const cursorBinding: RetrievalCursorBinding = {
    workspaceId: request.workspaceId,
    viewerId: request.viewerId,
    scope: request.scope,
    scopeId,
    query,
    ...(filters ? { filters } : {})
  };
  // Decode before any database work: an invalid, tampered or cross-scope
  // cursor fails fast and never reaches eligibility or Qdrant.
  const after =
    cursor === null
      ? undefined
      : decodeRetrievalCursor(
          cursor,
          cursorBinding,
          dependencies.cursorSecret
        );
  const resolveEligibility = dependencies.resolveEligibility ?? resolveRetrievalEligibility;
  const lexicalSearch = dependencies.lexicalSearch ?? searchLexical;
  const embedQuery = dependencies.embedQuery ?? embedRetrievalQuery;
  const denseSearch = dependencies.denseSearch ?? searchDense;
  const validateDense = dependencies.validateDense ?? validateDenseHits;
  const loadChunks = dependencies.loadChunks ?? loadCanonicalChunks;
  const revalidatePapers = dependencies.revalidatePapers ?? revalidateReadablePaperIds;
  const getQdrantClient = dependencies.getQdrantClient ?? defaultQdrantClient;

  const deadline = createRetrievalDeadline({
    budgetMs: dependencies.overallBudgetMs ?? RETRIEVAL_V2_OVERALL_BUDGET_MS,
    startedAt,
    now,
    ...(request.signal ? { externalSignal: request.signal } : {})
  });

  try {
    deadline.check("start");

    let eligibility: RetrievalEligibility;
    try {
      eligibility = await deadline.race(
        resolveEligibility(
          {
            workspaceId: request.workspaceId,
            viewerId: request.viewerId,
            scope: request.scope,
            scopeId: request.scopeId?.trim() ?? null,
            ...(filters ? { filters } : {}),
            timeoutMs: Math.max(1, deadline.remainingMs())
          },
          db
        ),
        "eligibility"
      );
      deadline.check("eligibility");
    } catch (error) {
      if (error instanceof RetrievalV2Error) throw error;
      deadline.check("eligibility");
      log.error(LOG_EVENTS.RETRIEVAL_REQUEST_FAILED, {
        workspaceId: request.workspaceId,
        resourceType: "Workspace",
        operation: "retrieval.v2",
        outcome: "FAILURE",
        error,
        metadata: { stage: "eligibility" }
      });
      throw new RetrievalV2Error(
        "RETRIEVAL_UNAVAILABLE",
        "Retrieval is temporarily unavailable.",
        503
      );
    }

    const counters = emptyCounts(eligibility);
    const coverage: RetrievalV2Coverage = {
      scope: {
        authorizedPapers: eligibility.papers.length,
        complete: eligibility.scopeComplete
      },
      dense: denseCoverage(eligibility)
    };

    log.info(LOG_EVENTS.RETRIEVAL_REQUEST_STARTED, {
      workspaceId: eligibility.workspaceId,
      operation: "retrieval.v2",
      metadata: {
        scopeKind: eligibility.scope.kind,
        queryLength: query.length,
        limit,
        authorizedPapers: counters.authorizedPapers,
        eligibleDocuments: counters.eligibleDocuments,
        denseGenerations: counters.denseGenerations,
        scopeComplete: coverage.scope.complete,
        denseCoverage: coverage.dense.status
      }
    });

    const lexicalBudgetMs = deadline.stageBudget(RETRIEVAL_V2_LEXICAL_BUDGET_MS);
    const lexicalPromise = (async (): Promise<LexicalOutcome> => {
      const stageStart = now();
      try {
        const candidates = await lexicalSearch(
          {
            workspaceId: eligibility.workspaceId,
            paperIds: eligibility.papers.map((paper) => paper.id),
            query,
            ...(filters ? { filters } : {}),
            timeoutMs: Math.max(1, lexicalBudgetMs)
          },
          db
        );
        return { ok: true, candidates, durationMs: elapsed(stageStart, now) };
      } catch {
        return { ok: false, durationMs: elapsed(stageStart, now) };
      }
    })();

    const densePromise = (async (): Promise<DenseOutcome> => {
      const stageStart = now();
      const unavailable = (code: RetrievalV2DegradationCode): DenseOutcome => ({
        ok: false,
        rawCandidateCount: 0,
        staleHitsDropped: 0,
        crossWorkspaceHitsDropped: 0,
        degradation: { code, retriever: "dense" },
        durationMs: elapsed(stageStart, now)
      });

      const contract = eligibility.activeContract;
      const fingerprint = eligibility.activeFingerprint;
      const collectionName = eligibility.collectionName;
      if (!contract || !fingerprint || !collectionName) {
        return unavailable(
          eligibility.embeddingConfigurationError ? "dense-config-error" : "embeddings-not-configured"
        );
      }
      if (eligibility.generations.length === 0) return unavailable("dense-not-ready");

      const qdrant = getQdrantClient();
      if (qdrant.configurationError) return unavailable("dense-config-error");
      if (!qdrant.client) return unavailable("dense-unavailable");

      const denseBudgetMs = deadline.stageBudget(RETRIEVAL_V2_DENSE_BUDGET_MS);
      if (denseBudgetMs <= 0) return unavailable("dense-timeout");

      // Only papers with a current, compatible generation can contribute a
      // dense point. Empty means the dense channel is not ready, not "search
      // everything": an empty scope filter is never sent to Qdrant.
      const densePaperIds = [
        ...new Set(
          eligibility.eligibleDocuments
            .filter((document) => document.generation !== null)
            .map((document) => document.paperId)
        )
      ].sort();
      if (densePaperIds.length === 0) return unavailable("dense-not-ready");

      let vector: number[];
      try {
        vector = await embedQuery(
          {
            workspaceId: eligibility.workspaceId,
            query,
            contract,
            configFingerprint: fingerprint,
            timeoutMs: denseBudgetMs
          },
          db
        );
      } catch (error) {
        if (error instanceof QueryEmbeddingError) {
          return {
            ok: false,
            rawCandidateCount: 0,
            staleHitsDropped: 0,
            crossWorkspaceHitsDropped: 0,
            degradation: mapEmbeddingFailure(error),
            durationMs: elapsed(stageStart, now)
          };
        }
        return unavailable("embedding-failed");
      }

      let hits;
      try {
        const searchBudgetMs = deadline.stageBudget(RETRIEVAL_V2_DENSE_BUDGET_MS);
        if (searchBudgetMs <= 0) return unavailable("dense-timeout");
        const collection = await qdrant.client.getCollection(collectionName, {
          timeoutMs: searchBudgetMs
        });
        if (!collection.exists) return unavailable("dense-collection-missing");
        if (
          collection.size !== contract.dimensions ||
          collection.distance.toLowerCase() !== contract.distanceMetric.toLowerCase()
        ) {
          return unavailable("dense-incompatible");
        }
        hits = await denseSearch(
          {
            collectionName,
            vector,
            workspaceId: eligibility.workspaceId,
            paperIds: densePaperIds,
            generationIds: eligibility.generations.map((generation) => generation.id),
            configFingerprint: fingerprint,
            dimensions: contract.dimensions,
            distanceMetric: contract.distanceMetric,
            ...(filters ? { filters } : {}),
            limit: RETRIEVAL_V2_DENSE_SEARCH_LIMIT,
            timeoutMs: searchBudgetMs,
            signal: deadline.signal
          },
          qdrant.client
        );
      } catch (error) {
        if (error instanceof QdrantError) {
          return {
            ok: false,
            rawCandidateCount: 0,
            staleHitsDropped: 0,
            crossWorkspaceHitsDropped: 0,
            degradation: { code: mapQdrantFailure(error), retriever: "dense" },
            durationMs: elapsed(stageStart, now)
          };
        }
        return unavailable("dense-unavailable");
      }

      try {
        const validated = await validateDense(
          {
            workspaceId: eligibility.workspaceId,
            hits,
            generations: eligibility.generations,
            authorizedPaperIds: eligibility.papers.map((paper) => paper.id),
            ...(filters ? { filters } : {}),
            activeFingerprint: fingerprint,
            activeDimensions: contract.dimensions,
            activeDistanceMetric: contract.distanceMetric,
            activeCollectionName: collectionName,
            timeoutMs: Math.max(1, deadline.remainingMs())
          },
          db
        );
        if (validated.crossWorkspaceHitsDropped > 0) {
          log.warn(LOG_EVENTS.AUTHZ_WORKSPACE_ISOLATION_VIOLATION, {
            workspaceId: eligibility.workspaceId,
            operation: "retrieval.v2",
            outcome: "DENIED",
            metadata: {
              stage: "dense-validation",
              droppedCandidates: validated.crossWorkspaceHitsDropped
            }
          });
        }
        if (validated.scopeViolationsDropped > 0) {
          log.warn(LOG_EVENTS.AUTHZ_WORKSPACE_ISOLATION_VIOLATION, {
            workspaceId: eligibility.workspaceId,
            operation: "retrieval.v2",
            outcome: "DENIED",
            metadata: {
              stage: "dense-payload-scope-validation",
              droppedCandidates: validated.scopeViolationsDropped
            }
          });
        }
        return {
          ok: true,
          candidates: validated.candidates.slice(0, RETRIEVAL_V2_DENSE_VALIDATED_DEPTH),
          rawCandidateCount: hits.length,
          validatedTotal: validated.candidates.length,
          staleHitsDropped: validated.staleHitsDropped,
          crossWorkspaceHitsDropped: validated.crossWorkspaceHitsDropped,
          durationMs: elapsed(stageStart, now)
        };
      } catch {
        return unavailable("dense-unavailable");
      }
    })();

    const [lexicalOutcome, denseOutcome] = await Promise.all([
      deadline.stage(lexicalPromise, RETRIEVAL_V2_LEXICAL_BUDGET_MS, () => ({
        ok: false as const,
        durationMs: deadline.elapsed()
      })),
      deadline.stage(densePromise, RETRIEVAL_V2_DENSE_BUDGET_MS, () => ({
        ok: false as const,
        rawCandidateCount: 0,
        staleHitsDropped: 0,
        crossWorkspaceHitsDropped: 0,
        degradation: { code: "dense-timeout" as const, retriever: "dense" as const },
        durationMs: deadline.elapsed()
      }))
    ]);

    deadline.check("channels");

    counters.lexicalCandidates = lexicalOutcome.ok ? lexicalOutcome.candidates.length : 0;
    counters.denseCandidates = denseOutcome.rawCandidateCount;
    counters.denseValidated = denseOutcome.ok ? denseOutcome.candidates.length : 0;
    counters.staleDenseHitsDropped = denseOutcome.staleHitsDropped;

    const lexicalIds = lexicalOutcome.ok
      ? lexicalOutcome.candidates.map((candidate) => candidate.chunkId)
      : [];
    const denseIds = denseOutcome.ok
      ? denseOutcome.candidates.map((candidate) => candidate.chunkId)
      : [];
    const candidateIds = [...new Set([...lexicalIds, ...denseIds])];

    const denseExpectations = new Map(
      (denseOutcome.ok ? denseOutcome.candidates : []).map(
        (candidate) =>
          [
            candidate.chunkId,
            {
              generationId: candidate.generationId,
              expected: {
                paperId: candidate.paperId,
                extractionRunId: candidate.extractionRunId,
                chunkSetId: candidate.chunkSetId,
                documentVersionId: candidate.documentVersionId,
                chunkerVersion: candidate.chunkerVersion,
                blockKind: candidate.blockKind,
                pageNumber: candidate.pageNumber,
                endPage: candidate.endPage
              }
            }
          ] as const
      )
    );
    const contract = eligibility.activeContract;

    let canonicalChunks: Map<string, CanonicalChunk>;
    let readablePapers: Set<string>;
    try {
      canonicalChunks = await deadline.race(
        loadChunks(db, eligibility.workspaceId, candidateIds, {
          ...(denseExpectations.size > 0
            ? {
                dense: denseExpectations,
                activeFingerprint: eligibility.activeFingerprint ?? "",
                activeDimensions: contract?.dimensions ?? 0,
                activeDistanceMetric: contract?.distanceMetric ?? "",
                activeNormalization: contract?.normalization ?? "",
                activeCollectionName: eligibility.collectionName ?? "",
                activeRepresentationType: contract?.representationType ?? "chunk"
              }
            : {}),
          timeoutMs: Math.max(1, deadline.remainingMs())
        }),
        "canonical-validation"
      );
      deadline.check("canonical-validation");
      readablePapers = await deadline.race(
        revalidatePapers(
          {
            workspaceId: eligibility.workspaceId,
            viewerId: eligibility.viewerId,
            scope: eligibility.scope.kind,
            scopeId: eligibility.scope.id,
            paperIds: [...new Set([...canonicalChunks.values()].map((chunk) => chunk.paperId))],
            timeoutMs: Math.max(1, deadline.remainingMs())
          },
          db
        ),
        "authorization-revalidation"
      );
      deadline.check("authorization-revalidation");
    } catch (error) {
      if (error instanceof RetrievalV2Error) throw error;
      deadline.check("canonical-validation");
      log.error(LOG_EVENTS.RETRIEVAL_REQUEST_FAILED, {
        workspaceId: eligibility.workspaceId,
        operation: "retrieval.v2",
        outcome: "FAILURE",
        error,
        metadata: { stage: "canonical-validation" }
      });
      throw new RetrievalV2Error(
        "RETRIEVAL_UNAVAILABLE",
        "Retrieval is temporarily unavailable.",
        503
      );
    }

    const denseCanonicalDrops = denseIds.filter((id) => !canonicalChunks.has(id)).length;
    counters.staleDenseHitsDropped += denseCanonicalDrops;

    const validChunks = new Map<string, CanonicalChunk>();
    for (const [id, chunk] of canonicalChunks) {
      if (!readablePapers.has(chunk.paperId)) continue;
      if (!matchesChunkFilters(chunk, filters)) continue;
      validChunks.set(id, chunk);
    }

    const validLexicalIds = lexicalIds.filter((id) => validChunks.has(id));
    const validDenseIds = denseIds.filter((id) => validChunks.has(id));
    counters.invalidCandidatesDropped = candidateIds.filter((id) => !validChunks.has(id)).length;

    // A paper-scoped request is already constrained to one paper. Applying the
    // workspace/project diversity cap there would silently turn `limit` into a
    // hard maximum of five chunks. Keep the cap for list scopes only.
    const perPaperCap =
      eligibility.scope.kind === "paper" ? undefined : RETRIEVAL_V2_PER_PAPER_CAP;
    // Fetch one extra fused item to distinguish "last page" from "more exists"
    // without a second retrieval pass.
    const fusedPage = fuseRetrievalCandidates({
      lexical: validLexicalIds,
      dense: validDenseIds,
      chunks: validChunks,
      limit: limit + 1,
      ...(perPaperCap !== undefined ? { perPaperCap } : {}),
      ...(after ? { after } : {})
    });
    const page = fusedPage.slice(0, limit);
    const hasMore = fusedPage.length > limit;

    // A channel that returned exactly its configured depth may have more
    // canonical matches that were never fetched. If the fused page is also the
    // last page, completeness cannot be claimed; surface the bounded window.
    const lexicalSaturated =
      lexicalOutcome.ok && lexicalOutcome.candidates.length >= RETRIEVAL_V2_LEXICAL_DEPTH;
    const denseSaturated =
      denseOutcome.ok && denseOutcome.validatedTotal >= RETRIEVAL_V2_DENSE_VALIDATED_DEPTH;
    const windowTruncated = !hasMore && (lexicalSaturated || denseSaturated);

    const last = page[page.length - 1];
    const nextCursor =
      hasMore && last
        ? encodeRetrievalCursor(
            fusedCandidateCursorKey(last),
            cursorBinding,
            dependencies.cursorSecret
          )
        : null;
    const pagination: RetrievalV2Pagination = {
      limit,
      hasMore,
      nextCursor,
      window: {
        lexicalDepth: RETRIEVAL_V2_LEXICAL_DEPTH,
        denseDepth: RETRIEVAL_V2_DENSE_VALIDATED_DEPTH,
        truncated: windowTruncated
      }
    };

    const mode: RetrievalV2Mode =
      lexicalOutcome.ok && denseOutcome.ok
        ? "hybrid"
        : lexicalOutcome.ok
          ? "lexical"
          : "dense";

    const degradations: RetrievalV2Degradation[] = [];
    if (!coverage.scope.complete) {
      degradations.push({ code: "scope-truncated", retriever: "scope" });
    }
    if (!lexicalOutcome.ok) {
      degradations.push({ code: "lexical-unavailable", retriever: "lexical" });
    }
    if (!denseOutcome.ok) {
      degradations.push(denseOutcome.degradation);
    } else if (denseOutcome.staleHitsDropped + denseCanonicalDrops > 0) {
      degradations.push({ code: "dense-stale-hits-dropped", retriever: "dense" });
    }
    if (coverage.dense.status === "partial") {
      degradations.push({ code: "dense-partial", retriever: "dense" });
    }
    if (windowTruncated) {
      degradations.push({ code: "pagination-window-truncated", retriever: "scope" });
    }

    if (!lexicalOutcome.ok && !denseOutcome.ok) {
      if (deadline.expired()) throw new RetrievalV2Error("RETRIEVAL_TIMEOUT", "Retrieval timed out.", 504);
      log.error(LOG_EVENTS.RETRIEVAL_REQUEST_FAILED, {
        workspaceId: eligibility.workspaceId,
        operation: "retrieval.v2",
        outcome: "FAILURE",
        metadata: {
          scopeKind: eligibility.scope.kind,
          degraded: degradations.map((entry) => entry.code),
          latencyMs: elapsed(startedAt, now)
        }
      });
      throw new RetrievalV2Error(
        "RETRIEVAL_UNAVAILABLE",
        "Retrieval is temporarily unavailable.",
        503
      );
    }

    deadline.check("materialization");
    const totalDurationMs = deadline.elapsed();

    const result: RetrievalV2Result = {
      schemaVersion: RETRIEVAL_V2_SCHEMA_VERSION,
      workspaceId: eligibility.workspaceId,
      scope: eligibility.scope,
      query,
      retrieval: {
        mode,
        degraded: degradations,
        counts: counters,
        coverage
      },
      limit,
      pagination,
      items: page.map((candidate) => {
        const text = truncateRetrievalText(candidate.chunk.text);
        const paperTitle =
          eligibility.papers.find((paper) => paper.id === candidate.chunk.paperId)?.title ?? "";
        const citation = buildRetrievalCitation({
          chunk: candidate.chunk,
          paperTitle
        });
        return {
          chunkId: candidate.chunk.id,
          paper: {
            id: candidate.chunk.paperId,
            title: paperTitle
          },
          document: { id: candidate.chunk.documentId },
          documentVersion: {
            id: candidate.chunk.documentVersionId,
            version: candidate.chunk.documentVersion,
            current: true as const
          },
          chunkSetId: candidate.chunk.chunkSetId,
          pageNumber: candidate.chunk.pageNumber,
          endPage: candidate.chunk.endPage,
          sectionPath: candidate.chunk.sectionPath,
          blockKind: candidate.chunk.blockKind,
          bbox: citation.geometry.bbox,
          charStart: candidate.chunk.charStart,
          charEnd: candidate.chunk.charEnd,
          text: text.text,
          textTruncated: text.textTruncated,
          retrieval: candidate.retrieval,
          lexicalRank: candidate.lexicalRank === null ? null : candidate.lexicalRank + 1,
          denseRank: candidate.denseRank === null ? null : candidate.denseRank + 1,
          rrfScore: candidate.score,
          citation
        };
      })
    };

    // DTO construction is synchronous, but a dependency-backed value can still
    // consume the remaining budget. Never return a success response after the
    // request deadline, even if every earlier stage completed in time.
    deadline.check("serialization");

    log.info(
      degradations.length > 0
        ? LOG_EVENTS.RETRIEVAL_REQUEST_DEGRADED
        : LOG_EVENTS.RETRIEVAL_REQUEST_COMPLETED,
      {
        workspaceId: eligibility.workspaceId,
        operation: "retrieval.v2",
        outcome: degradations.length > 0 ? "PARTIAL" : "SUCCESS",
        durationMs: totalDurationMs,
        metadata: {
          scopeKind: eligibility.scope.kind,
          mode,
          degraded: degradations.map((entry) => entry.code),
          counts: counters,
          coverage,
          queryLength: query.length,
          lexicalLatencyMs: lexicalOutcome.durationMs,
          denseLatencyMs: denseOutcome.durationMs,
          configFingerprint: eligibility.activeFingerprint,
          rrfK: 60,
          hasMore: pagination.hasMore,
          windowTruncated: pagination.window.truncated,
          cursorProvided: cursor !== null
        }
      }
    );

    return result;
  } finally {
    deadline.dispose();
  }
}
