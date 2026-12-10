/**
 * M3 — dense Qdrant payload v2 contract.
 *
 * A point is a derived copy of one immutable canonical `DocumentChunk` plus the
 * compatibility identity of the embedding generation that produced its vector.
 * The payload deliberately carries identifiers and filter metadata only: never
 * chunk text, vectors, storage paths, credentials or extracted content.
 *
 * Payload v2 adds the canonical filter dimensions used by Retrieval V2:
 * `paperId`, `blockKind`, `pageNumber`, `endPage`, `chunkerVersion` and
 * `extractionRunId`, plus the observation timestamp `indexedAt` and an explicit
 * `schemaVersion`. The PostgreSQL `DocumentChunk`/`Embedding` rows remain the
 * only authority; every payload field is re-validated against them before a
 * candidate can be returned.
 */

export const DENSE_PAYLOAD_SCHEMA_VERSION = 2;

export const DENSE_PAYLOAD_BLOCK_KINDS = [
  "PARAGRAPH",
  "HEADING",
  "TABLE",
  "FIGURE",
  "LIST",
  "CODE"
] as const;

export type DensePayloadBlockKind = (typeof DENSE_PAYLOAD_BLOCK_KINDS)[number];

export const DENSE_PAYLOAD_DISTANCE_METRICS = [
  "Cosine",
  "Dot",
  "Euclid",
  "Manhattan"
] as const;

export type DensePayloadDistanceMetric = (typeof DENSE_PAYLOAD_DISTANCE_METRICS)[number];

export type DensePayloadV2 = {
  schemaVersion: typeof DENSE_PAYLOAD_SCHEMA_VERSION;
  workspaceId: string;
  paperId: string;
  documentId: string;
  documentVersionId: string;
  extractionRunId: string;
  chunkSetId: string;
  documentChunkId: string;
  embeddingGenerationId: string;
  embeddingId: string;
  representationType: string;
  provider: string;
  model: string;
  modelRevision: string;
  dimensions: number;
  distanceMetric: DensePayloadDistanceMetric;
  normalization: string;
  configFingerprint: string;
  chunkerVersion: string;
  blockKind: DensePayloadBlockKind;
  pageNumber: number;
  endPage: number;
  /** UTC ISO-8601 time of the successful derived-point delivery. */
  indexedAt: string;
};

export type DensePayloadInput = {
  workspaceId: string;
  paperId: string;
  documentId: string;
  documentVersionId: string;
  extractionRunId: string;
  chunkSetId: string;
  documentChunkId: string;
  embeddingGenerationId: string;
  embeddingId: string;
  representationType: string;
  provider: string;
  model: string;
  modelRevision: string;
  dimensions: number;
  distanceMetric: string;
  normalization: string;
  configFingerprint: string;
  chunkerVersion: string;
  blockKind: string;
  pageNumber: number;
  endPage: number;
  indexedAt: Date | string;
};

const BLOCK_KIND_SET: ReadonlySet<string> = new Set(DENSE_PAYLOAD_BLOCK_KINDS);
const DISTANCE_METRIC_SET: ReadonlySet<string> = new Set(DENSE_PAYLOAD_DISTANCE_METRICS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readNonEmptyString(payload: Record<string, unknown>, key: string): string | null {
  const value = payload[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

function readPositiveInteger(payload: Record<string, unknown>, key: string): number | null {
  const value = payload[key];
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

function normalizeIndexedAt(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error("Dense payload indexedAt must be a valid date.");
  }
  return date.toISOString();
}

/**
 * Build a schema-versioned payload. Invalid block kinds, page ranges or
 * distance metrics throw instead of silently producing an unusable point.
 */
export function buildDensePayloadV2(input: DensePayloadInput): DensePayloadV2 {
  if (!BLOCK_KIND_SET.has(input.blockKind)) {
    throw new Error(`Unsupported dense payload block kind: ${input.blockKind}`);
  }
  if (!DISTANCE_METRIC_SET.has(input.distanceMetric)) {
    throw new Error(`Unsupported dense payload distance metric: ${input.distanceMetric}`);
  }
  if (
    !Number.isInteger(input.pageNumber) ||
    !Number.isInteger(input.endPage) ||
    input.pageNumber < 1 ||
    input.endPage < input.pageNumber
  ) {
    throw new Error("Dense payload page range is invalid.");
  }
  if (!Number.isInteger(input.dimensions) || input.dimensions <= 0) {
    throw new Error("Dense payload dimensions must be a positive integer.");
  }

  return {
    schemaVersion: DENSE_PAYLOAD_SCHEMA_VERSION,
    workspaceId: input.workspaceId,
    paperId: input.paperId,
    documentId: input.documentId,
    documentVersionId: input.documentVersionId,
    extractionRunId: input.extractionRunId,
    chunkSetId: input.chunkSetId,
    documentChunkId: input.documentChunkId,
    embeddingGenerationId: input.embeddingGenerationId,
    embeddingId: input.embeddingId,
    representationType: input.representationType,
    provider: input.provider,
    model: input.model,
    modelRevision: input.modelRevision,
    dimensions: input.dimensions,
    distanceMetric: input.distanceMetric as DensePayloadDistanceMetric,
    normalization: input.normalization,
    configFingerprint: input.configFingerprint,
    chunkerVersion: input.chunkerVersion,
    blockKind: input.blockKind as DensePayloadBlockKind,
    pageNumber: input.pageNumber,
    endPage: input.endPage,
    indexedAt: normalizeIndexedAt(input.indexedAt)
  };
}

/**
 * Strictly parse an untrusted Qdrant payload. Any missing, mistyped, unknown
 * schema version or out-of-range field returns `null`; callers count that as a
 * stale hit and never fall back to a partial payload.
 */
export function parseDensePayloadV2(
  payload: Record<string, unknown> | null
): DensePayloadV2 | null {
  if (!payload || !isRecord(payload)) return null;
  if (payload.schemaVersion !== DENSE_PAYLOAD_SCHEMA_VERSION) return null;

  const workspaceId = readNonEmptyString(payload, "workspaceId");
  const paperId = readNonEmptyString(payload, "paperId");
  const documentId = readNonEmptyString(payload, "documentId");
  const documentVersionId = readNonEmptyString(payload, "documentVersionId");
  const extractionRunId = readNonEmptyString(payload, "extractionRunId");
  const chunkSetId = readNonEmptyString(payload, "chunkSetId");
  const documentChunkId = readNonEmptyString(payload, "documentChunkId");
  const embeddingGenerationId = readNonEmptyString(payload, "embeddingGenerationId");
  const embeddingId = readNonEmptyString(payload, "embeddingId");
  const representationType = readNonEmptyString(payload, "representationType");
  const provider = readNonEmptyString(payload, "provider");
  const model = readNonEmptyString(payload, "model");
  const modelRevision = readNonEmptyString(payload, "modelRevision");
  const normalization = readNonEmptyString(payload, "normalization");
  const configFingerprint = readNonEmptyString(payload, "configFingerprint");
  const chunkerVersion = readNonEmptyString(payload, "chunkerVersion");
  const indexedAt = readNonEmptyString(payload, "indexedAt");
  const dimensions = readPositiveInteger(payload, "dimensions");
  const pageNumber = readPositiveInteger(payload, "pageNumber");
  const endPage = readPositiveInteger(payload, "endPage");

  const blockKind = payload.blockKind;
  const distanceMetric = payload.distanceMetric;

  if (
    !workspaceId ||
    !paperId ||
    !documentId ||
    !documentVersionId ||
    !extractionRunId ||
    !chunkSetId ||
    !documentChunkId ||
    !embeddingGenerationId ||
    !embeddingId ||
    !representationType ||
    !provider ||
    !model ||
    !modelRevision ||
    !normalization ||
    !configFingerprint ||
    !chunkerVersion ||
    !indexedAt ||
    !dimensions ||
    !pageNumber ||
    !endPage ||
    typeof blockKind !== "string" ||
    !BLOCK_KIND_SET.has(blockKind) ||
    typeof distanceMetric !== "string" ||
    !DISTANCE_METRIC_SET.has(distanceMetric)
  ) {
    return null;
  }
  if (endPage < pageNumber) return null;
  if (Number.isNaN(Date.parse(indexedAt))) return null;

  return {
    schemaVersion: DENSE_PAYLOAD_SCHEMA_VERSION,
    workspaceId,
    paperId,
    documentId,
    documentVersionId,
    extractionRunId,
    chunkSetId,
    documentChunkId,
    embeddingGenerationId,
    embeddingId,
    representationType,
    provider,
    model,
    modelRevision,
    dimensions,
    distanceMetric: distanceMetric as DensePayloadDistanceMetric,
    normalization,
    configFingerprint,
    chunkerVersion,
    blockKind: blockKind as DensePayloadBlockKind,
    pageNumber,
    endPage,
    indexedAt
  };
}
