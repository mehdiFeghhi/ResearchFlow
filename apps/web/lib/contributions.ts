import { prisma } from "@paper-viewer/db";
import { getTopicSubtreeIds } from "@paper-viewer/db/topic-graph";
import { listReadableLibraryPaperIds } from "./library-access";
import {
  effectiveCommentVisibility,
  visibleAnnotationWhere,
  visibleCommentWhere,
  type VisibilityValue
} from "@paper-viewer/core/visibility";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";

/**
 * P3-T06 — read-only Workspace Contribution View query module.
 *
 * D-15/D-15.1: no `Contribution` table and no second canonical representation.
 * D-15.2: only workspace-visible annotations and top-level comments are rows.
 * D-15.3: no reading state, reading events, counts, filters or metadata.
 * D-15.4: retention follows the canonical artifact; no time window and no
 *         Activity reads (Activity is prunable and is not a source of truth).
 * D-15.6: replies are a visibility-filtered count, never independent rows.
 *
 * Every annotation/comment read below invokes the central visibility predicate
 * *inside the read call*, as required by the P3-T02-R1 static guard. Pagination
 * is applied by the database (bounded `take` + keyset predicates); the in-memory
 * step only merges at most `2 * (limit + 1)` rows from the two artifact types.
 */

export const CONTRIBUTION_ARTIFACT_TYPES = ["annotation", "comment"] as const;
export type ContributionArtifactType = (typeof CONTRIBUTION_ARTIFACT_TYPES)[number];

export const DEFAULT_CONTRIBUTION_LIMIT = 50;
export const MAX_CONTRIBUTION_LIMIT = 100;

export type ContributionCursor = {
  v: 1;
  createdAt: string;
  id: string;
  artifactType: ContributionArtifactType;
};

export type ContributionItem = {
  id: string;
  artifactType: ContributionArtifactType;
  paperId: string;
  paperTitle: string | null;
  topicIds: string[];
  author: { id: string; name: string | null };
  visibility: VisibilityValue;
  createdAt: string;
  deepLink: string;
  replyCount: number;
};

export type ContributionPage = {
  items: ContributionItem[];
  nextCursor: string | null;
  limit: number;
};

export type ContributionFilters = {
  paperId?: string;
  topicId?: string;
  memberId?: string;
  type?: ContributionArtifactType;
  cursor?: string;
  limit: number;
};

export class ContributionValidationError extends Error {
  readonly status = 400;
  readonly code = "INVALID_INPUT";

  constructor(message: string) {
    super(message);
    this.name = "ContributionValidationError";
  }
}

const cursorPayloadSchema = z.object({
  v: z.literal(1),
  createdAt: z.string().datetime(),
  id: z.string().min(1),
  artifactType: z.enum(CONTRIBUTION_ARTIFACT_TYPES)
});

const querySchema = z.object({
  paperId: z.string().min(1).optional(),
  topicId: z.string().min(1).optional(),
  memberId: z.string().min(1).optional(),
  type: z.enum(CONTRIBUTION_ARTIFACT_TYPES).optional(),
  cursor: z.string().min(1).optional()
});

/** Opaque, canonical base64url JSON cursor over the full ordering tuple. */
export function encodeCursor(payload: ContributionCursor): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeCursor(raw: string): ContributionCursor {
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    throw new ContributionValidationError("Invalid cursor");
  }
  const parsed = cursorPayloadSchema.safeParse(decoded);
  if (!parsed.success || encodeCursor(parsed.data) !== raw) {
    throw new ContributionValidationError("Invalid cursor");
  }
  return parsed.data;
}

/** Validation error messages are safe: they echo no artifact data or ids. */
export function parseContributionQuery(url: URL): ContributionFilters {
  const candidate = {
    paperId: url.searchParams.get("paperId") ?? undefined,
    topicId: url.searchParams.get("topicId") ?? undefined,
    memberId: url.searchParams.get("memberId") ?? undefined,
    type: url.searchParams.get("type") ?? undefined,
    cursor: url.searchParams.get("cursor") ?? undefined
  };
  const parsed = querySchema.safeParse(candidate);
  if (!parsed.success) {
    throw new ContributionValidationError("Validation failed");
  }

  const rawLimit = url.searchParams.get("limit");
  let limit = DEFAULT_CONTRIBUTION_LIMIT;
  if (rawLimit !== null && rawLimit.trim() !== "") {
    const numeric = Number(rawLimit);
    if (!Number.isInteger(numeric) || numeric < 1) {
      throw new ContributionValidationError("Validation failed");
    }
    limit = Math.min(numeric, MAX_CONTRIBUTION_LIMIT);
  }

  const cursor = parsed.data.cursor === undefined ? undefined : decodeCursor(parsed.data.cursor);
  return {
    ...(parsed.data.paperId === undefined ? {} : { paperId: parsed.data.paperId }),
    ...(parsed.data.topicId === undefined ? {} : { topicId: parsed.data.topicId }),
    ...(parsed.data.memberId === undefined ? {} : { memberId: parsed.data.memberId }),
    ...(parsed.data.type === undefined ? {} : { type: parsed.data.type }),
    ...(cursor === undefined ? {} : { cursor: encodeCursor(cursor) }),
    limit
  };
}

function rank(type: ContributionArtifactType): number {
  return type === "annotation" ? 0 : 1;
}

function compareRows(
  a: { createdAt: Date; id: string; artifactType: ContributionArtifactType },
  b: { createdAt: Date; id: string; artifactType: ContributionArtifactType }
): number {
  const byTime = b.createdAt.getTime() - a.createdAt.getTime();
  if (byTime !== 0) return byTime;
  // Code-unit comparison matches the ASCII cuid id space and avoids
  // locale-dependent ordering differing from the database keyset predicate.
  const byId = a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
  if (byId !== 0) return byId;
  return rank(a.artifactType) - rank(b.artifactType);
}

/**
 * Keyset predicate for `createdAt DESC, id DESC, artifactType ASC`. `id` values
 * are unique per table, so the type tie-break only matters for the rare case of
 * the same id in both tables.
 */
function cursorWhere(cursor: ContributionCursor | undefined, modelType: ContributionArtifactType) {
  if (cursor === undefined) {
    return {};
  }
  const time = new Date(cursor.createdAt);
  const branches: Array<Record<string, unknown>> = [
    { createdAt: { lt: time } },
    { createdAt: time, id: { lt: cursor.id } }
  ];
  if (rank(modelType) > rank(cursor.artifactType)) {
    branches.push({ createdAt: time, id: cursor.id });
  }
  return { OR: branches };
}

function deepLink(workspaceId: string, paperId: string, type: ContributionArtifactType, id: string): string {
  // T06 response-contract convention. No stable annotation/comment anchor
  // exists yet; T07 renders selection from these parameters.
  const params = new URLSearchParams({
    workspaceId,
    artifact: type,
    artifactId: id
  });
  return `/papers/${encodeURIComponent(paperId)}?${params.toString()}`;
}

type AnnotationRow = {
  id: string;
  paperId: string;
  visibility: VisibilityValue;
  createdAt: Date;
  author: { id: string; name: string | null };
};

type CommentRow = {
  id: string;
  paperId: string;
  annotationId: string | null;
  createdAt: Date;
  author: { id: string; name: string | null };
  annotation: { visibility: VisibilityValue } | null;
};

type MergedRow = {
  id: string;
  artifactType: ContributionArtifactType;
  paperId: string;
  visibility: VisibilityValue;
  createdAt: Date;
  author: { id: string; name: string | null };
};

export type ListContributionsParams = ContributionFilters & {
  workspaceId: string;
  viewerId: string;
};

export async function listContributions(
  params: ListContributionsParams,
  db: PrismaClient = prisma
): Promise<ContributionPage> {
  const { workspaceId, viewerId, paperId, topicId, memberId, type, limit } = params;
  const cursor = params.cursor === undefined ? undefined : decodeCursor(params.cursor);
  const take = Math.min(Math.max(Math.trunc(limit), 1), MAX_CONTRIBUTION_LIMIT);
  const readablePaperIds = new Set(
    await listReadableLibraryPaperIds(viewerId, workspaceId, db)
  );
  if (readablePaperIds.size === 0) {
    return { items: [], nextCursor: null, limit: take };
  }

  // Topic filter resolves the P2 active subtree, then narrows to papers linked
  // to those topics. Archived topics resolve to an empty subtree.
  let topicPaperIds: string[] | undefined;
  if (topicId !== undefined) {
    const topicIds = await getTopicSubtreeIds(db, { workspaceId, topicId });
    if (topicIds.length === 0) {
      topicPaperIds = [];
    } else {
      const links = await db.workspacePaperTopic.findMany({
        where: { workspaceId, topicId: { in: topicIds } },
        select: { paperId: true }
      });
      topicPaperIds = [
        ...new Set(
          links
            .map((link) => link.paperId)
            .filter((candidate) => readablePaperIds.has(candidate))
        )
      ];
    }
    if (topicPaperIds.length === 0) {
      // An archived/unknown topic resolves to no active papers: no artifact
      // reads are needed and no existence information is revealed.
      return { items: [], nextCursor: null, limit: Math.min(Math.max(Math.trunc(limit), 1), MAX_CONTRIBUTION_LIMIT) };
    }
  }

  // An explicit paperId and a topicId must INTERSECT: both constraints apply.
  // (The previous `paperId ?? topicPaperIds` discarded the topic subtree
  // whenever a paper was supplied — P3-T06 combined-filter defect.)
  let effectivePaperIds: string[] | undefined;
  if (paperId === undefined) {
    effectivePaperIds = topicPaperIds ?? [...readablePaperIds];
  } else if (!readablePaperIds.has(paperId)) {
    return { items: [], nextCursor: null, limit: take };
  } else if (topicPaperIds === undefined) {
    effectivePaperIds = [paperId];
  } else {
    effectivePaperIds = topicPaperIds.filter((candidate) => candidate === paperId);
  }
  if (effectivePaperIds !== undefined && effectivePaperIds.length === 0) {
    // No paper survives the combined constraint (e.g. the explicit paper lies
    // outside the topic subtree): skip artifact reads and reveal no existence.
    return { items: [], nextCursor: null, limit: take };
  }
  const paperWhere = effectivePaperIds === undefined ? {} : { paperId: { in: effectivePaperIds } };
  const memberWhere = memberId === undefined ? {} : { authorId: memberId };

  const merged: MergedRow[] = [];

  if (type === undefined || type === "annotation") {
    const annotations: AnnotationRow[] = await db.annotation.findMany({
      where: {
        workspaceId,
        ...visibleAnnotationWhere(viewerId),
        ...paperWhere,
        ...memberWhere,
        // The keyset predicate has its own OR; combining via AND preserves the
        // central visibility OR on every page (never overwrite it).
        ...(cursor === undefined ? {} : { AND: [cursorWhere(cursor, "annotation")] })
      },
      select: {
        id: true,
        paperId: true,
        visibility: true,
        createdAt: true,
        author: { select: { id: true, name: true } }
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: take + 1
    });
    merged.push(
      ...annotations.map((row) => ({
        id: row.id,
        artifactType: "annotation" as const,
        paperId: row.paperId,
        visibility: row.visibility,
        createdAt: row.createdAt,
        author: row.author
      }))
    );
  }

  if (type === undefined || type === "comment") {
    const comments: CommentRow[] = await db.comment.findMany({
      where: {
        workspaceId,
        parentId: null,
        ...visibleCommentWhere(viewerId),
        ...paperWhere,
        ...memberWhere,
        ...(cursor === undefined ? {} : { AND: [cursorWhere(cursor, "comment")] })
      },
      select: {
        id: true,
        paperId: true,
        annotationId: true,
        createdAt: true,
        author: { select: { id: true, name: true } },
        annotation: { select: { visibility: true } }
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: take + 1
    });
    merged.push(
      ...comments.map((row) => ({
        id: row.id,
        artifactType: "comment" as const,
        paperId: row.paperId,
        visibility: effectiveCommentVisibility(row),
        createdAt: row.createdAt,
        author: row.author
      }))
    );
  }

  merged.sort(compareRows);
  const page = merged.slice(0, take);
  const hasMore = merged.length > take;
  if (page.length === 0) {
    return { items: [], nextCursor: null, limit: take };
  }

  const paperIds = [...new Set(page.map((row) => row.paperId))];
  const annotationIds = page.filter((row) => row.artifactType === "annotation").map((row) => row.id);
  const topLevelCommentIds = page.filter((row) => row.artifactType === "comment").map((row) => row.id);

  // Batched derived data: no per-row queries (no N+1).
  const [topicLinks, papers, annotationThreadCounts, replyCounts] = await Promise.all([
    db.workspacePaperTopic.findMany({
      where: { workspaceId, paperId: { in: paperIds }, topic: { archivedAt: null } },
      select: { paperId: true, topicId: true }
    }),
    db.paper.findMany({ where: { id: { in: paperIds } }, select: { id: true, title: true } }),
    annotationIds.length === 0
      ? Promise.resolve([])
      : db.comment.groupBy({
          by: ["annotationId"],
          where: { workspaceId, annotationId: { in: annotationIds }, ...visibleCommentWhere(viewerId) },
          _count: { _all: true }
        }),
    topLevelCommentIds.length === 0
      ? Promise.resolve([])
      : db.comment.groupBy({
          by: ["parentId"],
          where: { workspaceId, parentId: { in: topLevelCommentIds }, ...visibleCommentWhere(viewerId) },
          _count: { _all: true }
        })
  ]);

  const topicIdsByPaper = new Map<string, string[]>();
  for (const link of topicLinks) {
    const ids = topicIdsByPaper.get(link.paperId) ?? [];
    ids.push(link.topicId);
    topicIdsByPaper.set(link.paperId, ids);
  }
  const titleByPaper = new Map(papers.map((paper) => [paper.id, paper.title]));
  const threadCountByAnnotation = new Map(
    annotationThreadCounts.map((row) => [row.annotationId, row._count._all])
  );
  const replyCountByParent = new Map(replyCounts.map((row) => [row.parentId, row._count._all]));

  const items: ContributionItem[] = page.map((row) => ({
    id: row.id,
    artifactType: row.artifactType,
    paperId: row.paperId,
    paperTitle: titleByPaper.get(row.paperId) ?? null,
    topicIds: topicIdsByPaper.get(row.paperId) ?? [],
    author: row.author,
    visibility: row.visibility,
    createdAt: row.createdAt.toISOString(),
    deepLink: deepLink(workspaceId, row.paperId, row.artifactType, row.id),
    replyCount:
      row.artifactType === "annotation"
        ? (threadCountByAnnotation.get(row.id) ?? 0)
        : (replyCountByParent.get(row.id) ?? 0)
  }));

  return {
    items,
    // Cursor always points at the last returned row, so paging is stable even
    // when `limit` is at the cap and rows share a createdAt value.
    nextCursor: hasMore
      ? encodeCursor({
          v: 1,
          createdAt: page[page.length - 1]!.createdAt.toISOString(),
          id: page[page.length - 1]!.id,
          artifactType: page[page.length - 1]!.artifactType
        })
      : null,
    limit: take
  };
}
