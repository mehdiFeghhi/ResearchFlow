/**
 * P2-T05 — validation of model-proposed Topic classification.
 *
 * The model receives canonical Topic ids and paths, and may return:
 *   - ids of existing workspace Topics it wants to reuse;
 *   - names for genuinely new ROOT topics.
 *
 * This module is pure. It never trusts an id or name from the model: unknown
 * ids are discarded, names go through the same normalization as the legacy
 * backfill, and a name that already identifies a canonical candidate reuses
 * that candidate instead of creating a duplicate.
 */

import { normalizeTopicName, type TopicNameRejectionReason } from "./topic-backfill";

export interface CanonicalTopicCandidate {
  id: string;
  name: string;
  /** Root-to-topic display path, e.g. "LLM Serving / KV Cache". */
  path: string;
}

export interface CanonicalTopicAssignment {
  topicIds: string[];
  /** New root display names; the server still resolves/reuses them atomically. */
  newTopicNames: string[];
}

export interface TopicClassificationRejection {
  unknownTopicIds: string[];
  invalidNewTopicNames: Array<{ value: string; reason: TopicNameRejectionReason }>;
}

export interface ParsedTopicClassification extends CanonicalTopicAssignment {
  rejection: TopicClassificationRejection;
}

export const MAX_CLASSIFIED_TOPICS = 3;

function uniqueStrings(values: readonly string[]): string[] {
  return [...new Set(values)];
}

/**
 * Validates one parsed JSON payload. Missing/extra fields are ignored; an empty
 * result is valid but callers normally fall back to source keywords.
 */
export function parseTopicClassification(
  raw: unknown,
  candidates: readonly CanonicalTopicCandidate[],
  options: { maxTopics?: number } = {}
): ParsedTopicClassification {
  const maxTopics = Math.max(1, Math.trunc(options.maxTopics ?? MAX_CLASSIFIED_TOPICS));
  const candidateById = new Map(candidates.map((candidate) => [candidate.id, candidate] as const));
  const candidateByName = new Map<string, CanonicalTopicCandidate>();
  for (const candidate of candidates) {
    const normalized = normalizeTopicName(candidate.name);
    if (normalized.ok && !candidateByName.has(normalized.value.identity)) {
      candidateByName.set(normalized.value.identity, candidate);
    }
  }

  const record = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rawIds = Array.isArray(record.topicIds)
    ? record.topicIds.filter((value): value is string => typeof value === "string")
    : [];
  const rawNames = Array.isArray(record.newTopicNames)
    ? record.newTopicNames
    : [];

  const topicIds: string[] = [];
  const unknownTopicIds: string[] = [];
  for (const id of uniqueStrings(rawIds)) {
    if (!candidateById.has(id)) {
      unknownTopicIds.push(id);
      continue;
    }
    if (topicIds.length + 1 > maxTopics) break;
    if (!topicIds.includes(id)) topicIds.push(id);
  }

  const newTopicNames: string[] = [];
  const invalidNewTopicNames: TopicClassificationRejection["invalidNewTopicNames"] = [];
  const seenIdentities = new Set(
    topicIds
      .map((id) => candidateById.get(id))
      .filter((candidate): candidate is CanonicalTopicCandidate => candidate !== undefined)
      .map((candidate) => normalizeTopicName(candidate.name))
      .filter((normalized) => normalized.ok)
      .map((normalized) => normalized.value.identity)
  );

  for (const value of rawNames) {
    if (topicIds.length + newTopicNames.length >= maxTopics) break;
    const normalized = normalizeTopicName(value);
    if (!normalized.ok) {
      invalidNewTopicNames.push({
        value: typeof value === "string" ? value : String(value),
        reason: normalized.reason
      });
      continue;
    }
    const identity = normalized.value.identity;
    if (seenIdentities.has(identity)) continue;

    const existing = candidateByName.get(identity);
    if (existing) {
      if (!topicIds.includes(existing.id) && topicIds.length + newTopicNames.length < maxTopics) {
        topicIds.push(existing.id);
        seenIdentities.add(identity);
      }
      continue;
    }

    seenIdentities.add(identity);
    newTopicNames.push(normalized.value.displayName);
  }

  return {
    topicIds,
    newTopicNames,
    rejection: { unknownTopicIds, invalidNewTopicNames }
  };
}
