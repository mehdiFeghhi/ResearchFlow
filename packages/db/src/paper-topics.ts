/**
 * P2-T05 — canonical paper-topic dual-write.
 *
 * Every write path that still updates `WorkspacePaper.tags` must also write the
 * canonical `WorkspacePaperTopic` rows. This module owns that projection so
 * upload, ingest, save and digest analysis cannot drift into different rules.
 *
 * Legacy tags remain a compatibility projection: they contain canonical topic
 * names (bounded to the historical three tags), while canonical links keep the
 * stable Topic ids. Topic creation/reuse happens under the same per-workspace
 * advisory lock as the P2-T02 backfill and P2-T03 structural writes.
 */

import type { Prisma, PrismaClient } from "@prisma/client";
import {
  normalizeTopicName,
  topicSlugCandidate,
  type NormalizedTopicName
} from "@paper-viewer/core/topic-backfill";

const MAX_SLUG_ATTEMPTS = 100;
export const DEFAULT_MAX_LEGACY_TOPIC_TAGS = 3;

type Database = PrismaClient | Prisma.TransactionClient;

export type PaperTopicSyncMode = "replace" | "fill";

export interface SyncPaperTopicsParams {
  workspaceId: string;
  paperId: string;
  actorId?: string | null;
  /** Existing canonical topic ids (must belong to the workspace and be active). */
  topicIds?: readonly string[];
  /** Suggested new ROOT topic names; existing identities are reused. */
  newTopicNames?: readonly string[];
  /** `replace` rewrites the legacy tag projection; `fill` only fills empty tags. */
  mode?: PaperTopicSyncMode;
  /** Maximum number of canonical links to resolve from this request. */
  maxTopics?: number;
  maxTags?: number;
}

export interface SyncPaperTopicsResult {
  topicIds: string[];
  legacyTags: string[];
  createdTopicIds: string[];
}

interface TopicRow {
  id: string;
  name: string;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

async function acquireWorkspaceLock(tx: Prisma.TransactionClient, workspaceId: string): Promise<void> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))::text AS "lock"`;
}

/** Any existing topic with this canonical identity, preferring roots and active rows. */
async function findTopicByIdentity(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  displayName: string
): Promise<TopicRow | null> {
  const rows = await tx.$queryRaw<TopicRow[]>`
    SELECT "id", "name"
    FROM "Topic"
    WHERE "workspaceId" = ${workspaceId}
      AND lower("name") = lower(${displayName})
    ORDER BY ("parentId" IS NULL) DESC, ("archivedAt" IS NULL) DESC, "depth" ASC, "id" ASC
    LIMIT 1
  `;
  return rows[0] ?? null;
}

async function resolveRootTopic(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  actorId: string | null,
  value: NormalizedTopicName
): Promise<{ topic: TopicRow; created: boolean }> {
  // Reuse any existing identity (including an archived root); P2-T05 never
  // resurrects a topic merely because a classifier mentioned it.
  const existing = await findTopicByIdentity(tx, workspaceId, value.displayName);
  if (existing) {
    return { topic: existing, created: false };
  }

  for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt += 1) {
    const slug = topicSlugCandidate(value.identity, attempt);
    try {
      const created = await tx.topic.create({
        data: {
          workspaceId,
          parentId: null,
          name: value.displayName,
          slug,
          depth: 0,
          sortOrder: 0,
          createdById: actorId
        },
        select: { id: true, name: true }
      });
      return { topic: created, created: true };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;

      // Another writer may have created the same canonical identity. Reuse it.
      const byName = await findTopicByIdentity(tx, workspaceId, value.displayName);
      if (byName) return { topic: byName, created: false };

      // Otherwise the deterministic slug belongs to a different identity; try
      // the next candidate. A genuine collision is vanishingly unlikely.
    }
  }

  throw new Error(
    `Could not resolve a canonical topic for "${value.displayName}" in workspace ${workspaceId}.`
  );
}

async function resolveTopics(
  tx: Prisma.TransactionClient,
  params: SyncPaperTopicsParams
): Promise<{ topicIds: string[]; createdTopicIds: string[] }> {
  const maxTopics = Math.max(
    1,
    Math.trunc(params.maxTopics ?? DEFAULT_MAX_LEGACY_TOPIC_TAGS)
  );
  const createdTopicIds: string[] = [];
  const resolved: string[] = [];

  const requestedIds = [...new Set(params.topicIds ?? [])];
  if (requestedIds.length > 0) {
    const rows = await tx.topic.findMany({
      where: {
        workspaceId: params.workspaceId,
        id: { in: requestedIds },
        archivedAt: null
      },
      select: { id: true }
    });
    const allowed = new Set(rows.map((row) => row.id));
    for (const id of requestedIds) {
      if (allowed.has(id) && !resolved.includes(id) && resolved.length < maxTopics) {
        resolved.push(id);
      }
    }
  }

  const seenNames = new Set<string>();
  for (const rawName of params.newTopicNames ?? []) {
    if (resolved.length >= maxTopics) break;
    const normalized = normalizeTopicName(rawName);
    if (!normalized.ok || seenNames.has(normalized.value.identity)) continue;
    seenNames.add(normalized.value.identity);
    const { topic, created } = await resolveRootTopic(
      tx,
      params.workspaceId,
      params.actorId ?? null,
      normalized.value
    );
    if (!resolved.includes(topic.id)) resolved.push(topic.id);
    if (created) createdTopicIds.push(topic.id);
  }

  return { topicIds: resolved, createdTopicIds };
}

async function legacyTagsForPaper(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  paperId: string,
  maxTags: number
): Promise<string[]> {
  const links = await tx.workspacePaperTopic.findMany({
    where: { workspaceId, paperId },
    select: { topic: { select: { name: true } } }
  });
  const unique = new Map<string, string>();
  for (const link of links) {
    const identity = link.topic.name.toLowerCase();
    if (!unique.has(identity)) unique.set(identity, link.topic.name);
  }
  return [...unique.values()]
    .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))
    .slice(0, maxTags);
}

/**
 * Write links and the legacy tag projection inside the caller's transaction.
 * The caller may already hold the workspace lock; PostgreSQL advisory xact
 * locks are re-entrant for the same session/key.
 */
export async function syncPaperTopicsInTransaction(
  tx: Prisma.TransactionClient,
  params: SyncPaperTopicsParams
): Promise<SyncPaperTopicsResult> {
  await acquireWorkspaceLock(tx, params.workspaceId);

  const workspacePaper = await tx.workspacePaper.findUnique({
    where: {
      workspaceId_paperId: { workspaceId: params.workspaceId, paperId: params.paperId }
    },
    select: { id: true, tags: true }
  });
  if (!workspacePaper) {
    throw new Error(`Paper ${params.paperId} is not in workspace ${params.workspaceId}.`);
  }

  const { topicIds, createdTopicIds } = await resolveTopics(tx, params);
  if (topicIds.length > 0) {
    await tx.workspacePaperTopic.createMany({
      data: topicIds.map((topicId) => ({
        workspaceId: params.workspaceId,
        paperId: params.paperId,
        topicId,
        createdById: params.actorId ?? null
      })),
      skipDuplicates: true
    });
  }

  const maxTags = Math.max(1, Math.trunc(params.maxTags ?? DEFAULT_MAX_LEGACY_TOPIC_TAGS));
  const mode = params.mode ?? "replace";
  let legacyTags = workspacePaper.tags;
  if (mode === "replace" || legacyTags.length === 0) {
    const projected = await legacyTagsForPaper(tx, params.workspaceId, params.paperId, maxTags);
    if (projected.length > 0) {
      await tx.workspacePaper.update({
        where: { id: workspacePaper.id },
        data: { tags: projected }
      });
      legacyTags = projected;
    }
  }

  return { topicIds, legacyTags, createdTopicIds };
}

/** Standalone wrapper for callers that do not already own a transaction. */
export async function syncPaperTopics(
  db: PrismaClient,
  params: SyncPaperTopicsParams
): Promise<SyncPaperTopicsResult> {
  return db.$transaction((tx) => syncPaperTopicsInTransaction(tx, params));
}
