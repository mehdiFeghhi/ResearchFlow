import { createHash } from "node:crypto";
import { Prisma, type BackgroundTask, type PrismaClient } from "@prisma/client";
import { prisma } from "@paper-viewer/db";
import {
  activateExtractionRun,
  createExtractedPage,
  createExtractionBlock,
  createExtractionRun,
  failExtractionRun,
  markDocumentVersionFailed,
  markDocumentVersionNoExtractableText,
  markDocumentVersionProcessing,
  setDocumentVersionPageCount,
  setExtractionRunEngine,
  startExtractionRun,
  succeedExtractionRun
} from "@paper-viewer/db/extraction";
import { isUsablePageText } from "@paper-viewer/core/page-extraction";
import { planEmbeddingGenerationInTransaction } from "@paper-viewer/db/embeddings";
import { normalizeCompatibility } from "@paper-viewer/db/embedding-identity";
import type { TaskHandler, TaskHandlerContext } from "@/lib/background/handlers";
import { createTask } from "@/lib/background/store";
import {
  computeEmbeddingConfigHash,
  resolveEmbeddingConfigMetadata,
  type EmbeddingConfigDb
} from "@/lib/embedding/config";
import { chunkingRuntime } from "@/lib/documents/chunking-runtime";
import { generationRuntime } from "@/lib/documents/generation-runtime";
import {
  extractPageAwarePdf,
  UNPDF_ENGINE,
  UNPDF_ENGINE_VERSION,
  type PageAwareExtraction
} from "@/lib/documents/page-extraction";
import {
  type DoclingConvertInput,
  type DoclingProvider,
  type DoclingResponse,
  type DoclingRuntimeConfig,
  type DoclingStrategy
} from "@/lib/documents/docling/types";
import { createDoclingProvider } from "@/lib/documents/docling/provider";
import {
  normalizeDoclingResponse,
  type DoclingNormalizationStats
} from "@/lib/documents/docling/normalize";
import {
  ExtractionPipelineConfigurationError,
  resolveExtractionPipeline,
  type ResolvedExtractionPipeline
} from "@/lib/documents/extraction-strategy";
import { readPinnedPaperFileBytes } from "@/lib/private-storage";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { extractionConfigHash } from "@/lib/documents/extraction-config";
import { documentLifecycle } from "@/lib/documents/document-lifecycle";
import {
  DOCUMENT_CHUNK_TASK_TYPE,
  DOCUMENT_EXTRACT_TASK_TYPE
} from "@/lib/documents/document-task-types";

export { DOCUMENT_CHUNK_TASK_TYPE, DOCUMENT_EXTRACT_TASK_TYPE };

/**
 * T3-4a — `document.extract` and `document.chunk` worker handlers.
 *
 * These handlers are the production integration of the T3-2 extraction
 * persistence and T3-3 chunk persistence. `BackgroundTask` remains the only
 * queue; no new worker process, queue or schema is introduced.
 *
 * Security: the worker's generic workspace guard runs before the handler. The
 * handler independently re-verifies the full Workspace -> Document ->
 * DocumentVersion -> PaperFile chain, reads exactly the pinned `paperFileId`,
 * and fails closed on any tenant or hash mismatch.
 *
 * Privacy: only identifiers, states, counts and durations are logged or
 * returned. Page, block and chunk text never leaves the persistence layer.
 */

const log = createLogger({ category: "DOCUMENT_EXTRACTION", subsystem: "EXTRACTION" });

export class DocumentTaskPayloadError extends Error {
  readonly code = "DOCUMENT_TASK_PAYLOAD_INVALID";

  constructor(message: string) {
    super(message);
    this.name = "DocumentTaskPayloadError";
  }
}

export class DocumentTaskNotFoundError extends Error {
  readonly code = "DOCUMENT_TASK_NOT_FOUND";

  constructor(readonly entity: string) {
    super(`${entity} was not found in the requested Workspace`);
    this.name = "DocumentTaskNotFoundError";
  }
}

export class DocumentTaskHashMismatchError extends Error {
  readonly code = "DOCUMENT_TASK_HASH_MISMATCH";

  constructor() {
    super("Pinned PDF bytes do not match the DocumentVersion or PaperFile digest");
    this.name = "DocumentTaskHashMismatchError";
  }
}

export class DocumentTaskStateError extends Error {
  readonly code = "DOCUMENT_TASK_INVALID_STATE";

  constructor(message: string) {
    super(message);
    this.name = "DocumentTaskStateError";
  }
}

export class DocumentTaskOcrError extends Error {
  readonly code = "DOCUMENT_TASK_OCR_FAILED";

  constructor(message: string) {
    super(message);
    this.name = "DocumentTaskOcrError";
  }
}

export type DocumentTaskPayload = {
  paperId: string;
  documentId: string;
  documentVersionId: string;
  extractionRunId?: string;
};

type VerifiedDocumentChain = {
  document: { id: string; currentVersionId: string | null };
  version: {
    id: string;
    status: string;
    paperFileId: string;
    sha256: string;
    activeExtractionRunId: string | null;
    activeChunkSetId: string | null;
  };
  paperFile: {
    id: string;
    sha256: string;
    byteLength: number;
  };
};

export type DocumentTaskDependencies = {
  db: PrismaClient;
  readPinnedPdf(params: {
    workspaceId: string;
    paperId: string;
    paperFileId: string;
  }): Promise<{ bytes: Uint8Array; sha256: string; byteLength: number } | null>;
  extract(bytes: Uint8Array, context: { workspaceId: string; paperId: string }): Promise<PageAwareExtraction>;
  enqueueTask(
    db: PrismaClient,
    input: Parameters<typeof createTask>[1]
  ): Promise<BackgroundTask>;
  buildChunkSet: typeof chunkingRuntime.buildChunkSetFromExtractionRun;
  activateGeneration: typeof generationRuntime.activateGeneration;
  settleVersion: typeof documentLifecycle.settleDocumentVersion;
  planEmbeddingGenerationInTransaction: typeof planEmbeddingGenerationInTransaction;
  resolveEmbeddingConfigMetadata(
    workspaceId: string,
    db: EmbeddingConfigDb
  ): Promise<Awaited<ReturnType<typeof resolveEmbeddingConfigMetadata>>>;
  activateExtractionRun: typeof activateExtractionRun;
  resolvePipeline(): ResolvedExtractionPipeline;
  convertWithDocling(input: DoclingConvertInput, config: DoclingRuntimeConfig): Promise<DoclingResponse>;
  now(): Date;
};

const defaultDependencies: DocumentTaskDependencies = {
  db: prisma,
  readPinnedPdf: (params) => readPinnedPaperFileBytes(params),
  extract: (bytes, context) => extractPageAwarePdf(bytes, context),
  enqueueTask: (db, input) => createTask(db, input),
  buildChunkSet: (db, input) => chunkingRuntime.buildChunkSetFromExtractionRun(db, input),
  activateGeneration: (db, input, options) => generationRuntime.activateGeneration(db, input, options),
  settleVersion: (db, input) => documentLifecycle.settleDocumentVersion(db, input),
  planEmbeddingGenerationInTransaction: (tx, input) =>
    planEmbeddingGenerationInTransaction(tx, input),
  resolveEmbeddingConfigMetadata: (workspaceId, db) => resolveEmbeddingConfigMetadata(workspaceId, db),
  activateExtractionRun: (db, input) => activateExtractionRun(db, input),
  resolvePipeline: () => resolveExtractionPipeline(),
  convertWithDocling: (input, config) => createDoclingProvider(config).provider.convert(input),
  now: () => new Date()
};

function readId(payload: Record<string, unknown>, key: string): string {
  const value = payload[key];
  if (typeof value !== "string" || value.length === 0 || value.length > 200) {
    throw new DocumentTaskPayloadError(`${key} is required in the task payload`);
  }
  return value;
}

export function readDocumentTaskPayload(
  context: Pick<TaskHandlerContext, "payload" | "type">
): DocumentTaskPayload {
  const payload: DocumentTaskPayload = {
    paperId: readId(context.payload, "paperId"),
    documentId: readId(context.payload, "documentId"),
    documentVersionId: readId(context.payload, "documentVersionId")
  };
  if (context.type === DOCUMENT_CHUNK_TASK_TYPE) {
    payload.extractionRunId = readId(context.payload, "extractionRunId");
  }
  return payload;
}

async function verifyDocumentChain(
  db: PrismaClient,
  workspaceId: string,
  payload: DocumentTaskPayload
): Promise<VerifiedDocumentChain> {
  const document = await db.document.findFirst({
    where: { id: payload.documentId, workspaceId, paperId: payload.paperId },
    select: { id: true, currentVersionId: true }
  });
  if (!document) throw new DocumentTaskNotFoundError("Document");

  const version = await db.documentVersion.findFirst({
    where: {
      id: payload.documentVersionId,
      workspaceId,
      documentId: payload.documentId,
      paperId: payload.paperId
    },
    select: {
      id: true,
      status: true,
      paperFileId: true,
      sha256: true,
      activeExtractionRunId: true,
      activeChunkSetId: true
    }
  });
  if (!version) throw new DocumentTaskNotFoundError("DocumentVersion");

  const paperFile = await db.paperFile.findFirst({
    where: {
      id: version.paperFileId,
      ownerWorkspaceId: workspaceId,
      paperId: payload.paperId
    },
    select: { id: true, sha256: true, byteLength: true }
  });
  if (!paperFile) throw new DocumentTaskNotFoundError("PaperFile");

  if (paperFile.sha256 !== version.sha256) {
    throw new DocumentTaskHashMismatchError();
  }

  return { document, version, paperFile };
}

function sha256Bytes(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function safeProgress(
  context: TaskHandlerContext,
  progress: number,
  message: string
): Promise<void> {
  try {
    await context.reportProgress(progress, message);
  } catch {
    // Progress is diagnostic only; it must not fail a valid extraction.
  }
}

async function readTask(
  db: PrismaClient,
  taskId: string,
  workspaceId: string
): Promise<{ createdById: string; attempts: number }> {
  const task = await db.backgroundTask.findFirst({
    where: { id: taskId, workspaceId },
    select: { createdById: true, attempts: true }
  });
  if (!task) throw new DocumentTaskNotFoundError("BackgroundTask");
  return task;
}

export function createDocumentExtractTaskHandler(
  overrides: Partial<DocumentTaskDependencies> = {}
): TaskHandler {
  const deps: DocumentTaskDependencies = { ...defaultDependencies, ...overrides };

  return async (context: TaskHandlerContext): Promise<Record<string, unknown>> => {
    const startedAt = Date.now();
    const payload = readDocumentTaskPayload(context);
    const { workspaceId } = context;
    const db = deps.db;
    const task = await readTask(db, context.taskId, workspaceId);

    const chain = await verifyDocumentChain(db, workspaceId, payload);
    log.info(LOG_EVENTS.DOCUMENT_PROCESSING_STARTED, {
      workspaceId,
      resourceType: "DocumentVersion",
      resourceId: chain.version.id,
      operation: "document.extract",
      metadata: {
        documentId: chain.document.id,
        documentVersionId: chain.version.id,
        taskId: context.taskId
      }
    });
    await markDocumentVersionProcessing(db, {
      workspaceId,
      documentVersionId: chain.version.id
    });

    let pipeline: ResolvedExtractionPipeline;
    try {
      pipeline = deps.resolvePipeline();
    } catch (error) {
      await markDocumentVersionFailed(db, {
        workspaceId,
        documentVersionId: chain.version.id
      }).catch(() => undefined);
      throw error;
    }

    const strategy = pipeline.strategy;
    const isFastText = strategy === "FAST_TEXT";
    const engine = isFastText ? UNPDF_ENGINE : "docling";
    const engineVersion = isFastText ? UNPDF_ENGINE_VERSION : undefined;
    const configHash = extractionConfigHash({
      strategy,
      doclingFingerprint: pipeline.docling?.fingerprint ?? null,
      ocrFingerprint: pipeline.ocr?.fingerprint ?? null
    });

    const idempotencyKey = `t3-4a:extract:${chain.version.id}:${context.taskId}:${task.attempts}:${configHash}`;
    const run = await createExtractionRun(db, {
      workspaceId,
      documentVersionId: chain.version.id,
      kind: "extract",
      backgroundTaskId: context.taskId,
      idempotencyKey,
      engine,
      ...(engineVersion ? { engineVersion } : {}),
      configHash
    });

    if (run.status === "SUCCEEDED") {
      // A previous execution of the same attempt completed; only the follow-up
      // enqueue may have failed. Do not re-extract or create another run.
      await enqueueChunkTask(deps, db, workspaceId, task.createdById, payload, run.id);
      return {
        outcome: "REUSED_SUCCEEDED_RUN",
        extractionRunId: run.id,
        durationMs: Date.now() - startedAt
      };
    }
    if (run.status !== "QUEUED") {
      throw new DocumentTaskStateError(`Extraction run ${run.id} is ${run.status}, not QUEUED`);
    }

    await safeProgress(context, 5, "verified pinned document");
    await startExtractionRun(db, { workspaceId, extractionRunId: run.id, now: deps.now() });

    log.info(LOG_EVENTS.EXTRACTION_STARTED, {
      workspaceId,
      resourceType: "ExtractionRun",
      resourceId: run.id,
      operation: "document.extract",
      metadata: {
        documentId: chain.document.id,
        documentVersionId: chain.version.id,
        engine: UNPDF_ENGINE,
        engineVersion: UNPDF_ENGINE_VERSION
      }
    });

    try {
      const pinned = await deps.readPinnedPdf({
        workspaceId,
        paperId: payload.paperId,
        paperFileId: chain.version.paperFileId
      });
      if (!pinned) {
        throw new DocumentTaskStateError("Pinned PDF bytes are unavailable from private storage");
      }
      if (pinned.sha256 !== chain.version.sha256) {
        throw new DocumentTaskHashMismatchError();
      }
      if (pinned.byteLength !== pinned.bytes.byteLength) {
        throw new DocumentTaskStateError("Pinned PDF byte length does not match PaperFile metadata");
      }
      if (sha256Bytes(pinned.bytes) !== chain.version.sha256) {
        throw new DocumentTaskHashMismatchError();
      }

      await safeProgress(
        context,
        25,
        isFastText ? "extracting pages" : "running structured extraction"
      );

      let extraction: PageAwareExtraction;
      let stats: DoclingNormalizationStats;
      let ocrAttempted = 0;
      let doclingPageFailures = 0;
      const ocrConfigured = pipeline.ocr !== null;

      if (isFastText) {
        extraction = await deps.extract(pinned.bytes, {
          workspaceId,
          paperId: payload.paperId
        });
        stats = pageStats(extraction.pages);
      } else {
        const doclingConfig = pipeline.docling;
        if (!doclingConfig) {
          throw new ExtractionPipelineConfigurationError("DOCLING_NOT_CONFIGURED");
        }

        await safeProgress(
          context,
          40,
          strategy === "STRUCTURED_WITH_OCR"
            ? "running Docling VLM/OCR pipeline"
            : "running Docling structured parser"
        );

        // The Docling sidecar is authoritative for direct-text availability,
        // direct-text content, and OCR eligibility. unpdf is NOT consulted for
        // STRUCTURED* runs, so parser disagreement cannot reclassify a page.
        const response = await deps.convertWithDocling(
          {
            pdf: pinned.bytes,
            strategy: strategy as DoclingStrategy,
            ocr: pipeline.ocr
              ? {
                  serviceUrl: pipeline.ocr.serviceUrl,
                  apiKey: pipeline.ocr.apiKey,
                  model: pipeline.ocr.model,
                  modelRevision: pipeline.ocr.modelRevision,
                  preset: pipeline.ocr.preset,
                  provider: pipeline.ocr.provider,
                  timeoutMs: pipeline.ocr.timeoutMs,
                  maxRetries: pipeline.ocr.maxRetries,
                  allowPrivateNetwork: pipeline.ocr.allowPrivateNetwork,
                  trustedHosts: pipeline.ocr.trustedHosts
                }
              : null
          },
          doclingConfig
        );

        await setExtractionRunEngine(db, {
          workspaceId,
          extractionRunId: run.id,
          engine: response.parser.name || "docling",
          engineVersion: response.parser.version
        });

        const normalized = normalizeDoclingResponse(response);
        extraction = normalized.extraction;
        stats = normalized.stats;
        // Pages that were sent to OCR are those accepted as OCR plus those that
        // were attempted but failed; the sidecar classified both.
        ocrAttempted = stats.ocrPages + stats.ocrFailedPages;
        doclingPageFailures = response.pageFailures.length;
      }

      if (
        extraction.pageCount !== extraction.pages.length ||
        extraction.pages.length === 0
      ) {
        throw new DocumentTaskStateError("Extraction did not produce a consistent page set");
      }

      const pagesWithText = extraction.pages.filter((page) => isUsablePageText(page.text)).length;
      if (pagesWithText === 0 && ocrAttempted > 0 && stats.ocrFailedPages > 0) {
        throw new DocumentTaskOcrError(
          "OCR failed for every page without usable direct text; retry is required"
        );
      }

      let blockCount = 0;
      for (const page of extraction.pages) {
        const savedPage = await createExtractedPage(db, {
          workspaceId,
          extractionRunId: run.id,
          pageNumber: page.pageNumber,
          widthPt: page.widthPt,
          heightPt: page.heightPt,
          rotation: page.rotation,
          text: page.text,
          textSha256: page.textSha256,
          textSource: page.textSource,
          ocrConfidence: page.ocrConfidence,
          ocrProvider: page.ocrProvider,
          ocrProviderVersion: page.ocrProviderVersion,
          ocrModel: page.ocrModel,
          ocrModelVersion: page.ocrModelVersion,
          ocrError: page.ocrError
        });
        for (const block of page.blocks) {
          await createExtractionBlock(db, {
            workspaceId,
            extractionRunId: run.id,
            pageId: savedPage.id,
            ord: block.ord,
            kind: block.kind,
            text: block.text,
            bbox: block.bbox,
            sectionPath: block.sectionPath,
            headingLevel: block.headingLevel,
            charStart: block.charStart,
            charEnd: block.charEnd,
            tableMeta: block.tableMeta === null ? null : (block.tableMeta as Prisma.InputJsonValue)
          });
          blockCount += 1;
        }
      }

      await safeProgress(context, 85, "persisting extraction");
      await succeedExtractionRun(db, {
        workspaceId,
        extractionRunId: run.id,
        now: deps.now()
      });
      await setDocumentVersionPageCount(db, {
        workspaceId,
        documentVersionId: chain.version.id,
        pageCount: extraction.pageCount
      });

      if (pagesWithText === 0) {
        const previousGenerationRetained =
          chain.version.activeChunkSetId !== null || chain.version.status === "READY";
        if (!previousGenerationRetained) {
          await deps.activateExtractionRun(db, {
            workspaceId,
            documentVersionId: chain.version.id,
            extractionRunId: run.id
          });
        }
        await markDocumentVersionNoExtractableText(db, {
          workspaceId,
          documentVersionId: chain.version.id
        });
        log.warn(LOG_EVENTS.DOCUMENT_VERSION_NO_EXTRACTABLE_TEXT, {
          workspaceId,
          resourceType: "DocumentVersion",
          resourceId: chain.version.id,
          operation: "document.extract",
          outcome: "PARTIAL",
          durationMs: Date.now() - startedAt,
          metadata: {
            documentId: chain.document.id,
            documentVersionId: chain.version.id,
            pages: extraction.pageCount,
            directPages: stats.directPages,
            ocrPages: stats.ocrPages,
            noTextPages: stats.noTextPages,
            ocrFailedPages: stats.ocrFailedPages,
            ocrAttempted,
            ocrConfigured,
            ocrDowngraded: pipeline.ocrDowngraded,
            strategy,
            previousGenerationRetained
          }
        });
        log.info(LOG_EVENTS.DOCUMENT_PROCESSING_COMPLETED, {
          workspaceId,
          resourceType: "DocumentVersion",
          resourceId: chain.version.id,
          operation: "document.extract",
          outcome: "PARTIAL",
          durationMs: Date.now() - startedAt,
          metadata: {
            documentId: chain.document.id,
            documentVersionId: chain.version.id,
            state: "NO_EXTRACTABLE_TEXT",
            extractionRunId: run.id
          }
        });
        return {
          outcome: previousGenerationRetained
            ? "NO_EXTRACTABLE_TEXT_PREVIOUS_GENERATION_RETAINED"
            : "NO_EXTRACTABLE_TEXT",
          extractionRunId: run.id,
          pages: extraction.pageCount,
          blocks: 0,
          directPages: stats.directPages,
          ocrPages: stats.ocrPages,
          noTextPages: stats.noTextPages,
          ocrFailedPages: stats.ocrFailedPages,
          durationMs: Date.now() - startedAt
        };
      }

      await enqueueChunkTask(deps, db, workspaceId, task.createdById, payload, run.id);

      log.info(LOG_EVENTS.EXTRACTION_COMPLETED, {
        workspaceId,
        resourceType: "ExtractionRun",
        resourceId: run.id,
        operation: "document.extract",
        durationMs: Date.now() - startedAt,
        metadata: {
          documentId: chain.document.id,
          documentVersionId: chain.version.id,
          pages: extraction.pageCount,
          blocks: blockCount,
          directPages: stats.directPages,
          ocrPages: stats.ocrPages,
          noTextPages: stats.noTextPages,
          ocrFailedPages: stats.ocrFailedPages,
          ocrAttempted,
          ocrConfigured,
          ocrDowngraded: pipeline.ocrDowngraded,
          doclingPageFailures,
          strategy,
          engine: extraction.engine,
          engineVersion: extraction.engineVersion
        }
      });
      if (stats.ocrFailedPages > 0) {
        log.warn(LOG_EVENTS.OCR_PARTIAL, {
          workspaceId,
          resourceType: "ExtractionRun",
          resourceId: run.id,
          operation: "document.extract",
          outcome: "PARTIAL",
          metadata: {
            documentId: chain.document.id,
            documentVersionId: chain.version.id,
            ocrFailedPages: stats.ocrFailedPages,
            pagesWithText
          }
        });
      }
      if (doclingPageFailures > 0) {
        log.warn(LOG_EVENTS.DOCLING_PARTIAL, {
          workspaceId,
          resourceType: "ExtractionRun",
          resourceId: run.id,
          operation: "document.extract",
          outcome: "PARTIAL",
          metadata: {
            documentId: chain.document.id,
            documentVersionId: chain.version.id,
            pageFailures: doclingPageFailures,
            pagesWithText
          }
        });
      }

      return {
        outcome:
          stats.ocrFailedPages > 0
            ? "EXTRACTED_PARTIAL_OCR"
            : doclingPageFailures > 0
              ? "EXTRACTED_PARTIAL"
              : "EXTRACTED",
        extractionRunId: run.id,
        pages: extraction.pageCount,
        blocks: blockCount,
        directPages: stats.directPages,
        ocrPages: stats.ocrPages,
        noTextPages: stats.noTextPages,
        ocrFailedPages: stats.ocrFailedPages,
        strategy,
        durationMs: Date.now() - startedAt
      };
    } catch (error) {
      await failExtractionRun(db, {
        workspaceId,
        extractionRunId: run.id,
        error,
        now: deps.now()
      }).catch(() => undefined);
      await markDocumentVersionFailed(db, {
        workspaceId,
        documentVersionId: chain.version.id
      }).catch(() => undefined);
      log.error(LOG_EVENTS.DOCUMENT_PROCESSING_FAILED, {
        workspaceId,
        resourceType: "DocumentVersion",
        resourceId: chain.version.id,
        operation: "document.extract",
        durationMs: Date.now() - startedAt,
        error,
        metadata: {
          documentId: chain.document.id,
          documentVersionId: chain.version.id,
          extractionRunId: run.id
        }
      });
      throw error;
    }
  };
}

function pageStats(pages: PageAwareExtraction["pages"]): DoclingNormalizationStats {
  return {
    directPages: pages.filter((page) => page.textSource === "DIRECT_TEXT").length,
    ocrPages: pages.filter((page) => page.textSource === "OCR").length,
    noTextPages: pages.filter((page) => page.textSource === "NO_TEXT").length,
    ocrFailedPages: pages.filter((page) => page.textSource === "OCR_FAILED").length
  };
}

type EmbeddingPlanOutcome =
  | {
      state: "planned";
      generationId: string;
      taskId: string;
      created: boolean;
      configFingerprint: string;
    }
  | { state: "not-configured" }
  | { state: "invalid-config" };

/**
 * Runs inside the canonical activation transaction. It performs only local
 * PostgreSQL writes (generation, outbox rows, BackgroundTask); it never calls an
 * embedding provider or Qdrant. Configuration resolution failures are treated as
 * "no usable configuration" so a bad Workspace setting cannot block document
 * activation. A planning write failure is allowed to abort the activation so the
 * active pointer and durable embedding work cannot diverge.
 */
async function planEmbeddingInActivation(
  deps: DocumentTaskDependencies,
  tx: Prisma.TransactionClient,
  input: {
    workspaceId: string;
    createdById: string;
    documentVersionId: string;
    chunkSetId: string;
  }
): Promise<EmbeddingPlanOutcome> {
  let metadata: Awaited<ReturnType<typeof resolveEmbeddingConfigMetadata>>;
  try {
    metadata = await deps.resolveEmbeddingConfigMetadata(input.workspaceId, tx);
  } catch {
    return { state: "invalid-config" };
  }
  if (!metadata) return { state: "not-configured" };

  // Validate the stored contract before any write. A corrupt/legacy setting is
  // treated as "no usable configuration" rather than blocking activation.
  try {
    normalizeCompatibility({
      ...metadata.contract,
      representationType: metadata.contract.representationType
    });
  } catch {
    return { state: "invalid-config" };
  }

  const configHash = (() => {
    try {
      return computeEmbeddingConfigHash(metadata.contract, {
        baseUrl: metadata.baseUrl,
        batchSize: metadata.batchSize,
        timeoutMs: metadata.timeoutMs
      });
    } catch {
      return null;
    }
  })();
  if (configHash === null) return { state: "invalid-config" };

  const planned = await deps.planEmbeddingGenerationInTransaction(tx, {
    workspaceId: input.workspaceId,
    documentVersionId: input.documentVersionId,
    chunkSetId: input.chunkSetId,
    createdById: input.createdById,
    compatibility: metadata.contract,
    configHash
  });
  return {
    state: "planned",
    generationId: planned.generation.id,
    taskId: planned.taskId,
    created: planned.created,
    configFingerprint: planned.generation.configFingerprint
  };
}

function embeddingPlanResult(outcome: EmbeddingPlanOutcome): {
  embeddingGenerationId: string | null;
  embeddingTaskId: string | null;
  embeddingPlanningState: EmbeddingPlanOutcome["state"];
} {
  return {
    embeddingGenerationId: outcome.state === "planned" ? outcome.generationId : null,
    embeddingTaskId: outcome.state === "planned" ? outcome.taskId : null,
    embeddingPlanningState: outcome.state
  };
}

async function logEmbeddingPlanOutcome(
  workspaceId: string,
  documentId: string,
  documentVersionId: string,
  chunkSetId: string,
  outcome: EmbeddingPlanOutcome
): Promise<void> {
  if (outcome.state === "planned") {
    log.info(LOG_EVENTS.EMBEDDING_GENERATION_PLANNED, {
      workspaceId,
      resourceType: "EmbeddingGeneration",
      resourceId: outcome.generationId,
      operation: "document.chunk",
      metadata: {
        documentId,
        documentVersionId,
        chunkSetId,
        created: outcome.created,
        backgroundTaskId: outcome.taskId,
        configFingerprint: outcome.configFingerprint
      }
    });
    return;
  }
  if (outcome.state === "not-configured") {
    log.info(LOG_EVENTS.EMBEDDING_GENERATION_NOT_CONFIGURED, {
      workspaceId,
      resourceType: "DocumentVersion",
      resourceId: documentVersionId,
      operation: "document.chunk",
      metadata: { documentId, chunkSetId, state: "not-configured" }
    });
    return;
  }
  log.warn(LOG_EVENTS.EMBEDDING_GENERATION_PLAN_FAILED, {
    workspaceId,
    resourceType: "DocumentVersion",
    resourceId: documentVersionId,
    operation: "document.chunk",
    outcome: "FAILURE",
    metadata: { documentId, chunkSetId, state: "invalid-config" }
  });
}

async function enqueueChunkTask(
  deps: DocumentTaskDependencies,
  db: PrismaClient,
  workspaceId: string,
  createdById: string,
  payload: DocumentTaskPayload,
  extractionRunId: string
): Promise<void> {
  await deps.enqueueTask(db, {
    workspaceId,
    createdById,
    type: DOCUMENT_CHUNK_TASK_TYPE,
    payload: {
      paperId: payload.paperId,
      documentId: payload.documentId,
      documentVersionId: payload.documentVersionId,
      extractionRunId
    },
    idempotencyKey: `t3-4a:chunk:${payload.documentVersionId}:${extractionRunId}`,
    maxAttempts: 5
  });
}

export function createDocumentChunkTaskHandler(
  overrides: Partial<DocumentTaskDependencies> = {}
): TaskHandler {
  const deps: DocumentTaskDependencies = { ...defaultDependencies, ...overrides };

  return async (context: TaskHandlerContext): Promise<Record<string, unknown>> => {
    const startedAt = Date.now();
    const payload = readDocumentTaskPayload(context);
    const { workspaceId } = context;
    const db = deps.db;
    if (!payload.extractionRunId) {
      throw new DocumentTaskPayloadError("extractionRunId is required for document.chunk");
    }
    const task = await readTask(db, context.taskId, workspaceId);

    const chain = await verifyDocumentChain(db, workspaceId, payload);
    const run = await db.extractionRun.findFirst({
      where: {
        id: payload.extractionRunId,
        workspaceId,
        documentVersionId: chain.version.id
      },
      select: { id: true, status: true }
    });
    if (!run) throw new DocumentTaskNotFoundError("ExtractionRun");
    if (run.status !== "SUCCEEDED") {
      throw new DocumentTaskStateError(`Extraction run ${run.id} is ${run.status}, not SUCCEEDED`);
    }

    const [blockCount, pageCount] = await Promise.all([
      db.extractionBlock.count({
        where: { workspaceId, extractionRunId: run.id }
      }),
      db.extractedPage.count({
        where: { workspaceId, extractionRunId: run.id }
      })
    ]);

    if (blockCount === 0) {
      // Zero usable blocks and whitespace-only pages converge here. Never
      // fabricate a chunk or activate an empty ChunkSet.
      if (chain.version.activeChunkSetId === null && chain.version.status !== "READY") {
        await deps.activateExtractionRun(db, {
          workspaceId,
          documentVersionId: chain.version.id,
          extractionRunId: run.id
        });
        await setDocumentVersionPageCount(db, {
          workspaceId,
          documentVersionId: chain.version.id,
          pageCount
        });
      }
      await markDocumentVersionNoExtractableText(db, {
        workspaceId,
        documentVersionId: chain.version.id
      });
      log.warn(LOG_EVENTS.DOCUMENT_VERSION_NO_EXTRACTABLE_TEXT, {
        workspaceId,
        resourceType: "DocumentVersion",
        resourceId: chain.version.id,
        operation: "document.chunk",
        outcome: "PARTIAL",
        durationMs: Date.now() - startedAt,
        metadata: {
          documentId: chain.document.id,
          documentVersionId: chain.version.id,
          extractionRunId: run.id,
          pages: pageCount,
          chunks: 0,
          previousGenerationRetained: chain.version.activeChunkSetId !== null
        }
      });
      log.info(LOG_EVENTS.DOCUMENT_PROCESSING_COMPLETED, {
        workspaceId,
        resourceType: "DocumentVersion",
        resourceId: chain.version.id,
        operation: "document.chunk",
        outcome: "PARTIAL",
        durationMs: Date.now() - startedAt,
        metadata: {
          documentId: chain.document.id,
          documentVersionId: chain.version.id,
          extractionRunId: run.id,
          state: "NO_EXTRACTABLE_TEXT"
        }
      });
      return {
        outcome:
          chain.version.activeChunkSetId === null
            ? "NO_EXTRACTABLE_TEXT"
            : "NO_EXTRACTABLE_TEXT_PREVIOUS_GENERATION_RETAINED",
        extractionRunId: run.id,
        pages: pageCount,
        chunks: 0,
        durationMs: Date.now() - startedAt
      };
    }

    await safeProgress(context, 20, "building chunk generation");
    try {
      const built = await deps.buildChunkSet(db, {
        workspaceId,
        documentVersionId: chain.version.id,
        extractionRunId: run.id,
        activate: false
      });
      let embeddingOutcome: EmbeddingPlanOutcome = { state: "not-configured" };
      const activation = await deps.activateGeneration(
        db,
        {
          workspaceId,
          documentVersionId: chain.version.id,
          extractionRunId: run.id,
          chunkSetId: built.chunkSet.id
        },
        {
          afterActivation: async (tx, activated) => {
            embeddingOutcome = await planEmbeddingInActivation(deps, tx, {
              workspaceId,
              createdById: task.createdById,
              documentVersionId: activated.version.id,
              chunkSetId: activated.chunkSet.id
            });
          }
        }
      );
      // Log only after the activation transaction commits: a rolled-back
      // transaction must never be reported as successfully planned.
      await logEmbeddingPlanOutcome(
        workspaceId,
        chain.document.id,
        chain.version.id,
        built.chunkSet.id,
        embeddingOutcome
      );
      // T3-6 — the current-version pointer is a separate, monotonic operation.
      // It runs after the generation transaction commits, so the Document lock
      // can never invert against the activation lock order. A not-yet-newer or
      // not-yet-eligible version is a normal skip; the previous usable current
      // version stays selected.
      const settlement = await deps.settleVersion(db, {
        workspaceId,
        documentId: chain.document.id,
        documentVersionId: chain.version.id
      });
      await safeProgress(context, 100, "generation activated");

      log.info(LOG_EVENTS.CHUNK_SET_READY, {
        workspaceId,
        resourceType: "ChunkSet",
        resourceId: built.chunkSet.id,
        operation: "document.chunk",
        durationMs: Date.now() - startedAt,
        metadata: {
          documentId: chain.document.id,
          documentVersionId: chain.version.id,
          extractionRunId: run.id,
          pages: activation.pageCount,
          chunks: activation.chunkCount,
          reused: built.reused
        }
      });
      log.info(LOG_EVENTS.DOCUMENT_PROCESSING_COMPLETED, {
        workspaceId,
        resourceType: "DocumentVersion",
        resourceId: chain.version.id,
        operation: "document.chunk",
        durationMs: Date.now() - startedAt,
        metadata: {
          documentId: chain.document.id,
          documentVersionId: chain.version.id,
          extractionRunId: run.id,
          chunkSetId: built.chunkSet.id,
          state: "READY",
          currentVersionActivated: settlement.activated
        }
      });

      return {
        outcome: "CHUNKS_ACTIVATED",
        chunkSetId: built.chunkSet.id,
        extractionRunId: run.id,
        pages: activation.pageCount,
        chunks: activation.chunkCount,
        reused: built.reused,
        currentVersionActivated: settlement.activated,
        ...embeddingPlanResult(embeddingOutcome),
        durationMs: Date.now() - startedAt
      };
    } catch (error) {
      await markDocumentVersionFailed(db, {
        workspaceId,
        documentVersionId: chain.version.id
      }).catch(() => undefined);
      log.error(LOG_EVENTS.DOCUMENT_PROCESSING_FAILED, {
        workspaceId,
        resourceType: "DocumentVersion",
        resourceId: chain.version.id,
        operation: "document.chunk",
        durationMs: Date.now() - startedAt,
        error,
        metadata: {
          documentId: chain.document.id,
          documentVersionId: chain.version.id,
          extractionRunId: run.id
        }
      });
      throw error;
    }
  };
}

/**
 * The database handle is a module-level default so the handlers register
 * directly with the existing worker. Tests may override storage/parsing side
 * effects; relational invariants are still exercised through the real client.
 */
export const DOCUMENT_HANDLERS: Readonly<Record<string, TaskHandler>> = {
  [DOCUMENT_EXTRACT_TASK_TYPE]: createDocumentExtractTaskHandler(),
  [DOCUMENT_CHUNK_TASK_TYPE]: createDocumentChunkTaskHandler()
};
