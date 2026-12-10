/**
 * T3-5a/D-38 — safe, idempotent reconciliation between PostgreSQL and Qdrant.
 *
 * PostgreSQL is authoritative. Reconciliation detects:
 *   - canonical rows missing from Qdrant;
 *   - Qdrant points with no canonical row (orphans);
 *   - payloads whose tenant/compatibility identity is wrong;
 *   - generations that never completed synchronization.
 *
 * Repairs are additive: rows are reset to PENDING and the existing delivery task
 * is requeued. Destructive orphan cleanup is bounded, Workspace-filtered and
 * supports dry-run. Reconciliation never deletes a valid current-generation
 * point and never crosses a Workspace boundary.
 */

import type { PrismaClient } from "@prisma/client";
import type { EmbeddingGeneration } from "@prisma/client";
import { prisma } from "@paper-viewer/db";
import {
  ensureEmbeddingDeliveryTask,
  listGenerationOutboxRows,
  listGenerationsForReconciliation,
  materializeMissingEmbeddingRows,
  planEmbeddingGeneration,
  resetEmbeddingsForRedelivery,
  setEmbeddingGenerationSyncPending
} from "@paper-viewer/db/embeddings";
import { computeConfigFingerprint } from "@paper-viewer/db/embedding-identity";
import { DENSE_PAYLOAD_SCHEMA_VERSION } from "../qdrant/payload";
import type { TaskHandler, TaskHandlerContext } from "../background/handlers";
import { createLogger } from "../logging/logger";
import { LOG_EVENTS } from "../logging/types";
import { resolveEmbeddingContract, type EmbeddingContract } from "./config";
import { createConfiguredEmbeddingSink, type EmbeddingSink, type SinkScrollPoint } from "./sink";

export const EMBEDDING_RECONCILE_TASK_TYPE = "embedding.reconcile";

const DEFAULT_BATCH_SIZE = 200;
const GENERATION_PAGE_SIZE = 100;

const log = createLogger({ category: "AI_AND_LLM", subsystem: "WORKER" });

export type ReconcileGenerationResult = {
  generationId: string;
  collectionName: string;
  expected: number;
  synchronized: number;
  qdrantPoints: number;
  missing: number;
  payloadMismatches: number;
  orphans: number;
  requeued: boolean;
};

export type ReconcileReport = {
  workspaceId: string;
  dryRun: boolean;
  generations: number;
  plannedGenerations: number;
  missingActiveGenerations: number;
  requeuedGenerations: number;
  missingPoints: number;
  payloadMismatches: number;
  orphanPoints: number;
  deletedOrphanPoints: number;
  isolationViolations: number;
  details: ReconcileGenerationResult[];
  errors: string[];
};

export type ReconcileDependencies = {
  db: PrismaClient;
  sink: EmbeddingSink;
  batchSize: number;
  now(): Date;
  requeue(input: {
    workspaceId: string;
    generationId: string;
    createdById: string;
  }): Promise<void>;
  resolveContract(workspaceId: string): Promise<EmbeddingContract | null>;
  planGeneration(input: {
    workspaceId: string;
    documentVersionId: string;
    chunkSetId: string;
    createdById: string;
    compatibility: EmbeddingContract;
  }): Promise<{ created: boolean }>;
  ensureRows(input: {
    workspaceId: string;
    generationId: string;
  }): Promise<{ expectedChunkCount: number; rowCount: number; created: number }>;
};

function safeMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : "reconciliation step failed";
  return raw.replace(/\s+/g, " ").slice(0, 200);
}

function payloadMatches(
  point: SinkScrollPoint,
  expected: {
    schemaVersion: number;
    workspaceId: string;
    paperId: string;
    documentId: string;
    documentVersionId: string;
    generationId: string;
    embeddingId: string;
    documentChunkId: string;
    extractionRunId: string;
    chunkSetId: string;
    configFingerprint: string;
    dimensions: number;
    modelRevision: string;
    chunkerVersion: string;
    blockKind: string;
    pageNumber: number;
    endPage: number;
  }
): boolean {
  const payload = point.payload;
  if (!payload) return false;
  return (
    payload.schemaVersion === expected.schemaVersion &&
    payload.workspaceId === expected.workspaceId &&
    payload.paperId === expected.paperId &&
    payload.documentId === expected.documentId &&
    payload.documentVersionId === expected.documentVersionId &&
    payload.embeddingGenerationId === expected.generationId &&
    payload.embeddingId === expected.embeddingId &&
    payload.documentChunkId === expected.documentChunkId &&
    payload.extractionRunId === expected.extractionRunId &&
    payload.chunkSetId === expected.chunkSetId &&
    payload.configFingerprint === expected.configFingerprint &&
    payload.dimensions === expected.dimensions &&
    payload.modelRevision === expected.modelRevision &&
    payload.chunkerVersion === expected.chunkerVersion &&
    payload.blockKind === expected.blockKind &&
    payload.pageNumber === expected.pageNumber &&
    payload.endPage === expected.endPage
  );
}

async function collectQdrantPoints(
  sink: EmbeddingSink,
  input: {
    collectionName: string;
    workspaceId: string;
    batchSize: number;
    embeddingGenerationId?: string;
  }
): Promise<SinkScrollPoint[]> {
  const points: SinkScrollPoint[] = [];
  let offset: string | null = null;
  for (;;) {
    const page: { points: SinkScrollPoint[]; nextOffset: string | null } = input.embeddingGenerationId
      ? await sink.scroll({
          collectionName: input.collectionName,
          workspaceId: input.workspaceId,
          embeddingGenerationId: input.embeddingGenerationId,
          limit: input.batchSize,
          offset
        })
      : await sink.scrollWorkspace({
          collectionName: input.collectionName,
          workspaceId: input.workspaceId,
          limit: input.batchSize,
          offset
        });
    points.push(...page.points);
    if (!page.nextOffset) break;
    offset = page.nextOffset;
  }
  return points;
}

export async function reconcileWorkspace(
  input: {
    workspaceId: string;
    createdById: string;
    dryRun?: boolean;
  },
  overrides: Partial<ReconcileDependencies> = {}
): Promise<ReconcileReport> {
  const deps: ReconcileDependencies = {
    db: prisma,
    sink: createConfiguredEmbeddingSink(),
    batchSize: DEFAULT_BATCH_SIZE,
    now: () => new Date(),
    requeue: async ({ workspaceId, generationId, createdById }) => {
      await setEmbeddingGenerationSyncPending(prisma, { workspaceId, generationId });
      await ensureEmbeddingDeliveryTask(prisma, { workspaceId, generationId, createdById });
    },
    resolveContract: (workspaceId) => resolveEmbeddingContract(workspaceId),
    planGeneration: (plan) => planEmbeddingGeneration(prisma, plan),
    ensureRows: (input) => materializeMissingEmbeddingRows(prisma, input),
    ...overrides
  };
  const dryRun = input.dryRun ?? false;
  log.info(LOG_EVENTS.EMBEDDING_RECONCILIATION_STARTED, {
    workspaceId: input.workspaceId,
    resourceType: "EmbeddingGeneration",
    operation: "embedding.reconcile",
    metadata: { dryRun }
  });

  // Repair the other half of the trigger contract: an activated ChunkSet with no
  // generation for the active compatibility fingerprint (for example because the
  // best-effort post-activation plan failed). Planning is additive and idempotent.
  const activeVersions = await deps.db.documentVersion.findMany({
    where: { workspaceId: input.workspaceId, activeChunkSetId: { not: null } },
    select: { id: true, activeChunkSetId: true }
  });
  let plannedGenerations = 0;
  let missingActiveGenerations = 0;
  const errors: string[] = [];
  if (activeVersions.length > 0) {
    let contract: EmbeddingContract | null = null;
    try {
      contract = await deps.resolveContract(input.workspaceId);
    } catch (error) {
      errors.push(`resolve contract: ${safeMessage(error)}`);
    }
    if (contract) {
      const fingerprint = computeConfigFingerprint({
        ...contract,
        representationType: contract.representationType
      });
      for (const version of activeVersions) {
        const chunkSetId = version.activeChunkSetId;
        if (!chunkSetId) continue;
        try {
          const existing = await deps.db.embeddingGeneration.findFirst({
            where: {
              workspaceId: input.workspaceId,
              chunkSetId,
              configFingerprint: fingerprint
            },
            select: { id: true }
          });
          if (existing) continue;
          missingActiveGenerations += 1;
          if (dryRun) continue;
          const planned = await deps.planGeneration({
            workspaceId: input.workspaceId,
            documentVersionId: version.id,
            chunkSetId,
            createdById: input.createdById,
            compatibility: contract
          });
          if (planned.created) plannedGenerations += 1;
        } catch (error) {
          errors.push(`plan ${version.id}: ${safeMessage(error)}`);
        }
      }
    }
  }

  const generationIds = new Set<string>();
  const generationById = new Map<string, EmbeddingGeneration>();
  let afterId: string | undefined;
  for (;;) {
    const page: EmbeddingGeneration[] = await listGenerationsForReconciliation(deps.db, {
      workspaceId: input.workspaceId,
      take: GENERATION_PAGE_SIZE,
      ...(afterId ? { afterId } : {})
    });
    for (const generation of page) {
      generationIds.add(generation.id);
      generationById.set(generation.id, generation);
    }
    if (page.length < GENERATION_PAGE_SIZE) break;
    afterId = page[page.length - 1]!.id;
  }

  const details: ReconcileGenerationResult[] = [];
  const allCanonicalPointIds = new Set<string>();
  let requeuedGenerations = 0;
  let missingPoints = 0;
  let payloadMismatches = 0;
  let orphanPoints = 0;

  for (const [generationId, generation] of generationById) {
    try {
      type OutboxRow = {
        id: string;
        qdrantPointId: string;
        inputFingerprint: string;
        syncStatus: string;
        documentChunkId: string;
        paperId: string;
        extractionRunId: string;
        chunkSetId: string;
        chunkerVersion: string;
        blockKind: string;
        pageNumber: number;
        endPage: number;
      };
      const loadRows = async (): Promise<OutboxRow[]> => {
        const loaded: OutboxRow[] = [];
        let rowAfterId: string | undefined;
        for (;;) {
          const page = await listGenerationOutboxRows(deps.db, {
            workspaceId: input.workspaceId,
            generationId,
            take: deps.batchSize,
            ...(rowAfterId ? { afterId: rowAfterId } : {})
          });
          for (const row of page) {
            allCanonicalPointIds.add(row.qdrantPointId);
            loaded.push({
              id: row.id,
              qdrantPointId: row.qdrantPointId,
              inputFingerprint: row.inputFingerprint,
              syncStatus: row.syncStatus,
              documentChunkId: row.documentChunkId,
              paperId: row.documentChunk.chunkSet.documentVersion.paperId,
              extractionRunId: generation.extractionRunId,
              chunkSetId: generation.chunkSetId,
              chunkerVersion: row.documentChunk.chunkSet.chunkerVersion,
              blockKind: row.documentChunk.blockKind,
              pageNumber: row.documentChunk.pageNumber,
              endPage: row.documentChunk.endPage
            });
          }
          if (page.length < deps.batchSize) break;
          rowAfterId = page[page.length - 1]!.id;
        }
        return loaded;
      };

      let rows = await loadRows();
      // Repair external drift where canonical outbox rows were lost. The new
      // rows are PENDING, so the point comparison below requeues them and the
      // existing worker materializes the missing vectors.
      if (!dryRun && generation.status !== "SUPERSEDED" && rows.length < generation.expectedChunkCount) {
        const repaired = await deps.ensureRows({ workspaceId: input.workspaceId, generationId });
        if (repaired.created > 0) {
          rows = await loadRows();
        }
      }

      const qdrantPoints = await collectQdrantPoints(deps.sink, {
        collectionName: generation.collectionName,
        workspaceId: input.workspaceId,
        embeddingGenerationId: generationId,
        batchSize: deps.batchSize
      });
      const byId = new Map(qdrantPoints.map((point) => [point.id, point]));

      const rowsById = new Map(rows.map((row) => [row.qdrantPointId, row]));
      const repairIds: string[] = [];
      let generationMissing = 0;
      let generationMismatch = 0;
      for (const row of rows) {
        const point = byId.get(row.qdrantPointId);
        if (!point) {
          generationMissing += 1;
          repairIds.push(row.id);
          continue;
        }
        if (
          !payloadMatches(point, {
            schemaVersion: DENSE_PAYLOAD_SCHEMA_VERSION,
            workspaceId: input.workspaceId,
            paperId: row.paperId,
            documentId: generation.documentId,
            documentVersionId: generation.documentVersionId,
            generationId,
            embeddingId: row.id,
            documentChunkId: row.documentChunkId,
            extractionRunId: row.extractionRunId,
            chunkSetId: row.chunkSetId,
            configFingerprint: generation.configFingerprint,
            dimensions: generation.dimensions,
            modelRevision: generation.modelRevision,
            chunkerVersion: row.chunkerVersion,
            blockKind: row.blockKind,
            pageNumber: row.pageNumber,
            endPage: row.endPage
          })
        ) {
          generationMismatch += 1;
          repairIds.push(row.id);
        }
      }

      let generationOrphans = 0;
      for (const point of qdrantPoints) {
        const row = rowsById.get(point.id);
        if (!row) generationOrphans += 1;
      }

      let requeued = false;
      const isSuperseded = generation.status === "SUPERSEDED";
      if (repairIds.length > 0 && !isSuperseded) {
        if (!dryRun) {
          await resetEmbeddingsForRedelivery(deps.db, {
            workspaceId: input.workspaceId,
            ids: repairIds
          });
          await deps.requeue({
            workspaceId: input.workspaceId,
            generationId,
            createdById: input.createdById
          });
        }
        requeued = true;
        requeuedGenerations += 1;
      }

      if (generationOrphans > 0 && !dryRun && !isSuperseded) {
        const orphanIds = qdrantPoints
          .filter((point) => !rowsById.has(point.id))
          .map((point) => point.id)
          .slice(0, deps.batchSize);
        await deps.sink.deletePoints({
          collectionName: generation.collectionName,
          ids: orphanIds
        });
      }

      missingPoints += generationMissing;
      payloadMismatches += generationMismatch;
      orphanPoints += generationOrphans;
      details.push({
        generationId,
        collectionName: generation.collectionName,
        expected: generation.expectedChunkCount,
        synchronized: rows.filter((row) => row.syncStatus === "UPSERTED").length,
        qdrantPoints: qdrantPoints.length,
        missing: generationMissing,
        payloadMismatches: generationMismatch,
        orphans: generationOrphans,
        requeued
      });
    } catch (error) {
      errors.push(`${generationId}: ${safeMessage(error)}`);
    }
  }

  // Workspace-wide orphan scan across every collection this Workspace uses.
  // This catches points left behind by deleted generations.
  let isolationViolations = 0;
  let deletedOrphanPoints = 0;
  const collectionNames = new Set([...generationById.values()].map((generation) => generation.collectionName));
  for (const collectionName of collectionNames) {
    try {
      const points = await collectQdrantPoints(deps.sink, {
        collectionName,
        workspaceId: input.workspaceId,
        batchSize: deps.batchSize
      });
      const orphanIds: string[] = [];
      for (const point of points) {
        if (point.payload?.workspaceId !== input.workspaceId) {
          isolationViolations += 1;
          continue;
        }
        const generationId = point.payload.embeddingGenerationId;
        const knownGeneration = typeof generationId === "string" && generationIds.has(generationId);
        if (!knownGeneration || !allCanonicalPointIds.has(point.id)) {
          orphanPoints += 1;
          orphanIds.push(point.id);
        }
      }
      if (!dryRun && orphanIds.length > 0) {
        await deps.sink.deletePoints({ collectionName, ids: orphanIds.slice(0, deps.batchSize) });
        deletedOrphanPoints += Math.min(orphanIds.length, deps.batchSize);
      }
    } catch (error) {
      errors.push(`${collectionName}: ${safeMessage(error)}`);
    }
  }

  if (missingPoints + payloadMismatches + orphanPoints + missingActiveGenerations > 0) {
    log.warn(LOG_EVENTS.EMBEDDING_RECONCILIATION_DRIFT, {
      workspaceId: input.workspaceId,
      resourceType: "EmbeddingGeneration",
      operation: "embedding.reconcile",
      outcome: "PARTIAL",
      metadata: {
        plannedGenerations,
        missingActiveGenerations,
        missingPoints,
        payloadMismatches,
        orphanPoints,
        isolationViolations
      }
    });
  }

  return {
    workspaceId: input.workspaceId,
    dryRun,
    generations: generationById.size,
    plannedGenerations,
    missingActiveGenerations,
    requeuedGenerations,
    missingPoints,
    payloadMismatches,
    orphanPoints,
    deletedOrphanPoints,
    isolationViolations,
    details,
    errors
  };
}

export function createEmbeddingReconcileTaskHandler(
  overrides: Partial<ReconcileDependencies> = {}
): TaskHandler {
  return async (context: TaskHandlerContext): Promise<Record<string, unknown>> => {
    const task = await prisma.backgroundTask.findFirst({
      where: { id: context.taskId, workspaceId: context.workspaceId },
      select: { createdById: true }
    });
    if (!task) throw new Error("Reconciliation task was not found in this Workspace.");
    const report = await reconcileWorkspace(
      { workspaceId: context.workspaceId, createdById: task.createdById },
      overrides
    );
    log.info(LOG_EVENTS.EMBEDDING_RECONCILIATION_COMPLETED, {
      workspaceId: context.workspaceId,
      resourceType: "EmbeddingGeneration",
      operation: "embedding.reconcile",
      outcome: report.errors.length > 0 ? "PARTIAL" : "SUCCESS",
      metadata: {
        generations: report.generations,
        plannedGenerations: report.plannedGenerations,
        requeuedGenerations: report.requeuedGenerations,
        missingPoints: report.missingPoints,
        payloadMismatches: report.payloadMismatches,
        orphanPoints: report.orphanPoints,
        deletedOrphanPoints: report.deletedOrphanPoints,
        isolationViolations: report.isolationViolations
      }
    });
    return {
      outcome: report.errors.length > 0 ? "PARTIAL" : "RECONCILED",
      generations: report.generations,
      plannedGenerations: report.plannedGenerations,
      requeuedGenerations: report.requeuedGenerations,
      missingPoints: report.missingPoints,
      payloadMismatches: report.payloadMismatches,
      orphanPoints: report.orphanPoints,
      deletedOrphanPoints: report.deletedOrphanPoints,
      isolationViolations: report.isolationViolations
    };
  };
}

export const embeddingReconcileHandler: TaskHandler = createEmbeddingReconcileTaskHandler();

export const EMBEDDING_RECONCILE_HANDLERS: Readonly<Record<string, TaskHandler>> = {
  [EMBEDDING_RECONCILE_TASK_TYPE]: embeddingReconcileHandler
};
