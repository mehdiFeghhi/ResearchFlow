/**
 * M9-B — canonical evidence ledger.
 *
 * Evidence is stored per run with stable handles (`E1`, `E2`, …). A citation in
 * a final answer is only valid when its handle resolves to a row for the same
 * run AND the underlying chunk is still current and the paper is still
 * readable. This module is the single place that creates and revalidates
 * evidence.
 */
import { Prisma, type AgentEvidence, type PrismaClient } from "@prisma/client";
import { canAccessPaperForUser } from "../../paper-access";

type Db = PrismaClient;

const MAX_ORDINAL_ATTEMPTS = 6;

export type CanonicalChunkView = {
  chunkId: string;
  paperId: string;
  paperTitle: string;
  documentId: string;
  documentVersionId: string;
  documentVersion: number;
  chunkSetId: string;
  extractionRunId: string;
  pageNumber: number;
  endPage: number;
  sectionPath: string | null;
  blockKind: string;
  text: string;
  charStart: number | null;
  charEnd: number | null;
  bbox: Prisma.JsonValue | null;
  ord: number;
};

function bboxJson(value: Prisma.JsonValue | null): Prisma.InputJsonValue | undefined {
  return value === null ? undefined : (value as Prisma.InputJsonValue);
}

/**
 * Load a chunk only when every canonical pointer still agrees: the chunk's set
 * is the active set for the current document version, the extraction run
 * succeeded, and the version is READY. Returns `null` for any stale or foreign
 * chunk (uniform not-found).
 */
export async function loadCurrentChunk(input: {
  db: Db;
  workspaceId: string;
  chunkId: string;
}): Promise<CanonicalChunkView | null> {
  if (!input.chunkId || input.chunkId.length > 200) return null;
  const chunk = await input.db.documentChunk.findFirst({
    where: { id: input.chunkId, workspaceId: input.workspaceId },
    select: {
      id: true,
      ord: true,
      text: true,
      blockKind: true,
      pageNumber: true,
      endPage: true,
      sectionPath: true,
      charStart: true,
      charEnd: true,
      bbox: true,
      extractionRunId: true,
      chunkSetId: true,
      documentVersionId: true,
      chunkSet: {
        select: {
          status: true,
          extractionRun: { select: { status: true } },
          documentVersion: {
            select: {
              id: true,
              version: true,
              status: true,
              paperId: true,
              documentId: true,
              activeChunkSetId: true,
              activeExtractionRunId: true,
              document: {
                select: {
                  currentVersionId: true,
                  workspacePaper: {
                    select: { paper: { select: { title: true } } }
                  }
                }
              }
            }
          }
        }
      }
    }
  });
  if (!chunk) return null;
  const set = chunk.chunkSet;
  const version = set?.documentVersion;
  if (!set || !version) return null;
  if (
    set.status !== "READY" ||
    set.extractionRun?.status !== "SUCCEEDED" ||
    version.status !== "READY" ||
    version.activeChunkSetId !== chunk.chunkSetId ||
    version.activeExtractionRunId !== chunk.extractionRunId ||
    version.document.currentVersionId !== version.id
  ) {
    return null;
  }
  return {
    chunkId: chunk.id,
    paperId: version.paperId,
    paperTitle: version.document.workspacePaper?.paper.title ?? "",
    documentId: version.documentId,
    documentVersionId: version.id,
    documentVersion: version.version,
    chunkSetId: chunk.chunkSetId,
    extractionRunId: chunk.extractionRunId,
    pageNumber: chunk.pageNumber,
    endPage: chunk.endPage,
    sectionPath: chunk.sectionPath,
    blockKind: String(chunk.blockKind),
    text: chunk.text,
    charStart: chunk.charStart,
    charEnd: chunk.charEnd,
    bbox: chunk.bbox,
    ord: chunk.ord
  };
}

export type EvidenceInput = {
  paperId: string;
  documentId: string;
  documentVersionId: string;
  chunkSetId: string;
  chunkId: string;
  pageNumber: number;
  endPage: number;
  sectionPath: string | null;
  charStart: number | null;
  charEnd: number | null;
  bbox: Prisma.JsonValue | null;
  excerpt: string;
  retrievalMethod: string;
  rrfScore: number | null;
  lexicalRank: number | null;
  denseRank: number | null;
};

function boundedExcerpt(text: string, chars: number): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  return normalized.length <= chars ? normalized : `${normalized.slice(0, Math.max(0, chars - 1))}…`;
}

/** Assign the next handle and persist one evidence item. Idempotent per chunk. */
export async function recordEvidence(input: {
  db: Db;
  runId: string;
  item: EvidenceInput;
  excerptChars: number;
}): Promise<AgentEvidence> {
  const existing = await input.db.agentEvidence.findUnique({
    where: { runId_chunkId: { runId: input.runId, chunkId: input.item.chunkId } }
  });
  if (existing) return existing;

  for (let attempt = 0; attempt < MAX_ORDINAL_ATTEMPTS; attempt += 1) {
    const current = await input.db.agentEvidence.aggregate({
      where: { runId: input.runId },
      _max: { ordinal: true }
    });
    const ordinal = (current._max.ordinal ?? 0) + 1;
    const data: Prisma.AgentEvidenceUncheckedCreateInput = {
      runId: input.runId,
      ordinal,
      paperId: input.item.paperId,
      documentId: input.item.documentId,
      documentVersionId: input.item.documentVersionId,
      chunkSetId: input.item.chunkSetId,
      chunkId: input.item.chunkId,
      pageNumber: input.item.pageNumber,
      endPage: input.item.endPage,
      sectionPath: input.item.sectionPath,
      charStart: input.item.charStart,
      charEnd: input.item.charEnd,
      excerpt: boundedExcerpt(input.item.excerpt, input.excerptChars),
      retrievalMethod: input.item.retrievalMethod.slice(0, 32),
      rrfScore: input.item.rrfScore,
      lexicalRank: input.item.lexicalRank,
      denseRank: input.item.denseRank
    };
    const bbox = bboxJson(input.item.bbox);
    if (bbox !== undefined) data.bbox = bbox;
    try {
      return await input.db.agentEvidence.create({ data });
    } catch (error) {
      const code =
        typeof error === "object" && error !== null ? (error as { code?: string }).code : undefined;
      if (code !== "P2002") throw error;
      const raced = await input.db.agentEvidence.findUnique({
        where: { runId_chunkId: { runId: input.runId, chunkId: input.item.chunkId } }
      });
      if (raced) return raced;
    }
  }
  throw new Error("Could not allocate an evidence handle");
}

export function evidenceHandle(ordinal: number): string {
  return `E${ordinal}`;
}

export function evidenceInputFromChunk(
  chunk: CanonicalChunkView,
  retrieval: {
    method: string;
    rrfScore?: number | null;
    lexicalRank?: number | null;
    denseRank?: number | null;
  }
): EvidenceInput {
  return {
    paperId: chunk.paperId,
    documentId: chunk.documentId,
    documentVersionId: chunk.documentVersionId,
    chunkSetId: chunk.chunkSetId,
    chunkId: chunk.chunkId,
    pageNumber: chunk.pageNumber,
    endPage: chunk.endPage,
    sectionPath: chunk.sectionPath,
    charStart: chunk.charStart,
    charEnd: chunk.charEnd,
    bbox: chunk.bbox,
    excerpt: chunk.text,
    retrievalMethod: retrieval.method,
    rrfScore: retrieval.rrfScore ?? null,
    lexicalRank: retrieval.lexicalRank ?? null,
    denseRank: retrieval.denseRank ?? null
  };
}

/**
 * Revalidate a stored evidence row immediately before a citation is presented.
 * Returns the fresh canonical chunk or `null` when the paper became
 * unreadable / the chunk became stale.
 */
export async function revalidateEvidenceChunk(input: {
  db: Db;
  workspaceId: string;
  userId: string;
  evidence: AgentEvidence;
}): Promise<CanonicalChunkView | null> {
  const chunk = await loadCurrentChunk({
    db: input.db,
    workspaceId: input.workspaceId,
    chunkId: input.evidence.chunkId
  });
  if (!chunk) return null;
  if (
    chunk.paperId !== input.evidence.paperId ||
    chunk.documentId !== input.evidence.documentId ||
    chunk.documentVersionId !== input.evidence.documentVersionId ||
    chunk.chunkSetId !== input.evidence.chunkSetId
  ) {
    return null;
  }
  const readable = await canAccessPaperForUser(
    input.userId,
    input.workspaceId,
    chunk.paperId,
    input.db
  );
  return readable ? chunk : null;
}

/** Neighbouring chunks in the same active chunk set, bounded for context. */
export async function loadChunkNeighbours(input: {
  db: Db;
  workspaceId: string;
  chunkSetId: string;
  ord: number;
  radius: number;
}): Promise<CanonicalChunkView[]> {
  const radius = Math.min(Math.max(input.radius, 0), 3);
  if (radius === 0) return [];
  const rows = await input.db.documentChunk.findMany({
    where: {
      workspaceId: input.workspaceId,
      chunkSetId: input.chunkSetId,
      ord: { gte: input.ord - radius, lte: input.ord + radius }
    },
    select: { id: true },
    orderBy: { ord: "asc" },
    take: radius * 2 + 1
  });
  const chunks: CanonicalChunkView[] = [];
  for (const row of rows) {
    const chunk = await loadCurrentChunk({ db: input.db, workspaceId: input.workspaceId, chunkId: row.id });
    if (chunk) chunks.push(chunk);
  }
  return chunks;
}
