/**
 * T3-7/M4 — Reciprocal Rank Fusion over independent canonical candidate lists.
 *
 * RRF consumes rank only. Lexical and dense raw scores are never compared,
 * normalized or added. A candidate present in both lists contributes both
 * terms; a candidate present in one list contributes one term.
 *
 * M4 makes the ordering cursor-stable:
 *   - string tie-breaks use code-point comparison, not locale-dependent
 *     `localeCompare`;
 *   - the per-paper cap is applied to the full fused list before a cursor is
 *     applied, so page 2 sees the same cap decisions as page 1;
 *   - a cursor is a keyset position in this exact ordering.
 */

import type { RetrievalCursorKey } from "./cursor";
import type { CanonicalChunk } from "./canonical";
import { RETRIEVAL_V2_RRF_K } from "./types";

export type FusedRetrievalCandidate = {
  chunk: CanonicalChunk;
  /** 0-based internal ranks; null when the chunk came from one channel only. */
  lexicalRank: number | null;
  denseRank: number | null;
  retrieval: "lexical" | "dense" | "both";
  score: number;
};

function dedupe(list: readonly string[]): string[] {
  const seen = new Set<string>();
  const output: string[] = [];
  for (const id of list) {
    if (seen.has(id)) continue;
    seen.add(id);
    output.push(id);
  }
  return output;
}

/** Locale-independent string ordering for a reproducible cursor key. */
export function compareRetrievalStrings(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

export function reciprocalRankFusionScore(ranks: readonly number[]): number {
  return ranks.reduce((sum, rank) => sum + 1 / (RETRIEVAL_V2_RRF_K + rank), 0);
}

/**
 * The canonical fused ordering: RRF score desc, paperId asc, pageNumber asc,
 * ord asc, chunkId asc. The cursor key is exactly this tuple.
 */
export function compareFusedCandidateOrder(
  left: FusedRetrievalCandidate,
  right: FusedRetrievalCandidate
): number {
  if (left.score !== right.score) return right.score - left.score;
  return (
    compareRetrievalStrings(left.chunk.paperId, right.chunk.paperId) ||
    left.chunk.pageNumber - right.chunk.pageNumber ||
    left.chunk.ord - right.chunk.ord ||
    compareRetrievalStrings(left.chunk.id, right.chunk.id)
  );
}

export function fusedCandidateCursorKey(candidate: FusedRetrievalCandidate): RetrievalCursorKey {
  return {
    score: candidate.score,
    paperId: candidate.chunk.paperId,
    pageNumber: candidate.chunk.pageNumber,
    ord: candidate.chunk.ord,
    chunkId: candidate.chunk.id
  };
}

/**
 * Compare a candidate to a cursor key using the same tuple as the sort.
 * Negative means the candidate sorts before the cursor; positive means after.
 */
export function compareFusedCandidateToCursor(
  candidate: FusedRetrievalCandidate,
  cursor: RetrievalCursorKey
): number {
  if (candidate.score !== cursor.score) return cursor.score - candidate.score;
  return (
    compareRetrievalStrings(candidate.chunk.paperId, cursor.paperId) ||
    candidate.chunk.pageNumber - cursor.pageNumber ||
    candidate.chunk.ord - cursor.ord ||
    compareRetrievalStrings(candidate.chunk.id, cursor.chunkId)
  );
}

export function fuseRetrievalCandidates(input: {
  lexical: readonly string[];
  dense: readonly string[];
  chunks: ReadonlyMap<string, CanonicalChunk>;
  limit: number;
  perPaperCap?: number;
  /** Return only candidates strictly after this keyset position. */
  after?: RetrievalCursorKey;
}): FusedRetrievalCandidate[] {
  const lexical = dedupe(input.lexical);
  const dense = dedupe(input.dense);
  const lexicalRank = new Map(lexical.map((id, index) => [id, index] as const));
  const denseRank = new Map(dense.map((id, index) => [id, index] as const));

  const ids = new Set<string>([...lexical, ...dense]);
  const fused: FusedRetrievalCandidate[] = [];
  for (const id of ids) {
    const chunk = input.chunks.get(id);
    if (!chunk) continue;
    const lexicalPosition = lexicalRank.get(id) ?? null;
    const densePosition = denseRank.get(id) ?? null;
    const ranks: number[] = [];
    if (lexicalPosition !== null) ranks.push(lexicalPosition);
    if (densePosition !== null) ranks.push(densePosition);
    fused.push({
      chunk,
      lexicalRank: lexicalPosition,
      denseRank: densePosition,
      retrieval:
        lexicalPosition !== null && densePosition !== null
          ? "both"
          : lexicalPosition !== null
            ? "lexical"
            : "dense",
      score: reciprocalRankFusionScore(ranks)
    });
  }

  fused.sort(compareFusedCandidateOrder);

  // The cap is a property of the full ordered list, not of a page. Applying it
  // before the cursor keeps page boundaries stable.
  const cap = Math.max(1, input.perPaperCap ?? Number.MAX_SAFE_INTEGER);
  const perPaper = new Map<string, number>();
  const capped: FusedRetrievalCandidate[] = [];
  for (const candidate of fused) {
    const used = perPaper.get(candidate.chunk.paperId) ?? 0;
    if (used >= cap) continue;
    perPaper.set(candidate.chunk.paperId, used + 1);
    capped.push(candidate);
  }

  const after = input.after;
  const window = after
    ? capped.filter((candidate) => compareFusedCandidateToCursor(candidate, after) > 0)
    : capped;

  return window.slice(0, Math.max(1, input.limit));
}
