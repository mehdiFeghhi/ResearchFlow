/**
 * T3-5/D-38 — deterministic embedding identity.
 *
 * This module is the single source of truth for three contracts that must agree
 * across PostgreSQL, the worker and Qdrant:
 *
 *   1. the vector-space **compatibility fingerprint** (which vectors may share a
 *      collection);
 *   2. the **input fingerprint** (which canonical text produced a vector);
 *   3. the **point identity** (a retry-safe UUIDv5).
 *
 * It is server/worker-only and deliberately has no database or network access so
 * it can be unit-tested in isolation and reused by both `@paper-viewer/db` and
 * the web worker.
 */

import { createHash } from "node:crypto";

export const EMBEDDING_IDENTITY_SCHEMA_VERSION = 1;

/**
 * Fixed application namespace for UUIDv5 point ids. Changing this value changes
 * every derived point id, so it is a permanent constant, not configuration.
 */
export const EMBEDDING_POINT_NAMESPACE = "3f6b1c2a-9d4e-4f8b-8a71-6c5d2e1f0a9b";

export const DISTANCE_METRICS = ["Cosine", "Dot", "Euclid", "Manhattan"] as const;
export type DistanceMetric = (typeof DISTANCE_METRICS)[number];

export const NORMALIZATIONS = ["provider", "l2", "none"] as const;
export type Normalization = (typeof NORMALIZATIONS)[number];

export type EmbeddingCompatibilityInput = {
  readonly provider: string;
  readonly model: string;
  readonly modelRevision: string;
  readonly dimensions: number;
  readonly distanceMetric: string;
  readonly normalization: string;
  readonly representationType?: string;
  readonly schemaVersion?: number;
};

export type EmbeddingCompatibility = {
  readonly schemaVersion: number;
  readonly provider: string;
  readonly model: string;
  readonly modelRevision: string;
  readonly dimensions: number;
  readonly distanceMetric: DistanceMetric;
  readonly normalization: Normalization;
  readonly representationType: string;
};

function requireNonEmpty(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`Embedding ${field} must be a non-empty string`);
  }
  return value;
}

export function assertDistanceMetric(value: string): DistanceMetric {
  if (!(DISTANCE_METRICS as readonly string[]).includes(value)) {
    throw new Error(`Unsupported embedding distance metric: ${value}`);
  }
  return value as DistanceMetric;
}

export function assertNormalization(value: string): Normalization {
  if (!(NORMALIZATIONS as readonly string[]).includes(value)) {
    throw new Error(`Unsupported embedding normalization: ${value}`);
  }
  return value as Normalization;
}

export function normalizeCompatibility(input: EmbeddingCompatibilityInput): EmbeddingCompatibility {
  const dimensions = input.dimensions;
  if (!Number.isInteger(dimensions) || dimensions <= 0) {
    throw new Error("Embedding dimensions must be a positive integer");
  }
  return {
    schemaVersion: input.schemaVersion ?? EMBEDDING_IDENTITY_SCHEMA_VERSION,
    provider: requireNonEmpty(input.provider, "provider"),
    model: requireNonEmpty(input.model, "model"),
    modelRevision: requireNonEmpty(input.modelRevision, "model revision"),
    dimensions,
    distanceMetric: assertDistanceMetric(input.distanceMetric),
    normalization: assertNormalization(input.normalization),
    representationType: requireNonEmpty(input.representationType ?? "chunk", "representation type")
  };
}

/**
 * Canonical JSON: object keys sorted recursively, arrays preserved in order,
 * no whitespace. The same logical value always produces the same bytes.
 */
export function canonicalize(value: unknown): string {
  return JSON.stringify(canonicalizeValue(value));
}

function canonicalizeValue(value: unknown): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Cannot canonicalize a non-finite number");
    return value;
  }
  if (Array.isArray(value)) return value.map((entry) => canonicalizeValue(entry));
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const entry = record[key];
      if (entry === undefined) continue;
      sorted[key] = canonicalizeValue(entry);
    }
    return sorted;
  }
  throw new Error(`Cannot canonicalize value of type ${typeof value}`);
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** `sha256:` + the first 32 hex characters of the canonical compatibility hash. */
export function computeConfigFingerprint(input: EmbeddingCompatibilityInput): string {
  const compatibility = normalizeCompatibility(input);
  return `sha256:${sha256Hex(canonicalize(compatibility)).slice(0, 32)}`;
}

/** Deterministic, lowercase collection name derived only from compatibility. */
export function collectionNameForFingerprint(fingerprint: string): string {
  const match = /^sha256:([0-9a-f]{32})$/.exec(fingerprint);
  if (!match) throw new Error("Invalid compatibility fingerprint");
  return `rf_chunks_${match[1]!.slice(0, 16)}`;
}

/**
 * Hash of the exact canonical input. Unicode is not normalized and whitespace is
 * not trimmed: `DocumentChunk.text` is already the immutable canonical form, and
 * silently transforming it here would make the fingerprint disagree with what
 * the provider actually received.
 */
export function computeInputFingerprint(input: {
  readonly representationType?: string;
  readonly chunkerVersion: string;
  readonly text: string;
}): string {
  const representationType = requireNonEmpty(input.representationType ?? "chunk", "representation type");
  const chunkerVersion = requireNonEmpty(input.chunkerVersion, "chunker version");
  if (typeof input.text !== "string") throw new Error("Embedding input text must be a string");
  return `sha256:${sha256Hex(canonicalize({ representationType, chunkerVersion, text: input.text }))}`;
}

function uuidToBytes(uuid: string): Buffer {
  const hex = uuid.replace(/-/g, "");
  if (!/^[0-9a-fA-F]{32}$/.test(hex)) throw new Error("Invalid UUID namespace");
  return Buffer.from(hex, "hex");
}

/** RFC 4122 version-5 UUID over a fixed namespace and a stable name. */
export function uuidV5(name: string, namespace: string = EMBEDDING_POINT_NAMESPACE): string {
  const hash = createHash("sha1")
    .update(uuidToBytes(namespace))
    .update(Buffer.from(name, "utf8"))
    .digest();
  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Point identity is a pure function of the tenant, generation and canonical
 * chunk. It is independent of database row ids, so a retry or a rebuilt
 * generation re-upserts exactly the same point.
 */
export function computeEmbeddingPointId(input: {
  readonly workspaceId: string;
  readonly embeddingGenerationId: string;
  readonly documentChunkId: string;
}): string {
  const workspaceId = requireNonEmpty(input.workspaceId, "workspace id");
  const generationId = requireNonEmpty(input.embeddingGenerationId, "generation id");
  const chunkId = requireNonEmpty(input.documentChunkId, "chunk id");
  return uuidV5(`${workspaceId}:${generationId}:${chunkId}`);
}
