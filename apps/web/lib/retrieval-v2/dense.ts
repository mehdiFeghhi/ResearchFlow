/**
 * T3-7 — dense retrieval through the existing Qdrant transport.
 *
 * Qdrant is a derived index, never an authorization or currentness authority.
 * The mandatory filter is built by construction (Workspace + active generation
 * ids + active fingerprint); every returned point is then validated against the
 * canonical `Embedding` row before its chunk id is allowed into fusion.
 */

import type { QdrantClient, QdrantFilter, QdrantSearchHit } from "../qdrant/client";
import { withBoundedTransaction } from "./bounded-db";
import type { RetrievalV2Db, DenseGeneration } from "./scope";

export type DenseSearchInput = {
  collectionName: string;
  vector: readonly number[];
  workspaceId: string;
  generationIds: readonly string[];
  configFingerprint: string;
  dimensions: number;
  distanceMetric: string;
  limit: number;
  timeoutMs: number;
  signal?: AbortSignal;
};

export type DenseCandidate = {
  chunkId: string;
  pointId: string;
  generationId: string;
  score: number;
};

export type DenseValidationInput = {
  workspaceId: string;
  hits: readonly QdrantSearchHit[];
  generations: readonly DenseGeneration[];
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
};

type ParsedPayload = {
  workspaceId: string;
  documentChunkId: string;
  embeddingGenerationId: string;
  embeddingId: string;
  chunkSetId: string;
  documentVersionId: string;
  configFingerprint: string;
  dimensions: number;
  representationType: string | null;
};

function readString(payload: Record<string, unknown>, key: string): string | null {
  const value = payload[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

export function parseDensePayload(payload: Record<string, unknown> | null): ParsedPayload | null {
  if (!payload) return null;
  const workspaceId = readString(payload, "workspaceId");
  const documentChunkId = readString(payload, "documentChunkId");
  const embeddingGenerationId = readString(payload, "embeddingGenerationId");
  const embeddingId = readString(payload, "embeddingId");
  const chunkSetId = readString(payload, "chunkSetId");
  const documentVersionId = readString(payload, "documentVersionId");
  const configFingerprint = readString(payload, "configFingerprint");
  const dimensions = payload.dimensions;
  if (
    !workspaceId ||
    !documentChunkId ||
    !embeddingGenerationId ||
    !embeddingId ||
    !chunkSetId ||
    !documentVersionId ||
    !configFingerprint ||
    typeof dimensions !== "number" ||
    !Number.isInteger(dimensions) ||
    dimensions <= 0
  ) {
    return null;
  }
  return {
    workspaceId,
    documentChunkId,
    embeddingGenerationId,
    embeddingId,
    chunkSetId,
    documentVersionId,
    configFingerprint,
    dimensions,
    representationType: readString(payload, "representationType")
  };
}

/**
 * Mandatory, server-built filter. The Workspace condition is always present;
 * the Qdrant transport rejects a search without it.
 */
export function buildDenseFilter(input: {
  workspaceId: string;
  generationIds: readonly string[];
  configFingerprint: string;
}): QdrantFilter {
  return {
    must: [
      { key: "workspaceId", match: { value: input.workspaceId } },
      {
        key: "embeddingGenerationId",
        match: { any: [...input.generationIds].sort() }
      },
      { key: "configFingerprint", match: { value: input.configFingerprint } }
    ]
  };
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
    generationIds: input.generationIds,
    configFingerprint: input.configFingerprint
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
 * Drop order is deliberate: cross-Workspace and malformed payloads never reach
 * a database query. Only surviving point ids are checked against the outbox row
 * and active generation contract.
 */
export async function validateDenseHits(
  input: DenseValidationInput,
  db: RetrievalV2Db
): Promise<DenseValidationResult> {
  const generationById = new Map(input.generations.map((generation) => [generation.id, generation] as const));
  let crossWorkspaceHitsDropped = 0;
  let staleHitsDropped = 0;

  const prelim: Array<{
    hit: QdrantSearchHit;
    payload: ParsedPayload;
    generation: DenseGeneration;
  }> = [];

  for (const hit of input.hits) {
    const payload = parseDensePayload(hit.payload);
    if (!payload) {
      staleHitsDropped += 1;
      continue;
    }
    if (payload.workspaceId !== input.workspaceId) {
      crossWorkspaceHitsDropped += 1;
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
      (payload.representationType !== null && payload.representationType !== "chunk")
    ) {
      staleHitsDropped += 1;
      continue;
    }
    prelim.push({ hit, payload, generation });
  }

  if (prelim.length === 0) {
    return { candidates: [], staleHitsDropped, crossWorkspaceHitsDropped };
  }

  const pointIds = [...new Set(prelim.map((entry) => entry.hit.id))];
  const readEmbeddings = (client: RetrievalV2Db) =>
    client.embedding.findMany({
      where: { workspaceId: input.workspaceId, qdrantPointId: { in: pointIds } },
      select: {
        id: true,
        qdrantPointId: true,
        embeddingGenerationId: true,
        documentChunkId: true,
        chunkSetId: true,
        documentVersionId: true,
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
      embedding.documentChunkId !== entry.payload.documentChunkId ||
      embedding.chunkSetId !== entry.payload.chunkSetId ||
      embedding.documentVersionId !== entry.payload.documentVersionId ||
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
      score: entry.hit.score
    });
  }

  return { candidates, staleHitsDropped, crossWorkspaceHitsDropped };
}
