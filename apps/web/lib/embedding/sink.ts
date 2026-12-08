/**
 * T3-5a/D-38 — derived-vector sink boundary.
 *
 * The T3-5 worker embeds canonical chunks and hands validated points to a sink.
 * Production uses Qdrant; tests use an in-memory sink. The sink never receives
 * document text, credentials or vectors through a payload — payloads carry only
 * identifiers and compatibility metadata.
 */

import {
  assertDistanceMetric,
  type EmbeddingCompatibility
} from "@paper-viewer/db/embedding-identity";
import { createQdrantClient, QdrantError, type QdrantClient, type QdrantDistance } from "../qdrant/client";
import { resolveQdrantConfig } from "../qdrant/config";

export const EMBEDDING_PAYLOAD_SCHEMA_VERSION = 1;

export type EmbeddingPayloadInput = {
  workspaceId: string;
  documentId: string;
  documentVersionId: string;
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
  chunkerVersion?: string;
  pageNumber?: number;
  createdAt?: Date;
};

/** Minimal identity/compatibility payload. Deliberately contains no chunk text. */
export function buildEmbeddingPayload(input: EmbeddingPayloadInput): Record<string, unknown> {
  return {
    schemaVersion: EMBEDDING_PAYLOAD_SCHEMA_VERSION,
    workspaceId: input.workspaceId,
    documentId: input.documentId,
    documentVersionId: input.documentVersionId,
    chunkSetId: input.chunkSetId,
    documentChunkId: input.documentChunkId,
    embeddingGenerationId: input.embeddingGenerationId,
    embeddingId: input.embeddingId,
    representationType: input.representationType,
    provider: input.provider,
    model: input.model,
    modelRevision: input.modelRevision,
    dimensions: input.dimensions,
    distanceMetric: input.distanceMetric,
    normalization: input.normalization,
    configFingerprint: input.configFingerprint,
    ...(input.chunkerVersion ? { chunkerVersion: input.chunkerVersion } : {}),
    ...(input.pageNumber !== undefined ? { pageNumber: input.pageNumber } : {}),
    ...(input.createdAt ? { createdAt: input.createdAt.toISOString() } : {})
  };
}

export type EmbeddingPoint = {
  id: string;
  vector: readonly number[];
  payload: Record<string, unknown>;
};

export type EmbeddingCollectionRequest = {
  collectionName: string;
  dimensions: number;
  distanceMetric: string;
};

export type SinkScrollPoint = {
  id: string;
  payload: Record<string, unknown> | null;
};

export type EmbeddingSink = {
  ensureCollection(input: EmbeddingCollectionRequest): Promise<void>;
  upsert(input: { collectionName: string; points: readonly EmbeddingPoint[] }): Promise<number>;
  deletePoints(input: { collectionName: string; ids: readonly string[] }): Promise<void>;
  scroll(input: {
    collectionName: string;
    workspaceId: string;
    embeddingGenerationId: string;
    limit: number;
    offset?: string | null;
  }): Promise<{ points: SinkScrollPoint[]; nextOffset: string | null }>;
  /** Tenant-scoped scan without a generation filter, for orphan detection. */
  scrollWorkspace(input: {
    collectionName: string;
    workspaceId: string;
    limit: number;
    offset?: string | null;
  }): Promise<{ points: SinkScrollPoint[]; nextOffset: string | null }>;
  count(input: {
    collectionName: string;
    workspaceId: string;
    embeddingGenerationId: string;
  }): Promise<number>;
};

export class EmbeddingSinkUnavailableError extends Error {
  readonly code = "EMBEDDING_SINK_UNAVAILABLE";

  constructor(message = "Qdrant is not configured; derived vectors cannot be delivered.") {
    super(message);
    this.name = "EmbeddingSinkUnavailableError";
  }
}

export class EmbeddingSinkIncompatibleError extends Error {
  readonly code = "EMBEDDING_SINK_INCOMPATIBLE";

  constructor(message: string) {
    super(message);
    this.name = "EmbeddingSinkIncompatibleError";
  }
}

const DISTANCE_SET = new Set<string>(["Cosine", "Dot", "Euclid", "Manhattan"]);

function toQdrantDistance(metric: string): QdrantDistance {
  const normalized = DISTANCE_SET.has(metric) ? metric : assertDistanceMetric(metric);
  return normalized as QdrantDistance;
}

function tenantFilter(workspaceId: string, embeddingGenerationId: string) {
  return {
    must: [
      { key: "workspaceId", match: { value: workspaceId } },
      { key: "embeddingGenerationId", match: { value: embeddingGenerationId } }
    ]
  };
}

export function createQdrantEmbeddingSink(client: QdrantClient): EmbeddingSink {
  return {
    async ensureCollection(input) {
      const existing = await client.getCollection(input.collectionName);
      if (!existing.exists) {
        await client.createCollection({
          name: input.collectionName,
          size: input.dimensions,
          distance: toQdrantDistance(input.distanceMetric)
        });
        await client.createPayloadIndexes(input.collectionName);
        return;
      }
      if (existing.size !== input.dimensions) {
        throw new EmbeddingSinkIncompatibleError(
          `Collection "${input.collectionName}" has ${existing.size} dimensions, expected ${input.dimensions}.`
        );
      }
      if (existing.distance.toLowerCase() !== input.distanceMetric.toLowerCase()) {
        throw new EmbeddingSinkIncompatibleError(
          `Collection "${input.collectionName}" uses ${existing.distance} distance, expected ${input.distanceMetric}.`
        );
      }
      await client.createPayloadIndexes(input.collectionName);
    },

    upsert(input) {
      return client.upsert(input.collectionName, input.points);
    },

    deletePoints(input) {
      return client.deletePoints(input.collectionName, input.ids);
    },

    async scroll(input) {
      const result = await client.scroll({
        name: input.collectionName,
        filter: tenantFilter(input.workspaceId, input.embeddingGenerationId),
        limit: input.limit,
        offset: input.offset ?? null
      });
      return {
        points: result.points.map((point) => ({ id: point.id, payload: point.payload })),
        nextOffset: result.nextOffset
      };
    },

    async scrollWorkspace(input) {
      const result = await client.scroll({
        name: input.collectionName,
        filter: { must: [{ key: "workspaceId", match: { value: input.workspaceId } }] },
        limit: input.limit,
        offset: input.offset ?? null
      });
      return {
        points: result.points.map((point) => ({ id: point.id, payload: point.payload })),
        nextOffset: result.nextOffset
      };
    },

    count(input) {
      return client.count({
        name: input.collectionName,
        filter: tenantFilter(input.workspaceId, input.embeddingGenerationId)
      });
    }
  };
}

/** Truthful degraded sink: never pretends a vector was delivered. */
export class UnavailableEmbeddingSink implements EmbeddingSink {
  async ensureCollection(): Promise<void> {
    throw new EmbeddingSinkUnavailableError();
  }
  async upsert(): Promise<number> {
    throw new EmbeddingSinkUnavailableError();
  }
  async deletePoints(): Promise<void> {
    throw new EmbeddingSinkUnavailableError();
  }
  async scroll(): Promise<{ points: SinkScrollPoint[]; nextOffset: string | null }> {
    throw new EmbeddingSinkUnavailableError();
  }
  async scrollWorkspace(): Promise<{ points: SinkScrollPoint[]; nextOffset: string | null }> {
    throw new EmbeddingSinkUnavailableError();
  }
  async count(): Promise<number> {
    throw new EmbeddingSinkUnavailableError();
  }
}

export function createConfiguredEmbeddingSink(): EmbeddingSink {
  const config = resolveQdrantConfig();
  if (!config) return new UnavailableEmbeddingSink();
  return createQdrantEmbeddingSink(createQdrantClient(config));
}

/** Deterministic test sink. Enforces tenant filtering so isolation bugs surface. */
export class InMemoryEmbeddingSink implements EmbeddingSink {
  readonly collections = new Map<string, { size: number; distance: string }>();
  readonly points = new Map<string, Map<string, EmbeddingPoint>>();
  readonly calls: string[] = [];
  private failNextUpsert: Error | null = null;

  failNextUpsertWith(error: Error): void {
    this.failNextUpsert = error;
  }

  async ensureCollection(input: EmbeddingCollectionRequest): Promise<void> {
    const existing = this.collections.get(input.collectionName);
    if (!existing) {
      this.collections.set(input.collectionName, {
        size: input.dimensions,
        distance: input.distanceMetric
      });
      this.points.set(input.collectionName, new Map());
      return;
    }
    if (existing.size !== input.dimensions || existing.distance !== input.distanceMetric) {
      throw new EmbeddingSinkIncompatibleError("In-memory collection configuration mismatch.");
    }
  }

  async upsert(input: { collectionName: string; points: readonly EmbeddingPoint[] }): Promise<number> {
    if (this.failNextUpsert) {
      const error = this.failNextUpsert;
      this.failNextUpsert = null;
      throw error;
    }
    this.calls.push(`upsert:${input.collectionName}:${input.points.length}`);
    const collection = this.points.get(input.collectionName);
    if (!collection) throw new EmbeddingSinkIncompatibleError("Collection does not exist.");
    for (const point of input.points) {
      collection.set(point.id, { ...point, payload: { ...point.payload } });
    }
    return input.points.length;
  }

  async deletePoints(input: { collectionName: string; ids: readonly string[] }): Promise<void> {
    const collection = this.points.get(input.collectionName);
    if (!collection) return;
    for (const id of input.ids) collection.delete(id);
  }

  async scroll(input: {
    collectionName: string;
    workspaceId: string;
    embeddingGenerationId: string;
    limit: number;
    offset?: string | null;
  }): Promise<{ points: SinkScrollPoint[]; nextOffset: string | null }> {
    if (!input.workspaceId || !input.embeddingGenerationId) {
      throw new Error("Tenant filter is mandatory.");
    }
    const collection = this.points.get(input.collectionName);
    if (!collection) return { points: [], nextOffset: null };
    const all = [...collection.values()]
      .filter(
        (point) =>
          point.payload.workspaceId === input.workspaceId &&
          point.payload.embeddingGenerationId === input.embeddingGenerationId
      )
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    const start = input.offset ? all.findIndex((point) => point.id === input.offset) + 1 : 0;
    const slice = all.slice(start, start + input.limit);
    const nextOffset =
      start + slice.length < all.length && slice.length > 0 ? slice[slice.length - 1]!.id : null;
    return {
      points: slice.map((point) => ({ id: point.id, payload: { ...point.payload } })),
      nextOffset
    };
  }

  async scrollWorkspace(input: {
    collectionName: string;
    workspaceId: string;
    limit: number;
    offset?: string | null;
  }): Promise<{ points: SinkScrollPoint[]; nextOffset: string | null }> {
    if (!input.workspaceId) throw new Error("Tenant filter is mandatory.");
    const collection = this.points.get(input.collectionName);
    if (!collection) return { points: [], nextOffset: null };
    const all = [...collection.values()]
      .filter((point) => point.payload.workspaceId === input.workspaceId)
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    const start = input.offset ? all.findIndex((point) => point.id === input.offset) + 1 : 0;
    const slice = all.slice(start, start + input.limit);
    const nextOffset =
      start + slice.length < all.length && slice.length > 0 ? slice[slice.length - 1]!.id : null;
    return {
      points: slice.map((point) => ({ id: point.id, payload: { ...point.payload } })),
      nextOffset
    };
  }

  async count(input: {
    collectionName: string;
    workspaceId: string;
    embeddingGenerationId: string;
  }): Promise<number> {
    if (!input.workspaceId || !input.embeddingGenerationId) {
      throw new Error("Tenant filter is mandatory.");
    }
    const collection = this.points.get(input.collectionName);
    if (!collection) return 0;
    let count = 0;
    for (const point of collection.values()) {
      if (
        point.payload.workspaceId === input.workspaceId &&
        point.payload.embeddingGenerationId === input.embeddingGenerationId
      ) {
        count += 1;
      }
    }
    return count;
  }
}

export { QdrantError };
export type { QdrantClient };
export type { EmbeddingCompatibility };
