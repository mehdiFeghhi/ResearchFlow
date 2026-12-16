/**
 * Paper-level semantic similarity.
 *
 * Reuses ResearchFlow's existing workspace embedding configuration and provider
 * adapter (`lib/embedding`) when available. The evidence explicitly records the
 * method/model so an embedding cosine is never confused with the lexical
 * fallback used when embeddings are unconfigured or fail.
 */

import type { PrismaClient } from "@prisma/client";
import {
  resolveEmbeddingConfig,
  type EmbeddingConfigDb
} from "../embedding/config";
import {
  createEmbeddingProvider,
  validateAndNormalizeVectors,
  type EmbeddingProviderAdapter
} from "../embedding/provider";
import type { EmbeddingRuntimeConfig } from "../embedding/types";
import { PROVIDER_SLUGS } from "./types";
import {
  cosineSimilarity,
  lexicalCosineSimilarity,
  paperTextForSimilarity,
  roundScore,
  upsertPaperRelationship
} from "./relationships";

export const EMBEDDING_SIMILARITY_THRESHOLD = 0.65;
export const LEXICAL_SIMILARITY_THRESHOLD = 0.2;
export const MAX_SEMANTIC_NEIGHBORS = 8;

export type SemanticPaper = {
  readonly id: string;
  readonly title: string;
  readonly abstract: string | null;
};

export type SemanticDerivationResult = {
  readonly method: "embedding_cosine" | "lexical_term_cosine" | "skipped";
  readonly relationships: number;
  readonly failureCode: string | null;
};

export type SemanticDependencies = {
  readonly resolveRuntime?: (workspaceId: string) => Promise<EmbeddingRuntimeConfig>;
  readonly createProvider?: (runtime: EmbeddingRuntimeConfig) => EmbeddingProviderAdapter;
};

export async function deriveLexicalSemanticRelationships(
  db: PrismaClient,
  input: {
    focus: SemanticPaper;
    candidates: readonly SemanticPaper[];
    limit?: number;
    threshold?: number;
  }
): Promise<number> {
  const threshold = input.threshold ?? LEXICAL_SIMILARITY_THRESHOLD;
  const existingSemantic = await db.paperRelationship.findMany({
    where: {
      type: "SEMANTIC_SIMILARITY",
      OR: [{ sourcePaperId: input.focus.id }, { targetPaperId: input.focus.id }]
    },
    select: { sourcePaperId: true, targetPaperId: true }
  });
  const alreadyLinked = new Set(
    existingSemantic.map((row) =>
      row.sourcePaperId === input.focus.id ? row.targetPaperId : row.sourcePaperId
    )
  );
  const focusText = paperTextForSimilarity(input.focus.title, input.focus.abstract);
  const scored = input.candidates
    .filter((candidate) => candidate.id !== input.focus.id && !alreadyLinked.has(candidate.id))
    .map((candidate) => ({
      candidate,
      score: lexicalCosineSimilarity(
        focusText,
        paperTextForSimilarity(candidate.title, candidate.abstract)
      )
    }))
    .filter((entry) => entry.score >= threshold)
    .sort((a, b) => b.score - a.score)
    .slice(0, input.limit ?? MAX_SEMANTIC_NEIGHBORS);
  let count = 0;
  for (const entry of scored) {
    const ok = await upsertPaperRelationship(db, {
      sourcePaperId: input.focus.id,
      targetPaperId: entry.candidate.id,
      type: "SEMANTIC_SIMILARITY",
      score: roundScore(entry.score),
      sourceProvider: "internal",
      derivationMethod: "lexical_cosine",
      evidence: {
        method: "lexical_term_cosine",
        score: roundScore(entry.score),
        features: "title+abstract",
        threshold
      }
    });
    if (ok) count += 1;
  }
  return count;
}

function embeddingText(paper: SemanticPaper): string {
  return paperTextForSimilarity(paper.title, paper.abstract).slice(0, 8_000);
}

export async function deriveEmbeddingSemanticRelationships(
  db: PrismaClient,
  input: {
    workspaceId: string;
    focus: SemanticPaper;
    candidates: readonly SemanticPaper[];
    limit?: number;
    threshold?: number;
    dependencies?: SemanticDependencies;
  }
): Promise<SemanticDerivationResult> {
  const candidates = input.candidates.filter(
    (candidate) => candidate.id !== input.focus.id && embeddingText(candidate).length > 0
  );
  const focusText = embeddingText(input.focus);
  if (candidates.length === 0 || !focusText) {
    return { method: "skipped", relationships: 0, failureCode: "no_candidates" };
  }

  let runtime: EmbeddingRuntimeConfig;
  try {
    runtime = await (
      input.dependencies?.resolveRuntime ??
      ((workspaceId: string) =>
        resolveEmbeddingConfig(workspaceId, db as unknown as EmbeddingConfigDb))
    )(input.workspaceId);
  } catch {
    return {
      method: "skipped",
      relationships: 0,
      failureCode: "embeddings_not_configured"
    };
  }

  let vectors: number[][];
  try {
    const provider =
      input.dependencies?.createProvider?.(runtime) ??
      createEmbeddingProvider(runtime, { retryDelaysMs: [] });
    const raw = await provider.embedBatch([focusText, ...candidates.map(embeddingText)]);
    vectors = validateAndNormalizeVectors(raw, {
      expectedCount: candidates.length + 1,
      dimensions: runtime.dimensions,
      normalization: runtime.normalization
    });
  } catch {
    return { method: "skipped", relationships: 0, failureCode: "embedding_failed" };
  }

  const focusVector = vectors[0];
  if (!focusVector) {
    return { method: "skipped", relationships: 0, failureCode: "embedding_failed" };
  }
  const threshold = input.threshold ?? EMBEDDING_SIMILARITY_THRESHOLD;
  const scored = candidates
    .map((candidate, index) => ({
      candidate,
      score: cosineSimilarity(focusVector, vectors[index + 1] ?? [])
    }))
    .filter((entry) => entry.score >= threshold)
    .sort((a, b) => b.score - a.score)
    .slice(0, input.limit ?? MAX_SEMANTIC_NEIGHBORS);

  let relationships = 0;
  for (const entry of scored) {
    const ok = await upsertPaperRelationship(db, {
      sourcePaperId: input.focus.id,
      targetPaperId: entry.candidate.id,
      type: "SEMANTIC_SIMILARITY",
      score: roundScore(entry.score),
      sourceProvider: "workspace_embeddings",
      derivationMethod: "embedding_cosine",
      evidence: {
        method: "embedding_cosine",
        score: roundScore(entry.score),
        provider: runtime.provider,
        model: runtime.model,
        modelRevision: runtime.modelRevision,
        dimensions: runtime.dimensions,
        threshold
      }
    });
    if (ok) relationships += 1;
  }
  return { method: "embedding_cosine", relationships, failureCode: null };
}

/** Expand semantic neighbors using embeddings when possible, otherwise lexical. */
export async function expandSemanticRelationships(
  db: PrismaClient,
  input: {
    workspaceId: string;
    focus: SemanticPaper;
    candidates: readonly SemanticPaper[];
    dependencies?: SemanticDependencies;
  }
): Promise<SemanticDerivationResult> {
  const embedding = await deriveEmbeddingSemanticRelationships(db, input);
  if (embedding.method === "embedding_cosine") return embedding;
  const count = await deriveLexicalSemanticRelationships(db, {
    focus: input.focus,
    candidates: input.candidates
  });
  return {
    method: "lexical_term_cosine",
    relationships: count,
    failureCode: embedding.failureCode
  };
}

export const __test = { PROVIDER_SLUGS };
