/**
 * T3-7/M3 — filter-aware dense retrieval through the existing Qdrant transport.
 *
 * Qdrant is a derived index, never an authorization or currentness authority.
 * The server builds every filter by construction (Workspace + authorized paper
 * set + active generation ids + active fingerprint + payload schema version)
 * and may add paper/page/block predicates. Every returned point is then
 * validated against its canonical `Embedding` and `DocumentChunk` rows before
 * its chunk id is allowed into fusion.
 */

import type { QdrantClient, QdrantFilter, QdrantFilterCondition, QdrantSearchHit } from "../qdrant/client";
import { QdrantError } from "../qdrant/client";
import {
  DENSE_PAYLOAD_SCHEMA_VERSION,
  parseDensePayloadV2,
  type DensePayloadBlockKind,
  type DensePayloadV2
} from "../qdrant/payload";
import { withBoundedTransaction } from "./bounded-db";
import type { RetrievalV2Db, DenseGeneration } from "./scope";
import { RETRIEVAL_V2_MAX_DENSE_FILTER_VALUES, type RetrievalV2Filters } from "./types";

export type DenseSearchInput = {
  collectionName: string;
  vector: readonly number[];
  workspaceId: string;
  /** Server-authorized paper ids for this request; never caller-supplied raw. */
  paperIds: readonly string[];
  generationIds: readonly string[];
  configFingerprint: string;
  dimensions: number;
  distanceMetric: string;
  filters?: RetrievalV2Filters;
  limit: number;
  timeoutMs: number;
  signal?: AbortSignal;
};

export type DenseCandidate = {
  chunkId: string;
  pointId: string;
  generationId: string;
  score: number;
  /** Canonical payload metadata used to re-check the chunk after the search. */
  paperId: string;
  documentId: string;
  extractionRunId: string;
  chunkSetId: string;
  documentVersionId: string;
  chunkerVersion: string;
  blockKind: DensePayloadBlockKind;
  pageNumber: number;
  endPage: number;
};

export type DenseValidationInput = {
  workspaceId: string;
  hits: readonly QdrantSearchHit[];
  generations: readonly DenseGeneration[];
  /** Papers the request is authorized to read after scope/filter resolution. */
  authorizedPaperIds: readonly string[];
  filters?: RetrievalV2Filters;
  activeFingerprint: string;
  activeDimensions: number;
  activeDistanceMetric: string;
  activeCollectionName: string;
  /** Remaining request budget; enables a PostgreSQL statement timeout. */
  timeoutMs?: number;
};

export type DenseValidationResult = {
  candidates: DenseCandidate[];
  staleHitsDropped: number;
  crossWorkspaceHitsDropped: number;
  /** Payloads claiming a paper outside the authorized set (forged metadata). */
  scopeViolationsDropped: number;
};

export function parseDensePayload(payload: Record<string, unknown> | null): DensePayloadV2 | null {
  return parseDensePayloadV2(payload);
}

function sortedUnique(values: readonly string[]): string[] {
  return [...new Set(values.filter((value) => value.length > 0))].sort();
}

/**
 * Mandatory, server-built filter. Workspace, authorized paper set, active
 * generation ids, active fingerprint and payload schema version are always
 * present; the Qdrant transport additionally rejects a search without an
 * explicit workspace condition.
 */
export function buildDenseFilter(input: {
  workspaceId: string;
  paperIds: readonly string[];
  generationIds: readonly string[];
  configFingerprint: string;
  filters?: RetrievalV2Filters;
}): QdrantFilter {
  const workspaceId = input.workspaceId.trim();
  const paperIds = sortedUnique(input.paperIds);
  const generationIds = sortedUnique(input.generationIds);
  const fingerprint = input.configFingerprint.trim();

  if (!workspaceId) {
    throw new QdrantError("invalid-request", "Dense search requires an authorized workspace.");
  }
  if (paperIds.length === 0) {
    throw new QdrantError("invalid-request", "Dense search requires an authorized paper set.");
  }
  if (generationIds.length === 0) {
    throw new QdrantError("invalid-request", "Dense search requires an active embedding generation.");
  }
  if (
    paperIds.length > RETRIEVAL_V2_MAX_DENSE_FILTER_VALUES ||
    generationIds.length > RETRIEVAL_V2_MAX_DENSE_FILTER_VALUES
  ) {
    // Fail closed rather than emit an unbounded filter. The scope resolver
    // already caps authorized papers; this is a defence-in-depth guard.
    throw new QdrantError("invalid-request", "Dense search filter exceeds the operational ceiling.");
  }
  if (!fingerprint) {
    throw new QdrantError("invalid-request", "Dense search requires an active embedding fingerprint.");
  }

  const must: QdrantFilterCondition[] = [
    { key: "workspaceId", match: { value: workspaceId } },
    { key: "paperId", match: { any: paperIds } },
    { key: "embeddingGenerationId", match: { any: generationIds } },
    { key: "configFingerprint", match: { value: fingerprint } },
    { key: "schemaVersion", match: { value: DENSE_PAYLOAD_SCHEMA_VERSION } }
  ];

  const blockKinds = input.filters?.blockKinds;
  if (blockKinds && blockKinds.length > 0) {
    must.push({ key: "blockKind", match: { any: sortedUnique(blockKinds) } });
  }
  const pageRange = input.filters?.pageRange;
  if (pageRange) {
    // A chunk spans a page range; inclusive overlap retains a chunk when any of
    // its pages fall inside the requested range.
    must.push({ key: "pageNumber", range: { lte: pageRange.to } });
    must.push({ key: "endPage", range: { gte: pageRange.from } });
  }

  return { must };
}

function pageMatches(
  payload: Pick<DensePayloadV2, "pageNumber" | "endPage">,
  range: { from: number; to: number }
): boolean {
  return payload.pageNumber <= range.to && payload.endPage >= range.from;
}

function payloadMatchesFilters(payload: DensePayloadV2, filters?: RetrievalV2Filters): boolean {
  if (!filters) return true;
  if (filters.pageRange && !pageMatches(payload, filters.pageRange)) return false;
  if (filters.blockKinds && filters.blockKinds.length > 0) {
    if (!filters.blockKinds.includes(payload.blockKind)) return false;
  }
  return true;
}

function compareHits(distanceMetric: string, left: QdrantSearchHit, right: QdrantSearchHit): number {
  const higherIsBetter = distanceMetric === "Cosine" || distanceMetric === "Dot";
  if (left.score !== right.score) {
    return higherIsBetter ? right.score - left.score : left.score - right.score;
  }
  return left.id.localeCompare(right.id);
}

export async function searchDense(
  input: DenseSearchInput,
  client: QdrantClient
): Promise<QdrantSearchHit[]> {
  const filter = buildDenseFilter({
    workspaceId: input.workspaceId,
    paperIds: input.paperIds,
    generationIds: input.generationIds,
    configFingerprint: input.configFingerprint,
    ...(input.filters ? { filters: input.filters } : {})
  });
  const hits = await client.search({
    name: input.collectionName,
    vector: input.vector,
    filter,
    limit: input.limit,
    timeoutMs: input.timeoutMs,
    ...(input.signal ? { signal: input.signal } : {})
  });
  // Qdrant already orders by the collection metric. Re-applying the same
  // metric-aware comparator only adds a deterministic id tie-break.
  return [...hits].sort((left, right) => compareHits(input.distanceMetric, left, right));
}

/**
 * Validate dense hits against canonical PostgreSQL.
 *
 * Drop order is deliberate: forged ownership metadata (a paper outside the
 * authorized set), cross-Workspace payloads and malformed v2 payloads never
 * reach a database query. Only surviving point ids are checked against the
 * outbox row and active generation contract.
 */
export async function validateDenseHits(
  input: DenseValidationInput,
  db: RetrievalV2Db
): Promise<DenseValidationResult> {
  const generationById = new Map(input.generations.map((generation) => [generation.id, generation] as const));
  const authorizedPaperIds = new Set(input.authorizedPaperIds);
  let crossWorkspaceHitsDropped = 0;
  let staleHitsDropped = 0;
  let scopeViolationsDropped = 0;

  const prelim: Array<{
    hit: QdrantSearchHit;
    payload: DensePayloadV2;
    generation: DenseGeneration;
  }> = [];

  for (const hit of input.hits) {
    const payload = parseDensePayloadV2(hit.payload);
    if (!payload) {
      staleHitsDropped += 1;
      continue;
    }
    if (payload.workspaceId !== input.workspaceId) {
      crossWorkspaceHitsDropped += 1;
      continue;
    }
    // A payload claiming a paper outside the request's authorized set is
    // forged/stale. It is dropped before PostgreSQL; the canonical chunk check
    // below is still the final authority.
    if (!authorizedPaperIds.has(payload.paperId)) {
      scopeViolationsDropped += 1;
      continue;
    }
    if (!payloadMatchesFilters(payload, input.filters)) {
      staleHitsDropped += 1;
      continue;
    }
    const generation = generationById.get(payload.embeddingGenerationId);
    if (
      !generation ||
      generation.configFingerprint !== input.activeFingerprint ||
      generation.dimensions !== input.activeDimensions ||
      generation.distanceMetric !== input.activeDistanceMetric ||
      generation.collectionName !== input.activeCollectionName ||
      payload.configFingerprint !== input.activeFingerprint ||
      payload.dimensions !== input.activeDimensions ||
      payload.documentVersionId !== generation.documentVersionId ||
      payload.chunkSetId !== generation.chunkSetId ||
      payload.distanceMetric !== generation.distanceMetric ||
      payload.normalization !== generation.normalization ||
      payload.representationType !== "chunk"
    ) {
      staleHitsDropped += 1;
      continue;
    }
    prelim.push({ hit, payload, generation });
  }

  if (prelim.length === 0) {
    return { candidates: [], staleHitsDropped, crossWorkspaceHitsDropped, scopeViolationsDropped };
  }

  const pointIds = [...new Set(prelim.map((entry) => entry.hit.id))];
  const readEmbeddings = (client: RetrievalV2Db) =>
    client.embedding.findMany({
      where: { workspaceId: input.workspaceId, qdrantPointId: { in: pointIds } },
      select: {
        id: true,
        qdrantPointId: true,
        embeddingGenerationId: true,
        documentId: true,
        documentChunkId: true,
        chunkSetId: true,
        documentVersionId: true,
        extractionRunId: true,
        configFingerprint: true,
        collectionName: true,
        dimensions: true,
        distanceMetric: true,
        normalization: true,
        syncStatus: true
      }
    });
  const embeddingRows =
    input.timeoutMs === undefined
      ? await readEmbeddings(db)
      : await withBoundedTransaction(db, input.timeoutMs, (client) =>
          readEmbeddings(client as unknown as RetrievalV2Db)
        );
  const embeddingByPoint = new Map(embeddingRows.map((row) => [row.qdrantPointId, row] as const));

  const candidates: DenseCandidate[] = [];
  const seenChunks = new Set<string>();
  for (const entry of prelim) {
    const embedding = embeddingByPoint.get(entry.hit.id);
    if (
      !embedding ||
      embedding.syncStatus !== "UPSERTED" ||
      embedding.id !== entry.payload.embeddingId ||
      embedding.embeddingGenerationId !== entry.payload.embeddingGenerationId ||
      embedding.documentId !== entry.payload.documentId ||
      embedding.documentChunkId !== entry.payload.documentChunkId ||
      embedding.chunkSetId !== entry.payload.chunkSetId ||
      embedding.documentVersionId !== entry.payload.documentVersionId ||
      embedding.extractionRunId !== entry.payload.extractionRunId ||
      embedding.configFingerprint !== input.activeFingerprint ||
      embedding.collectionName !== entry.generation.collectionName ||
      embedding.dimensions !== input.activeDimensions ||
      embedding.distanceMetric !== input.activeDistanceMetric ||
      embedding.normalization !== entry.generation.normalization
    ) {
      staleHitsDropped += 1;
      continue;
    }
    // A malformed provider response could return the same chunk twice; keep
    // only its best (already sorted) occurrence.
    if (seenChunks.has(embedding.documentChunkId)) {
      staleHitsDropped += 1;
      continue;
    }
    seenChunks.add(embedding.documentChunkId);
    candidates.push({
      chunkId: embedding.documentChunkId,
      pointId: embedding.qdrantPointId,
      generationId: embedding.embeddingGenerationId,
      score: entry.hit.score,
      paperId: entry.payload.paperId,
      documentId: entry.payload.documentId,
      extractionRunId: entry.payload.extractionRunId,
      chunkSetId: entry.payload.chunkSetId,
      documentVersionId: entry.payload.documentVersionId,
      chunkerVersion: entry.payload.chunkerVersion,
      blockKind: entry.payload.blockKind,
      pageNumber: entry.payload.pageNumber,
      endPage: entry.payload.endPage
    });
  }

  return { candidates, staleHitsDropped, crossWorkspaceHitsDropped, scopeViolationsDropped };
}
