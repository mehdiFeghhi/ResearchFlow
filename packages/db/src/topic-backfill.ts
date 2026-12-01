/**
 * P2-T02 — deterministic, idempotent legacy-topic backfill.
 *
 * Reads (never writes) the three legacy `String[]` sources and projects them
 * into the canonical workspace hierarchy:
 *
 *   ResearchPreferences.topics   → root Topic
 *   ResearchPreferences.keywords → root Topic
 *   WorkspacePaper.tags          → root Topic + WorkspacePaperTopic
 *
 * Design guarantees:
 *
 *  - Workspace isolation: every row is created with the workspace that owned
 *    the legacy value. The engine never derives ownership from a user, a paper
 *    title or a session. Preferences whose workspace no longer exists are
 *    reported and skipped.
 *  - Idempotency: the canonical identity is `lower(displayName)` (enforced by
 *    the P2-T01 partial unique index) and the slug is deterministic. Inserts
 *    use `ON CONFLICT DO NOTHING` and associations use the composite primary
 *    key, so a re-run creates no additional logical rows.
 *  - Concurrency: each batch runs in one transaction holding a per-workspace
 *    PostgreSQL advisory lock. A second backfill (or a future writer using the
 *    same lock) cannot create a second logical topic.
 *  - Bounded memory: workspaces and papers are read with keyset pagination;
 *    preferences and tags are processed in batches. No query loads the whole
 *    corpus.
 *  - Preservation: the legacy arrays are only selected, never updated. No row
 *    is deleted, no parent is invented, and archived topics are reused rather
 *    than resurrected.
 *  - Auditability: a per-workspace report counts every source, creation,
 *    reuse, association and rejection. Rejected values are reported with a
 *    bounded preview so the preserved legacy row can be inspected.
 */

import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import {
  normalizeTopicName,
  previewLegacyValue,
  topicSlugCandidate,
  type NormalizedTopicName,
  type TopicNameRejectionReason
} from "@paper-viewer/core/topic-backfill";

export const DEFAULT_TOPIC_BACKFILL_BATCH_SIZE = 100;
export const MAX_TOPIC_BACKFILL_BATCH_SIZE = 500;
const WORKSPACE_PAGE_SIZE = 50;
const ASSOCIATION_INSERT_CHUNK = 1_000;
const MAX_REJECTED_SAMPLES = 50;
const MAX_SLUG_ATTEMPTS = 100;

type Database = PrismaClient | Prisma.TransactionClient;

interface TopicRow {
  id: string;
  name: string;
  slug: string;
}

interface PaperRow {
  id: string;
  paperId: string;
  /**
   * Raw PostgreSQL arrays can contain NULL elements even though the Prisma
   * schema declares `String[]`. Reading through raw SQL preserves that fact so
   * a malformed legacy value is reported instead of aborting the batch.
   */
  tags: Array<string | null>;
}

interface PreferenceRow {
  topics: Array<string | null>;
  keywords: Array<string | null>;
}

export type TopicBackfillSource =
  | "preferences.topics"
  | "preferences.keywords"
  | "papers.tags";

export interface TopicBackfillSourceReport {
  /** Raw legacy entries scanned, including duplicates and malformed values. */
  entries: number;
  /** Entries with a usable normalized name. */
  accepted: number;
  /** Entries rejected as empty, non-string, too long or invalid Unicode. */
  rejected: number;
  /** Canonical topics created by this run. */
  createdTopics: number;
  /** Existing canonical topics reused by this run. */
  reusedTopics: number;
}

export interface TopicBackfillPaperTagReport extends TopicBackfillSourceReport {
  /** WorkspacePaper rows scanned, including rows with no tags. */
  papers: number;
  associationsCreated: number;
  associationsExisting: number;
}

export interface TopicBackfillRejection {
  source: TopicBackfillSource;
  reason: TopicNameRejectionReason;
  preview: string;
}

export interface TopicBackfillWorkspaceReport {
  workspaceId: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  preferencesTopics: TopicBackfillSourceReport;
  preferencesKeywords: TopicBackfillSourceReport;
  paperTags: TopicBackfillPaperTagReport;
  rejected: TopicBackfillRejection[];
  rejectedTruncated: boolean;
}

export interface TopicBackfillFailure {
  workspaceId: string | null;
  message: string;
}

export interface TopicBackfillTotals {
  topicsCreated: number;
  topicsReused: number;
  paperTagAssociationsCreated: number;
  paperTagAssociationsExisting: number;
  legacyEntriesRejected: number;
  papersScanned: number;
}

export interface TopicBackfillReport {
  event: "topic_backfill_report";
  schemaVersion: 1;
  dryRun: boolean;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  batchSize: number;
  workspacesScanned: number;
  workspacesProcessed: number;
  workspacesFailed: number;
  orphanPreferences: {
    count: number;
    sampleWorkspaceIds: string[];
  };
  orphanWorkspacePapers: number;
  totals: TopicBackfillTotals;
  workspaces: TopicBackfillWorkspaceReport[];
  failures: TopicBackfillFailure[];
  /** The migration is additive: this report never authorises legacy deletion. */
  legacyPreserved: true;
}

export type TopicBackfillProgress =
  | {
      event: "workspace_start";
      workspaceId: string;
      index: number;
    }
  | {
      event: "workspace_phase";
      workspaceId: string;
      phase: TopicBackfillSource;
      processed: number;
      createdTopics: number;
    }
  | {
      event: "workspace_done";
      workspaceId: string;
      report: TopicBackfillWorkspaceReport;
    }
  | {
      event: "workspace_failed";
      workspaceId: string;
      message: string;
    };

export interface TopicBackfillOptions {
  /** Report what would happen without persisting anything. */
  dryRun?: boolean;
  /** Restrict the run to one workspace. */
  workspaceId?: string;
  /** Papers / preference entries per batch. Clamped to 1…500. */
  batchSize?: number;
  onProgress?: (event: TopicBackfillProgress) => void;
}

interface SourceCounts {
  entries: number;
  accepted: number;
  rejected: number;
  createdTopics: number;
  reusedTopics: number;
}

interface PaperPageCounts extends SourceCounts {
  papers: number;
  associationsCreated: number;
  associationsExisting: number;
}

interface ResolvedTopic {
  topic: TopicRow;
  created: boolean;
}

function emptySourceCounts(): SourceCounts {
  return { entries: 0, accepted: 0, rejected: 0, createdTopics: 0, reusedTopics: 0 };
}

function emptyPaperCounts(): PaperPageCounts {
  return {
    ...emptySourceCounts(),
    papers: 0,
    associationsCreated: 0,
    associationsExisting: 0
  };
}

function addSourceCounts(target: SourceCounts, delta: SourceCounts): void {
  target.entries += delta.entries;
  target.accepted += delta.accepted;
  target.rejected += delta.rejected;
  target.createdTopics += delta.createdTopics;
  target.reusedTopics += delta.reusedTopics;
}

function addPaperCounts(target: PaperPageCounts, delta: PaperPageCounts): void {
  addSourceCounts(target, delta);
  target.papers += delta.papers;
  target.associationsCreated += delta.associationsCreated;
  target.associationsExisting += delta.associationsExisting;
}

function toSourceReport(counts: SourceCounts): TopicBackfillSourceReport {
  return { ...counts };
}

function toPaperReport(counts: PaperPageCounts): TopicBackfillPaperTagReport {
  return { ...counts };
}

function chunk<T>(values: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }
  return chunks;
}

function transactionTimeout(batchSize: number): number {
  return Math.min(300_000, Math.max(30_000, batchSize * 1_500));
}

async function acquireWorkspaceLock(db: Database, workspaceId: string): Promise<void> {
  // hashtext() gives every workspace a stable 32-bit key. Hash collisions only
  // cause two unrelated workspaces to serialise; they never change ownership.
  // The void result is cast to text because Prisma cannot deserialize `void`.
  await db.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))::text AS "lock"`;
}

async function findRootTopicByIdentity(
  db: Database,
  workspaceId: string,
  displayName: string
): Promise<TopicRow | null> {
  const rows = await db.$queryRaw<TopicRow[]>`
    SELECT "id", "name", "slug"
    FROM "Topic"
    WHERE "workspaceId" = ${workspaceId}
      AND "parentId" IS NULL
      AND lower("name") = lower(${displayName})
    LIMIT 1
  `;
  return rows[0] ?? null;
}

async function findTopicBySlug(
  db: Database,
  workspaceId: string,
  slug: string
): Promise<TopicRow | null> {
  const rows = await db.$queryRaw<TopicRow[]>`
    SELECT "id", "name", "slug"
    FROM "Topic"
    WHERE "workspaceId" = ${workspaceId}
      AND "slug" = ${slug}
    LIMIT 1
  `;
  return rows[0] ?? null;
}

async function insertRootTopic(
  db: Database,
  workspaceId: string,
  value: NormalizedTopicName,
  slug: string
): Promise<TopicRow | null> {
  const rows = await db.$queryRaw<TopicRow[]>`
    INSERT INTO "Topic" (
      "id", "workspaceId", "parentId", "name", "slug", "description",
      "sortOrder", "depth", "archivedAt", "createdById", "createdAt", "updatedAt"
    )
    VALUES (
      ${randomUUID()}, ${workspaceId}, NULL, ${value.displayName}, ${slug}, NULL,
      0, 0, NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    )
    ON CONFLICT DO NOTHING
    RETURNING "id", "name", "slug"
  `;
  return rows[0] ?? null;
}

/**
 * Resolver used inside one locked write transaction. The transaction is the
 * correctness boundary: the advisory lock prevents two cooperative writers,
 * and `ON CONFLICT DO NOTHING` still protects against an uncooperative insert.
 */
function createTransactionalTopicResolver(
  db: Database,
  workspaceId: string
): (value: NormalizedTopicName) => Promise<ResolvedTopic> {
  const byIdentity = new Map<string, TopicRow>();

  return async (value: NormalizedTopicName): Promise<ResolvedTopic> => {
    const cached = byIdentity.get(value.identity);
    if (cached) {
      return { topic: cached, created: false };
    }

    const existing = await findRootTopicByIdentity(db, workspaceId, value.displayName);
    if (existing) {
      byIdentity.set(value.identity, existing);
      return { topic: existing, created: false };
    }

    for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt += 1) {
      const slug = topicSlugCandidate(value.identity, attempt);
      const inserted = await insertRootTopic(db, workspaceId, value, slug);
      if (inserted) {
        byIdentity.set(value.identity, inserted);
        return { topic: inserted, created: true };
      }

      // No row returned means at least one unique constraint matched. The name
      // index is the canonical identity, so prefer an existing name even when
      // an older writer chose a different slug for it.
      const byName = await findRootTopicByIdentity(db, workspaceId, value.displayName);
      if (byName) {
        byIdentity.set(value.identity, byName);
        return { topic: byName, created: false };
      }

      // Otherwise the deterministic slug is owned by a different identity
      // (a genuine hash collision or an operator-created topic). Try the next
      // deterministic candidate.
      const bySlug = await findTopicBySlug(db, workspaceId, slug);
      if (!bySlug) {
        throw new Error(
          `Could not resolve topic "${value.displayName}" in workspace ${workspaceId} without a conflicting row.`
        );
      }
    }

    throw new Error(
      `Exhausted ${MAX_SLUG_ATTEMPTS} deterministic slug candidates for "${value.displayName}" in workspace ${workspaceId}.`
    );
  };
}

/**
 * Read-only resolver for dry runs. It remembers every planned topic for the
 * whole workspace, so duplicate values in later batches are reported as reuse
 * rather than as repeated creations.
 */
class DryRunTopicPlanner {
  private readonly byIdentity = new Map<string, TopicRow>();
  private readonly slugOwners = new Map<string, string>();

  constructor(
    private readonly db: PrismaClient,
    private readonly workspaceId: string
  ) {}

  async ensure(value: NormalizedTopicName): Promise<ResolvedTopic> {
    const cached = this.byIdentity.get(value.identity);
    if (cached) {
      return { topic: cached, created: false };
    }

    const existing = await findRootTopicByIdentity(this.db, this.workspaceId, value.displayName);
    if (existing) {
      this.remember(existing, value.identity);
      return { topic: existing, created: false };
    }

    for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt += 1) {
      const slug = topicSlugCandidate(value.identity, attempt);
      const owner = this.slugOwners.get(slug);
      if (owner !== undefined) {
        if (owner === value.identity) {
          // Should be unreachable because byIdentity is checked first.
          throw new Error(`Dry-run planner lost identity ${value.identity}.`);
        }
        continue;
      }

      const existingSlug = await findTopicBySlug(this.db, this.workspaceId, slug);
      if (existingSlug) {
        this.slugOwners.set(slug, existingSlug.name.toLowerCase());
        continue;
      }

      const planned: TopicRow = {
        id: `dry-run:${this.workspaceId}:${slug}`,
        name: value.displayName,
        slug
      };
      this.remember(planned, value.identity);
      return { topic: planned, created: true };
    }

    throw new Error(
      `Exhausted ${MAX_SLUG_ATTEMPTS} deterministic slug candidates for "${value.displayName}" in workspace ${this.workspaceId}.`
    );
  }

  private remember(topic: TopicRow, identity: string): void {
    this.byIdentity.set(identity, topic);
    this.slugOwners.set(topic.slug, identity);
  }
}

function recordRejection(
  source: TopicBackfillSource,
  raw: unknown,
  reason: TopicNameRejectionReason,
  rejected: TopicBackfillRejection[],
  rejectedTruncated: { value: boolean }
): void {
  if (rejected.length < MAX_REJECTED_SAMPLES) {
    rejected.push({ source, reason, preview: previewLegacyValue(raw) });
  } else {
    rejectedTruncated.value = true;
  }
}

async function processPreferenceBatchActual(
  db: PrismaClient,
  workspaceId: string,
  source: TopicBackfillSource,
  values: readonly unknown[],
  batchSize: number
): Promise<{ counts: SourceCounts; rejected: TopicBackfillRejection[]; rejectedTruncated: boolean }> {
  const rejected: TopicBackfillRejection[] = [];
  const rejectedTruncated = { value: false };

  const counts = await db.$transaction(
    async (tx) => {
      await acquireWorkspaceLock(tx, workspaceId);
      const resolve = createTransactionalTopicResolver(tx, workspaceId);
      const local = emptySourceCounts();

      for (const raw of values) {
        local.entries += 1;
        const normalized = normalizeTopicName(raw);
        if (!normalized.ok) {
          local.rejected += 1;
          recordRejection(source, raw, normalized.reason, rejected, rejectedTruncated);
          continue;
        }
        local.accepted += 1;
        const resolved = await resolve(normalized.value);
        if (resolved.created) {
          local.createdTopics += 1;
        } else {
          local.reusedTopics += 1;
        }
      }

      return local;
    },
    { maxWait: 10_000, timeout: transactionTimeout(batchSize) }
  );

  return { counts, rejected, rejectedTruncated: rejectedTruncated.value };
}

async function processPreferenceBatchDryRun(
  planner: DryRunTopicPlanner,
  source: TopicBackfillSource,
  values: readonly unknown[]
): Promise<{ counts: SourceCounts; rejected: TopicBackfillRejection[]; rejectedTruncated: boolean }> {
  const rejected: TopicBackfillRejection[] = [];
  const rejectedTruncated = { value: false };
  const local = emptySourceCounts();

  for (const raw of values) {
    local.entries += 1;
    const normalized = normalizeTopicName(raw);
    if (!normalized.ok) {
      local.rejected += 1;
      recordRejection(source, raw, normalized.reason, rejected, rejectedTruncated);
      continue;
    }
    local.accepted += 1;
    const resolved = await planner.ensure(normalized.value);
    if (resolved.created) {
      local.createdTopics += 1;
    } else {
      local.reusedTopics += 1;
    }
  }

  return { counts: local, rejected, rejectedTruncated: rejectedTruncated.value };
}

async function processPaperPageActual(
  db: PrismaClient,
  workspaceId: string,
  papers: readonly PaperRow[],
  batchSize: number
): Promise<{ counts: PaperPageCounts; rejected: TopicBackfillRejection[]; rejectedTruncated: boolean }> {
  const rejected: TopicBackfillRejection[] = [];
  const rejectedTruncated = { value: false };

  const counts = await db.$transaction(
    async (tx) => {
      await acquireWorkspaceLock(tx, workspaceId);
      const resolve = createTransactionalTopicResolver(tx, workspaceId);
      const local = emptyPaperCounts();
      local.papers = papers.length;

      const links: Array<{ workspaceId: string; paperId: string; topicId: string }> = [];

      for (const paper of papers) {
        const seenOnPaper = new Set<string>();

        for (const rawTag of paper.tags) {
          local.entries += 1;
          const normalized = normalizeTopicName(rawTag);
          if (!normalized.ok) {
            local.rejected += 1;
            recordRejection("papers.tags", rawTag, normalized.reason, rejected, rejectedTruncated);
            continue;
          }
          local.accepted += 1;

          // A paper gets at most one link to one canonical topic, even when
          // its legacy tags repeat the same normalized value.
          if (seenOnPaper.has(normalized.value.identity)) {
            continue;
          }
          seenOnPaper.add(normalized.value.identity);

          const resolved = await resolve(normalized.value);
          if (resolved.created) {
            local.createdTopics += 1;
          } else {
            local.reusedTopics += 1;
          }

          links.push({
            workspaceId,
            paperId: paper.paperId,
            topicId: resolved.topic.id
          });
        }
      }

      let createdLinks = 0;
      for (const linkChunk of chunk(links, ASSOCIATION_INSERT_CHUNK)) {
        const inserted = await tx.workspacePaperTopic.createMany({
          data: linkChunk,
          skipDuplicates: true
        });
        createdLinks += inserted.count;
      }

      local.associationsCreated = createdLinks;
      local.associationsExisting = links.length - createdLinks;
      return local;
    },
    { maxWait: 10_000, timeout: transactionTimeout(batchSize) }
  );

  return { counts, rejected, rejectedTruncated: rejectedTruncated.value };
}

async function processPaperPageDryRun(
  db: PrismaClient,
  planner: DryRunTopicPlanner,
  workspaceId: string,
  papers: readonly PaperRow[]
): Promise<{ counts: PaperPageCounts; rejected: TopicBackfillRejection[]; rejectedTruncated: boolean }> {
  const rejected: TopicBackfillRejection[] = [];
  const rejectedTruncated = { value: false };
  const local = emptyPaperCounts();
  local.papers = papers.length;

  const links: Array<{ paperId: string; topicId: string }> = [];

  for (const paper of papers) {
    const seenOnPaper = new Set<string>();

    for (const rawTag of paper.tags) {
      local.entries += 1;
      const normalized = normalizeTopicName(rawTag);
      if (!normalized.ok) {
        local.rejected += 1;
        recordRejection("papers.tags", rawTag, normalized.reason, rejected, rejectedTruncated);
        continue;
      }
      local.accepted += 1;

      if (seenOnPaper.has(normalized.value.identity)) {
        continue;
      }
      seenOnPaper.add(normalized.value.identity);

      const resolved = await planner.ensure(normalized.value);
      if (resolved.created) {
        local.createdTopics += 1;
      } else {
        local.reusedTopics += 1;
      }

      links.push({ paperId: paper.paperId, topicId: resolved.topic.id });
    }
  }

  const existing = await db.workspacePaperTopic.findMany({
    where: {
      workspaceId,
      paperId: { in: papers.map((paper) => paper.paperId) }
    },
    select: { paperId: true, topicId: true }
  });
  const existingKeys = new Set(existing.map((link) => `${link.paperId}\u0000${link.topicId}`));

  for (const link of links) {
    if (existingKeys.has(`${link.paperId}\u0000${link.topicId}`)) {
      local.associationsExisting += 1;
    } else {
      local.associationsCreated += 1;
    }
  }

  return { counts: local, rejected, rejectedTruncated: rejectedTruncated.value };
}

async function* listWorkspaceIds(
  db: PrismaClient,
  workspaceId: string | undefined
): AsyncGenerator<string> {
  if (workspaceId !== undefined) {
    const workspace = await db.workspace.findUnique({
      where: { id: workspaceId },
      select: { id: true }
    });
    if (!workspace) {
      throw new Error(`Workspace ${workspaceId} does not exist.`);
    }
    yield workspace.id;
    return;
  }

  let cursor: { id: string } | undefined;
  while (true) {
    const page = await db.workspace.findMany({
      select: { id: true },
      orderBy: { id: "asc" },
      take: WORKSPACE_PAGE_SIZE,
      ...(cursor === undefined ? {} : { cursor, skip: 1 })
    });
    if (page.length === 0) {
      return;
    }
    for (const workspace of page) {
      yield workspace.id;
    }
    cursor = { id: page[page.length - 1]!.id };
    if (page.length < WORKSPACE_PAGE_SIZE) {
      return;
    }
  }
}

async function* listWorkspacePapers(
  db: PrismaClient,
  workspaceId: string,
  batchSize: number
): AsyncGenerator<PaperRow[]> {
  let cursor: string | null = null;
  while (true) {
    const page: PaperRow[] =
      cursor === null
        ? await db.$queryRaw<PaperRow[]>`
            SELECT "id", "paperId", "tags"
            FROM "WorkspacePaper"
            WHERE "workspaceId" = ${workspaceId}
            ORDER BY "id" ASC
            LIMIT ${batchSize}
          `
        : await db.$queryRaw<PaperRow[]>`
            SELECT "id", "paperId", "tags"
            FROM "WorkspacePaper"
            WHERE "workspaceId" = ${workspaceId}
              AND "id" > ${cursor}
            ORDER BY "id" ASC
            LIMIT ${batchSize}
          `;
    if (page.length === 0) {
      return;
    }
    yield page;
    cursor = page[page.length - 1]!.id;
    if (page.length < batchSize) {
      return;
    }
  }
}

async function countOrphans(db: PrismaClient): Promise<{
  preferences: number;
  preferenceSample: string[];
  workspacePapers: number;
}> {
  const preferenceCount = await db.$queryRaw<Array<{ count: bigint }>>`
    SELECT count(*)::bigint AS "count"
    FROM "ResearchPreferences" p
    LEFT JOIN "Workspace" w ON w.id = p."workspaceId"
    WHERE w.id IS NULL
  `;
  const preferenceSample = await db.$queryRaw<Array<{ workspaceId: string }>>`
    SELECT p."workspaceId"
    FROM "ResearchPreferences" p
    LEFT JOIN "Workspace" w ON w.id = p."workspaceId"
    WHERE w.id IS NULL
    ORDER BY p."workspaceId" ASC
    LIMIT 20
  `;
  const paperCount = await db.$queryRaw<Array<{ count: bigint }>>`
    SELECT count(*)::bigint AS "count"
    FROM "WorkspacePaper" wp
    LEFT JOIN "Workspace" w ON w.id = wp."workspaceId"
    WHERE w.id IS NULL
  `;

  return {
    preferences: Number(preferenceCount[0]?.count ?? 0n),
    preferenceSample: preferenceSample.map((row) => row.workspaceId),
    workspacePapers: Number(paperCount[0]?.count ?? 0n)
  };
}

function sumTotals(workspaces: readonly TopicBackfillWorkspaceReport[]): TopicBackfillTotals {
  const totals: TopicBackfillTotals = {
    topicsCreated: 0,
    topicsReused: 0,
    paperTagAssociationsCreated: 0,
    paperTagAssociationsExisting: 0,
    legacyEntriesRejected: 0,
    papersScanned: 0
  };

  for (const workspace of workspaces) {
    totals.topicsCreated +=
      workspace.preferencesTopics.createdTopics +
      workspace.preferencesKeywords.createdTopics +
      workspace.paperTags.createdTopics;
    totals.topicsReused +=
      workspace.preferencesTopics.reusedTopics +
      workspace.preferencesKeywords.reusedTopics +
      workspace.paperTags.reusedTopics;
    totals.paperTagAssociationsCreated += workspace.paperTags.associationsCreated;
    totals.paperTagAssociationsExisting += workspace.paperTags.associationsExisting;
    totals.legacyEntriesRejected +=
      workspace.preferencesTopics.rejected +
      workspace.preferencesKeywords.rejected +
      workspace.paperTags.rejected;
    totals.papersScanned += workspace.paperTags.papers;
  }

  return totals;
}

async function processWorkspace(
  db: PrismaClient,
  workspaceId: string,
  options: {
    dryRun: boolean;
    batchSize: number;
    onProgress?: (event: TopicBackfillProgress) => void;
  }
): Promise<TopicBackfillWorkspaceReport> {
  const startedAt = new Date();
  const rejected: TopicBackfillRejection[] = [];
  const rejectedTruncated = { value: false };
  const preferencesTopics = emptySourceCounts();
  const preferencesKeywords = emptySourceCounts();
  const paperTags = emptyPaperCounts();
  const planner = options.dryRun ? new DryRunTopicPlanner(db, workspaceId) : null;

  const preferencesRows = await db.$queryRaw<PreferenceRow[]>`
    SELECT "topics", "keywords"
    FROM "ResearchPreferences"
    WHERE "workspaceId" = ${workspaceId}
    LIMIT 1
  `;
  const preferences = preferencesRows[0];

  const sourceValues: Array<{
    source: TopicBackfillSource;
    values: readonly unknown[];
    target: SourceCounts;
  }> = [
    {
      source: "preferences.topics",
      values: preferences?.topics ?? [],
      target: preferencesTopics
    },
    {
      source: "preferences.keywords",
      values: preferences?.keywords ?? [],
      target: preferencesKeywords
    }
  ];

  for (const { source, values, target } of sourceValues) {
    for (const valuesChunk of chunk(values, options.batchSize)) {
      const result =
        planner === null
          ? await processPreferenceBatchActual(
              db,
              workspaceId,
              source,
              valuesChunk,
              options.batchSize
            )
          : await processPreferenceBatchDryRun(planner, source, valuesChunk);

      addSourceCounts(target, result.counts);
      if (result.rejectedTruncated) {
        rejectedTruncated.value = true;
      }
      for (const rejection of result.rejected) {
        if (rejected.length < MAX_REJECTED_SAMPLES) {
          rejected.push(rejection);
        } else {
          rejectedTruncated.value = true;
        }
      }

      options.onProgress?.({
        event: "workspace_phase",
        workspaceId,
        phase: source,
        processed: target.entries,
        createdTopics: target.createdTopics
      });
    }
  }

  for await (const papers of listWorkspacePapers(db, workspaceId, options.batchSize)) {
    const result =
      planner === null
        ? await processPaperPageActual(db, workspaceId, papers, options.batchSize)
        : await processPaperPageDryRun(db, planner, workspaceId, papers);

    addPaperCounts(paperTags, result.counts);
    if (result.rejectedTruncated) {
      rejectedTruncated.value = true;
    }
    for (const rejection of result.rejected) {
      if (rejected.length < MAX_REJECTED_SAMPLES) {
        rejected.push(rejection);
      } else {
        rejectedTruncated.value = true;
      }
    }

    options.onProgress?.({
      event: "workspace_phase",
      workspaceId,
      phase: "papers.tags",
      processed: paperTags.papers,
      createdTopics: paperTags.createdTopics
    });
  }

  const finishedAt = new Date();
  return {
    workspaceId,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    durationMs: finishedAt.getTime() - startedAt.getTime(),
    preferencesTopics: toSourceReport(preferencesTopics),
    preferencesKeywords: toSourceReport(preferencesKeywords),
    paperTags: toPaperReport(paperTags),
    rejected,
    rejectedTruncated: rejectedTruncated.value
  };
}

/**
 * Runs the backfill. By default it is a dry run: pass `dryRun: false` to write.
 * A failure in one workspace is recorded and the remaining workspaces continue;
 * the caller decides the process exit code from `failures`.
 */
export async function runTopicBackfill(
  db: PrismaClient,
  options: TopicBackfillOptions = {}
): Promise<TopicBackfillReport> {
  const startedAt = new Date();
  const dryRun = options.dryRun ?? true;
  const batchSize =
    options.batchSize === undefined
      ? DEFAULT_TOPIC_BACKFILL_BATCH_SIZE
      : Math.min(MAX_TOPIC_BACKFILL_BATCH_SIZE, Math.max(1, Math.trunc(options.batchSize)));

  if (!Number.isFinite(batchSize) || batchSize < 1) {
    throw new Error("batchSize must be a positive integer.");
  }

  const orphans = await countOrphans(db);
  const workspaces: TopicBackfillWorkspaceReport[] = [];
  const failures: TopicBackfillFailure[] = [];
  let scanned = 0;
  let processed = 0;

  for await (const workspaceId of listWorkspaceIds(db, options.workspaceId)) {
    scanned += 1;
    options.onProgress?.({ event: "workspace_start", workspaceId, index: scanned });

    try {
      const report = await processWorkspace(db, workspaceId, {
        dryRun,
        batchSize,
        ...(options.onProgress === undefined ? {} : { onProgress: options.onProgress })
      });
      workspaces.push(report);
      processed += 1;
      options.onProgress?.({ event: "workspace_done", workspaceId, report });
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      failures.push({ workspaceId, message });
      options.onProgress?.({ event: "workspace_failed", workspaceId, message });
    }
  }

  const finishedAt = new Date();
  return {
    event: "topic_backfill_report",
    schemaVersion: 1,
    dryRun,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    durationMs: finishedAt.getTime() - startedAt.getTime(),
    batchSize,
    workspacesScanned: scanned,
    workspacesProcessed: processed,
    workspacesFailed: failures.length,
    orphanPreferences: {
      count: orphans.preferences,
      sampleWorkspaceIds: orphans.preferenceSample
    },
    orphanWorkspacePapers: orphans.workspacePapers,
    totals: sumTotals(workspaces),
    workspaces,
    failures,
    legacyPreserved: true
  };
}
