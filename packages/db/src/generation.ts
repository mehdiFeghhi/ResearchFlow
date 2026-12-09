import type { DocumentVersion, ExtractionRun, ChunkSet, Prisma, PrismaClient } from "@prisma/client";

/**
 * T3-4a — transactional generation activation.
 *
 * A `DocumentVersion` has two explicit generation pointers:
 * `activeExtractionRunId` (T3-2) and `activeChunkSetId` (T3-3). Flipping them in
 * two separate transactions creates a window where the chunk pointer references
 * a run that is no longer active (or no chunk pointer exists at all). This
 * service performs ONE `DocumentVersion` update that sets both pointers, after
 * locking and verifying the version, run and chunk set.
 *
 * It never creates, mutates or deletes the historical generation: the previous
 * run/chunk set remain immutable and directly resolvable (D-26).
 */

type Database = PrismaClient;

export class GenerationNotFoundError extends Error {
  readonly code = "GENERATION_NOT_FOUND";

  constructor(
    readonly entity: "DocumentVersion" | "ExtractionRun" | "ChunkSet",
    readonly entityId: string
  ) {
    super(`${entity} ${entityId} was not found in the requested Workspace`);
    this.name = "GenerationNotFoundError";
  }
}

export class GenerationStateError extends Error {
  readonly code = "GENERATION_INVALID_STATE";

  constructor(
    readonly entity: "ExtractionRun" | "ChunkSet",
    readonly current: string,
    readonly requested: string
  ) {
    super(`Cannot activate ${entity} from state ${current}; expected ${requested}`);
    this.name = "GenerationStateError";
  }
}

export class GenerationIncompleteError extends Error {
  readonly code = "GENERATION_INCOMPLETE";

  constructor(message: string) {
    super(message);
    this.name = "GenerationIncompleteError";
  }
}

export type GenerationLifecycleAction = "ACTIVATED";

/**
 * Structured activation event. Identifiers, states and counts only: never page,
 * block or chunk text.
 */
export type GenerationLifecycleEvent = {
  action: GenerationLifecycleAction;
  workspaceId: string;
  documentId: string;
  documentVersionId: string;
  extractionRunId: string;
  chunkSetId: string;
  pageCount: number;
  chunkCount: number;
  extractor: string | null;
  previousActiveExtractionRunId: string | null;
  previousActiveChunkSetId: string | null;
  outcome: "SUCCESS" | "FAILURE";
  errorCode?: string;
};

export type GenerationLifecycleObserver = (event: GenerationLifecycleEvent) => void;

function emit(observer: GenerationLifecycleObserver | undefined, event: GenerationLifecycleEvent): void {
  if (!observer) return;
  try {
    observer(event);
  } catch {
    // Observability must never change the outcome of a committed transaction.
  }
}

function extractorLabel(run: Pick<ExtractionRun, "engine" | "engineVersion">): string | null {
  if (run.engine && run.engineVersion) return `${run.engine}@${run.engineVersion}`;
  return run.engine ?? null;
}

export type ActivateGenerationInput = {
  workspaceId: string;
  documentVersionId: string;
  extractionRunId: string;
  chunkSetId: string;
};

export type ActivateGenerationResult = {
  version: DocumentVersion;
  run: ExtractionRun;
  chunkSet: ChunkSet;
  documentId: string;
  pageCount: number;
  chunkCount: number;
  extractor: string | null;
  previousActiveExtractionRunId: string | null;
  previousActiveChunkSetId: string | null;
};

export type ActivateGenerationOptions = {
  /**
   * Runs inside the same activation transaction, after the active pointer flip
   * and before commit. It is intended for short, PostgreSQL-only dependent
   * metadata (for example durable embedding-generation planning). It must not
   * call external infrastructure. A thrown error rolls the whole activation
   * back, so the pointer and dependent work cannot diverge.
   */
  afterActivation?: (
    tx: Prisma.TransactionClient,
    result: ActivateGenerationResult
  ) => Promise<void>;
};

/**
 * Atomically activate a SUCCEEDED extraction run together with a READY chunk
 * set that was built from exactly that run.
 *
 * Lock order is stable (`DocumentVersion` -> `ExtractionRun` -> `ChunkSet`) so
 * concurrent activations serialize without deadlocking. The database triggers
 * independently re-check the same conditions, so a caller that bypasses this
 * service cannot persist an inconsistent pair.
 */
export async function activateGeneration(
  db: Database,
  params: ActivateGenerationInput,
  observer?: GenerationLifecycleObserver,
  options: ActivateGenerationOptions = {}
): Promise<ActivateGenerationResult> {
  const result = await db.$transaction(
    async (tx) => {
    const versionRows = await tx.$queryRaw<
      Array<{
        id: string;
        documentId: string;
        status: string;
        activeExtractionRunId: string | null;
        activeChunkSetId: string | null;
      }>
    >`
      SELECT "id", "documentId", "status", "activeExtractionRunId", "activeChunkSetId"
      FROM "DocumentVersion"
      WHERE "workspaceId" = ${params.workspaceId}
        AND "id" = ${params.documentVersionId}
      FOR UPDATE
    `;
    const lockedVersion = versionRows[0];
    if (!lockedVersion) {
      throw new GenerationNotFoundError("DocumentVersion", params.documentVersionId);
    }

    const runRows = await tx.$queryRaw<
      Array<{
        id: string;
        documentVersionId: string;
        status: string;
        engine: string | null;
        engineVersion: string | null;
      }>
    >`
      SELECT "id", "documentVersionId", "status", "engine", "engineVersion"
      FROM "ExtractionRun"
      WHERE "workspaceId" = ${params.workspaceId}
        AND "documentVersionId" = ${params.documentVersionId}
        AND "id" = ${params.extractionRunId}
      FOR UPDATE
    `;
    const lockedRun = runRows[0];
    if (!lockedRun) {
      throw new GenerationNotFoundError("ExtractionRun", params.extractionRunId);
    }
    if (lockedRun.status !== "SUCCEEDED") {
      throw new GenerationStateError("ExtractionRun", lockedRun.status, "SUCCEEDED");
    }

    const chunkSetRows = await tx.$queryRaw<
      Array<{ id: string; status: string; extractionRunId: string }>
    >`
      SELECT "id", "status", "extractionRunId"
      FROM "ChunkSet"
      WHERE "workspaceId" = ${params.workspaceId}
        AND "documentVersionId" = ${params.documentVersionId}
        AND "id" = ${params.chunkSetId}
      FOR UPDATE
    `;
    const lockedChunkSet = chunkSetRows[0];
    if (!lockedChunkSet) {
      throw new GenerationNotFoundError("ChunkSet", params.chunkSetId);
    }
    if (lockedChunkSet.status !== "READY") {
      throw new GenerationStateError("ChunkSet", lockedChunkSet.status, "READY");
    }
    if (lockedChunkSet.extractionRunId !== params.extractionRunId) {
      throw new GenerationStateError("ChunkSet", "DIFFERENT_EXTRACTION_RUN", "READY");
    }

    const [pageCount, chunkCount] = await Promise.all([
      tx.extractedPage.count({
        where: {
          workspaceId: params.workspaceId,
          extractionRunId: params.extractionRunId
        }
      }),
      tx.documentChunk.count({
        where: {
          workspaceId: params.workspaceId,
          chunkSetId: params.chunkSetId
        }
      })
    ]);
    if (pageCount === 0) {
      throw new GenerationIncompleteError(
        `ExtractionRun ${params.extractionRunId} has no pages and cannot be activated`
      );
    }
    if (chunkCount === 0) {
      throw new GenerationIncompleteError(`ChunkSet ${params.chunkSetId} has no chunks`);
    }

    const run = await tx.extractionRun.findFirst({
      where: {
        id: params.extractionRunId,
        workspaceId: params.workspaceId,
        documentVersionId: params.documentVersionId
      }
    });
    if (!run) {
      throw new GenerationNotFoundError("ExtractionRun", params.extractionRunId);
    }

    // ONE update sets both pointers (plus readiness/page metadata). The T3-2 and
    // T3-3 triggers validate the pair before the row is written.
    const version = await tx.documentVersion.update({
      where: {
        workspaceId_id: {
          workspaceId: params.workspaceId,
          id: params.documentVersionId
        }
      },
      data: {
        activeExtractionRunId: params.extractionRunId,
        activeChunkSetId: params.chunkSetId,
        pageCount,
        status: "READY",
        extractor: extractorLabel(run)
      }
    });

    const chunkSet = await tx.chunkSet.findFirst({
      where: {
        id: params.chunkSetId,
        workspaceId: params.workspaceId,
        documentVersionId: params.documentVersionId
      }
    });
    if (!chunkSet) {
      throw new GenerationNotFoundError("ChunkSet", params.chunkSetId);
    }

    const result = {
      version,
      run,
      chunkSet,
      documentId: lockedVersion.documentId,
      pageCount,
      chunkCount,
      extractor: extractorLabel(run),
      previousActiveExtractionRunId: lockedVersion.activeExtractionRunId,
      previousActiveChunkSetId: lockedVersion.activeChunkSetId
    } satisfies ActivateGenerationResult;

    if (options.afterActivation) {
      // PostgreSQL-only dependent work. A failure must abort the pointer flip so
      // canonical activation and its durable scheduling cannot diverge.
      await options.afterActivation(tx, result);
    }

    return result;
    },
    // Activation now also materializes bounded PostgreSQL-only embedding outbox
    // rows. External provider/Qdrant work remains outside this transaction.
    { maxWait: 10_000, timeout: 30_000 }
  );

  emit(observer, {
    action: "ACTIVATED",
    workspaceId: result.version.workspaceId,
    documentId: result.documentId,
    documentVersionId: result.version.id,
    extractionRunId: result.run.id,
    chunkSetId: result.chunkSet.id,
    pageCount: result.pageCount,
    chunkCount: result.chunkCount,
    extractor: result.extractor,
    previousActiveExtractionRunId: result.previousActiveExtractionRunId,
    previousActiveChunkSetId: result.previousActiveChunkSetId,
    outcome: "SUCCESS"
  });

  return result;
}
