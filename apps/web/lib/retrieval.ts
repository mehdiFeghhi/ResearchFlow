import { createHash } from "node:crypto";
import { prisma } from "@paper-viewer/db";
import type { PrismaClient } from "@prisma/client";
import { chunkText } from "./embedding/chunk";
import { createEmbeddingClient } from "./embedding/client";
import { resolveEmbeddingConfig } from "./embedding/config";
import { canAccessPaperForUser } from "./paper-access";
import { libraryResourceReadScopeWhere } from "./library-access";
import { getProjectPaperRefs } from "./projects";

/**
 * T4-1 recovery — bounded, scope-aware hybrid retrieval.
 *
 * This is a recovery substrate, not the Phase 3 pgvector implementation:
 *   - text comes only from the existing workspace-scoped `PaperFileExtract`
 *     cache / `getPaperText` storage chain (no second extraction pipeline);
 *   - chunks are deterministic and bounded;
 *   - dense ranking uses the existing external OpenAI-compatible embedding
 *     client at query time, bounded to a small candidate set;
 *   - if embeddings are unconfigured or fail, retrieval degrades to lexical;
 *   - no new database entity, no local model, no vector database.
 *
 * Project scope (P2/T2-2) resolves a workspace-owned project and uses only its
 * visible `WorkspacePaper` filings. A missing/foreign project is a 404; an
 * empty project is a deterministic empty result. It never falls back to
 * workspace-wide retrieval and never widens paper visibility.
 */

export const RETRIEVAL_SCOPES = ["paper", "workspace", "project"] as const;
export type RetrievalScope = (typeof RETRIEVAL_SCOPES)[number];

export const DEFAULT_RETRIEVAL_LIMIT = 10;
export const MAX_RETRIEVAL_LIMIT = 50;
export const RETRIEVAL_MAX_WORKSPACE_PAPERS = 25;
export const RETRIEVAL_MAX_CHUNKS_PER_PAPER = 20;
export const RETRIEVAL_MAX_CANDIDATES = 400;
export const RETRIEVAL_MAX_DENSE_CANDIDATES = 24;
const RETRIEVAL_CHUNK_CHARS = 4_000;
const RETRIEVAL_CHUNK_OVERLAP = 200;

export class RetrievalError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string
  ) {
    super(message);
    this.name = "RetrievalError";
  }
}

export type RetrievalEmbedder = {
  embedBatch(texts: readonly string[]): Promise<number[][]>;
};

export type RetrievalDependencies = {
  /** Inject for tests; default resolves the workspace's external provider. */
  getEmbedder?: (workspaceId: string) => Promise<RetrievalEmbedder | null>;
};

export type RetrievalItem = {
  chunkId: string;
  paperId: string;
  paperTitle: string;
  chunkIndex: number;
  text: string;
  score: number;
  charStart: number | null;
  charEnd: number | null;
  retrieval: "lexical" | "hybrid";
};

export type RetrievalResult = {
  scope: RetrievalScope;
  scopeId: string | null;
  query: string;
  mode: "lexical" | "hybrid";
  degraded: string | null;
  limit: number;
  paperCount: number;
  chunkCount: number;
  items: RetrievalItem[];
};

type PaperRef = { id: string; title: string };

type Candidate = {
  chunkId: string;
  paperId: string;
  paperTitle: string;
  chunkIndex: number;
  text: string;
  charStart: number | null;
  charEnd: number | null;
};

type ScoredCandidate = Candidate & { score: number };

function stableChunkId(paperId: string, index: number, text: string): string {
  return createHash("sha256")
    .update(`${paperId}:${index}:${text}`)
    .digest("hex")
    .slice(0, 32);
}

function normalizeForChunking(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").trim();
}

/** Deterministic chunks with offsets inside the normalized cached text. */
function chunkWithOffsets(
  paperId: string,
  text: string
): Array<Omit<Candidate, "paperId" | "paperTitle">> {
  const normalized = normalizeForChunking(text);
  const chunks = chunkText(normalized, {
    maxChars: RETRIEVAL_CHUNK_CHARS,
    overlap: RETRIEVAL_CHUNK_OVERLAP,
    maxChunks: RETRIEVAL_MAX_CHUNKS_PER_PAPER
  });
  let cursor = 0;
  return chunks.map((chunk, index) => {
    const found = normalized.indexOf(chunk, cursor);
    const start = found >= 0 ? found : null;
    if (start !== null) cursor = start + chunk.length;
    return {
      chunkId: stableChunkId(paperId, index, chunk),
      chunkIndex: index,
      text: chunk,
      charStart: start,
      charEnd: start === null ? null : start + chunk.length
    };
  });
}

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/**
 * Query tokenization for lexical scoring. Latin/number words are kept whole;
 * CJK runs are expanded to individual characters because those languages do
 * not use spaces. Empty/one-character Latin tokens are ignored to avoid noise.
 */
export function tokenizeRetrievalQuery(query: string): string[] {
  const normalized = query.normalize("NFKC").toLowerCase();
  const parts = normalized.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const tokens = new Set<string>();
  for (const part of parts) {
    if (CJK.test(part)) {
      for (const character of part) tokens.add(character);
    } else if (part.length >= 2) {
      tokens.add(part);
    }
  }
  return [...tokens];
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let index = 0;
  while (index <= haystack.length - needle.length) {
    const found = haystack.indexOf(needle, index);
    if (found < 0) break;
    count += 1;
    index = found + needle.length;
  }
  return count;
}

/** Deterministic lexical score: term frequency + exact phrase bonus. */
export function scoreRetrievalChunk(text: string, query: string): number {
  const lowerText = text.toLowerCase();
  const normalizedQuery = query.normalize("NFKC").trim().toLowerCase();
  if (normalizedQuery === "") return 0;

  let score = 0;
  for (const token of tokenizeRetrievalQuery(normalizedQuery)) {
    const count = countOccurrences(lowerText, token);
    if (count > 0) score += Math.log(1 + count);
  }
  if (normalizedQuery.length >= 2 && lowerText.includes(normalizedQuery)) {
    score += 2;
  }
  return score;
}

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let aNorm = 0;
  let bNorm = 0;
  for (let index = 0; index < a.length; index += 1) {
    const left = a[index]!;
    const right = b[index]!;
    dot += left * right;
    aNorm += left * left;
    bNorm += right * right;
  }
  if (aNorm === 0 || bNorm === 0) return 0;
  return dot / Math.sqrt(aNorm * bNorm);
}

export function reciprocalRankFusion(lexicalRank: number, denseRank: number | null): number {
  const lexical = 1 / (60 + lexicalRank);
  const dense = denseRank === null ? 0 : 1 / (60 + denseRank);
  return lexical + dense;
}

function clampLimit(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return DEFAULT_RETRIEVAL_LIMIT;
  return Math.min(Math.max(Math.trunc(value), 1), MAX_RETRIEVAL_LIMIT);
}

async function assertActiveMember(
  db: PrismaClient,
  workspaceId: string,
  viewerId: string
): Promise<void> {
  const membership = await db.workspaceMembership.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: viewerId } },
    select: { status: true, workspace: { select: { deletedAt: true } } }
  });
  if (
    !membership ||
    membership.status !== "ACTIVE" ||
    membership.workspace.deletedAt !== null
  ) {
    throw new RetrievalError("Workspace not found", 404, "WORKSPACE_NOT_FOUND");
  }
}

async function resolvePaperScope(
  db: PrismaClient,
  workspaceId: string,
  viewerId: string,
  paperId: string
): Promise<PaperRef[]> {
  const paper = await db.paper.findUnique({
    where: { id: paperId },
    select: { id: true, title: true }
  });
  if (!paper) {
    throw new RetrievalError("Paper not found", 404, "PAPER_NOT_FOUND");
  }

  // Reuse the application's single paper-access predicate instead of
  // duplicating saved/digest/shared channels in a second place.
  if (!(await canAccessPaperForUser(viewerId, workspaceId, paperId, db))) {
    // 404 rather than 403: no existence oracle for another tenant/private paper.
    throw new RetrievalError("Paper not found", 404, "PAPER_NOT_FOUND");
  }
  return [paper];
}

async function resolveProjectScope(
  db: PrismaClient,
  workspaceId: string,
  viewerId: string,
  projectId: string
): Promise<PaperRef[]> {
  // The project lookup is workspace-qualified, so a cross-workspace id is
  // indistinguishable from a missing one and never falls back to workspace
  // scope. Only visible WorkspacePaper rows filed in this project are returned.
  const resolved = await getProjectPaperRefs(db, {
    workspaceId,
    projectId,
    viewerId,
    limit: RETRIEVAL_MAX_WORKSPACE_PAPERS
  });
  if (!resolved) {
    throw new RetrievalError("Project not found", 404, "PROJECT_NOT_FOUND");
  }
  return resolved.papers;
}

async function resolveWorkspaceScope(
  db: PrismaClient,
  workspaceId: string,
  viewerId: string
): Promise<PaperRef[]> {
  const rows = await db.workspacePaper.findMany({
    where: {
      workspaceId,
      state: "visible",
      libraryResource: { is: libraryResourceReadScopeWhere(viewerId) }
    },
    select: { paperId: true, paper: { select: { title: true } } },
    orderBy: [{ createdAt: "desc" }, { paperId: "asc" }],
    take: RETRIEVAL_MAX_WORKSPACE_PAPERS
  });
  return rows.map((row) => ({ id: row.paperId, title: row.paper.title }));
}

async function loadCandidates(
  db: PrismaClient,
  workspaceId: string,
  papers: readonly PaperRef[]
): Promise<Candidate[]> {
  if (papers.length === 0) return [];
  const extracts = await db.paperFileExtract.findMany({
    where: {
      ownerWorkspaceId: workspaceId,
      paperId: { in: papers.map((paper) => paper.id) }
    },
    select: { paperId: true, textContent: true }
  });
  const byPaper = new Map(extracts.map((row) => [row.paperId, row.textContent]));
  const candidates: Candidate[] = [];
  for (const paper of papers) {
    const text = byPaper.get(paper.id);
    if (!text?.trim()) continue;
    for (const chunk of chunkWithOffsets(paper.id, text)) {
      candidates.push({ ...chunk, paperId: paper.id, paperTitle: paper.title });
      if (candidates.length >= RETRIEVAL_MAX_CANDIDATES) return candidates;
    }
  }
  return candidates;
}

function rankLexical(candidates: readonly Candidate[], query: string): ScoredCandidate[] {
  return candidates
    .map((candidate) => ({
      ...candidate,
      score: scoreRetrievalChunk(candidate.text, query)
    }))
    .filter((candidate) => candidate.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.paperId.localeCompare(b.paperId) ||
        a.chunkIndex - b.chunkIndex ||
        a.chunkId.localeCompare(b.chunkId)
    );
}

function validateVectors(
  vectors: unknown,
  expectedCount: number
): number[][] | null {
  if (!Array.isArray(vectors) || vectors.length !== expectedCount) return null;
  let dimensions: number | null = null;
  const validated: number[][] = [];
  for (const vector of vectors) {
    if (!Array.isArray(vector) || vector.length === 0) return null;
    if (dimensions === null) dimensions = vector.length;
    if (vector.length !== dimensions) return null;
    for (const component of vector) {
      if (typeof component !== "number" || !Number.isFinite(component)) return null;
    }
    validated.push(vector as number[]);
  }
  return validated;
}

async function defaultEmbedder(
  workspaceId: string,
  db: PrismaClient
): Promise<RetrievalEmbedder | null> {
  try {
    const config = await resolveEmbeddingConfig(workspaceId, db);
    const client = createEmbeddingClient(config);
    return {
      embedBatch: (texts) => client.embedBatch([...texts])
    };
  } catch {
    return null;
  }
}

function emptyResult(
  scope: RetrievalScope,
  scopeId: string | null,
  query: string,
  limit: number,
  paperCount = 0,
  chunkCount = 0,
  degraded: string | null = null
): RetrievalResult {
  return {
    scope,
    scopeId,
    query,
    mode: "lexical",
    degraded,
    limit,
    paperCount,
    chunkCount,
    items: []
  };
}

export async function retrieve(
  params: {
    workspaceId: string;
    viewerId: string;
    scope: RetrievalScope;
    scopeId?: string | null;
    query: string;
    limit?: number | undefined;
  },
  db: PrismaClient = prisma,
  dependencies: RetrievalDependencies = {}
): Promise<RetrievalResult> {
  const query = params.query.trim();
  const limit = clampLimit(params.limit);
  const scopeId = params.scopeId?.trim() || null;

  if (query.length > 2_000) {
    throw new RetrievalError("Query is too long.", 400, "INVALID_INPUT");
  }
  if (scopeId && scopeId.length > 200) {
    throw new RetrievalError("Invalid scope id.", 400, "INVALID_INPUT");
  }

  if (params.scope === "paper" && !scopeId) {
    throw new RetrievalError("Paper scope requires scopeId.", 400, "INVALID_INPUT");
  }
  if (params.scope === "project" && !scopeId) {
    throw new RetrievalError("Project scope requires scopeId.", 400, "INVALID_INPUT");
  }

  await assertActiveMember(db, params.workspaceId, params.viewerId);

  if (query === "") {
    return emptyResult(params.scope, scopeId, query, limit);
  }

  const papers =
    params.scope === "paper"
      ? await resolvePaperScope(db, params.workspaceId, params.viewerId, scopeId!)
      : params.scope === "project"
        ? await resolveProjectScope(db, params.workspaceId, params.viewerId, scopeId!)
        : await resolveWorkspaceScope(db, params.workspaceId, params.viewerId);

  if (papers.length === 0) {
    return emptyResult(params.scope, scopeId, query, limit);
  }

  const candidates = await loadCandidates(db, params.workspaceId, papers);
  if (candidates.length === 0) {
    return emptyResult(params.scope, scopeId, query, limit, papers.length, 0);
  }

  const lexical = rankLexical(candidates, query);
  if (lexical.length === 0) {
    return emptyResult(params.scope, scopeId, query, limit, papers.length, candidates.length);
  }

  const lexicalTop = lexical.slice(0, limit).map((candidate) => ({
    ...candidate,
    retrieval: "lexical" as const
  }));

  const getEmbedder =
    dependencies.getEmbedder ?? ((workspaceId: string) => defaultEmbedder(workspaceId, db));
  let embedder: RetrievalEmbedder | null = null;
  try {
    embedder = await getEmbedder(params.workspaceId);
  } catch {
    embedder = null;
  }
  if (!embedder) {
    return {
      scope: params.scope,
      scopeId,
      query,
      mode: "lexical",
      degraded: "embeddings-unavailable",
      limit,
      paperCount: papers.length,
      chunkCount: candidates.length,
      items: lexicalTop
    };
  }

  const densePool = lexical.slice(0, RETRIEVAL_MAX_DENSE_CANDIDATES);
  let denseVectors: number[][] | null = null;
  try {
    const raw = await embedder.embedBatch([query, ...densePool.map((candidate) => candidate.text)]);
    denseVectors = validateVectors(raw, densePool.length + 1);
  } catch {
    denseVectors = null;
  }
  if (!denseVectors) {
    return {
      scope: params.scope,
      scopeId,
      query,
      mode: "lexical",
      degraded: "embedding-failed",
      limit,
      paperCount: papers.length,
      chunkCount: candidates.length,
      items: lexicalTop
    };
  }

  const queryVector = denseVectors[0]!;
  const denseRanked = densePool
    .map((candidate, index) => ({
      candidate,
      similarity: cosineSimilarity(queryVector, denseVectors![index + 1]!)
    }))
    .sort(
      (a, b) =>
        b.similarity - a.similarity ||
        a.candidate.paperId.localeCompare(b.candidate.paperId) ||
        a.candidate.chunkIndex - b.candidate.chunkIndex ||
        a.candidate.chunkId.localeCompare(b.candidate.chunkId)
    );
  const denseRank = new Map(
    denseRanked.map((row, index) => [row.candidate.chunkId, index] as const)
  );
  const lexicalRank = new Map(
    lexical.map((candidate, index) => [candidate.chunkId, index] as const)
  );

  const fused = candidates
    .map((candidate) => {
      const lexicalPosition = lexicalRank.get(candidate.chunkId);
      if (lexicalPosition === undefined) return null;
      return {
        ...candidate,
        retrieval: "hybrid" as const,
        score: reciprocalRankFusion(
          lexicalPosition,
          denseRank.get(candidate.chunkId) ?? null
        )
      };
    })
    .filter((candidate): candidate is ScoredCandidate & { retrieval: "hybrid" } => candidate !== null)
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.paperId.localeCompare(b.paperId) ||
        a.chunkIndex - b.chunkIndex ||
        a.chunkId.localeCompare(b.chunkId)
    )
    .slice(0, limit);

  return {
    scope: params.scope,
    scopeId,
    query,
    mode: "hybrid",
    degraded: null,
    limit,
    paperCount: papers.length,
    chunkCount: candidates.length,
    items: fused
  };
}

export function retrievalErrorResponse(error: unknown): Response {
  if (error instanceof RetrievalError) {
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  }
  throw error;
}
