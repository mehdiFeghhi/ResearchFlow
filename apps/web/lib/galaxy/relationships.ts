/**
 * Literature relationship engine.
 *
 * Direct citations are facts from a provider. Bibliographic coupling and
 * co-citation are derived from stored CITES edges using the actual shared
 * counts. Shared author/venue/topic links use exact normalized metadata overlap.
 * Semantic similarity is computed elsewhere from real embeddings or lexical
 * term vectors. No score is invented and every edge carries evidence.
 */

import type { PrismaClient } from "@prisma/client";
import { normalizeTitle } from "../paper-identity";

export const GALAXY_RELATIONSHIP_TYPES = [
  "CITES",
  "RELATED",
  "BIBLIOGRAPHIC_COUPLING",
  "CO_CITATION",
  "SEMANTIC_SIMILARITY",
  "SHARED_AUTHOR",
  "SHARED_TOPIC",
  "SHARED_VENUE"
] as const;

export type GalaxyRelationshipTypeValue = (typeof GALAXY_RELATIONSHIP_TYPES)[number];

export const SYMMETRIC_RELATIONSHIP_TYPES: ReadonlySet<GalaxyRelationshipTypeValue> = new Set([
  "RELATED",
  "BIBLIOGRAPHIC_COUPLING",
  "CO_CITATION",
  "SEMANTIC_SIMILARITY",
  "SHARED_AUTHOR",
  "SHARED_TOPIC",
  "SHARED_VENUE"
]);

export function isGalaxyRelationshipType(value: unknown): value is GalaxyRelationshipTypeValue {
  return typeof value === "string" && (GALAXY_RELATIONSHIP_TYPES as readonly string[]).includes(value);
}

export function canonicalRelationshipPair(
  sourcePaperId: string,
  targetPaperId: string,
  type: GalaxyRelationshipTypeValue | string
): { sourcePaperId: string; targetPaperId: string } {
  const symmetric =
    typeof type === "string" &&
    SYMMETRIC_RELATIONSHIP_TYPES.has(type as GalaxyRelationshipTypeValue);
  if (!symmetric) return { sourcePaperId, targetPaperId };
  return sourcePaperId <= targetPaperId
    ? { sourcePaperId, targetPaperId }
    : { sourcePaperId: targetPaperId, targetPaperId: sourcePaperId };
}

function normalizeKey(value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function deriveSharedAuthors(
  authorsA: readonly string[],
  authorsB: readonly string[]
): string[] {
  const byKey = new Map<string, string>();
  for (const author of authorsA) {
    const key = normalizeKey(author);
    if (key && !byKey.has(key)) byKey.set(key, author.trim());
  }
  const seen = new Set<string>();
  const shared: string[] = [];
  for (const author of authorsB) {
    const key = normalizeKey(author);
    if (!key || seen.has(key)) continue;
    const original = byKey.get(key);
    if (original) {
      shared.push(original);
      seen.add(key);
    }
  }
  return shared;
}

export function normalizeVenue(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const normalized = normalizeKey(value);
  return normalized.length > 0 ? normalized : null;
}

export function deriveSharedVenue(
  venueA: string | null | undefined,
  venueB: string | null | undefined
): string | null {
  if (!venueA || !venueB) return null;
  return normalizeVenue(venueA) === normalizeVenue(venueB) ? venueA.trim() : null;
}

export function deriveSharedTopics(
  topicsA: readonly string[],
  topicsB: readonly string[]
): string[] {
  const setB = new Set(topicsB.map(normalizeKey).filter(Boolean));
  const seen = new Set<string>();
  const shared: string[] = [];
  for (const topic of topicsA) {
    const key = normalizeKey(topic);
    if (!key || seen.has(key) || !setB.has(key)) continue;
    seen.add(key);
    shared.push(topic.trim());
  }
  return shared;
}

export type BibliographicCoupling = {
  sourcePaperId: string;
  targetPaperId: string;
  count: number;
  sharedReferences: string[];
};

/**
 * Input: map paperId -> set of cited paperIds (the paper's reference list).
 * Output: one entry per unordered pair that shares at least one reference.
 */
export function deriveBibliographicCoupling(
  referenceLists: ReadonlyMap<string, ReadonlySet<string>>
): BibliographicCoupling[] {
  const entries = [...referenceLists.entries()].sort(([a], [b]) => a.localeCompare(b));
  const out: BibliographicCoupling[] = [];
  for (let i = 0; i < entries.length; i += 1) {
    const [idA, refsA] = entries[i]!;
    for (let j = i + 1; j < entries.length; j += 1) {
      const [idB, refsB] = entries[j]!;
      const shared: string[] = [];
      for (const ref of refsA) {
        if (refsB.has(ref)) shared.push(ref);
      }
      if (shared.length > 0) {
        out.push({
          sourcePaperId: idA,
          targetPaperId: idB,
          count: shared.length,
          sharedReferences: shared.sort()
        });
      }
    }
  }
  return out;
}

export type CoCitation = {
  sourcePaperId: string;
  targetPaperId: string;
  count: number;
  citingPaperIds: string[];
};

/**
 * Input: map citingPaperId -> set of cited paperIds.
 * Output: one entry per unordered pair of cited papers that are co-cited by at
 * least one citing paper.
 */
export function deriveCoCitation(
  citationLists: ReadonlyMap<string, ReadonlySet<string>>
): CoCitation[] {
  const pairMap = new Map<string, { a: string; b: string; citing: Set<string> }>();
  for (const [citingId, citedSet] of citationLists) {
    const cited = [...citedSet].sort();
    for (let i = 0; i < cited.length; i += 1) {
      for (let j = i + 1; j < cited.length; j += 1) {
        const a = cited[i]!;
        const b = cited[j]!;
        if (a === b) continue;
        const key = `${a}\u0000${b}`;
        let entry = pairMap.get(key);
        if (!entry) {
          entry = { a, b, citing: new Set() };
          pairMap.set(key, entry);
        }
        entry.citing.add(citingId);
      }
    }
  }
  return [...pairMap.values()]
    .map((entry) => ({
      sourcePaperId: entry.a,
      targetPaperId: entry.b,
      count: entry.citing.size,
      citingPaperIds: [...entry.citing].sort()
    }))
    .sort((x, y) => x.sourcePaperId.localeCompare(y.sourcePaperId) || x.targetPaperId.localeCompare(y.targetPaperId));
}

export function roundScore(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const va = a[i]!;
    const vb = b[i]!;
    if (!Number.isFinite(va) || !Number.isFinite(vb)) return 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  if (normA === 0 || normB === 0) return 0;
  return Math.max(-1, Math.min(1, dot / (Math.sqrt(normA) * Math.sqrt(normB))));
}

const LEXICAL_STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "in", "into", "is", "it",
  "of", "on", "or", "that", "the", "their", "this", "to", "using", "via", "we", "with"
]);

export function lexicalTerms(text: string): Map<string, number> {
  const terms = new Map<string, number>();
  for (const token of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (token.length < 3 || LEXICAL_STOPWORDS.has(token)) continue;
    terms.set(token, (terms.get(token) ?? 0) + 1);
  }
  return terms;
}

/**
 * Real lexical term-frequency cosine similarity. Used only as an explicitly
 * labeled fallback when no embedding provider is configured; evidence records
 * the method so it is never presented as embedding semantic similarity.
 */
export function lexicalCosineSimilarity(textA: string, textB: string): number {
  const a = lexicalTerms(textA);
  const b = lexicalTerms(textB);
  if (a.size === 0 || b.size === 0) return 0;
  let dot = 0;
  for (const [term, countA] of a) {
    const countB = b.get(term);
    if (countB) dot += countA * countB;
  }
  let normA = 0;
  for (const count of a.values()) normA += count * count;
  let normB = 0;
  for (const count of b.values()) normB += count * count;
  return Math.max(0, Math.min(1, dot / (Math.sqrt(normA) * Math.sqrt(normB))));
}

export type RelationshipUpsertInput = {
  sourcePaperId: string;
  targetPaperId: string;
  type: GalaxyRelationshipTypeValue;
  score: number | null;
  sourceProvider: string;
  derivationMethod: string;
  evidence: Record<string, unknown>;
};

export async function upsertPaperRelationship(
  db: PrismaClient,
  input: RelationshipUpsertInput
): Promise<boolean> {
  if (input.sourcePaperId === input.targetPaperId) return false;
  const pair = canonicalRelationshipPair(input.sourcePaperId, input.targetPaperId, input.type);
  await db.paperRelationship.upsert({
    where: {
      sourcePaperId_targetPaperId_type: {
        sourcePaperId: pair.sourcePaperId,
        targetPaperId: pair.targetPaperId,
        type: input.type
      }
    },
    create: {
      sourcePaperId: pair.sourcePaperId,
      targetPaperId: pair.targetPaperId,
      type: input.type,
      score: input.score,
      sourceProvider: input.sourceProvider,
      derivationMethod: input.derivationMethod,
      evidence: input.evidence as never
    },
    update: {
      score: input.score,
      sourceProvider: input.sourceProvider,
      derivationMethod: input.derivationMethod,
      evidence: input.evidence as never,
      lastUpdatedAt: new Date()
    }
  });
  return true;
}

export type PaperMetadataLite = {
  id: string;
  authors: readonly string[];
  venue: string | null;
  topics?: readonly string[];
};

export async function deriveAndStoreSharedRelationships(
  db: PrismaClient,
  input: { focus: PaperMetadataLite; candidates: readonly PaperMetadataLite[] }
): Promise<number> {
  let count = 0;
  for (const candidate of input.candidates) {
    if (candidate.id === input.focus.id) continue;
    const sharedAuthors = deriveSharedAuthors(input.focus.authors, candidate.authors);
    if (sharedAuthors.length > 0) {
      const ok = await upsertPaperRelationship(db, {
        sourcePaperId: input.focus.id,
        targetPaperId: candidate.id,
        type: "SHARED_AUTHOR",
        score: sharedAuthors.length,
        sourceProvider: "internal",
        derivationMethod: "paper_metadata",
        evidence: { sharedAuthors, source: "canonical_paper_authors" }
      });
      if (ok) count += 1;
    }
    const sharedVenue = deriveSharedVenue(input.focus.venue, candidate.venue);
    if (sharedVenue) {
      const ok = await upsertPaperRelationship(db, {
        sourcePaperId: input.focus.id,
        targetPaperId: candidate.id,
        type: "SHARED_VENUE",
        score: null,
        sourceProvider: "internal",
        derivationMethod: "paper_metadata",
        evidence: { venue: sharedVenue, source: "canonical_paper_venue" }
      });
      if (ok) count += 1;
    }
    const sharedTopics = deriveSharedTopics(input.focus.topics ?? [], candidate.topics ?? []);
    if (sharedTopics.length > 0) {
      const ok = await upsertPaperRelationship(db, {
        sourcePaperId: input.focus.id,
        targetPaperId: candidate.id,
        type: "SHARED_TOPIC",
        score: sharedTopics.length,
        sourceProvider: "internal",
        derivationMethod: "paper_metadata",
        evidence: { sharedTopics, source: "provider_topics_and_keywords" }
      });
      if (ok) count += 1;
    }
  }
  return count;
}

export async function deriveCitationRelationshipsForPaperSet(
  db: PrismaClient,
  paperIds: readonly string[]
): Promise<{ bibliographicCoupling: number; coCitation: number }> {
  const ids = [...new Set(paperIds)].filter(Boolean);
  if (ids.length === 0) return { bibliographicCoupling: 0, coCitation: 0 };

  const [outgoing, incoming] = await Promise.all([
    db.paperRelationship.findMany({
      where: { type: "CITES", sourcePaperId: { in: ids } },
      select: { sourcePaperId: true, targetPaperId: true }
    }),
    db.paperRelationship.findMany({
      where: { type: "CITES", targetPaperId: { in: ids } },
      select: { sourcePaperId: true, targetPaperId: true }
    })
  ]);

  const referenceLists = new Map<string, Set<string>>();
  for (const row of outgoing) {
    let set = referenceLists.get(row.sourcePaperId);
    if (!set) {
      set = new Set();
      referenceLists.set(row.sourcePaperId, set);
    }
    set.add(row.targetPaperId);
  }
  const coupling = deriveBibliographicCoupling(referenceLists);
  let couplingCount = 0;
  for (const item of coupling) {
    const ok = await upsertPaperRelationship(db, {
      sourcePaperId: item.sourcePaperId,
      targetPaperId: item.targetPaperId,
      type: "BIBLIOGRAPHIC_COUPLING",
      score: item.count,
      sourceProvider: "derived",
      derivationMethod: "stored_citations",
      evidence: {
        sharedReferences: item.count,
        sampleReferencePaperIds: item.sharedReferences.slice(0, 5)
      }
    });
    if (ok) couplingCount += 1;
  }

  const idSet = new Set(ids);
  const citationLists = new Map<string, Set<string>>();
  for (const row of incoming) {
    // Only count citing papers' links among the studied set for deterministic
    // stored pairs; a citing paper outside the set still co-cites both.
    const targets = citationLists.get(row.sourcePaperId) ?? new Set<string>();
    if (idSet.has(row.targetPaperId)) targets.add(row.targetPaperId);
    citationLists.set(row.sourcePaperId, targets);
  }
  const cocitation = deriveCoCitation(citationLists);
  let coCitationCount = 0;
  for (const item of cocitation) {
    const ok = await upsertPaperRelationship(db, {
      sourcePaperId: item.sourcePaperId,
      targetPaperId: item.targetPaperId,
      type: "CO_CITATION",
      score: item.count,
      sourceProvider: "derived",
      derivationMethod: "stored_citations",
      evidence: {
        coCitedBy: item.count,
        sampleCitingPaperIds: item.citingPaperIds.slice(0, 5)
      }
    });
    if (ok) coCitationCount += 1;
  }

  return { bibliographicCoupling: couplingCount, coCitation: coCitationCount };
}

export function paperTextForSimilarity(title: string, abstract: string | null): string {
  return `${title ?? ""}\n${abstract ?? ""}`.trim();
}

export { normalizeTitle };
