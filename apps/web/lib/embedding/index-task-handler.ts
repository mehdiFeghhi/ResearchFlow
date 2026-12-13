/**
 * T3-5/D-38 — `embedding.index` worker handler.
 *
 * This is the delivery half of the transactional outbox. The canonical
 * generation, its `Embedding` rows and the triggering `BackgroundTask` were
 * committed together by `planEmbeddingGeneration`. This handler:
 *
 *   1. claims delivery (a generation is processed by one worker at a time);
 *   2. verifies the active Workspace contract still matches the generation
 *      fingerprint (an incompatible config must never fill an old collection);
 *   3. embeds pending chunks in bounded batches through a provider adapter;
 *   4. validates count/dimensions/finiteness/normalization;
 *   5. upserts deterministic points through a sink (Qdrant in production);
 *   6. marks rows UPSERTED and promotes the generation to READY only when every
 *      expected row is synchronized.
 *
 * A failure leaves the generation FAILED, preserves the previous READY
 * generation, and lets the existing worker retry. Only identifiers, counts and
 * safe diagnostics are returned or logged; never text, vectors or credentials.
 */

import {
  beginEmbeddingDelivery,
  failEmbeddingGeneration,
  finalizeEmbeddingGeneration,
  getEmbeddingGeneration,
  listPendingEmbeddings,
  markEmbeddingsEmbedded,
  markEmbeddingsFailed,
  markEmbeddingsUpserted,
  markEmbeddingGenerationSyncing,
  refreshEmbeddingGenerationCounts
} from "@paper-viewer/db/embeddings";
import { computeConfigFingerprint } from "@paper-viewer/db/embedding-identity";
import type { PrismaClient } from "@prisma/client";
import { prisma } from "@paper-viewer/db";
import type { TaskHandler, TaskHandlerContext } from "../background/handlers";
import { createLogger } from "../logging/logger";
import { LOG_EVENTS } from "../logging/types";
import {
  resolveEmbeddingConfig,
  resolveEmbeddingContract,
  type EmbeddingContract
} from "./config";
import {
  createEmbeddingProvider,
  validateAndNormalizeVectors,
  type EmbeddingProviderAdapter
} from "./provider";
import { buildEmbeddingPayload, createConfiguredEmbeddingSink, type EmbeddingSink } from "./sink";
import type { EmbeddingRuntimeConfig } from "./types";

export const EMBEDDING_INDEX_TASK_TYPE = "embedding.index";

const DEFAULT_EMBEDDING_BATCH_SIZE = 32;
const MAX_EMBEDDING_BATCH_SIZE = 256;

const log = createLogger({ category: "AI_AND_LLM", subsystem: "WORKER" });

export class EmbeddingIndexError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "EmbeddingIndexError";
    this.code = code;
  }
}

export type EmbeddingIndexDependencies = {
  db: PrismaClient;
  getGeneration: typeof getEmbeddingGeneration;
  beginDelivery: typeof beginEmbeddingDelivery;
  listPending: typeof listPendingEmbeddings;
  markEmbedded: typeof markEmbeddingsEmbedded;
  markUpserted: typeof markEmbeddingsUpserted;
  markFailed: typeof markEmbeddingsFailed;
  markSyncing: typeof markEmbeddingGenerationSyncing;
  refreshCounts: typeof refreshEmbeddingGenerationCounts;
  finalize: typeof finalizeEmbeddingGeneration;
  fail: typeof failEmbeddingGeneration;
  resolveContract(workspaceId: string): Promise<EmbeddingContract | null>;
  resolveRuntimeConfig(workspaceId: string): Promise<EmbeddingRuntimeConfig>;
  createProvider(config: EmbeddingRuntimeConfig): EmbeddingProviderAdapter;
  createSink(): EmbeddingSink;
  batchSize: number;
  now(): Date;
};

const defaultDependencies: EmbeddingIndexDependencies = {
  db: prisma,
  getGeneration: getEmbeddingGeneration,
  beginDelivery: beginEmbeddingDelivery,
  listPending: listPendingEmbeddings,
  markEmbedded: markEmbeddingsEmbedded,
  markUpserted: markEmbeddingsUpserted,
  markFailed: markEmbeddingsFailed,
  markSyncing: markEmbeddingGenerationSyncing,
  refreshCounts: refreshEmbeddingGenerationCounts,
  finalize: finalizeEmbeddingGeneration,
  fail: failEmbeddingGeneration,
  resolveContract: resolveEmbeddingContract,
  resolveRuntimeConfig: resolveEmbeddingConfig,
  createProvider: createEmbeddingProvider,
  createSink: createConfiguredEmbeddingSink,
  batchSize: DEFAULT_EMBEDDING_BATCH_SIZE,
  now: () => new Date()
};

function readGenerationId(payload: Record<string, unknown>): string {
  const value = payload.embeddingGenerationId;
  if (typeof value !== "string" || value.length === 0 || value.length > 200) {
    throw new EmbeddingIndexError(
      "EMBEDDING_INDEX_PAYLOAD_INVALID",
      "embedding.index requires an embeddingGenerationId in the task payload."
    );
  }
  return value;
}

function boundedBatchSize(value: number): number {
  return Math.max(1, Math.min(value, MAX_EMBEDDING_BATCH_SIZE));
}

export function createEmbeddingIndexTaskHandler(
  overrides: Partial<EmbeddingIndexDependencies> = {}
): TaskHandler {
  const deps: EmbeddingIndexDependencies = { ...defaultDependencies, ...overrides };

  return async (context: TaskHandlerContext): Promise<Record<string, unknown>> => {
    const generationId = readGenerationId(context.payload);
    const { workspaceId } = context;

    const generation = await deps.getGeneration(deps.db, { workspaceId, generationId });
    if (!generation) {
      throw new EmbeddingIndexError(
        "EMBEDDING_GENERATION_NOT_FOUND",
        "Embedding generation was not found in this Workspace."
      );
    }
    if (generation.status === "READY" || generation.status === "SUPERSEDED") {
      return {
        outcome: "SKIPPED",
        reason: generation.status,
        embeddingGenerationId: generation.id
      };
    }

    let claimed = await deps.beginDelivery(deps.db, {
      workspaceId,
      generationId,
      staleBefore: new Date(deps.now().getTime() - 10 * 60 * 1000)
    });
    if (!claimed) {
      const current = await deps.getGeneration(deps.db, { workspaceId, generationId });
      if (current?.status === "READY" || current?.status === "SUPERSEDED") {
        return { outcome: "SKIPPED", reason: current.status, embeddingGenerationId: generationId };
      }

      // Crash recovery: a worker that dies mid-index leaves the generation in
      // EMBEDDING/SYNCING until the 10-minute stale window. The background task
      // is requeued much sooner (seconds), so without this check every retry
      // sees a "busy" row, exhausts its attempt budget, and leaves the document
      // permanently unindexed after a container restart. If no RUNNING task owns
      // this generation, the claim is orphaned and may be taken immediately.
      const activeOwner = await deps.db.backgroundTask.findFirst({
        where: {
          workspaceId,
          status: "RUNNING",
          // The current attempt is RUNNING while this handler executes; only a
          // *different* live task is a real owner.
          id: { not: context.taskId },
          payload: { path: ["embeddingGenerationId"], equals: generationId }
        },
        select: { id: true }
      });
      if (!activeOwner) {
        claimed = await deps.beginDelivery(deps.db, {
          workspaceId,
          generationId,
          // A far-future cutoff makes every EMBEDDING/SYNCING row claimable;
          // the RUNNING-task check above is what makes that safe.
          staleBefore: new Date(deps.now().getTime() + 60_000)
        });
      }

      if (!claimed) {
        throw new EmbeddingIndexError(
          "EMBEDDING_GENERATION_BUSY",
          "Embedding generation is already being processed by another worker."
        );
      }
    }

    try {
      const contract = await deps.resolveContract(workspaceId);
      if (!contract) {
        throw new EmbeddingIndexError(
          "EMBEDDING_NOT_CONFIGURED",
          "Embedding provider is not configured for this workspace."
        );
      }
      const fingerprint = computeConfigFingerprint({
        ...contract,
        representationType: generation.representationType
      });
      if (fingerprint !== generation.configFingerprint) {
        throw new EmbeddingIndexError(
          "EMBEDDING_CONFIG_CHANGED",
          "The active embedding configuration no longer matches this generation."
        );
      }

      const runtime = await deps.resolveRuntimeConfig(workspaceId);
      if (
        runtime.dimensions !== generation.dimensions ||
        runtime.distanceMetric !== generation.distanceMetric ||
        runtime.normalization !== generation.normalization
      ) {
        throw new EmbeddingIndexError(
          "EMBEDDING_CONFIG_CHANGED",
          "The active embedding vector contract no longer matches this generation."
        );
      }

      const provider = deps.createProvider(runtime);
      const sink = deps.createSink();
      await sink.ensureCollection({
        collectionName: generation.collectionName,
        dimensions: generation.dimensions,
        distanceMetric: generation.distanceMetric
      });

      const batchSize = boundedBatchSize(deps.batchSize);
      let processed = 0;
      let batchIndex = 0;
      for (;;) {
        const rows = await deps.listPending(deps.db, { workspaceId, generationId, take: batchSize });
        if (rows.length === 0) break;

        const batchStartedAt = Date.now();
        log.info(LOG_EVENTS.EMBEDDING_BATCH_STARTED, {
          workspaceId,
          resourceType: "EmbeddingGeneration",
          resourceId: generationId,
          operation: "embedding.index",
          metadata: { batch: batchIndex + 1, size: rows.length, collectionName: generation.collectionName }
        });

        const vectors = await provider.embedBatch(rows.map((row) => row.documentChunk.text));
        const validated = validateAndNormalizeVectors(vectors, {
          expectedCount: rows.length,
          dimensions: generation.dimensions,
          normalization: generation.normalization
        });

        const now = deps.now();
        await deps.markEmbedded(deps.db, {
          workspaceId,
          ids: rows.map((row) => row.id),
          now
        });
        await deps.markSyncing(deps.db, { workspaceId, generationId });

        const points = rows.map((row, position) => ({
          id: row.qdrantPointId,
          vector: validated[position]!,
          payload: buildEmbeddingPayload({
            workspaceId,
            paperId: row.documentChunk.chunkSet.documentVersion.paperId,
            documentId: generation.documentId,
            documentVersionId: generation.documentVersionId,
            extractionRunId: generation.extractionRunId,
            chunkSetId: generation.chunkSetId,
            documentChunkId: row.documentChunkId,
            embeddingGenerationId: generation.id,
            embeddingId: row.id,
            representationType: generation.representationType,
            provider: generation.provider,
            model: generation.model,
            modelRevision: generation.modelRevision,
            dimensions: generation.dimensions,
            distanceMetric: generation.distanceMetric,
            normalization: generation.normalization,
            configFingerprint: generation.configFingerprint,
            chunkerVersion: row.documentChunk.chunkSet.chunkerVersion,
            blockKind: row.documentChunk.blockKind,
            pageNumber: row.documentChunk.pageNumber,
            endPage: row.documentChunk.endPage,
            indexedAt: now
          })
        }));

        try {
          await sink.upsert({ collectionName: generation.collectionName, points });
        } catch (error) {
          log.error(LOG_EVENTS.QDRANT_UPSERT_FAILED, {
            workspaceId,
            resourceType: "EmbeddingGeneration",
            resourceId: generationId,
            operation: "embedding.index",
            outcome: "FAILURE",
            error,
            metadata: { batch: batchIndex + 1, size: rows.length, collectionName: generation.collectionName }
          });
          await deps.markFailed(deps.db, { workspaceId, ids: rows.map((row) => row.id) });
          throw error;
        }
        await deps.markUpserted(deps.db, {
          workspaceId,
          ids: rows.map((row) => row.id),
          now
        });

        processed += rows.length;
        batchIndex += 1;
        log.info(LOG_EVENTS.EMBEDDING_BATCH_COMPLETED, {
          workspaceId,
          resourceType: "EmbeddingGeneration",
          resourceId: generationId,
          operation: "embedding.index",
          outcome: "SUCCESS",
          durationMs: Date.now() - batchStartedAt,
          metadata: { batch: batchIndex, size: rows.length, processed }
        });
        const percent = Math.min(95, 5 + batchIndex * 5);
        await context.reportProgress(
          percent,
          `synchronized ${processed}/${generation.expectedChunkCount} chunk(s)`
        );
      }

      const counts = await deps.refreshCounts(deps.db, { workspaceId, generationId });
      if (counts.syncedChunkCount !== counts.expectedChunkCount) {
        throw new EmbeddingIndexError(
          "EMBEDDING_GENERATION_INCOMPLETE",
          `Only ${counts.syncedChunkCount}/${counts.expectedChunkCount} chunks were synchronized.`
        );
      }

      const ready = await deps.finalize(deps.db, { workspaceId, generationId, now: deps.now() });
      await context.reportProgress(100, "embedding generation ready");
      log.info(LOG_EVENTS.EMBEDDING_GENERATION_READY, {
        workspaceId,
        resourceType: "EmbeddingGeneration",
        resourceId: ready.id,
        operation: "embedding.index",
        outcome: "SUCCESS",
        metadata: {
          collectionName: ready.collectionName,
          chunks: ready.syncedChunkCount,
          configFingerprint: ready.configFingerprint
        }
      });
      return {
        outcome: "READY",
        embeddingGenerationId: ready.id,
        collectionName: ready.collectionName,
        chunks: ready.syncedChunkCount,
        configFingerprint: ready.configFingerprint
      };
    } catch (error) {
      await deps
        .fail(deps.db, { workspaceId, generationId, error })
        .catch(() => undefined);
      log.error(LOG_EVENTS.EMBEDDING_GENERATION_FAILED, {
        workspaceId,
        resourceType: "EmbeddingGeneration",
        resourceId: generationId,
        operation: "embedding.index",
        outcome: "FAILURE",
        error,
        metadata: { collectionName: generation.collectionName }
      });
      throw error;
    }
  };
}

export const embeddingIndexHandler: TaskHandler = createEmbeddingIndexTaskHandler();

export const EMBEDDING_INDEX_HANDLERS: Readonly<Record<string, TaskHandler>> = {
  [EMBEDDING_INDEX_TASK_TYPE]: embeddingIndexHandler
};
