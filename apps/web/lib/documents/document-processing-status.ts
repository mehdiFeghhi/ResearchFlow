import type { PrismaClient } from "@prisma/client";
import { prisma } from "@paper-viewer/db";

/**
 * T3-6/D-T36-05 — read-only Document processing status aggregation.
 *
 * The canonical database is the source of truth. This module performs reads
 * only: it never enqueues, activates, updates progress or writes an audit row.
 * Extraction readiness (`DocumentVersion.status` + active run/chunk set) and
 * embedding readiness (`EmbeddingGeneration.status`) are reported separately;
 * a delayed or failed embedding synchronization never marks the document
 * failed.
 */

export type ProcessingState =
  | "NONE"
  | "QUEUED"
  | "PROCESSING"
  | "READY"
  | "NO_EXTRACTABLE_TEXT"
  | "FAILED"
  | "REPROCESSING";

export type VersionSummary = {
  id: string;
  version: number;
  status: string;
  sha256: string;
  pageCount: number | null;
  extractor: string | null;
  activeExtractionRunId: string | null;
  activeChunkSetId: string | null;
  createdAt: string;
};

export type ExtractionRunSummary = {
  id: string;
  status: string;
  engine: string | null;
  engineVersion: string | null;
  configHash: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  errorSanitized: string | null;
};

export type ChunkSetSummary = {
  id: string;
  status: string;
  chunkerVersion: string;
  chunkCount: number;
};

export type TaskSummary = {
  id: string;
  type: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  progress: number;
  lastErrorSanitized: string | null;
};

export type EmbeddingSummary = {
  activeGenerationId: string | null;
  status: string | null;
  configFingerprint: string | null;
  expectedChunks: number;
  embeddedChunks: number;
  syncedChunks: number;
  current: boolean;
};

export type PaperProcessingStatus = {
  documentId: string | null;
  paperId: string;
  usable: boolean;
  state: ProcessingState;
  currentVersion: VersionSummary | null;
  latestVersion: VersionSummary | null;
  latestExtractionRun: ExtractionRunSummary | null;
  activeExtractionRun: ExtractionRunSummary | null;
  activeChunkSet: ChunkSetSummary | null;
  latestTask: TaskSummary | null;
  embedding: EmbeddingSummary | null;
};

/**
 * Pure state precedence. Kept separate from the database reads so the complete
 * matrix can be exercised without PostgreSQL.
 *
 * F-01 remediation — a usable current version is authoritative. When the
 * Document already has a READY current version, the aggregate state stays
 * READY regardless of whether a newer attempt is queued, processing, failed or
 * no-text. The newer attempt must not downgrade a document that still has
 * usable content; it remains fully visible through `latestVersion`,
 * `latestExtractionRun` and `latestTask`.
 *
 * When there is no usable current version, the existing precedence is retained:
 * an active attempt is PROCESSING, a queued attempt is QUEUED, a terminal
 * failure is FAILED, and a no-text terminal outcome is NO_EXTRACTABLE_TEXT.
 * `REPROCESSING` remains in the public union for compatibility but is no longer
 * produced: the current-version READY state now takes precedence over an active
 * newer attempt.
 */
export function deriveProcessingState(input: {
  hasDocument: boolean;
  currentStatus: string | null;
  latestStatus: string | null;
  latestRunStatus: string | null;
  latestTaskStatus: string | null;
}): ProcessingState {
  if (!input.hasDocument) return "NONE";
  if (input.currentStatus === "READY") return "READY";

  const active =
    input.latestTaskStatus === "RUNNING" ||
    input.latestRunStatus === "RUNNING" ||
    input.latestStatus === "PROCESSING";
  const queued =
    input.latestTaskStatus === "PENDING" ||
    input.latestTaskStatus === "QUEUED" ||
    input.latestStatus === "PENDING";

  if (active) return "PROCESSING";
  if (queued) return "QUEUED";
  if (input.latestStatus === "FAILED" || input.latestRunStatus === "FAILED") return "FAILED";
  if (input.latestStatus === "NO_EXTRACTABLE_TEXT") return "NO_EXTRACTABLE_TEXT";
  return "NONE";
}

function versionSummary(version: {
  id: string;
  version: number;
  status: string;
  sha256: string;
  pageCount: number | null;
  extractor: string | null;
  activeExtractionRunId: string | null;
  activeChunkSetId: string | null;
  createdAt: Date;
}): VersionSummary {
  return {
    id: version.id,
    version: version.version,
    status: version.status,
    sha256: version.sha256,
    pageCount: version.pageCount,
    extractor: version.extractor,
    activeExtractionRunId: version.activeExtractionRunId,
    activeChunkSetId: version.activeChunkSetId,
    createdAt: version.createdAt.toISOString()
  };
}

function runSummary(run: {
  id: string;
  status: string;
  engine: string | null;
  engineVersion: string | null;
  configHash: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  error: string | null;
}): ExtractionRunSummary {
  return {
    id: run.id,
    status: run.status,
    engine: run.engine,
    engineVersion: run.engineVersion,
    configHash: run.configHash,
    startedAt: run.startedAt?.toISOString() ?? null,
    finishedAt: run.finishedAt?.toISOString() ?? null,
    errorSanitized: run.error
  };
}

export async function getPaperProcessingStatus(
  input: { workspaceId: string; paperId: string },
  db: PrismaClient = prisma
): Promise<PaperProcessingStatus> {
  const document = await db.document.findUnique({
    where: {
      workspaceId_paperId: {
        workspaceId: input.workspaceId,
        paperId: input.paperId
      }
    },
    select: { id: true, currentVersionId: true }
  });

  if (!document) {
    return {
      documentId: null,
      paperId: input.paperId,
      usable: false,
      state: "NONE",
      currentVersion: null,
      latestVersion: null,
      latestExtractionRun: null,
      activeExtractionRun: null,
      activeChunkSet: null,
      latestTask: null,
      embedding: null
    };
  }

  const versions = await db.documentVersion.findMany({
    where: { workspaceId: input.workspaceId, documentId: document.id },
    orderBy: { version: "desc" },
    select: {
      id: true,
      version: true,
      status: true,
      sha256: true,
      pageCount: true,
      extractor: true,
      activeExtractionRunId: true,
      activeChunkSetId: true,
      createdAt: true
    }
  });

  const current = document.currentVersionId
    ? (versions.find((version) => version.id === document.currentVersionId) ?? null)
    : null;
  const latest = versions[0] ?? null;

  const [latestRun, currentRun, latestTask] = await Promise.all([
    latest
      ? db.extractionRun.findFirst({
          where: {
            workspaceId: input.workspaceId,
            documentVersionId: latest.id
          },
          orderBy: [{ createdAt: "desc" }],
          select: {
            id: true,
            status: true,
            engine: true,
            engineVersion: true,
            configHash: true,
            startedAt: true,
            finishedAt: true,
            error: true
          }
        })
      : Promise.resolve(null),
    current?.activeExtractionRunId
      ? db.extractionRun.findFirst({
          where: {
            workspaceId: input.workspaceId,
            documentVersionId: current.id,
            id: current.activeExtractionRunId
          },
          select: {
            id: true,
            status: true,
            engine: true,
            engineVersion: true,
            configHash: true,
            startedAt: true,
            finishedAt: true,
            error: true
          }
        })
      : Promise.resolve(null),
    latest
      ? db.backgroundTask.findFirst({
          where: {
            workspaceId: input.workspaceId,
            type: "document.extract",
            payload: { path: ["documentVersionId"], equals: latest.id }
          },
          orderBy: [{ createdAt: "desc" }],
          select: {
            id: true,
            type: true,
            status: true,
            attempts: true,
            maxAttempts: true,
            progress: true,
            lastError: true
          }
        })
      : Promise.resolve(null)
  ]);

  const activeChunkSetId = current?.activeChunkSetId ?? latest?.activeChunkSetId ?? null;
  const activeChunkSetVersionId = current?.activeChunkSetId ? current.id : latest?.id;
  const activeChunkSet =
    activeChunkSetId && activeChunkSetVersionId
      ? await db.chunkSet.findFirst({
          where: {
            workspaceId: input.workspaceId,
            documentVersionId: activeChunkSetVersionId,
            id: activeChunkSetId
          },
          select: {
            id: true,
            status: true,
            chunkerVersion: true
          }
        })
      : null;
  const activeChunkCount =
    activeChunkSet && activeChunkSetId
      ? await db.documentChunk.count({
          where: { workspaceId: input.workspaceId, chunkSetId: activeChunkSetId }
        })
      : 0;

  const embeddingGeneration = await db.embeddingGeneration.findFirst({
    where: {
      workspaceId: input.workspaceId,
      documentId: document.id
    },
    orderBy: [{ createdAt: "desc" }],
    select: {
      id: true,
      status: true,
      configFingerprint: true,
      expectedChunkCount: true,
      embeddedChunkCount: true,
      syncedChunkCount: true,
      chunkSetId: true
    }
  });

  const state = deriveProcessingState({
    hasDocument: true,
    currentStatus: current?.status ?? null,
    latestStatus: latest?.status ?? null,
    latestRunStatus: latestRun?.status ?? null,
    latestTaskStatus: latestTask?.status ?? null
  });

  return {
    documentId: document.id,
    paperId: input.paperId,
    usable: current?.status === "READY",
    state,
    currentVersion: current ? versionSummary(current) : null,
    latestVersion: latest ? versionSummary(latest) : null,
    latestExtractionRun: latestRun ? runSummary(latestRun) : null,
    activeExtractionRun: currentRun ? runSummary(currentRun) : null,
    activeChunkSet: activeChunkSet
      ? {
          id: activeChunkSet.id,
          status: activeChunkSet.status,
          chunkerVersion: activeChunkSet.chunkerVersion,
          chunkCount: activeChunkCount
        }
      : null,
    latestTask: latestTask
      ? {
          id: latestTask.id,
          type: latestTask.type,
          status: latestTask.status,
          attempts: latestTask.attempts,
          maxAttempts: latestTask.maxAttempts,
          progress: latestTask.progress,
          lastErrorSanitized: latestTask.lastError
        }
      : null,
    embedding: embeddingGeneration
      ? {
          activeGenerationId: embeddingGeneration.id,
          status: embeddingGeneration.status,
          configFingerprint: embeddingGeneration.configFingerprint,
          expectedChunks: embeddingGeneration.expectedChunkCount,
          embeddedChunks: embeddingGeneration.embeddedChunkCount,
          syncedChunks: embeddingGeneration.syncedChunkCount,
          current:
            embeddingGeneration.status === "READY" &&
            embeddingGeneration.chunkSetId === activeChunkSetId
        }
      : null
  };
}
