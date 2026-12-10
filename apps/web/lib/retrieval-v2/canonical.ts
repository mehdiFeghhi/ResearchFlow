/**
 * T3-7 — canonical PostgreSQL validation of retrieval candidates.
 *
 * Qdrant and the lexical query both produce candidate ids. This module is the
 * only place that decides whether a candidate is still a current, eligible
 * canonical chunk. It re-reads the current-version pointer, active chunk set,
 * extraction-run state and chunk-set state in one bounded batch.
 *
 * For dense candidates it additionally re-reads the canonical
 * `EmbeddingGeneration` and `Embedding` rows. A generation that was READY at
 * request start but has since become SUPERSEDED (or whose fingerprint no longer
 * matches the active contract) can never supply a current dense ranking.
 */

import type { BlockKind, PageTextSource } from "@prisma/client";
import type {
  RetrievalV2BlockKind,
  RetrievalV2Filters
} from "./types";
import type { RetrievalV2Db } from "./scope";
import { withBoundedTransaction } from "./bounded-db";

export type CanonicalChunkPage = {
  pageNumber: number;
  widthPt: number;
  heightPt: number;
  rotation: number;
  textSource: PageTextSource;
};

export type CanonicalChunk = {
  id: string;
  paperId: string;
  documentId: string;
  documentVersionId: string;
  documentVersion: number;
  documentSha256: string | null;
  documentPageCount: number | null;
  chunkSetId: string;
  extractionRunId: string;
  extractionEngine: string | null;
  extractionEngineVersion: string | null;
  chunkerVersion: string;
  ord: number;
  text: string;
  blockKind: BlockKind;
  pageNumber: number;
  endPage: number;
  sectionPath: string | null;
  bbox: unknown | null;
  charStart: number | null;
  charEnd: number | null;
  page: CanonicalChunkPage | null;
};

/** Immutable payload metadata that must agree with the canonical chunk row. */
export type CanonicalDenseExpectation = {
  paperId: string;
  extractionRunId: string;
  chunkSetId: string;
  documentVersionId: string;
  chunkerVersion: string;
  blockKind: BlockKind;
  pageNumber: number;
  endPage: number;
};

export type CanonicalDenseCandidate = {
  chunkId: string;
  generationId: string;
  /** Present when the candidate came from a v2 Qdrant payload. */
  expected?: CanonicalDenseExpectation;
};

export type CanonicalDenseValidationInput = {
  workspaceId: string;
  candidates: readonly CanonicalDenseCandidate[];
  activeFingerprint: string;
  activeDimensions: number;
  activeDistanceMetric: string;
  activeNormalization: string;
  activeCollectionName: string;
  activeRepresentationType?: string;
  timeoutMs?: number;
};

export type CanonicalDenseValidationResult = {
  chunks: Map<string, CanonicalChunk>;
  staleHitsDropped: number;
  staleCandidateIds: string[];
};

export type CanonicalLoadOptions = {
  dense?: ReadonlyMap<string, { generationId: string; expected?: CanonicalDenseExpectation }>;
  activeFingerprint?: string;
  activeDimensions?: number;
  activeDistanceMetric?: string;
  activeNormalization?: string;
  activeCollectionName?: string;
  activeRepresentationType?: string;
  timeoutMs?: number;
};

type ChunkRow = {
  id: string;
  chunkSetId: string;
  documentVersionId: string;
  extractionRunId: string;
  ord: number;
  text: string;
  blockKind: BlockKind;
  pageNumber: number;
  endPage: number;
  sectionPath: string | null;
  bbox: unknown | null;
  charStart: number | null;
  charEnd: number | null;
  page: {
    pageNumber: number;
    widthPt: number;
    heightPt: number;
    rotation: number;
    textSource: PageTextSource;
  };
  chunkSet: {
    status: string;
    chunkerVersion: string;
    extractionRunId: string;
    extractionRun: {
      status: string;
      documentVersionId: string;
      engine: string | null;
      engineVersion: string | null;
    } | null;
    documentVersion: {
      id: string;
      paperId: string;
      version: number;
      sha256: string;
      pageCount: number | null;
      status: string;
      activeChunkSetId: string | null;
      activeExtractionRunId: string | null;
      document: { id: string; paperId: string; currentVersionId: string | null };
    };
  };
};

async function loadChunkRows(
  db: RetrievalV2Db,
  workspaceId: string,
  chunkIds: readonly string[]
): Promise<ChunkRow[]> {
  return db.documentChunk.findMany({
    where: { workspaceId, id: { in: [...chunkIds] } },
    select: {
      id: true,
      chunkSetId: true,
      documentVersionId: true,
      extractionRunId: true,
      ord: true,
      text: true,
      blockKind: true,
      pageNumber: true,
      endPage: true,
      sectionPath: true,
      bbox: true,
      charStart: true,
      charEnd: true,
      page: {
        select: {
          pageNumber: true,
          widthPt: true,
          heightPt: true,
          rotation: true,
          textSource: true
        }
      },
      chunkSet: {
        select: {
          status: true,
          chunkerVersion: true,
          extractionRunId: true,
          extractionRun: {
            select: {
              status: true,
              documentVersionId: true,
              engine: true,
              engineVersion: true
            }
          },
          documentVersion: {
            select: {
              id: true,
              paperId: true,
              version: true,
              sha256: true,
              pageCount: true,
              status: true,
              activeChunkSetId: true,
              activeExtractionRunId: true,
              document: { select: { id: true, paperId: true, currentVersionId: true } }
            }
          }
        }
      }
    }
  });
}

function toCanonicalChunk(row: ChunkRow): CanonicalChunk {
  const version = row.chunkSet.documentVersion;
  const document = version.document;
  return {
    id: row.id,
    paperId: document.paperId,
    documentId: document.id,
    documentVersionId: row.documentVersionId,
    documentVersion: version.version,
    documentSha256: version.sha256,
    documentPageCount: version.pageCount,
    chunkSetId: row.chunkSetId,
    extractionRunId: row.extractionRunId,
    extractionEngine: row.chunkSet.extractionRun?.engine ?? null,
    extractionEngineVersion: row.chunkSet.extractionRun?.engineVersion ?? null,
    chunkerVersion: row.chunkSet.chunkerVersion,
    ord: row.ord,
    text: row.text,
    blockKind: row.blockKind,
    pageNumber: row.pageNumber,
    endPage: row.endPage,
    sectionPath: row.sectionPath,
    bbox: row.bbox,
    charStart: row.charStart,
    charEnd: row.charEnd,
    page: row.page
      ? {
          pageNumber: row.page.pageNumber,
          widthPt: row.page.widthPt,
          heightPt: row.page.heightPt,
          rotation: row.page.rotation,
          textSource: row.page.textSource
        }
      : null
  };
}

function isCurrentChunk(row: ChunkRow): boolean {
  const version = row.chunkSet.documentVersion;
  const document = version.document;
  return (
    row.chunkSet.status === "READY" &&
    row.chunkSet.extractionRunId === row.extractionRunId &&
    version.id === row.documentVersionId &&
    version.status === "READY" &&
    version.activeChunkSetId === row.chunkSetId &&
    version.activeExtractionRunId === row.extractionRunId &&
    document.currentVersionId === row.documentVersionId &&
    document.paperId === version.paperId &&
    row.chunkSet.extractionRun !== null &&
    row.chunkSet.extractionRun.status === "SUCCEEDED" &&
    row.chunkSet.extractionRun.documentVersionId === row.documentVersionId
  );
}

type GenerationRow = {
  id: string;
  status: string;
  documentVersionId: string;
  chunkSetId: string;
  extractionRunId: string;
  configFingerprint: string;
  dimensions: number;
  distanceMetric: string;
  normalization: string;
  representationType: string;
  collectionName: string;
};

type EmbeddingRow = {
  embeddingGenerationId: string;
  documentChunkId: string;
  chunkSetId: string;
  documentVersionId: string;
  configFingerprint: string;
  collectionName: string;
  dimensions: number;
  distanceMetric: string;
  normalization: string;
  representationType: string;
  syncStatus: string;
};

/**
 * Validate dense candidates directly from candidate ids.
 *
 * This function is deliberately callable without lexical SQL or Qdrant: tests
 * and callers can pass candidate ids and observe exactly which canonical checks
 * reject them. PostgreSQL remains the sole authority.
 */
export async function validateCanonicalDenseCandidates(
  input: CanonicalDenseValidationInput,
  db: RetrievalV2Db
): Promise<CanonicalDenseValidationResult> {
  const candidates = [
    ...new Map(
      input.candidates
        .filter((candidate) => candidate.chunkId.length > 0 && candidate.generationId.length > 0)
        .map((candidate) => [
          `${candidate.generationId}:${candidate.chunkId}`,
          candidate
        ] as const)
    ).values()
  ];
  if (candidates.length === 0) {
    return { chunks: new Map(), staleHitsDropped: 0, staleCandidateIds: [] };
  }

  const chunkIds = [...new Set(candidates.map((candidate) => candidate.chunkId))];
  const generationIds = [...new Set(candidates.map((candidate) => candidate.generationId))];

  const run = async (
    client: RetrievalV2Db
  ): Promise<CanonicalDenseValidationResult> => {
    const [rows, generations, embeddings] = await Promise.all([
      loadChunkRows(client, input.workspaceId, chunkIds),
      client.embeddingGeneration.findMany({
        where: { workspaceId: input.workspaceId, id: { in: generationIds } },
        select: {
          id: true,
          status: true,
          documentVersionId: true,
          chunkSetId: true,
          extractionRunId: true,
          configFingerprint: true,
          dimensions: true,
          distanceMetric: true,
          normalization: true,
          representationType: true,
          collectionName: true
        }
      }),
      client.embedding.findMany({
        where: {
          workspaceId: input.workspaceId,
          documentChunkId: { in: chunkIds },
          embeddingGenerationId: { in: generationIds }
        },
        select: {
          embeddingGenerationId: true,
          documentChunkId: true,
          chunkSetId: true,
          documentVersionId: true,
          configFingerprint: true,
          collectionName: true,
          dimensions: true,
          distanceMetric: true,
          normalization: true,
          representationType: true,
          syncStatus: true
        }
      })
    ]);

    const chunkById = new Map(rows.map((row) => [row.id, row] as const));
    const generationById = new Map(
      generations.map((generation) => [generation.id, generation] as const)
    );
    const embeddingByKey = new Map(
      embeddings.map((embedding) => [
        `${embedding.embeddingGenerationId}:${embedding.documentChunkId}`,
        embedding
      ] as const)
    );

    const chunks = new Map<string, CanonicalChunk>();
    const staleCandidateIds: string[] = [];
    const activeRepresentation = input.activeRepresentationType ?? "chunk";

    for (const candidate of candidates) {
      const row = chunkById.get(candidate.chunkId);
      const generation = generationById.get(candidate.generationId) as GenerationRow | undefined;
      const embedding = embeddingByKey.get(
        `${candidate.generationId}:${candidate.chunkId}`
      ) as EmbeddingRow | undefined;

      if (!row || !generation || !embedding) {
        staleCandidateIds.push(candidate.chunkId);
        continue;
      }

      const compatibleGeneration =
        generation.status === "READY" &&
        generation.configFingerprint === input.activeFingerprint &&
        generation.dimensions === input.activeDimensions &&
        generation.distanceMetric === input.activeDistanceMetric &&
        generation.normalization === input.activeNormalization &&
        generation.collectionName === input.activeCollectionName &&
        generation.representationType === activeRepresentation;

      const compatibleEmbedding =
        embedding.syncStatus === "UPSERTED" &&
        embedding.configFingerprint === input.activeFingerprint &&
        embedding.dimensions === input.activeDimensions &&
        embedding.distanceMetric === input.activeDistanceMetric &&
        embedding.normalization === input.activeNormalization &&
        embedding.collectionName === input.activeCollectionName &&
        embedding.representationType === activeRepresentation;

      const consistentWithGeneration =
        compatibleGeneration &&
        compatibleEmbedding &&
        generation.documentVersionId === row.documentVersionId &&
        generation.chunkSetId === row.chunkSetId &&
        generation.extractionRunId === row.extractionRunId &&
        embedding.documentVersionId === row.documentVersionId &&
        embedding.chunkSetId === row.chunkSetId;

      // A v2 Qdrant payload must describe exactly this canonical chunk. This
      // rejects forged/outdated ownership, page, block or chunker metadata even
      // when the point id and outbox row are otherwise valid.
      const expected = candidate.expected;
      const consistentWithPayload =
        !expected ||
        (expected.paperId === row.chunkSet.documentVersion.paperId &&
          expected.extractionRunId === row.extractionRunId &&
          expected.chunkSetId === row.chunkSetId &&
          expected.documentVersionId === row.documentVersionId &&
          expected.chunkerVersion === row.chunkSet.chunkerVersion &&
          expected.blockKind === row.blockKind &&
          expected.pageNumber === row.pageNumber &&
          expected.endPage === row.endPage);

      if (!isCurrentChunk(row) || !consistentWithGeneration || !consistentWithPayload) {
        staleCandidateIds.push(candidate.chunkId);
        continue;
      }
      chunks.set(row.id, toCanonicalChunk(row));
    }

    return {
      chunks,
      staleHitsDropped: staleCandidateIds.length,
      staleCandidateIds
    };
  };

  if (input.timeoutMs === undefined) return run(db);
  return withBoundedTransaction(db, input.timeoutMs, (client) =>
    run(client as unknown as RetrievalV2Db)
  );
}

/**
 * Batch-load and validate canonical currentness for candidate chunk ids.
 *
 * Lexical candidates only require chunk/version/chunk-set/run currentness. When
 * `options.dense` supplies a generation id for a chunk, the same generation and
 * embedding checks as `validateCanonicalDenseCandidates` are applied.
 */
export async function loadCanonicalChunks(
  db: RetrievalV2Db,
  workspaceId: string,
  chunkIds: readonly string[],
  options: CanonicalLoadOptions = {}
): Promise<Map<string, CanonicalChunk>> {
  const unique = [...new Set(chunkIds.filter((id) => id.length > 0))];
  if (unique.length === 0) return new Map();

  const dense = options.dense;
  if (dense && dense.size > 0) {
    const validated = await validateCanonicalDenseCandidates(
      {
        workspaceId,
        candidates: [...dense.entries()].map(([chunkId, expectation]) => ({
          chunkId,
          generationId: expectation.generationId,
          ...(expectation.expected ? { expected: expectation.expected } : {})
        })),
        activeFingerprint: options.activeFingerprint ?? "",
        activeDimensions: options.activeDimensions ?? 0,
        activeDistanceMetric: options.activeDistanceMetric ?? "",
        activeNormalization: options.activeNormalization ?? "",
        activeCollectionName: options.activeCollectionName ?? "",
        ...(options.activeRepresentationType
          ? { activeRepresentationType: options.activeRepresentationType }
          : {}),
        ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {})
      },
      db
    );
    // Non-dense ids still need ordinary canonical currentness validation.
    const remaining = unique.filter((id) => !dense.has(id));
    const { dense: _dense, ...lexicalOptions } = options;
    void _dense;
    const lexicalChunks = await loadCanonicalChunks(
      db,
      workspaceId,
      remaining,
      lexicalOptions
    );
    return new Map([...lexicalChunks, ...validated.chunks]);
  }

  const run = async (client: RetrievalV2Db): Promise<Map<string, CanonicalChunk>> => {
    const rows = await loadChunkRows(client, workspaceId, unique);
    const validated = new Map<string, CanonicalChunk>();
    for (const row of rows) {
      if (!isCurrentChunk(row)) continue;
      validated.set(row.id, toCanonicalChunk(row));
    }
    return validated;
  };

  if (options.timeoutMs === undefined) return run(db);
  return withBoundedTransaction(db, options.timeoutMs, (client) =>
    run(client as unknown as RetrievalV2Db)
  );
}

function pageMatches(
  chunk: Pick<CanonicalChunk, "pageNumber" | "endPage">,
  range: { from: number; to: number }
): boolean {
  // A chunk spans a page range; the filter is an inclusive overlap so a chunk
  // is retained when any part of it falls inside the requested pages.
  return chunk.pageNumber <= range.to && chunk.endPage >= range.from;
}

export function matchesChunkFilters(
  chunk: Pick<CanonicalChunk, "pageNumber" | "endPage" | "blockKind">,
  filters?: RetrievalV2Filters
): boolean {
  if (!filters) return true;
  if (filters.pageRange && !pageMatches(chunk, filters.pageRange)) return false;
  if (filters.blockKinds && filters.blockKinds.length > 0) {
    const allowed = new Set<string>(filters.blockKinds as readonly RetrievalV2BlockKind[]);
    if (!allowed.has(chunk.blockKind)) return false;
  }
  return true;
}

/** Type guard used by tests: only known BlockKind values reach the DTO. */
export function isRetrievalV2BlockKind(value: string): value is RetrievalV2BlockKind {
  return (
    value === "PARAGRAPH" ||
    value === "HEADING" ||
    value === "TABLE" ||
    value === "FIGURE" ||
    value === "LIST" ||
    value === "CODE"
  );
}
