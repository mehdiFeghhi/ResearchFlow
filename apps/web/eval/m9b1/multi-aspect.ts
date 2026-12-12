/**
 * M9-B.2 — evaluation-only multi-aspect experiment.
 *
 * M9-B.1 reported weak multi-source recall. This module implements the
 * "decompose a synthesis question into aspects and fuse the ranked lists"
 * hypothesis so it can be measured on the real corpus. The measurement
 * (M9-B2-EVALUATION.json, mode `hybrid_multi_aspect`) showed that decomposition
 * does **not** improve multi-source recall: it displaces strong whole-question
 * results and adds noise (0.641 vs 0.667 at K=8). It is therefore NOT wired
 * into the Agent; the evidence tool keeps a single canonical retrieval and the
 * supported fix is the synthesis-aware evidence window.
 *
 * This file exists so the negative result stays reproducible. It is not a
 * production code path.
 */

import { retrieveCanonicalV2 } from "../../lib/retrieval-v2/service";
import type { RetrievalV2Result, RetrievalV2ResultItem } from "../../lib/retrieval-v2/types";
import type { RetrievalV2ServiceRequest } from "../../lib/retrieval-v2/service";
import { planLexicalQuery } from "@paper-viewer/core/lexical-query";
import type { RetrievalV2Db } from "../../lib/retrieval-v2/scope";

export const MAX_ASPECTS = 3;
const RRF_K = 60;

const SYNTHESIS_MARKERS = [
  "compare",
  "comparison",
  "contrast",
  "versus",
  " vs ",
  "differ",
  "difference",
  "across",
  "both",
  "respectively",
  "each",
  "مقایسه",
  "تفاوت",
  "در مقابل",
  "هر یک"
];

const SPLIT_PATTERN = /\s+(?:and|or|vs\.?|versus|و)\s+|[,;،؛]\s*/iu;

function contentTermCount(value: string): number {
  return planLexicalQuery(value).contentTerms.length;
}

export function planEvidenceQueries(query: string): string[] {
  const normalized = query.trim();
  if (normalized.length === 0) return [query];
  const lower = ` ${normalized.toLowerCase()} `;
  if (!SYNTHESIS_MARKERS.some((marker) => lower.includes(marker))) return [normalized];

  const parts = normalized
    .split(SPLIT_PATTERN)
    .map((part) => part.trim())
    .filter((part) => contentTermCount(part) > 0);
  if (parts.length < 2) return [normalized];

  const cleaned = parts.map((part) =>
    part.replace(/^(?:compare|contrast|مقایسه(?:\s+کنید)?)\s+/iu, "").trim()
  );
  const usable = cleaned.filter((part) => contentTermCount(part) > 0);
  if (usable.length < 2) return [normalized];

  const aspects: string[] = [];
  const seen = new Set<string>([normalized.toLowerCase()]);
  for (const part of usable) {
    const key = part.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    aspects.push(part);
    if (aspects.length >= MAX_ASPECTS - 1) break;
  }
  return [normalized, ...aspects].slice(0, MAX_ASPECTS);
}

export function mergeAspectResults(
  lists: readonly RetrievalV2Result[],
  limit: number
): RetrievalV2ResultItem[] {
  const fused = new Map<
    string,
    { item: RetrievalV2ResultItem; score: number; appearances: number; firstRank: number }
  >();
  for (const list of lists) {
    list.items.forEach((item, index) => {
      const rank = index + 1;
      const existing = fused.get(item.chunkId);
      if (existing) {
        existing.score += 1 / (RRF_K + rank);
        existing.appearances += 1;
        existing.firstRank = Math.min(existing.firstRank, rank);
      } else {
        fused.set(item.chunkId, {
          item,
          score: 1 / (RRF_K + rank),
          appearances: 1,
          firstRank: rank
        });
      }
    });
  }
  return [...fused.values()]
    .sort(
      (left, right) =>
        right.score - left.score ||
        right.appearances - left.appearances ||
        left.firstRank - right.firstRank ||
        (left.item.chunkId < right.item.chunkId ? -1 : left.item.chunkId > right.item.chunkId ? 1 : 0)
    )
    .slice(0, limit)
    .map((entry) => entry.item);
}

export async function retrieveEvidenceMultiAspect(input: {
  request: RetrievalV2ServiceRequest;
  db: RetrievalV2Db;
  limit: number;
}): Promise<{ queries: string[]; items: RetrievalV2ResultItem[]; primary: RetrievalV2Result }> {
  const queries = planEvidenceQueries(input.request.query);
  const results: RetrievalV2Result[] = [];
  const primary = await retrieveCanonicalV2(input.request, input.db);
  results.push(primary);
  for (const aspect of queries.slice(1)) {
    try {
      results.push(
        await retrieveCanonicalV2({ ...input.request, query: aspect, cursor: null }, input.db)
      );
    } catch {
      // secondary aspects are best-effort; the primary result still stands.
    }
  }
  return {
    queries,
    items: results.length === 1 ? primary.items.slice(0, input.limit) : mergeAspectResults(results, input.limit),
    primary
  };
}
