import { Prisma } from "@prisma/client";
import type {
  ChunkSet,
  DocumentChunk,
  DocumentVersion,
  ExtractionRun,
  PrismaClient
} from "@prisma/client";
import {
  CHUNKER_VERSION,
  chunkExtractionBlocks,
  computeChunkingConfigHash,
  type ChunkBbox,
  type ChunkBlockKind,
  type ChunkDraft,
  type ChunkingOptions
} from "@paper-viewer/core/chunking";
import { normalizeLexicalText } from "@paper-viewer/core/lexical-normalization";
import { sanitizeExtractionError } from "@paper-viewer/core/extraction-lifecycle";

/**
 * T3-3 — Workspace-scoped chunk persistence and lifecycle.
 *
 * Every mutation and read is scoped by `workspaceId`. Composite foreign keys in
 * the database are the primary tenant proof; these predicates add defence in
 * depth and turn a foreign id into the same not-found result as a missing id.
 *
 * A chunk set is built only from a SUCCEEDED extraction run of the same
 * DocumentVersion. Creation is never activation: the active chunk set is
 * selected exclusively through `DocumentVersion.activeChunkSetId`, never by
 * `MAX(createdAt)` or insertion order. This module does not enqueue work, call
 * an embedding provider, or touch Qdrant/retrieval.
 */
type Database = PrismaClient | Prisma.TransactionClient;

type ChunkSetStatus = "BUILDING" | "READY" | "FAILED";

export class ChunkSetNotFoundError extends Error {
  readonly code = "CHUNK_SET_NOT_FOUND";

  constructor(
    readonly entity: "DocumentVersion" | "ExtractionRun" | "ChunkSet" | "DocumentChunk",
    readonly entityId: string
  ) {
    super(`${entity} ${entityId} was not found in the requested Workspace`);
    this.name = "ChunkSetNotFoundError";
  }
}

export class ChunkSetStateError extends Error {
  readonly code = "CHUNK_SET_INVALID_STATE";

  constructor(
    readonly current: string,
    readonly requested: string
  ) {
    super(`Cannot move chunk-set state from ${current} to ${requested}`);
    this.name = "ChunkSetStateError";
  }
}

export class ChunkSetIncompleteError extends Error {
  readonly code = "CHUNK_SET_INCOMPLETE";

  constructor(message: string) {
    super(message);
    this.name = "ChunkSetIncompleteError";
  }
}

export class ChunkConflictError extends Error {
  readonly code = "CHUNK_SET_CONFLICT";

  constructor(message: string) {
    super(message);
    this.name = "ChunkConflictError";
  }
}

export class ChunkExtractionStateError extends Error {
  readonly code = "EXTRACTION_RUN_NOT_SUCCEEDED";

  constructor(readonly status: string) {
    super(`Chunking requires a SUCCEEDED ExtractionRun (current status: ${status})`);
    this.name = "ChunkExtractionStateError";
  }
}

export type ChunkLifecycleAction = "CREATED" | "READY" | "FAILED" | "ACTIVATED";

/**
 * Structured lifecycle event. It contains identifiers, states and counts only:
 * never chunk text, page text, credentials or raw provider payloads.
 */
export type ChunkLifecycleEvent = {
  action: ChunkLifecycleAction;
  workspaceId: string;
  documentId: string;
  documentVersionId: string;
  chunkSetId: string;
  extractionRunId: string;
  previousStatus?: ChunkSetStatus;
  status?: ChunkSetStatus;
  chunkCount?: number;
  previousActiveChunkSetId?: string | null;
  activeChunkSetId?: string | null;
  outcome: "SUCCESS" | "FAILURE";
  errorCode?: string;
};

export type ChunkLifecycleObserver = (event: ChunkLifecycleEvent) => void;

type LexicalChunkFields = {
  searchText: string;
  searchNormalizationVersion: string;
};

function lexicalChunkFields(text: string): LexicalChunkFields {
  const normalized = normalizeLexicalText(text);
  return {
    searchText: normalized.text,
    searchNormalizationVersion: normalized.version
  };
}

function emit(observer: ChunkLifecycleObserver | undefined, event: ChunkLifecycleEvent): void {
  if (!observer) return;
  try {
    observer(event);
  } catch {
    // Observability must never change the outcome of a committed transaction.
  }
}

function statusOf(chunkSet: ChunkSet): ChunkSetStatus {
  return chunkSet.status as ChunkSetStatus;
}

async function requireVersionContext(
  db: Database,
  workspaceId: string,
  documentVersionId: string
): Promise<{
  id: string;
  documentId: string;
  activeExtractionRunId: string | null;
  activeChunkSetId: string | null;
}> {
  const version = await db.documentVersion.findFirst({
    where: { id: documentVersionId, workspaceId },
    select: {
      id: true,
      documentId: true,
      activeExtractionRunId: true,
      activeChunkSetId: true
    }
  });
  if (!version) {
    throw new ChunkSetNotFoundError("DocumentVersion", documentVersionId);
  }
  return version;
}

async function requireSucceededRun(
  db: Database,
  workspaceId: string,
  documentVersionId: string,
  extractionRunId: string
): Promise<ExtractionRun> {
  const run = await db.extractionRun.findFirst({
    where: { id: extractionRunId, workspaceId, documentVersionId }
  });
  if (!run) {
    throw new ChunkSetNotFoundError("ExtractionRun", extractionRunId);
  }
  if (run.status !== "SUCCEEDED") {
    throw new ChunkExtractionStateError(run.status);
  }
  return run;
}

async function requireChunkSetContext(
  db: Database,
  workspaceId: string,
  chunkSetId: string
): Promise<ChunkSet & { documentVersion: { documentId: string } }> {
  const chunkSet = await db.chunkSet.findFirst({
    where: { id: chunkSetId, workspaceId },
    include: { documentVersion: { select: { documentId: true } } }
  });
  if (!chunkSet) {
    throw new ChunkSetNotFoundError("ChunkSet", chunkSetId);
  }
  return chunkSet;
}

function normalizeBbox(value: Prisma.JsonValue | null): ChunkBbox | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  const { x, y, w, h } = candidate;
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    typeof w !== "number" ||
    typeof h !== "number" ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(w) ||
    !Number.isFinite(h)
  ) {
    return null;
  }
  return { x, y, w, h };
}

export type CreateChunkSetInput = {
  workspaceId: string;
  documentVersionId: string;
  extractionRunId: string;
  chunkerVersion?: string;
  configHash?: string;
  options?: ChunkingOptions;
};

/**
 * Create one BUILDING chunk set. It is never active. The source run must be
 * SUCCEEDED and belong to the same Workspace + DocumentVersion.
 */
export async function createChunkSet(
  db: Database,
  input: CreateChunkSetInput,
  observer?: ChunkLifecycleObserver
): Promise<ChunkSet> {
  const version = await requireVersionContext(db, input.workspaceId, input.documentVersionId);
  await requireSucceededRun(
    db,
    input.workspaceId,
    input.documentVersionId,
    input.extractionRunId
  );

  const chunkerVersion = input.chunkerVersion ?? CHUNKER_VERSION;
  const configHash = input.configHash ?? computeChunkingConfigHash(input.options);

  const chunkSet = await db.chunkSet.create({
    data: {
      workspaceId: input.workspaceId,
      documentVersionId: input.documentVersionId,
      extractionRunId: input.extractionRunId,
      chunkerVersion,
      configHash,
      status: "BUILDING"
    }
  });

  emit(observer, {
    action: "CREATED",
    workspaceId: chunkSet.workspaceId,
    documentId: version.documentId,
    documentVersionId: chunkSet.documentVersionId,
    chunkSetId: chunkSet.id,
    extractionRunId: chunkSet.extractionRunId,
    status: statusOf(chunkSet),
    outcome: "SUCCESS"
  });

  return chunkSet;
}

export type InsertDocumentChunksInput = {
  workspaceId: string;
  chunkSetId: string;
  chunks: ChunkDraft[];
};

/**
 * Insert immutable chunks while the set is BUILDING. The database locks the
 * parent set and rejects writes after READY/FAILED. This primitive is provided
 * for two-phase builders; `buildChunkSetFromExtractionRun` is atomic.
 */
export async function insertDocumentChunks(
  db: Database,
  input: InsertDocumentChunksInput
): Promise<number> {
  const chunkSet = await requireChunkSetContext(db, input.workspaceId, input.chunkSetId);
  if (statusOf(chunkSet) !== "BUILDING") {
    throw new ChunkSetStateError(statusOf(chunkSet), "BUILDING");
  }
  if (input.chunks.length === 0) {
    throw new ChunkSetIncompleteError("Cannot persist an empty chunk set");
  }

  const result = await db.documentChunk.createMany({
    data: input.chunks.map((chunk) => ({
      workspaceId: input.workspaceId,
      chunkSetId: input.chunkSetId,
      documentVersionId: chunkSet.documentVersionId,
      extractionRunId: chunkSet.extractionRunId,
      pageId: chunk.pageId,
      ord: chunk.ord,
      text: chunk.text,
      ...lexicalChunkFields(chunk.text),
      blockKind: chunk.blockKind,
      pageNumber: chunk.pageNumber,
      endPage: chunk.endPage,
      sectionPath: chunk.sectionPath,
      bbox: chunk.bbox === null ? Prisma.DbNull : (chunk.bbox as Prisma.InputJsonValue),
      charStart: chunk.charStart,
      charEnd: chunk.charEnd,
      tokenCount: chunk.tokenCount,
      chunkKey: chunk.chunkKey
    }))
  });

  return result.count;
}

/** BUILDING -> READY. Requires at least one persisted chunk. */
export async function markChunkSetReady(
  db: Database,
  params: { workspaceId: string; chunkSetId: string; now?: Date },
  observer?: ChunkLifecycleObserver
): Promise<ChunkSet> {
  const current = await requireChunkSetContext(db, params.workspaceId, params.chunkSetId);
  if (statusOf(current) === "READY") return current;
  if (statusOf(current) !== "BUILDING") {
    throw new ChunkSetStateError(statusOf(current), "READY");
  }

  const chunkCount = await db.documentChunk.count({
    where: { workspaceId: params.workspaceId, chunkSetId: params.chunkSetId }
  });
  if (chunkCount === 0) {
    throw new ChunkSetIncompleteError(
      `ChunkSet ${params.chunkSetId} has no persisted DocumentChunk and cannot become READY`
    );
  }

  const now = params.now ?? new Date();
  const updated = await db.chunkSet.updateMany({
    where: {
      id: params.chunkSetId,
      workspaceId: params.workspaceId,
      status: "BUILDING"
    },
    data: { status: "READY", finishedAt: now, error: null }
  });
  if (updated.count !== 1) {
    throw new ChunkConflictError(`ChunkSet ${params.chunkSetId} changed state concurrently`);
  }

  const chunkSet = await requireChunkSetContext(db, params.workspaceId, params.chunkSetId);
  emit(observer, {
    action: "READY",
    workspaceId: chunkSet.workspaceId,
    documentId: chunkSet.documentVersion.documentId,
    documentVersionId: chunkSet.documentVersionId,
    chunkSetId: chunkSet.id,
    extractionRunId: chunkSet.extractionRunId,
    previousStatus: "BUILDING",
    status: "READY",
    chunkCount,
    outcome: "SUCCESS"
  });
  return chunkSet;
}

/** BUILDING -> FAILED with a bounded, sanitized diagnostic. */
export async function failChunkSet(
  db: Database,
  params: { workspaceId: string; chunkSetId: string; error?: unknown; now?: Date },
  observer?: ChunkLifecycleObserver
): Promise<ChunkSet> {
  const current = await requireChunkSetContext(db, params.workspaceId, params.chunkSetId);
  if (statusOf(current) === "FAILED") return current;
  if (statusOf(current) !== "BUILDING") {
    throw new ChunkSetStateError(statusOf(current), "FAILED");
  }

  const now = params.now ?? new Date();
  const updated = await db.chunkSet.updateMany({
    where: {
      id: params.chunkSetId,
      workspaceId: params.workspaceId,
      status: "BUILDING"
    },
    data: {
      status: "FAILED",
      finishedAt: now,
      error: sanitizeExtractionError(params.error)
    }
  });
  if (updated.count !== 1) {
    throw new ChunkConflictError(`ChunkSet ${params.chunkSetId} changed state concurrently`);
  }

  const chunkSet = await requireChunkSetContext(db, params.workspaceId, params.chunkSetId);
  emit(observer, {
    action: "FAILED",
    workspaceId: chunkSet.workspaceId,
    documentId: chunkSet.documentVersion.documentId,
    documentVersionId: chunkSet.documentVersionId,
    chunkSetId: chunkSet.id,
    extractionRunId: chunkSet.extractionRunId,
    previousStatus: "BUILDING",
    status: "FAILED",
    outcome: "FAILURE",
    errorCode: chunkSet.error ? "CHUNK_SET_FAILED" : "CHUNK_SET_FAILED_WITHOUT_DETAIL"
  });
  return chunkSet;
}

export type ActivateChunkSetResult = {
  chunkSet: ChunkSet;
  version: DocumentVersion;
  previousActiveChunkSetId: string | null;
  activeChunkSetId: string;
  documentId: string;
};

/**
 * Explicitly activate one READY chunk set.
 *
 * Runs in a transaction that locks the DocumentVersion and ChunkSet rows. The
 * database trigger independently requires READY, same Workspace/version and
 * that the set was built from the currently active ExtractionRun. A BUILDING
 * or FAILED set can never be activated.
 */
export async function activateChunkSet(
  db: PrismaClient,
  params: { workspaceId: string; documentVersionId: string; chunkSetId: string },
  observer?: ChunkLifecycleObserver
): Promise<ActivateChunkSetResult> {
  const result = await db.$transaction(async (tx) => {
    const versionRows = await tx.$queryRaw<
      Array<{
        id: string;
        documentId: string;
        activeExtractionRunId: string | null;
        activeChunkSetId: string | null;
      }>
    >`
      SELECT "id", "documentId", "activeExtractionRunId", "activeChunkSetId"
      FROM "DocumentVersion"
      WHERE "workspaceId" = ${params.workspaceId}
        AND "id" = ${params.documentVersionId}
      FOR UPDATE
    `;
    const lockedVersion = versionRows[0];
    if (!lockedVersion) {
      throw new ChunkSetNotFoundError("DocumentVersion", params.documentVersionId);
    }

    const chunkSetRows = await tx.$queryRaw<
      Array<{ id: string; status: ChunkSetStatus; extractionRunId: string }>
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
      throw new ChunkSetNotFoundError("ChunkSet", params.chunkSetId);
    }
    if (lockedChunkSet.status !== "READY") {
      throw new ChunkSetStateError(lockedChunkSet.status, "READY");
    }
    if (
      lockedVersion.activeExtractionRunId === null ||
      lockedChunkSet.extractionRunId !== lockedVersion.activeExtractionRunId
    ) {
      throw new ChunkSetStateError("NON_ACTIVE_EXTRACTION_RUN", "READY");
    }

    const chunkCount = await tx.documentChunk.count({
      where: { workspaceId: params.workspaceId, chunkSetId: params.chunkSetId }
    });
    if (chunkCount === 0) {
      throw new ChunkSetIncompleteError(`ChunkSet ${params.chunkSetId} has no chunks`);
    }

    const version = await tx.documentVersion.update({
      where: {
        workspaceId_id: {
          workspaceId: params.workspaceId,
          id: params.documentVersionId
        }
      },
      data: { activeChunkSetId: params.chunkSetId }
    });

    const chunkSet = await tx.chunkSet.findFirst({
      where: {
        id: params.chunkSetId,
        workspaceId: params.workspaceId,
        documentVersionId: params.documentVersionId
      }
    });
    if (!chunkSet) {
      throw new ChunkSetNotFoundError("ChunkSet", params.chunkSetId);
    }

    return {
      chunkSet,
      version,
      previousActiveChunkSetId: lockedVersion.activeChunkSetId,
      activeChunkSetId: params.chunkSetId,
      documentId: lockedVersion.documentId
    };
  });

  emit(observer, {
    action: "ACTIVATED",
    workspaceId: result.version.workspaceId,
    documentId: result.documentId,
    documentVersionId: result.version.id,
    chunkSetId: result.chunkSet.id,
    extractionRunId: result.chunkSet.extractionRunId,
    status: statusOf(result.chunkSet),
    previousActiveChunkSetId: result.previousActiveChunkSetId,
    activeChunkSetId: result.activeChunkSetId,
    outcome: "SUCCESS"
  });

  return result;
}

export type BuildChunkSetInput = {
  workspaceId: string;
  documentVersionId: string;
  extractionRunId: string;
  chunkerVersion?: string;
  configHash?: string;
  options?: ChunkingOptions;
  /** Explicit opt-in. Building alone never activates the set. */
  activate?: boolean;
};

export type BuildChunkSetResult = {
  chunkSet: ChunkSet;
  chunkCount: number;
  chunkerVersion: string;
  configHash: string;
  reused: boolean;
  activated: boolean;
  previousActiveChunkSetId?: string | null;
};

function advisoryLockKey(input: {
  workspaceId: string;
  documentVersionId: string;
  extractionRunId: string;
  chunkerVersion: string;
  configHash: string;
}): string {
  return [
    "t3-3-chunk-set",
    input.workspaceId,
    input.documentVersionId,
    input.extractionRunId,
    input.chunkerVersion,
    input.configHash
  ].join(":");
}

/**
 * Rebuild service: read immutable extraction blocks, run the pure chunker, and
 * persist one READY generation atomically.
 *
 * If a READY generation already exists for the same
 * `(workspace, version, run, chunkerVersion, configHash)`, that generation is
 * reused instead of creating a duplicate. An advisory transaction lock makes
 * concurrent identical rebuilds deterministic. Any insert/READY failure rolls
 * the whole transaction back, so no partial set or chunk rows remain.
 */
export async function buildChunkSetFromExtractionRun(
  db: PrismaClient,
  input: BuildChunkSetInput,
  observer?: ChunkLifecycleObserver
): Promise<BuildChunkSetResult> {
  const version = await requireVersionContext(db, input.workspaceId, input.documentVersionId);
  await requireSucceededRun(
    db,
    input.workspaceId,
    input.documentVersionId,
    input.extractionRunId
  );

  const chunkerVersion = input.chunkerVersion ?? CHUNKER_VERSION;
  const configHash = input.configHash ?? computeChunkingConfigHash(input.options);

  const blocks = await db.extractionBlock.findMany({
    where: {
      workspaceId: input.workspaceId,
      extractionRunId: input.extractionRunId
    },
    include: { page: { select: { pageNumber: true, text: true } } },
    orderBy: { ord: "asc" }
  });
  if (blocks.length === 0) {
    throw new ChunkSetIncompleteError(
      `ExtractionRun ${input.extractionRunId} has no ExtractionBlock rows to chunk`
    );
  }

  const pageTexts = new Map<number, string>();
  for (const block of blocks) {
    pageTexts.set(block.page.pageNumber, block.page.text);
  }

  const chunks = chunkExtractionBlocks({
    extractionRunId: input.extractionRunId,
    chunkerVersion,
    pageTexts: [...pageTexts.entries()].map(([pageNumber, text]) => ({
      pageNumber,
      text
    })),
    blocks: blocks.map((block) => ({
      id: block.id,
      pageId: block.pageId,
      pageNumber: block.page.pageNumber,
      ord: block.ord,
      kind: block.kind as ChunkBlockKind,
      text: block.text,
      bbox: normalizeBbox(block.bbox),
      sectionPath: block.sectionPath,
      charStart: block.charStart,
      charEnd: block.charEnd
    })),
    ...(input.options ? { options: input.options } : {})
  });
  if (chunks.length === 0) {
    throw new ChunkSetIncompleteError(
      `ExtractionRun ${input.extractionRunId} produced no chunks`
    );
  }

  const outcome = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${advisoryLockKey({
      workspaceId: input.workspaceId,
      documentVersionId: input.documentVersionId,
      extractionRunId: input.extractionRunId,
      chunkerVersion,
      configHash
    })}, 0))::text AS lock`;

    const existing = await tx.chunkSet.findFirst({
      where: {
        workspaceId: input.workspaceId,
        documentVersionId: input.documentVersionId,
        extractionRunId: input.extractionRunId,
        chunkerVersion,
        configHash,
        status: "READY"
      },
      orderBy: { createdAt: "asc" }
    });

    if (existing) {
      const existingCount = await tx.documentChunk.count({
        where: { workspaceId: input.workspaceId, chunkSetId: existing.id }
      });
      return { chunkSet: existing, chunkCount: existingCount, reused: true };
    }

    const createdAt = new Date();
    const chunkSet = await tx.chunkSet.create({
      data: {
        workspaceId: input.workspaceId,
        documentVersionId: input.documentVersionId,
        extractionRunId: input.extractionRunId,
        chunkerVersion,
        configHash,
        status: "BUILDING"
      }
    });

    const inserted = await tx.documentChunk.createMany({
      data: chunks.map((chunk) => ({
        workspaceId: input.workspaceId,
        chunkSetId: chunkSet.id,
        documentVersionId: input.documentVersionId,
        extractionRunId: input.extractionRunId,
        pageId: chunk.pageId,
        ord: chunk.ord,
        text: chunk.text,
        ...lexicalChunkFields(chunk.text),
        blockKind: chunk.blockKind,
        pageNumber: chunk.pageNumber,
        endPage: chunk.endPage,
        sectionPath: chunk.sectionPath,
        bbox: chunk.bbox === null ? Prisma.DbNull : (chunk.bbox as Prisma.InputJsonValue),
        charStart: chunk.charStart,
        charEnd: chunk.charEnd,
        tokenCount: chunk.tokenCount,
        chunkKey: chunk.chunkKey
      }))
    });
    if (inserted.count !== chunks.length) {
      throw new ChunkSetIncompleteError(
        `Expected to persist ${chunks.length} chunks, persisted ${inserted.count}`
      );
    }

    const ready = await tx.chunkSet.updateMany({
      where: {
        id: chunkSet.id,
        workspaceId: input.workspaceId,
        status: "BUILDING"
      },
      data: { status: "READY", finishedAt: createdAt, error: null }
    });
    if (ready.count !== 1) {
      throw new ChunkConflictError(`ChunkSet ${chunkSet.id} changed state concurrently`);
    }

    const persisted = await tx.chunkSet.findFirst({
      where: { id: chunkSet.id, workspaceId: input.workspaceId }
    });
    if (!persisted) {
      throw new ChunkSetNotFoundError("ChunkSet", chunkSet.id);
    }

    return { chunkSet: persisted, chunkCount: inserted.count, reused: false };
  });

  if (!outcome.reused) {
    emit(observer, {
      action: "CREATED",
      workspaceId: outcome.chunkSet.workspaceId,
      documentId: version.documentId,
      documentVersionId: outcome.chunkSet.documentVersionId,
      chunkSetId: outcome.chunkSet.id,
      extractionRunId: outcome.chunkSet.extractionRunId,
      status: "BUILDING",
      outcome: "SUCCESS"
    });
    emit(observer, {
      action: "READY",
      workspaceId: outcome.chunkSet.workspaceId,
      documentId: version.documentId,
      documentVersionId: outcome.chunkSet.documentVersionId,
      chunkSetId: outcome.chunkSet.id,
      extractionRunId: outcome.chunkSet.extractionRunId,
      previousStatus: "BUILDING",
      status: "READY",
      chunkCount: outcome.chunkCount,
      outcome: "SUCCESS"
    });
  }

  let activated = false;
  let previousActiveChunkSetId: string | null | undefined;
  if (input.activate) {
    const activation = await activateChunkSet(
      db,
      {
        workspaceId: input.workspaceId,
        documentVersionId: input.documentVersionId,
        chunkSetId: outcome.chunkSet.id
      },
      observer
    );
    activated = true;
    previousActiveChunkSetId = activation.previousActiveChunkSetId;
  }

  return {
    chunkSet: outcome.chunkSet,
    chunkCount: outcome.chunkCount,
    chunkerVersion,
    configHash,
    reused: outcome.reused,
    activated,
    ...(previousActiveChunkSetId !== undefined ? { previousActiveChunkSetId } : {})
  };
}

/** Active chunk set by explicit pointer. Never uses MAX(createdAt)/latest insert. */
export async function getActiveChunkSet(
  db: Database,
  params: { workspaceId: string; documentVersionId: string }
): Promise<ChunkSet | null> {
  const version = await db.documentVersion.findFirst({
    where: { id: params.documentVersionId, workspaceId: params.workspaceId },
    select: { activeChunkSetId: true }
  });
  if (!version?.activeChunkSetId) return null;

  return db.chunkSet.findFirst({
    where: {
      id: version.activeChunkSetId,
      workspaceId: params.workspaceId,
      documentVersionId: params.documentVersionId,
      status: "READY"
    }
  });
}

/**
 * Resolve a Document's active chunk set through both explicit pointers:
 * Document.currentVersionId -> DocumentVersion.activeChunkSetId.
 */
export async function getActiveChunkSetForDocument(
  db: Database,
  params: { workspaceId: string; documentId: string }
): Promise<{ documentVersionId: string; chunkSet: ChunkSet } | null> {
  const document = await db.document.findFirst({
    where: { id: params.documentId, workspaceId: params.workspaceId },
    select: { currentVersionId: true }
  });
  if (!document?.currentVersionId) return null;

  const chunkSet = await getActiveChunkSet(db, {
    workspaceId: params.workspaceId,
    documentVersionId: document.currentVersionId
  });
  if (!chunkSet) return null;
  return { documentVersionId: document.currentVersionId, chunkSet };
}

/**
 * Historical chunk-set list. Descending `createdAt` is a display convenience
 * only; it never selects the active set.
 */
export async function listChunkSets(
  db: Database,
  params: {
    workspaceId: string;
    documentVersionId: string;
    status?: ChunkSetStatus;
    limit?: number;
  }
): Promise<ChunkSet[]> {
  const version = await db.documentVersion.findFirst({
    where: { id: params.documentVersionId, workspaceId: params.workspaceId },
    select: { id: true }
  });
  if (!version) return [];

  return db.chunkSet.findMany({
    where: {
      workspaceId: params.workspaceId,
      documentVersionId: params.documentVersionId,
      ...(params.status ? { status: params.status } : {})
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(params.limit ?? 50, 1), 200)
  });
}

export type ChunkSetWithChunks = ChunkSet & { chunks: DocumentChunk[] };

/** Tenant-scoped read of one set with its chunks in deterministic order. */
export async function getChunkSetWithChunks(
  db: Database,
  params: { workspaceId: string; chunkSetId: string }
): Promise<ChunkSetWithChunks | null> {
  return db.chunkSet.findFirst({
    where: { id: params.chunkSetId, workspaceId: params.workspaceId },
    include: {
      chunks: {
        where: { workspaceId: params.workspaceId },
        orderBy: { ord: "asc" }
      }
    }
  }) as Promise<ChunkSetWithChunks | null>;
}

export async function listDocumentChunks(
  db: Database,
  params: { workspaceId: string; chunkSetId: string }
): Promise<DocumentChunk[]> {
  return db.documentChunk.findMany({
    where: {
      workspaceId: params.workspaceId,
      chunkSetId: params.chunkSetId
    },
    orderBy: { ord: "asc" }
  });
}

export async function getDocumentChunk(
  db: Database,
  params: { workspaceId: string; chunkId: string }
): Promise<DocumentChunk | null> {
  return db.documentChunk.findFirst({
    where: { id: params.chunkId, workspaceId: params.workspaceId }
  });
}
