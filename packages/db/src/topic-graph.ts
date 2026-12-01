/**
 * P2-T03 — workspace-scoped Topic graph data service.
 *
 * This module owns the domain/invariants and database work. HTTP routes only
 * resolve the authorized workspace, apply the role matrix from
 * `@paper-viewer/core/permissions`, validate request shapes and map errors.
 *
 * Boundaries:
 *   - `Topic.parentId` is the single hierarchical organization edge;
 *   - `TopicRelation` is the typed semantic graph, independent of parentage;
 *   - `WorkspacePaperTopic` classifies papers; it is not a topic-topic edge.
 *
 * Transaction strategy:
 *   - every structural topic write (create/rename/move/archive/restore) runs
 *     in one transaction holding `pg_advisory_xact_lock(hashtext(workspaceId))`;
 *   - semantic edge writes use the same per-workspace lock, so two concurrent
 *     prerequisite insertions cannot each miss the other's cycle;
 *   - database unique/FK/CHECK constraints remain the final integrity boundary;
 *   - paper-topic writes are single-row operations protected by the composite
 *     primary key, so they do not take the broad workspace lock.
 */

import type { Prisma, PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import {
  normalizeTopicName,
  topicSlugCandidate
} from "@paper-viewer/core/topic-backfill";
import {
  DEFAULT_TOPIC_GRAPH_NODE_LIMIT,
  TOPIC_RELATION_RULES,
  canonicalizeTopicRelationEndpoints,
  clampTopicGraphDepth,
  clampTopicGraphNodeLimit,
  isSymmetricToDirectionalChange,
  isTopicRelationType,
  sameTopicRelationEndpointPair,
  type TopicRelationType
} from "@paper-viewer/core/topic-graph";
import { sortTopicSiblings } from "@paper-viewer/core/topic-tree";

const MAX_TOPIC_DESCRIPTION_LENGTH = 2_000;
const MAX_RELATION_LIST_LIMIT = 500;
const DEFAULT_RELATION_LIST_LIMIT = 200;
const MAX_SLUG_ATTEMPTS = 100;

export type TopicGraphErrorCode =
  | "TOPIC_NOT_FOUND"
  | "TOPIC_INVALID_NAME"
  | "TOPIC_NAME_CONFLICT"
  | "TOPIC_PARENT_NOT_FOUND"
  | "TOPIC_SELF_PARENT"
  | "TOPIC_CYCLE"
  | "TOPIC_INVALID_DESCRIPTION"
  | "TOPIC_RELATION_NOT_FOUND"
  | "TOPIC_RELATION_INVALID_TYPE"
  | "TOPIC_RELATION_SELF"
  | "TOPIC_RELATION_EXISTS"
  | "TOPIC_RELATION_ENDPOINT_NOT_FOUND"
  | "TOPIC_RELATION_CYCLE"
  | "TOPIC_RELATION_DIRECTION_REQUIRED"
  | "TOPIC_RELATION_DIRECTION_MISMATCH"
  | "PAPER_NOT_FOUND"
  | "PAPER_TOPIC_NOT_FOUND"
  | "PAPER_TOPIC_EXISTS";

export class TopicGraphError extends Error {
  readonly code: TopicGraphErrorCode;
  readonly status: number;

  constructor(code: TopicGraphErrorCode, message: string, status: number) {
    super(message);
    this.name = "TopicGraphError";
    this.code = code;
    this.status = status;
  }
}

export interface TopicDto {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  description: string | null;
  sortOrder: number;
  depth: number;
  archivedAt: Date | null;
  archiveBatchId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface TopicSummaryDto {
  id: string;
  name: string;
  slug: string;
  archivedAt: Date | null;
}

export type TopicRelationDirection = "incoming" | "outgoing" | "both";

export interface TopicRelationDto {
  id: string;
  type: TopicRelationType;
  sourceTopicId: string;
  targetTopicId: string;
  sourceTopic: TopicSummaryDto;
  targetTopic: TopicSummaryDto;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  directed: boolean;
  symmetric: boolean;
  cyclesAllowed: boolean;
  /** Present when the relation was listed relative to a topic. */
  relativeDirection?: "incoming" | "outgoing" | "symmetric";
}

export interface TopicHierarchyDto {
  topic: TopicDto;
  parent: TopicDto | null;
  ancestors: TopicDto[];
  children: TopicDto[];
}

export interface TopicPaperDto {
  paperId: string;
  title: string;
  source: string;
  state: "visible" | "archived";
  tags: string[];
  associatedAt: Date;
}

export interface TopicGraphEdgeDto {
  id: string;
  kind: "hierarchy" | "semantic";
  type: "parent_child" | TopicRelationType;
  sourceTopicId: string;
  targetTopicId: string;
  directed: boolean;
  symmetric: boolean;
}

export interface TopicGraphNodeDto extends TopicDto {
  /** BFS distance from the requested root; an API view, not stored domain data. */
  distance: number;
}

export interface TopicGraphDto {
  rootTopicId: string;
  nodes: TopicGraphNodeDto[];
  edges: TopicGraphEdgeDto[];
  truncated: boolean;
  nodeLimitReached: boolean;
  depthLimitReached: boolean;
  limits: {
    depth: number;
    nodeLimit: number;
  };
}

const topicSelect = {
  id: true,
  parentId: true,
  name: true,
  slug: true,
  description: true,
  sortOrder: true,
  depth: true,
  archivedAt: true,
  archiveBatchId: true,
  createdAt: true,
  updatedAt: true
} satisfies Prisma.TopicSelect;

type TopicRecord = Prisma.TopicGetPayload<{ select: typeof topicSelect }>;

const relationSelect = {
  id: true,
  sourceTopicId: true,
  targetTopicId: true,
  type: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  sourceTopic: { select: { id: true, name: true, slug: true, archivedAt: true } },
  targetTopic: { select: { id: true, name: true, slug: true, archivedAt: true } }
} satisfies Prisma.TopicRelationSelect;

type RelationRecord = Prisma.TopicRelationGetPayload<{ select: typeof relationSelect }>;

function toTopicDto(topic: TopicRecord): TopicDto {
  return {
    id: topic.id,
    parentId: topic.parentId,
    name: topic.name,
    slug: topic.slug,
    description: topic.description,
    sortOrder: topic.sortOrder,
    depth: topic.depth,
    archivedAt: topic.archivedAt,
    archiveBatchId: topic.archiveBatchId,
    createdAt: topic.createdAt,
    updatedAt: topic.updatedAt
  };
}

function toTopicSummary(topic: { id: string; name: string; slug: string; archivedAt: Date | null }): TopicSummaryDto {
  return { id: topic.id, name: topic.name, slug: topic.slug, archivedAt: topic.archivedAt };
}

function toRelationDto(relation: RelationRecord, relativeTopicId?: string): TopicRelationDto {
  const type = relation.type as TopicRelationType;
  const rule = TOPIC_RELATION_RULES[type];
  let relativeDirection: TopicRelationDto["relativeDirection"];
  if (relativeTopicId !== undefined) {
    if (rule.symmetric) {
      relativeDirection = "symmetric";
    } else {
      relativeDirection =
        relation.sourceTopicId === relativeTopicId ? "outgoing" : "incoming";
    }
  }

  return {
    id: relation.id,
    type,
    sourceTopicId: relation.sourceTopicId,
    targetTopicId: relation.targetTopicId,
    sourceTopic: toTopicSummary(relation.sourceTopic),
    targetTopic: toTopicSummary(relation.targetTopic),
    createdById: relation.createdById,
    createdAt: relation.createdAt,
    updatedAt: relation.updatedAt,
    directed: rule.directed,
    symmetric: rule.symmetric,
    cyclesAllowed: rule.cyclesAllowed,
    ...(relativeDirection === undefined ? {} : { relativeDirection })
  };
}

function invalidType(value: unknown): TopicGraphError {
  return new TopicGraphError(
    "TOPIC_RELATION_INVALID_TYPE",
    `Unknown topic relation type: ${String(value)}`,
    400
  );
}

function assertRelationType(value: unknown): TopicRelationType {
  if (!isTopicRelationType(value)) {
    throw invalidType(value);
  }
  return value;
}

function normalizeDescription(value: string | null | undefined): string | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value === null) {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length > MAX_TOPIC_DESCRIPTION_LENGTH) {
    throw new TopicGraphError(
      "TOPIC_INVALID_DESCRIPTION",
      `Topic description must be at most ${MAX_TOPIC_DESCRIPTION_LENGTH} characters.`,
      400
    );
  }
  return trimmed.length === 0 ? null : trimmed;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

function isForeignKeyViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2003"
  );
}

async function acquireWorkspaceLock(
  tx: Prisma.TransactionClient,
  workspaceId: string
): Promise<void> {
  // Same key as P2-T02: structural topic writes and backfills serialise per
  // workspace. The void result is cast because Prisma cannot deserialize it.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))::text AS "lock"`;
}

async function allocateTopicSlug(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  identity: string,
  currentTopicId?: string
): Promise<string> {
  for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt += 1) {
    const candidate = topicSlugCandidate(identity, attempt);
    const existing = await tx.topic.findUnique({
      where: { workspaceId_slug: { workspaceId, slug: candidate } },
      select: { id: true }
    });
    if (!existing || existing.id === currentTopicId) {
      return candidate;
    }
  }
  throw new TopicGraphError(
    "TOPIC_NAME_CONFLICT",
    "Could not allocate a deterministic topic slug.",
    409
  );
}

async function findTopicRecord(
  db: PrismaClient | Prisma.TransactionClient,
  workspaceId: string,
  topicId: string
): Promise<TopicRecord | null> {
  return db.topic.findFirst({
    where: { workspaceId, id: topicId },
    select: topicSelect
  });
}

async function requireTopicRecord(
  db: PrismaClient | Prisma.TransactionClient,
  workspaceId: string,
  topicId: string
): Promise<TopicRecord> {
  const topic = await findTopicRecord(db, workspaceId, topicId);
  if (!topic) {
    throw new TopicGraphError("TOPIC_NOT_FOUND", "Topic not found", 404);
  }
  return topic;
}

function sortTopicRecords(topics: TopicRecord[]): TopicRecord[] {
  return sortTopicSiblings(topics);
}

export async function listTopics(
  db: PrismaClient,
  params: {
    workspaceId: string;
    includeArchived?: boolean;
    parentId?: string | null;
  }
): Promise<TopicDto[]> {
  const topics = await db.topic.findMany({
    where: {
      workspaceId: params.workspaceId,
      ...(params.includeArchived ? {} : { archivedAt: null }),
      ...(params.parentId === undefined ? {} : { parentId: params.parentId })
    },
    select: topicSelect,
    orderBy: [{ depth: "asc" }, { sortOrder: "asc" }, { name: "asc" }, { id: "asc" }]
  });
  return topics.map(toTopicDto);
}

export async function getTopic(
  db: PrismaClient,
  params: { workspaceId: string; topicId: string }
): Promise<TopicDto> {
  return toTopicDto(await requireTopicRecord(db, params.workspaceId, params.topicId));
}

export async function getWorkspaceHierarchy(
  db: PrismaClient,
  params: { workspaceId: string; includeArchived?: boolean }
): Promise<{ topics: TopicDto[]; rootIds: string[] }> {
  const topics = await db.topic.findMany({
    where: {
      workspaceId: params.workspaceId,
      ...(params.includeArchived ? {} : { archivedAt: null })
    },
    select: topicSelect,
    orderBy: [{ depth: "asc" }, { sortOrder: "asc" }, { name: "asc" }, { id: "asc" }]
  });
  return {
    topics: topics.map(toTopicDto),
    rootIds: topics.filter((topic) => topic.parentId === null).map((topic) => topic.id)
  };
}

/**
 * P2-T05 — selected Topic plus descendants, for paper filters. Archived
 * descendants are excluded unless requested; an archived root returns an empty
 * set in the default (active) mode.
 */
export async function getTopicSubtreeIds(
  db: PrismaClient,
  params: { workspaceId: string; topicId: string; includeArchived?: boolean }
): Promise<string[]> {
  const root = await requireTopicRecord(db, params.workspaceId, params.topicId);
  if (!params.includeArchived && root.archivedAt !== null) {
    return [];
  }

  const rows = await db.$queryRaw<Array<{ id: string }>>`
    WITH RECURSIVE subtree AS (
      SELECT "id", ARRAY["id"]::text[] AS "path"
      FROM "Topic"
      WHERE "workspaceId" = ${params.workspaceId}
        AND "id" = ${params.topicId}
        AND (${params.includeArchived ?? false} OR "archivedAt" IS NULL)
      UNION ALL
      SELECT t."id", s."path" || t."id"
      FROM "Topic" t
      JOIN subtree s ON t."parentId" = s."id"
      WHERE t."workspaceId" = ${params.workspaceId}
        AND (${params.includeArchived ?? false} OR t."archivedAt" IS NULL)
        AND NOT (t."id" = ANY(s."path"))
    )
    SELECT "id" FROM subtree
  `;
  return rows.map((row) => row.id);
}

export async function getTopicHierarchy(
  db: PrismaClient,
  params: { workspaceId: string; topicId: string; includeArchived?: boolean }
): Promise<TopicHierarchyDto> {  const topic = await requireTopicRecord(db, params.workspaceId, params.topicId);

  const ancestorRows = await db.$queryRaw<Array<{ id: string; distance: number }>>`
    WITH RECURSIVE chain AS (
      SELECT "id", "parentId", 0 AS "distance", ARRAY["id"]::text[] AS "path"
      FROM "Topic"
      WHERE "workspaceId" = ${params.workspaceId} AND "id" = ${params.topicId}
      UNION ALL
      SELECT t."id", t."parentId", c."distance" + 1, c."path" || t."id"
      FROM "Topic" t
      JOIN chain c ON t."id" = c."parentId"
      WHERE t."workspaceId" = ${params.workspaceId}
        AND NOT (t."id" = ANY(c."path"))
    )
    SELECT "id", "distance"
    FROM chain
    WHERE "id" <> ${params.topicId}
    ORDER BY "distance" DESC
  `;

  const ancestorIds = ancestorRows.map((row) => row.id);
  const ancestorTopics =
    ancestorIds.length === 0
      ? []
      : await db.topic.findMany({
          where: {
            workspaceId: params.workspaceId,
            id: { in: ancestorIds },
            ...(params.includeArchived ? {} : { archivedAt: null })
          },
          select: topicSelect
        });
  const ancestorById = new Map(ancestorTopics.map((row) => [row.id, row] as const));
  const ancestors = ancestorIds
    .map((id) => ancestorById.get(id))
    .filter((row): row is TopicRecord => row !== undefined)
    .map(toTopicDto);

  const parent = topic.parentId === null ? null : await findTopicRecord(db, params.workspaceId, topic.parentId);

  const children = await db.topic.findMany({
    where: {
      workspaceId: params.workspaceId,
      parentId: params.topicId,
      ...(params.includeArchived ? {} : { archivedAt: null })
    },
    select: topicSelect
  });

  return {
    topic: toTopicDto(topic),
    parent: parent === null ? null : toTopicDto(parent),
    ancestors,
    children: sortTopicRecords(children).map(toTopicDto)
  };
}

export async function createTopic(
  db: PrismaClient,
  params: {
    workspaceId: string;
    actorId: string;
    name: string;
    description?: string | null;
    parentId?: string | null;
    sortOrder?: number;
  }
): Promise<TopicDto> {
  const normalized = normalizeTopicName(params.name);
  if (!normalized.ok) {
    throw new TopicGraphError(
      "TOPIC_INVALID_NAME",
      `Invalid topic name (${normalized.reason}).`,
      400
    );
  }
  const description = normalizeDescription(params.description);

  return db.$transaction(async (tx) => {
    await acquireWorkspaceLock(tx, params.workspaceId);

    let depth = 0;
    if (params.parentId !== undefined && params.parentId !== null) {
      const parent = await tx.topic.findFirst({
        where: { workspaceId: params.workspaceId, id: params.parentId },
        select: { id: true, depth: true }
      });
      if (!parent) {
        throw new TopicGraphError("TOPIC_PARENT_NOT_FOUND", "Parent topic not found", 404);
      }
      depth = parent.depth + 1;
    }

    const slug = await allocateTopicSlug(tx, params.workspaceId, normalized.value.identity);

    try {
      const created = await tx.topic.create({
        data: {
          workspaceId: params.workspaceId,
          parentId: params.parentId ?? null,
          name: normalized.value.displayName,
          slug,
          ...(description === undefined ? {} : { description }),
          sortOrder: params.sortOrder ?? 0,
          depth,
          createdById: params.actorId
        },
        select: topicSelect
      });
      return toTopicDto(created);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new TopicGraphError(
          "TOPIC_NAME_CONFLICT",
          "A topic with this name already exists in the same location.",
          409
        );
      }
      throw error;
    }
  });
}

export async function updateTopic(
  db: PrismaClient,
  params: {
    workspaceId: string;
    topicId: string;
    name?: string;
    description?: string | null;
    sortOrder?: number;
    archived?: boolean;
  }
): Promise<{ topic: TopicDto; archivedCount: number }> {
  const description = normalizeDescription(params.description);
  let normalizedName: { displayName: string; identity: string } | undefined;
  if (params.name !== undefined) {
    const normalized = normalizeTopicName(params.name);
    if (!normalized.ok) {
      throw new TopicGraphError(
        "TOPIC_INVALID_NAME",
        `Invalid topic name (${normalized.reason}).`,
        400
      );
    }
    normalizedName = normalized.value;
  }

  return db.$transaction(async (tx) => {
    await acquireWorkspaceLock(tx, params.workspaceId);
    let current = await requireTopicRecord(tx, params.workspaceId, params.topicId);

    const data: Prisma.TopicUpdateInput = {};
    if (normalizedName !== undefined) {
      data.name = normalizedName.displayName;
      data.slug = await allocateTopicSlug(
        tx,
        params.workspaceId,
        normalizedName.identity,
        params.topicId
      );
    }
    if (description !== undefined) {
      data.description = description;
    }
    if (params.sortOrder !== undefined) {
      data.sortOrder = params.sortOrder;
    }

    if (Object.keys(data).length > 0) {
      try {
        current = await tx.topic.update({
          where: { id: params.topicId },
          data,
          select: topicSelect
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new TopicGraphError(
            "TOPIC_NAME_CONFLICT",
            "A topic with this name already exists in the same location.",
            409
          );
        }
        throw error;
      }
    }

    let archivedCount = 0;
    if (params.archived !== undefined) {
      const archived = await setTopicArchivedInTransaction(
        tx,
        params.workspaceId,
        params.topicId,
        params.archived
      );
      current = archived.topic;
      archivedCount = archived.affected;
    }

    return { topic: toTopicDto(current), archivedCount };
  });
}

async function setTopicArchivedInTransaction(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  topicId: string,
  archived: boolean
): Promise<{ topic: TopicRecord; affected: number }> {
  const current = await requireTopicRecord(tx, workspaceId, topicId);

  if (archived) {
    if (current.archivedAt !== null) {
      // Never overwrite the batch of an already archived topic. In particular,
      // an independently archived descendant keeps its original operation id
      // when an ancestor is archived later.
      return { topic: current, affected: 0 };
    }
    // PostgreSQL `timestamp(3)` (no time zone) is the column type. Passing a
    // JS Date as a raw parameter can be interpreted with the session time zone,
    // so use its UTC wall-clock text and an explicit timestamp cast.
    const now = new Date();
    const batchTimestamp = now.toISOString().slice(0, 23).replace("T", " ");
    // The batch identifier is an operation id, not temporal metadata. UUIDs
    // stay distinct even when two independent archives share a millisecond.
    const archiveBatchId = randomUUID();
    const affected = await tx.$executeRaw`
      WITH RECURSIVE subtree AS (
        SELECT "id", ARRAY["id"]::text[] AS "path"
        FROM "Topic"
        WHERE "workspaceId" = ${workspaceId} AND "id" = ${topicId}
        UNION ALL
        SELECT t."id", s."path" || t."id"
        FROM "Topic" t
        JOIN subtree s ON t."parentId" = s."id"
        WHERE t."workspaceId" = ${workspaceId}
          AND NOT (t."id" = ANY(s."path"))
      )
      UPDATE "Topic" t
      SET "archivedAt" = ${batchTimestamp}::timestamp(3),
          "archiveBatchId" = ${archiveBatchId},
          "updatedAt" = ${batchTimestamp}::timestamp(3)
      FROM subtree s
      WHERE t."id" = s."id"
        AND t."workspaceId" = ${workspaceId}
        AND t."archivedAt" IS NULL
    `;
    return { topic: await requireTopicRecord(tx, workspaceId, topicId), affected };
  }

  if (current.archivedAt === null) {
    return { topic: current, affected: 0 };
  }

  // Legacy archived rows predate archiveBatchId. Their historical batch
  // membership cannot be reconstructed without guessing, so restore only the
  // requested row. Descendants remain archived and are restored explicitly.
  if (current.archiveBatchId === null) {
    const legacy = await tx.topic.updateMany({
      where: {
        workspaceId,
        id: topicId,
        archivedAt: { not: null },
        archiveBatchId: null
      },
      data: { archivedAt: null, archiveBatchId: null }
    });
    return {
      topic: await requireTopicRecord(tx, workspaceId, topicId),
      affected: legacy.count
    };
  }

  // Operation identity, not subtree shape, defines the batch. A member moved
  // outside the original subtree after archiving is still part of the same
  // operation and must be restored with it. Independently archived descendants
  // carry a different archiveBatchId and are deliberately untouched.
  const affected = await tx.$executeRaw`
    UPDATE "Topic" t
    SET "archivedAt" = NULL,
        "archiveBatchId" = NULL,
        "updatedAt" = CURRENT_TIMESTAMP
    WHERE t."workspaceId" = ${workspaceId}
      AND t."archiveBatchId" = ${current.archiveBatchId}
      AND t."archivedAt" IS NOT NULL
  `;
  return { topic: await requireTopicRecord(tx, workspaceId, topicId), affected };
}

export async function moveTopic(
  db: PrismaClient,
  params: { workspaceId: string; topicId: string; parentId: string | null }
): Promise<TopicDto> {
  if (params.parentId === params.topicId) {
    throw new TopicGraphError("TOPIC_SELF_PARENT", "A topic cannot be its own parent.", 400);
  }

  return db.$transaction(async (tx) => {
    await acquireWorkspaceLock(tx, params.workspaceId);
    await requireTopicRecord(tx, params.workspaceId, params.topicId);

    let newDepth = 0;
    if (params.parentId !== null) {
      const parent = await tx.topic.findFirst({
        where: { workspaceId: params.workspaceId, id: params.parentId },
        select: { id: true }
      });
      if (!parent) {
        throw new TopicGraphError("TOPIC_PARENT_NOT_FOUND", "Parent topic not found", 404);
      }

      const rows = await tx.$queryRaw<Array<{ depth: number; cycle: boolean }>>`
        WITH RECURSIVE chain AS (
          SELECT "id", "parentId", 0 AS "depth", ARRAY["id"]::text[] AS "path"
          FROM "Topic"
          WHERE "workspaceId" = ${params.workspaceId} AND "id" = ${params.parentId}
          UNION ALL
          SELECT t."id", t."parentId", c."depth" + 1, c."path" || t."id"
          FROM "Topic" t
          JOIN chain c ON t."id" = c."parentId"
          WHERE t."workspaceId" = ${params.workspaceId}
            AND NOT (t."id" = ANY(c."path"))
        )
        SELECT
          COALESCE(MAX("depth"), 0)::int AS "depth",
          COALESCE(BOOL_OR("id" = ${params.topicId}), false) AS "cycle"
        FROM chain
      `;
      const result = rows[0];
      if (result?.cycle) {
        throw new TopicGraphError(
          "TOPIC_CYCLE",
          "Moving this topic under the selected parent would create a hierarchy cycle.",
          409
        );
      }
      newDepth = (result?.depth ?? 0) + 1;
    }

    await tx.topic.update({
      where: { id: params.topicId },
      data: { parentId: params.parentId, depth: newDepth }
    });

    // Recompute the moved subtree under the new root depth. This is iterative
    // SQL (path-guarded), so a workspace is not limited to eight levels.
    await tx.$executeRaw`
      WITH RECURSIVE subtree AS (
        SELECT "id", ARRAY["id"]::text[] AS "path", 0 AS "relativeDepth"
        FROM "Topic"
        WHERE "workspaceId" = ${params.workspaceId} AND "id" = ${params.topicId}
        UNION ALL
        SELECT t."id", s."path" || t."id", s."relativeDepth" + 1
        FROM "Topic" t
        JOIN subtree s ON t."parentId" = s."id"
        WHERE t."workspaceId" = ${params.workspaceId}
          AND NOT (t."id" = ANY(s."path"))
      )
      UPDATE "Topic" t
      SET "depth" = ${newDepth} + s."relativeDepth",
          "updatedAt" = CURRENT_TIMESTAMP
      FROM subtree s
      WHERE t."id" = s."id"
        AND t."workspaceId" = ${params.workspaceId}
    `;

    return toTopicDto(await requireTopicRecord(tx, params.workspaceId, params.topicId));
  });
}

export async function listTopicRelations(
  db: PrismaClient,
  params: {
    workspaceId: string;
    topicId?: string;
    direction?: TopicRelationDirection;
    types?: readonly string[];
    limit?: number;
  }
): Promise<TopicRelationDto[]> {
  if (params.topicId !== undefined) {
    await requireTopicRecord(db, params.workspaceId, params.topicId);
  }

  const types =
    params.types === undefined
      ? undefined
      : params.types.map((type) => assertRelationType(type));

  const where: Prisma.TopicRelationWhereInput = {
    workspaceId: params.workspaceId,
    ...(types === undefined ? {} : { type: { in: types } })
  };

  if (params.topicId !== undefined) {
    const topicId = params.topicId;
    if (params.direction === "outgoing") {
      where.OR = [
        { sourceTopicId: topicId },
        { targetTopicId: topicId, type: "RELATED_TO" }
      ];
    } else if (params.direction === "incoming") {
      where.OR = [
        { targetTopicId: topicId },
        { sourceTopicId: topicId, type: "RELATED_TO" }
      ];
    } else {
      where.OR = [{ sourceTopicId: topicId }, { targetTopicId: topicId }];
    }
  }

  const limit = Math.min(
    MAX_RELATION_LIST_LIMIT,
    Math.max(1, Math.trunc(params.limit ?? DEFAULT_RELATION_LIST_LIMIT))
  );
  const relations = await db.topicRelation.findMany({
    where,
    select: relationSelect,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit
  });
  return relations.map((relation) => toRelationDto(relation, params.topicId));
}

export async function getTopicRelation(
  db: PrismaClient,
  params: { workspaceId: string; relationId: string }
): Promise<TopicRelationDto> {
  const relation = await db.topicRelation.findFirst({
    where: { workspaceId: params.workspaceId, id: params.relationId },
    select: relationSelect
  });
  if (!relation) {
    throw new TopicGraphError("TOPIC_RELATION_NOT_FOUND", "Topic relation not found", 404);
  }
  return toRelationDto(relation);
}

async function prerequisitePathExists(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  fromTopicId: string,
  toTopicId: string,
  excludeRelationId: string
): Promise<boolean> {
  const rows = await tx.$queryRaw<Array<{ found: boolean }>>`
    WITH RECURSIVE reach AS (
      SELECT "targetTopicId" AS "id", ARRAY["targetTopicId"]::text[] AS "path"
      FROM "TopicRelation"
      WHERE "workspaceId" = ${workspaceId}
        AND "type" = 'PREREQUISITE_OF'::"TopicRelationType"
        AND "sourceTopicId" = ${fromTopicId}
        AND "id" <> ${excludeRelationId}
      UNION ALL
      SELECT r."targetTopicId", reach."path" || r."targetTopicId"
      FROM "TopicRelation" r
      JOIN reach ON r."sourceTopicId" = reach."id"
      WHERE r."workspaceId" = ${workspaceId}
        AND r."type" = 'PREREQUISITE_OF'::"TopicRelationType"
        AND NOT (r."targetTopicId" = ANY(reach."path"))
        AND r."id" <> ${excludeRelationId}
    )
    SELECT EXISTS(SELECT 1 FROM reach WHERE "id" = ${toTopicId}) AS "found"
  `;
  return rows[0]?.found ?? false;
}

async function requireRelation(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  relationId: string
): Promise<RelationRecord> {
  const relation = await tx.topicRelation.findFirst({
    where: { workspaceId, id: relationId },
    select: relationSelect
  });
  if (!relation) {
    throw new TopicGraphError("TOPIC_RELATION_NOT_FOUND", "Topic relation not found", 404);
  }
  return relation;
}

export async function createTopicRelation(
  db: PrismaClient,
  params: {
    workspaceId: string;
    actorId: string;
    sourceTopicId: string;
    targetTopicId: string;
    type: string;
  }
): Promise<TopicRelationDto> {
  const type = assertRelationType(params.type);
  if (params.sourceTopicId === params.targetTopicId) {
    throw new TopicGraphError(
      "TOPIC_RELATION_SELF",
      "A topic cannot have a semantic relationship to itself.",
      400
    );
  }

  return db.$transaction(async (tx) => {
    await acquireWorkspaceLock(tx, params.workspaceId);
    const topicCount = await tx.topic.count({
      where: {
        workspaceId: params.workspaceId,
        id: { in: [params.sourceTopicId, params.targetTopicId] }
      }
    });
    if (topicCount !== 2) {
      throw new TopicGraphError(
        "TOPIC_RELATION_ENDPOINT_NOT_FOUND",
        "Both topics must exist in this workspace.",
        404
      );
    }

    const endpoints = canonicalizeTopicRelationEndpoints(type, {
      sourceTopicId: params.sourceTopicId,
      targetTopicId: params.targetTopicId
    });

    if (
      type === "PREREQUISITE_OF" &&
      (await prerequisitePathExists(
        tx,
        params.workspaceId,
        endpoints.targetTopicId,
        endpoints.sourceTopicId,
        ""
      ))
    ) {
      throw new TopicGraphError(
        "TOPIC_RELATION_CYCLE",
        "This prerequisite relationship would create a cycle.",
        409
      );
    }

    try {
      const created = await tx.topicRelation.create({
        data: {
          workspaceId: params.workspaceId,
          sourceTopicId: endpoints.sourceTopicId,
          targetTopicId: endpoints.targetTopicId,
          type,
          createdById: params.actorId
        },
        select: relationSelect
      });
      return toRelationDto(created);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new TopicGraphError(
          "TOPIC_RELATION_EXISTS",
          "This semantic relationship already exists.",
          409
        );
      }
      if (isForeignKeyViolation(error)) {
        throw new TopicGraphError(
          "TOPIC_RELATION_ENDPOINT_NOT_FOUND",
          "Both topics must exist in this workspace.",
          404
        );
      }
      throw error;
    }
  });
}

export async function updateTopicRelation(
  db: PrismaClient,
  params: {
    workspaceId: string;
    relationId: string;
    type: string;
    /** Explicit direction for a symmetric → directional conversion. */
    sourceTopicId?: string;
    targetTopicId?: string;
  }
): Promise<TopicRelationDto> {
  const nextType = assertRelationType(params.type);
  const hasSource = params.sourceTopicId !== undefined;
  const hasTarget = params.targetTopicId !== undefined;
  if (hasSource !== hasTarget) {
    throw new TopicGraphError(
      "TOPIC_RELATION_DIRECTION_MISMATCH",
      "sourceTopicId and targetTopicId must be provided together.",
      400
    );
  }
  const requestedEndpoints =
    hasSource && hasTarget
      ? { sourceTopicId: params.sourceTopicId!, targetTopicId: params.targetTopicId! }
      : undefined;

  return db.$transaction(async (tx) => {
    await acquireWorkspaceLock(tx, params.workspaceId);
    const current = await requireRelation(tx, params.workspaceId, params.relationId);
    const currentType = current.type as TopicRelationType;
    const currentEndpoints = {
      sourceTopicId: current.sourceTopicId,
      targetTopicId: current.targetTopicId
    };

    if (
      requestedEndpoints !== undefined &&
      !sameTopicRelationEndpointPair(requestedEndpoints, currentEndpoints)
    ) {
      throw new TopicGraphError(
        "TOPIC_RELATION_DIRECTION_MISMATCH",
        "The requested endpoints must be the existing relationship endpoints.",
        400
      );
    }

    if (
      isSymmetricToDirectionalChange(currentType, nextType) &&
      requestedEndpoints === undefined
    ) {
      throw new TopicGraphError(
        "TOPIC_RELATION_DIRECTION_REQUIRED",
        "Changing a symmetric relationship to a directional type requires explicit sourceTopicId and targetTopicId.",
        400
      );
    }

    if (currentType === nextType) {
      // Idempotent, but an existing directional edge keeps its direction. Use
      // delete + create if the caller genuinely wants the opposite direction.
      if (
        requestedEndpoints !== undefined &&
        TOPIC_RELATION_RULES[nextType].directed &&
        (requestedEndpoints.sourceTopicId !== currentEndpoints.sourceTopicId ||
          requestedEndpoints.targetTopicId !== currentEndpoints.targetTopicId)
      ) {
        throw new TopicGraphError(
          "TOPIC_RELATION_DIRECTION_MISMATCH",
          "An existing directional relationship keeps its stored direction.",
          400
        );
      }
      return toRelationDto(current);
    }

    const endpoints = canonicalizeTopicRelationEndpoints(
      nextType,
      requestedEndpoints ?? currentEndpoints
    );

    const duplicate = await tx.topicRelation.findFirst({
      where: {
        workspaceId: params.workspaceId,
        type: nextType,
        sourceTopicId: endpoints.sourceTopicId,
        targetTopicId: endpoints.targetTopicId,
        NOT: { id: params.relationId }
      },
      select: { id: true }
    });
    if (duplicate) {
      throw new TopicGraphError(
        "TOPIC_RELATION_EXISTS",
        "A relationship with these endpoints and type already exists.",
        409
      );
    }

    if (
      nextType === "PREREQUISITE_OF" &&
      (await prerequisitePathExists(
        tx,
        params.workspaceId,
        endpoints.targetTopicId,
        endpoints.sourceTopicId,
        params.relationId
      ))
    ) {
      throw new TopicGraphError(
        "TOPIC_RELATION_CYCLE",
        "This prerequisite relationship would create a cycle.",
        409
      );
    }

    try {
      const updated = await tx.topicRelation.update({
        where: { id: params.relationId },
        data: {
          type: nextType,
          sourceTopicId: endpoints.sourceTopicId,
          targetTopicId: endpoints.targetTopicId
        },
        select: relationSelect
      });
      return toRelationDto(updated);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new TopicGraphError(
          "TOPIC_RELATION_EXISTS",
          "A relationship with these endpoints and type already exists.",
          409
        );
      }
      throw error;
    }
  });
}

export async function deleteTopicRelation(
  db: PrismaClient,
  params: { workspaceId: string; relationId: string }
): Promise<void> {
  const deleted = await db.topicRelation.deleteMany({
    where: { workspaceId: params.workspaceId, id: params.relationId }
  });
  if (deleted.count === 0) {
    throw new TopicGraphError("TOPIC_RELATION_NOT_FOUND", "Topic relation not found", 404);
  }
}

export async function listTopicsForPaper(
  db: PrismaClient,
  params: { workspaceId: string; paperId: string; includeArchived?: boolean }
): Promise<TopicDto[]> {
  const workspacePaper = await db.workspacePaper.findUnique({
    where: {
      workspaceId_paperId: { workspaceId: params.workspaceId, paperId: params.paperId }
    },
    select: { id: true }
  });
  if (!workspacePaper) {
    throw new TopicGraphError("PAPER_NOT_FOUND", "Paper not found in this workspace", 404);
  }

  const links = await db.workspacePaperTopic.findMany({
    where: {
      workspaceId: params.workspaceId,
      paperId: params.paperId,
      ...(params.includeArchived ? {} : { topic: { archivedAt: null } })
    },
    select: { topic: { select: topicSelect } }
  });
  return sortTopicRecords(links.map((link) => link.topic)).map(toTopicDto);
}

export async function listPapersForTopic(
  db: PrismaClient,
  params: { workspaceId: string; topicId: string }
): Promise<TopicPaperDto[]> {
  await requireTopicRecord(db, params.workspaceId, params.topicId);

  const links = await db.workspacePaperTopic.findMany({
    where: { workspaceId: params.workspaceId, topicId: params.topicId },
    select: {
      createdAt: true,
      workspacePaper: {
        select: {
          paperId: true,
          state: true,
          tags: true,
          paper: { select: { title: true, source: true } }
        }
      }
    }
  });

  return links
    .map((link) => ({
      paperId: link.workspacePaper.paperId,
      title: link.workspacePaper.paper.title,
      source: link.workspacePaper.paper.source,
      state: link.workspacePaper.state,
      tags: link.workspacePaper.tags,
      associatedAt: link.createdAt
    }))
    .sort((a, b) => {
      const titleA = a.title.toLowerCase();
      const titleB = b.title.toLowerCase();
      if (titleA !== titleB) {
        return titleA < titleB ? -1 : 1;
      }
      return a.paperId < b.paperId ? -1 : a.paperId > b.paperId ? 1 : 0;
    });
}

export async function associatePaperTopic(
  db: PrismaClient,
  params: { workspaceId: string; actorId: string; paperId: string; topicId: string }
): Promise<TopicDto> {
  const [workspacePaper, topic] = await Promise.all([
    db.workspacePaper.findUnique({
      where: {
        workspaceId_paperId: { workspaceId: params.workspaceId, paperId: params.paperId }
      },
      select: { id: true }
    }),
    findTopicRecord(db, params.workspaceId, params.topicId)
  ]);
  if (!workspacePaper) {
    throw new TopicGraphError("PAPER_NOT_FOUND", "Paper not found in this workspace", 404);
  }
  if (!topic) {
    throw new TopicGraphError("TOPIC_NOT_FOUND", "Topic not found", 404);
  }

  try {
    await db.workspacePaperTopic.create({
      data: {
        workspaceId: params.workspaceId,
        paperId: params.paperId,
        topicId: params.topicId,
        createdById: params.actorId
      }
    });
    return toTopicDto(topic);
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new TopicGraphError(
        "PAPER_TOPIC_EXISTS",
        "This paper is already associated with this topic.",
        409
      );
    }
    if (isForeignKeyViolation(error)) {
      throw new TopicGraphError("PAPER_NOT_FOUND", "Paper or topic not found in this workspace", 404);
    }
    throw error;
  }
}

export async function removePaperTopic(
  db: PrismaClient,
  params: { workspaceId: string; paperId: string; topicId: string }
): Promise<void> {
  const deleted = await db.workspacePaperTopic.deleteMany({
    where: {
      workspaceId: params.workspaceId,
      paperId: params.paperId,
      topicId: params.topicId
    }
  });
  if (deleted.count === 0) {
    throw new TopicGraphError(
      "PAPER_TOPIC_NOT_FOUND",
      "This paper-topic association does not exist.",
      404
    );
  }
}

function relationTypesForGraph(types: readonly string[] | undefined): TopicRelationType[] {
  if (types === undefined) {
    return Object.keys(TOPIC_RELATION_RULES) as TopicRelationType[];
  }
  return types.map((type) => assertRelationType(type));
}

function sortGraphNodeInputs<T extends { id: string; name: string }>(topics: readonly T[]): T[] {
  return [...topics].sort((a, b) => {
    const nameA = a.name.toLowerCase();
    const nameB = b.name.toLowerCase();
    if (nameA !== nameB) {
      return nameA < nameB ? -1 : 1;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

export async function getTopicGraph(
  db: PrismaClient,
  params: {
    workspaceId: string;
    rootTopicId: string;
    depth?: number;
    nodeLimit?: number;
    types?: readonly string[];
    includeHierarchy?: boolean;
    includeArchived?: boolean;
  }
): Promise<TopicGraphDto> {
  const depth = clampTopicGraphDepth(params.depth);
  const nodeLimit = clampTopicGraphNodeLimit(params.nodeLimit ?? DEFAULT_TOPIC_GRAPH_NODE_LIMIT);
  const types = relationTypesForGraph(params.types);
  const includeHierarchy = params.includeHierarchy ?? true;
  const includeArchived = params.includeArchived ?? false;

  const root = await findTopicRecord(db, params.workspaceId, params.rootTopicId);
  if (!root || (!includeArchived && root.archivedAt !== null)) {
    throw new TopicGraphError("TOPIC_NOT_FOUND", "Topic not found", 404);
  }

  const nodes = new Map<string, TopicGraphNodeDto>();
  const edges = new Map<string, TopicGraphEdgeDto>();
  nodes.set(root.id, { ...toTopicDto(root), distance: 0 });

  let frontier = [root.id];
  let nodeLimitReached = false;
  let depthLimitReached = false;
  let level = 0;

  const addNode = (topic: TopicRecord, distance: number): boolean => {
    if (nodes.has(topic.id)) {
      return false;
    }
    if (nodes.size >= nodeLimit) {
      nodeLimitReached = true;
      return false;
    }
    nodes.set(topic.id, { ...toTopicDto(topic), distance });
    return true;
  };

  for (; level < depth && frontier.length > 0; level += 1) {
    const distance = level + 1;
    const next = new Set<string>();

    if (includeHierarchy) {
      const children = await db.topic.findMany({
        where: {
          workspaceId: params.workspaceId,
          parentId: { in: frontier },
          ...(includeArchived ? {} : { archivedAt: null })
        },
        select: topicSelect,
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }, { id: "asc" }]
      });

      for (const child of sortGraphNodeInputs(children)) {
        if (addNode(child, distance)) {
          next.add(child.id);
        }
        if (nodes.has(child.id)) {
          const edgeId = `hierarchy:${child.parentId}:${child.id}`;
          edges.set(edgeId, {
            id: edgeId,
            kind: "hierarchy",
            type: "parent_child",
            sourceTopicId: child.parentId!,
            targetTopicId: child.id,
            directed: true,
            symmetric: false
          });
        }
      }
    }

    if (types.length > 0) {
      const relations = await db.topicRelation.findMany({
        where: {
          workspaceId: params.workspaceId,
          type: { in: types },
          OR: [
            { sourceTopicId: { in: frontier } },
            { targetTopicId: { in: frontier } }
          ]
        },
        select: {
          id: true,
          type: true,
          sourceTopicId: true,
          targetTopicId: true
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }]
      });

      const frontierSet = new Set(frontier);
      const neighborIds = new Set<string>();
      for (const relation of relations) {
        if (frontierSet.has(relation.sourceTopicId) && !frontierSet.has(relation.targetTopicId)) {
          neighborIds.add(relation.targetTopicId);
        } else if (frontierSet.has(relation.targetTopicId) && !frontierSet.has(relation.sourceTopicId)) {
          neighborIds.add(relation.sourceTopicId);
        }
      }

      const neighbors =
        neighborIds.size === 0
          ? []
          : await db.topic.findMany({
              where: {
                workspaceId: params.workspaceId,
                id: { in: [...neighborIds] },
                ...(includeArchived ? {} : { archivedAt: null })
              },
              select: topicSelect
            });

      for (const neighbor of sortGraphNodeInputs(neighbors)) {
        if (addNode(neighbor, distance)) {
          next.add(neighbor.id);
        }
      }

      for (const relation of relations) {
        if (!nodes.has(relation.sourceTopicId) || !nodes.has(relation.targetTopicId)) {
          continue;
        }
        const type = relation.type as TopicRelationType;
        const rule = TOPIC_RELATION_RULES[type];
        const edgeId = `relation:${relation.id}`;
        if (!edges.has(edgeId)) {
          edges.set(edgeId, {
            id: edgeId,
            kind: "semantic",
            type,
            sourceTopicId: relation.sourceTopicId,
            targetTopicId: relation.targetTopicId,
            directed: rule.directed,
            symmetric: rule.symmetric
          });
        }
      }
    }

    frontier = [...next];
  }

  if (level >= depth && frontier.length > 0) {
    depthLimitReached = true;
  }

  const sortedNodes = [...nodes.values()].sort((a, b) => {
    if (a.distance !== b.distance) {
      return a.distance - b.distance;
    }
    const nameA = a.name.toLowerCase();
    const nameB = b.name.toLowerCase();
    if (nameA !== nameB) {
      return nameA < nameB ? -1 : 1;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const sortedEdges = [...edges.values()].sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === "hierarchy" ? -1 : 1;
    }
    if (a.type !== b.type) {
      return a.type < b.type ? -1 : 1;
    }
    if (a.sourceTopicId !== b.sourceTopicId) {
      return a.sourceTopicId < b.sourceTopicId ? -1 : 1;
    }
    if (a.targetTopicId !== b.targetTopicId) {
      return a.targetTopicId < b.targetTopicId ? -1 : 1;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return {
    rootTopicId: root.id,
    nodes: sortedNodes,
    edges: sortedEdges,
    truncated: nodeLimitReached || depthLimitReached,
    nodeLimitReached,
    depthLimitReached,
    limits: { depth, nodeLimit }
  };
}
