import { prisma } from "@paper-viewer/db";
import {
  DEFAULT_DISCUSSION_LIMIT,
  DISCUSSION_ANCHOR_TYPES,
  DISCUSSION_BODY_MAX,
  MAX_DISCUSSION_LIMIT,
  canCreateDiscussion,
  canModifyDiscussion,
  canReadDiscussion,
  type DiscussionAnchorType
} from "@paper-viewer/core/discussions";
import type { WorkspaceRole } from "@paper-viewer/core/permissions";
import { visibleResearchOutputWhere } from "@paper-viewer/core/visibility";
import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { recordActivity } from "./background/activities";
import { libraryResourceReadScopeWhere } from "./library-access";

/**
 * P5-T03 — Workspace-scoped Discussion service.
 *
 * Every read and mutation resolves and authorizes the single anchor first.
 * Discussion carries no visibility column, so a PERSONAL report/finding remains
 * author-only and OWNER/ADMIN get no automatic access. Deletion is a tombstone:
 * the body is cleared and `deletedAt` is set, while replies and attribution stay.
 */

export type DiscussionAuthor = {
  id: string | null;
  name: string;
  formerMember: boolean;
};

export type DiscussionDto = {
  id: string;
  anchorType: DiscussionAnchorType;
  anchorId: string;
  parentId: string | null;
  body: string;
  pageNumber: number | null;
  quotedText: string | null;
  deleted: boolean;
  deletedAt: string | null;
  author: DiscussionAuthor;
  createdAt: string;
  updatedAt: string;
};

export type DiscussionPage = {
  items: DiscussionDto[];
  nextCursor: string | null;
  limit: number;
};

export type DiscussionActor = {
  id: string;
  name: string | null;
  role: WorkspaceRole;
};

export class DiscussionError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string
  ) {
    super(message);
    this.name = "DiscussionError";
  }
}

const discussionSelect = {
  id: true,
  anchorReportId: true,
  anchorFindingId: true,
  anchorTaskId: true,
  authorId: true,
  authorNameSnapshot: true,
  parentId: true,
  body: true,
  pageNumber: true,
  quotedText: true,
  deletedAt: true,
  createdAt: true,
  updatedAt: true
} satisfies Prisma.DiscussionSelect;

type DiscussionRow = Prisma.DiscussionGetPayload<{ select: typeof discussionSelect }>;

type ResolvedAnchor = {
  type: DiscussionAnchorType;
  id: string;
  visibility: "PERSONAL" | "WORKSPACE";
  authorId: string | null;
};

function toIso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

function anchorFromRow(row: DiscussionRow): { type: DiscussionAnchorType; id: string } {
  if (row.anchorReportId) return { type: "REPORT", id: row.anchorReportId };
  if (row.anchorFindingId) return { type: "FINDING", id: row.anchorFindingId };
  if (row.anchorTaskId) return { type: "TASK", id: row.anchorTaskId };
  // The exactly-one-anchor CHECK makes this unreachable.
  throw new DiscussionError("Discussion anchor is invalid", 500, "DISCUSSION_BROKEN_ANCHOR");
}

export function serializeDiscussion(row: DiscussionRow): DiscussionDto {
  const anchor = anchorFromRow(row);
  return {
    id: row.id,
    anchorType: anchor.type,
    anchorId: anchor.id,
    parentId: row.parentId,
    body: row.deletedAt ? "" : row.body,
    pageNumber: row.deletedAt ? null : row.pageNumber,
    quotedText: row.deletedAt ? null : row.quotedText,
    deleted: row.deletedAt !== null,
    deletedAt: toIso(row.deletedAt),
    author: {
      id: row.authorId,
      name: row.authorNameSnapshot,
      formerMember: row.authorId === null
    },
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
}

async function resolveAnchor(
  db: PrismaClient | Prisma.TransactionClient,
  params: {
    workspaceId: string;
    viewerId: string;
    anchorType: DiscussionAnchorType;
    anchorId: string;
  }
): Promise<ResolvedAnchor> {
  if (params.anchorType === "REPORT") {
    const row = await db.readingReport.findFirst({
      where: {
        id: params.anchorId,
        workspaceId: params.workspaceId,
        archivedAt: null,
        AND: [
          visibleResearchOutputWhere(params.viewerId),
          {
            OR: [
              { paperId: null },
              {
                paper: {
                  libraryResource: { is: libraryResourceReadScopeWhere(params.viewerId) }
                }
              }
            ]
          }
        ]
      },
      select: { id: true, visibility: true, authorId: true }
    });
    if (!row) {
      throw new DiscussionError("Anchor not found", 404, "DISCUSSION_ANCHOR_NOT_FOUND");
    }
    return {
      type: "REPORT",
      id: row.id,
      visibility: row.visibility,
      authorId: row.authorId
    };
  }

  if (params.anchorType === "FINDING") {
    const row = await db.researchFinding.findFirst({
      where: {
        id: params.anchorId,
        workspaceId: params.workspaceId,
        archivedAt: null,
        AND: [
          visibleResearchOutputWhere(params.viewerId),
          {
            OR: [
              { paperId: null },
              {
                paper: {
                  libraryResource: { is: libraryResourceReadScopeWhere(params.viewerId) }
                }
              }
            ]
          }
        ]
      },
      select: { id: true, visibility: true, authorId: true }
    });
    if (!row) {
      throw new DiscussionError("Anchor not found", 404, "DISCUSSION_ANCHOR_NOT_FOUND");
    }
    return {
      type: "FINDING",
      id: row.id,
      visibility: row.visibility,
      authorId: row.authorId
    };
  }

  const task = await db.researchTask.findFirst({
    where: {
      id: params.anchorId,
      workspaceId: params.workspaceId,
      archivedAt: null
    },
    select: { id: true }
  });
  if (!task) {
    throw new DiscussionError("Anchor not found", 404, "DISCUSSION_ANCHOR_NOT_FOUND");
  }
  // Human research tasks are Workspace-visible by design (no PERSONAL field).
  return { type: "TASK", id: task.id, visibility: "WORKSPACE", authorId: null };
}

function assertCanParticipate(actor: DiscussionActor, anchor: ResolvedAnchor): void {
  if (!canCreateDiscussion(actor.role, anchor.visibility, anchor.authorId === actor.id)) {
    throw new DiscussionError("Forbidden", 403, "FORBIDDEN");
  }
}

function assertCanRead(actor: DiscussionActor, anchor: ResolvedAnchor): void {
  if (!canReadDiscussion(actor.role, anchor.visibility, anchor.authorId === actor.id)) {
    throw new DiscussionError("Forbidden", 403, "FORBIDDEN");
  }
}

function anchorWhere(
  anchor: ResolvedAnchor
): Prisma.DiscussionWhereInput {
  switch (anchor.type) {
    case "REPORT":
      return { anchorReportId: anchor.id };
    case "FINDING":
      return { anchorFindingId: anchor.id };
    case "TASK":
      return { anchorTaskId: anchor.id };
  }
}

function anchorForeignKey(
  anchor: ResolvedAnchor
): { anchorReportId: string } | { anchorFindingId: string } | { anchorTaskId: string } {
  switch (anchor.type) {
    case "REPORT":
      return { anchorReportId: anchor.id };
    case "FINDING":
      return { anchorFindingId: anchor.id };
    case "TASK":
      return { anchorTaskId: anchor.id };
  }
}

function activityMetadata(
  row: DiscussionRow
): { discussionId: string; anchorType: DiscussionAnchorType; anchorId: string; parentId?: string } {
  const anchor = anchorFromRow(row);
  return {
    discussionId: row.id,
    anchorType: anchor.type,
    anchorId: anchor.id,
    ...(row.parentId ? { parentId: row.parentId } : {})
  };
}

const cursorSchema = z.object({
  v: z.literal(1),
  createdAt: z.string().datetime(),
  id: z.string().min(1)
});

type DiscussionCursor = z.infer<typeof cursorSchema>;

function encodeCursor(cursor: DiscussionCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

function decodeCursor(raw: string): DiscussionCursor {
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    throw new DiscussionError("Invalid cursor", 400, "INVALID_INPUT");
  }
  const parsed = cursorSchema.safeParse(decoded);
  if (!parsed.success || encodeCursor(parsed.data) !== raw) {
    throw new DiscussionError("Invalid cursor", 400, "INVALID_INPUT");
  }
  return parsed.data;
}

function cursorWhere(cursor: string | undefined): Prisma.DiscussionWhereInput {
  if (!cursor) return {};
  const payload = decodeCursor(cursor);
  const createdAt = new Date(payload.createdAt);
  return {
    OR: [{ createdAt: { gt: createdAt } }, { createdAt, id: { gt: payload.id } }]
  };
}

function parseLimit(url: URL): number {
  const raw = url.searchParams.get("limit");
  if (raw === null || raw.trim() === "") return DEFAULT_DISCUSSION_LIMIT;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new DiscussionError("Validation failed", 400, "INVALID_INPUT");
  }
  return Math.min(value, MAX_DISCUSSION_LIMIT);
}

const discussionQuerySchema = z.object({
  anchorType: z.enum(DISCUSSION_ANCHOR_TYPES),
  anchorId: z.string().min(1).max(200),
  cursor: z.string().min(1).optional()
});

export type DiscussionFilters = {
  anchorType: DiscussionAnchorType;
  anchorId: string;
  cursor?: string;
  limit: number;
};

export function parseDiscussionQuery(url: URL): DiscussionFilters {
  const parsed = discussionQuerySchema.safeParse({
    anchorType: url.searchParams.get("anchorType") ?? undefined,
    anchorId: url.searchParams.get("anchorId") ?? undefined,
    cursor: url.searchParams.get("cursor") ?? undefined
  });
  if (!parsed.success) {
    throw new DiscussionError("Validation failed", 400, "INVALID_INPUT");
  }
  return {
    anchorType: parsed.data.anchorType,
    anchorId: parsed.data.anchorId,
    ...(parsed.data.cursor ? { cursor: parsed.data.cursor } : {}),
    limit: parseLimit(url)
  };
}

export async function listDiscussions(
  params: {
    workspaceId: string;
    viewerId: string;
    actorRole: WorkspaceRole;
    filters: DiscussionFilters;
  },
  db: PrismaClient = prisma
): Promise<DiscussionPage> {
  const anchor = await resolveAnchor(db, {
    workspaceId: params.workspaceId,
    viewerId: params.viewerId,
    anchorType: params.filters.anchorType,
    anchorId: params.filters.anchorId
  });
  assertCanRead(
    { id: params.viewerId, name: null, role: params.actorRole },
    anchor
  );

  const rows = await db.discussion.findMany({
    where: {
      workspaceId: params.workspaceId,
      ...anchorWhere(anchor),
      ...cursorWhere(params.filters.cursor)
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: params.filters.limit + 1,
    select: discussionSelect
  });
  const hasMore = rows.length > params.filters.limit;
  const pageRows = hasMore ? rows.slice(0, params.filters.limit) : rows;
  const last = pageRows.at(-1);
  return {
    items: pageRows.map(serializeDiscussion),
    nextCursor:
      hasMore && last
        ? encodeCursor({ v: 1, createdAt: last.createdAt.toISOString(), id: last.id })
        : null,
    limit: params.filters.limit
  };
}

export async function getDiscussion(
  params: {
    workspaceId: string;
    viewerId: string;
    actorRole: WorkspaceRole;
    discussionId: string;
  },
  db: PrismaClient = prisma
): Promise<DiscussionDto> {
  const row = await db.discussion.findFirst({
    where: { id: params.discussionId, workspaceId: params.workspaceId },
    select: discussionSelect
  });
  if (!row) {
    throw new DiscussionError("Discussion not found", 404, "DISCUSSION_NOT_FOUND");
  }
  const anchorRef = anchorFromRow(row);
  const anchor = await resolveAnchor(db, {
    workspaceId: params.workspaceId,
    viewerId: params.viewerId,
    anchorType: anchorRef.type,
    anchorId: anchorRef.id
  });
  assertCanRead({ id: params.viewerId, name: null, role: params.actorRole }, anchor);
  return serializeDiscussion(row);
}

export type CreateDiscussionInput = {
  workspaceId: string;
  actor: DiscussionActor;
  anchorType: DiscussionAnchorType;
  anchorId: string;
  body: string;
  parentId?: string | null | undefined;
  pageNumber?: number | null | undefined;
  quotedText?: string | null | undefined;
};

export async function createDiscussion(
  input: CreateDiscussionInput,
  db: PrismaClient = prisma
): Promise<DiscussionDto> {
  const body = input.body.trim();
  if (body === "") {
    throw new DiscussionError("Comment body is required", 400, "INVALID_INPUT");
  }
  if (body.length > DISCUSSION_BODY_MAX) {
    throw new DiscussionError("Comment body is too long", 400, "INVALID_INPUT");
  }
  const anchor = await resolveAnchor(db, {
    workspaceId: input.workspaceId,
    viewerId: input.actor.id,
    anchorType: input.anchorType,
    anchorId: input.anchorId
  });
  assertCanParticipate(input.actor, anchor);

  const created = await db.$transaction(async (tx) => {
    if (input.parentId) {
      const parent = await tx.discussion.findFirst({
        where: { id: input.parentId, workspaceId: input.workspaceId },
        select: discussionSelect
      });
      if (!parent) {
        throw new DiscussionError("Parent comment not found", 404, "DISCUSSION_PARENT_NOT_FOUND");
      }
      if (parent.deletedAt !== null) {
        throw new DiscussionError("Parent comment was deleted", 409, "DISCUSSION_PARENT_DELETED");
      }
      const parentAnchor = anchorFromRow(parent);
      if (parentAnchor.type !== anchor.type || parentAnchor.id !== anchor.id) {
        throw new DiscussionError(
          "Reply must stay in its parent thread",
          400,
          "DISCUSSION_PARENT_MISMATCH"
        );
      }
    }

    const row = await tx.discussion.create({
      data: {
        workspaceId: input.workspaceId,
        ...anchorForeignKey(anchor),
        authorId: input.actor.id,
        authorNameSnapshot: (input.actor.name?.trim() || input.actor.id).slice(0, 200),
        parentId: input.parentId ?? null,
        body,
        pageNumber: input.pageNumber ?? null,
        quotedText: input.quotedText?.trim() || null
      },
      select: discussionSelect
    });

    if (anchor.visibility === "WORKSPACE") {
      await recordActivity(tx, {
        workspaceId: input.workspaceId,
        actorId: input.actor.id,
        actorName: input.actor.name,
        type: "DISCUSSION_CREATED",
        resourceType: "discussion",
        resourceId: row.id,
        metadata: activityMetadata(row)
      });
    }
    return row;
  });

  return serializeDiscussion(created);
}

async function loadDiscussionForMutation(
  db: PrismaClient,
  workspaceId: string,
  discussionId: string
): Promise<DiscussionRow> {
  const row = await db.discussion.findFirst({
    where: { id: discussionId, workspaceId },
    select: discussionSelect
  });
  if (!row) {
    throw new DiscussionError("Discussion not found", 404, "DISCUSSION_NOT_FOUND");
  }
  return row;
}

async function authorizeMutation(
  db: PrismaClient,
  row: DiscussionRow,
  params: {
    workspaceId: string;
    actor: DiscussionActor;
  }
): Promise<ResolvedAnchor> {
  const anchorRef = anchorFromRow(row);
  const anchor = await resolveAnchor(db, {
    workspaceId: params.workspaceId,
    viewerId: params.actor.id,
    anchorType: anchorRef.type,
    anchorId: anchorRef.id
  });
  assertCanRead(params.actor, anchor);
  if (!canModifyDiscussion(params.actor.role, row.authorId === params.actor.id, anchor.visibility)) {
    throw new DiscussionError("Forbidden", 403, "FORBIDDEN");
  }
  if (row.deletedAt !== null) {
    throw new DiscussionError("Discussion was deleted", 404, "DISCUSSION_NOT_FOUND");
  }
  return anchor;
}

export async function updateDiscussion(
  input: {
    workspaceId: string;
    discussionId: string;
    actor: DiscussionActor;
    body: string;
  },
  db: PrismaClient = prisma
): Promise<DiscussionDto> {
  const body = input.body.trim();
  if (body === "") {
    throw new DiscussionError("Comment body is required", 400, "INVALID_INPUT");
  }
  if (body.length > DISCUSSION_BODY_MAX) {
    throw new DiscussionError("Comment body is too long", 400, "INVALID_INPUT");
  }
  const existing = await loadDiscussionForMutation(db, input.workspaceId, input.discussionId);
  const anchor = await authorizeMutation(db, existing, {
    workspaceId: input.workspaceId,
    actor: input.actor
  });

  const updated = await db.$transaction(async (tx) => {
    const result = await tx.discussion.updateMany({
      where: { id: input.discussionId, workspaceId: input.workspaceId, deletedAt: null },
      data: { body }
    });
    if (result.count !== 1) {
      throw new DiscussionError("Discussion changed concurrently", 409, "DISCUSSION_CONFLICT");
    }
    const row = await tx.discussion.findFirstOrThrow({
      where: { id: input.discussionId, workspaceId: input.workspaceId },
      select: discussionSelect
    });
    if (anchor.visibility === "WORKSPACE") {
      await recordActivity(tx, {
        workspaceId: input.workspaceId,
        actorId: input.actor.id,
        actorName: input.actor.name,
        type: "DISCUSSION_UPDATED",
        resourceType: "discussion",
        resourceId: row.id,
        metadata: activityMetadata(row)
      });
    }
    return row;
  });

  return serializeDiscussion(updated);
}

export async function deleteDiscussion(
  input: {
    workspaceId: string;
    discussionId: string;
    actor: DiscussionActor;
  },
  db: PrismaClient = prisma
): Promise<{ deleted: true }> {
  const existing = await loadDiscussionForMutation(db, input.workspaceId, input.discussionId);
  const anchor = await authorizeMutation(db, existing, {
    workspaceId: input.workspaceId,
    actor: input.actor
  });

  await db.$transaction(async (tx) => {
    const result = await tx.discussion.updateMany({
      where: { id: input.discussionId, workspaceId: input.workspaceId, deletedAt: null },
      data: { body: "", quotedText: null, pageNumber: null, deletedAt: new Date() }
    });
    if (result.count !== 1) {
      throw new DiscussionError("Discussion changed concurrently", 409, "DISCUSSION_CONFLICT");
    }
    if (anchor.visibility === "WORKSPACE") {
      await recordActivity(tx, {
        workspaceId: input.workspaceId,
        actorId: input.actor.id,
        actorName: input.actor.name,
        type: "DISCUSSION_DELETED",
        resourceType: "discussion",
        resourceId: input.discussionId,
        metadata: activityMetadata(existing)
      });
    }
  });

  return { deleted: true };
}

export function discussionErrorResponse(error: unknown): Response {
  if (error instanceof DiscussionError) {
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  }
  throw error;
}
