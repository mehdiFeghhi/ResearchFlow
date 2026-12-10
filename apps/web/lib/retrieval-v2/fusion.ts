/**
 * T3-7 — Reciprocal Rank Fusion over independent canonical candidate lists.
 *
 * RRF consumes rank only. Lexical and dense raw scores are never compared,
 * normalized or added. A candidate present in both lists contributes both
 * terms; a candidate present in one list contributes one term.
 */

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

export function reciprocalRankFusionScore(ranks: readonly number[]): number {
  return ranks.reduce((sum, rank) => sum + 1 / (RETRIEVAL_V2_RRF_K + rank), 0);
}

export function fuseRetrievalCandidates(input: {
  lexical: readonly string[];
  dense: readonly string[];
  chunks: ReadonlyMap<string, CanonicalChunk>;
  limit: number;
  perPaperCap?: number;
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

  fused.sort(
    (left, right) =>
      right.score - left.score ||
      left.chunk.paperId.localeCompare(right.chunk.paperId) ||
      left.chunk.pageNumber - right.chunk.pageNumber ||
      left.chunk.ord - right.chunk.ord ||
      left.chunk.id.localeCompare(right.chunk.id)
  );

  const cap = Math.max(1, input.perPaperCap ?? Number.MAX_SAFE_INTEGER);
  const perPaper = new Map<string, number>();
  const capped: FusedRetrievalCandidate[] = [];
  for (const candidate of fused) {
    const used = perPaper.get(candidate.chunk.paperId) ?? 0;
    if (used >= cap) continue;
    perPaper.set(candidate.chunk.paperId, used + 1);
    capped.push(candidate);
    if (capped.length >= Math.max(1, input.limit)) break;
  }
  return capped;
}
