import { Prisma } from "@prisma/client";
import type {
  LibraryResource,
  PrismaClient,
  WorkspacePaperState
} from "@prisma/client";

/**
 * L1a-02 — LibraryResource catalog synchronization.
 *
 * Every production path that creates a `WorkspacePaper` must call
 * `ensureLibraryResourceForWorkspacePaper` in the same transaction. State
 * transitions must call `syncLibraryResourceState` in the same transaction.
 *
 * The helper never copies bytes, creates Documents, changes access scope, or
 * transfers ownership. It only maintains the catalog wrapper:
 *   - one row per (workspaceId, paperId), enforced by the database;
 *   - category PAPER, accessScope WORKSPACE on creation;
 *   - title/description derived from authoritative Paper metadata;
 *   - owner from importedById only when that user is an ACTIVE member;
 *   - state mapped from WorkspacePaper.state.
 */

type Database = PrismaClient | Prisma.TransactionClient;

export const LIBRARY_RESOURCE_UNASSIGNED_OWNER = "Unassigned";
export const LIBRARY_RESOURCE_MEMBER_LABEL = "Member";
export const LIBRARY_RESOURCE_FORMER_MEMBER_LABEL = "Former member";
export const DEFAULT_LIBRARY_RESOURCE_BATCH_SIZE = 200;
export const MAX_LIBRARY_RESOURCE_BATCH_SIZE = 500;

export interface LibraryResourceOwner {
  ownerId: string | null;
  ownerNameSnapshot: string;
}

export interface EnsureLibraryResourceInput {
  workspaceId: string;
  paperId: string;
  /** Defaults to the current WorkspacePaper.state. */
  state?: WorkspacePaperState | undefined;
  /**
   * Archived timestamp. Omit for backfill/ensure so an existing authoritative
   * timestamp is preserved; pass a timestamp for a live archive event; pass
   * null for restore.
   */
  archivedAt?: Date | null | undefined;
  /** If an existing resource disagrees with WorkspacePaper, align state only. */
  syncState?: boolean | undefined;
  /**
   * Backfill-only optimization: precomputed owner for this
   * (workspaceId, importedById) pair. Routes omit it and resolve normally.
   */
  owner?: LibraryResourceOwner | undefined;
}

export interface EnsureLibraryResourceResult {
  resource: LibraryResource;
  created: boolean;
  stateUpdated: boolean;
}

export class LibraryResourceMetadataError extends Error {
  readonly code = "LIBRARY_RESOURCE_TITLE_MISSING";
  constructor(
    readonly workspaceId: string,
    readonly paperId: string
  ) {
    super(
      `WorkspacePaper ${workspaceId}/${paperId} has no non-blank Paper title; refusing to fabricate LibraryResource metadata.`
    );
    this.name = "LibraryResourceMetadataError";
  }
}

export function mapWorkspacePaperState(state: WorkspacePaperState) {
  return state === "archived" ? "ARCHIVED" : "ACTIVE";
}

function normalizeOwnerName(name: string | null | undefined, fallback: string): string {
  const trimmed = name?.trim();
  return trimmed ? trimmed : fallback;
}

/**
 * Resolve the approved L0 owner rule:
 *   - active membership -> ownerId = importedById, snapshot = user.name || "Member";
 *   - inactive/missing membership but user exists -> ownerId null, snapshot = name || "Former member";
 *   - null/deleted importer -> ownerId null, snapshot = "Unassigned".
 *
 * Never uses email, Paper authors, Workspace creator or role as owner.
 */
export async function resolveLibraryResourceOwner(
  db: Database,
  workspaceId: string,
  importedById: string | null | undefined
): Promise<LibraryResourceOwner> {
  if (!importedById) {
    return {
      ownerId: null,
      ownerNameSnapshot: LIBRARY_RESOURCE_UNASSIGNED_OWNER
    };
  }

  const membership = await db.workspaceMembership.findFirst({
    where: { workspaceId, userId: importedById, status: "ACTIVE" },
    select: { user: { select: { name: true } } }
  });
  if (membership) {
    return {
      ownerId: importedById,
      ownerNameSnapshot: normalizeOwnerName(
        membership.user.name,
        LIBRARY_RESOURCE_MEMBER_LABEL
      )
    };
  }

  const user = await db.user.findUnique({
    where: { id: importedById },
    select: { name: true }
  });
  return {
    ownerId: null,
    ownerNameSnapshot: normalizeOwnerName(
      user?.name,
      LIBRARY_RESOURCE_FORMER_MEMBER_LABEL
    )
  };
}

function deriveMetadata(paper: { title: string; abstract: string | null }, workspaceId: string, paperId: string) {
  const title = paper.title.trim();
  if (!title) {
    throw new LibraryResourceMetadataError(workspaceId, paperId);
  }
  return {
    title,
    description: paper.abstract?.trim() ? paper.abstract.trim() : null
  };
}

function datesEqual(left: Date | null, right: Date | null): boolean {
  if (left === null || right === null) return left === right;
  return left.getTime() === right.getTime();
}

/**
 * Ensure exactly one LibraryResource exists for a WorkspacePaper.
 *
 * Safe to call repeatedly and concurrently: the unique `(workspaceId,paperId)`
 * constraint is the final duplicate guard, and `upsert` never overwrites
 * metadata or ownership. `syncState` updates only state/archivedAt.
 */
export async function ensureLibraryResourceForWorkspacePaper(
  db: Database,
  input: EnsureLibraryResourceInput
): Promise<EnsureLibraryResourceResult> {
  const workspacePaper = await db.workspacePaper.findUnique({
    where: {
      workspaceId_paperId: {
        workspaceId: input.workspaceId,
        paperId: input.paperId
      }
    },
    select: {
      workspaceId: true,
      paperId: true,
      state: true,
      importedById: true,
      paper: { select: { title: true, abstract: true } }
    }
  });
  if (!workspacePaper) {
    throw new Error(
      `Cannot create LibraryResource for missing WorkspacePaper ${input.workspaceId}/${input.paperId}`
    );
  }

  const desiredState = mapWorkspacePaperState(input.state ?? workspacePaper.state);
  const existing = await db.libraryResource.findUnique({
    where: {
      workspaceId_paperId: {
        workspaceId: input.workspaceId,
        paperId: input.paperId
      }
    }
  });

  if (existing) {
    if (!input.syncState) {
      return { resource: existing, created: false, stateUpdated: false };
    }
    const desiredArchivedAt =
      desiredState === "ACTIVE"
        ? null
        : input.archivedAt === undefined
          ? existing.archivedAt
          : input.archivedAt;
    if (existing.state === desiredState && datesEqual(existing.archivedAt, desiredArchivedAt)) {
      return { resource: existing, created: false, stateUpdated: false };
    }
    const updated = await db.libraryResource.update({
      where: { id: existing.id },
      data: { state: desiredState, archivedAt: desiredArchivedAt }
    });
    return { resource: updated, created: false, stateUpdated: true };
  }

  const owner =
    input.owner ??
    (await resolveLibraryResourceOwner(
      db,
      workspacePaper.workspaceId,
      workspacePaper.importedById
    ));
  const metadata = deriveMetadata(workspacePaper.paper, workspacePaper.workspaceId, workspacePaper.paperId);
  const desiredArchivedAt =
    desiredState === "ACTIVE" ? null : input.archivedAt === undefined ? null : input.archivedAt;

  // Upsert closes the check-then-create race. `update: {}` means a concurrent
  // creator wins without overwriting metadata or ownership.
  const resource = await db.libraryResource.upsert({
    where: {
      workspaceId_paperId: {
        workspaceId: input.workspaceId,
        paperId: input.paperId
      }
    },
    update: {},
    create: {
      workspaceId: input.workspaceId,
      paperId: input.paperId,
      category: "PAPER",
      title: metadata.title,
      description: metadata.description,
      ownerId: owner.ownerId,
      ownerNameSnapshot: owner.ownerNameSnapshot,
      accessScope: "WORKSPACE",
      state: desiredState,
      archivedAt: desiredArchivedAt
    }
  });

  if (input.syncState) {
    const desiredAt =
      desiredState === "ACTIVE"
        ? null
        : input.archivedAt === undefined
          ? resource.archivedAt
          : input.archivedAt;
    if (resource.state !== desiredState || !datesEqual(resource.archivedAt, desiredAt)) {
      const updated = await db.libraryResource.update({
        where: { id: resource.id },
        data: { state: desiredState, archivedAt: desiredAt }
      });
      return { resource: updated, created: true, stateUpdated: true };
    }
  }

  return { resource, created: true, stateUpdated: false };
}

/**
 * Synchronize a WorkspacePaper state transition to its LibraryResource in the
 * same transaction. Creates the resource if it is missing (defensive; backfill
 * should have run), but never changes access scope or ownership.
 */
export async function syncLibraryResourceState(
  db: Database,
  input: {
    workspaceId: string;
    paperId: string;
    state: WorkspacePaperState;
    archivedAt?: Date | null;
  }
): Promise<EnsureLibraryResourceResult> {
  return ensureLibraryResourceForWorkspacePaper(db, {
    workspaceId: input.workspaceId,
    paperId: input.paperId,
    state: input.state,
    archivedAt: input.archivedAt,
    syncState: true
  });
}

// ---------------------------------------------------------------------------
// Backfill
// ---------------------------------------------------------------------------

export interface LibraryResourceBackfillOptions {
  /** Defaults to 200; clamped to 1..500. */
  batchSize?: number | undefined;
  workspaceId?: string | undefined;
  /** Defaults to false: a dry run. */
  apply?: boolean | undefined;
}

export interface LibraryResourceBackfillConflict {
  workspacePaperId: string;
  workspaceId: string;
  paperId: string;
  reason: "PAPER_TITLE_MISSING";
}

export interface LibraryResourceBackfillReport {
  ok: boolean;
  applied: boolean;
  workspaceId: string | null;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  batchSize: number;
  workspacePapers: number;
  resourcesBefore: number;
  resourcesAfter: number;
  created: number;
  alreadyPresent: number;
  missingBefore: number;
  missingAfter: number;
  stateMismatchesBefore: number;
  stateMismatchesAfter: number;
  scanned: number;
  conflicts: LibraryResourceBackfillConflict[];
  conflictsTruncated: boolean;
}

interface MissingRow {
  count: number;
}

interface ConflictRow {
  workspacePaperId: string;
  workspaceId: string;
  paperId: string;
}

interface BackfillPageRow {
  id: string;
  workspaceId: string;
  paperId: string;
  state: WorkspacePaperState;
  importedById: string | null;
}

function ownerKey(workspaceId: string, userId: string): string {
  return `${workspaceId}\u0000${userId}`;
}

async function loadOwnerMap(
  db: Database,
  rows: readonly BackfillPageRow[]
): Promise<Map<string, LibraryResourceOwner>> {
  const pairs = new Map<string, { workspaceId: string; userId: string }>();
  for (const row of rows) {
    if (row.importedById) {
      pairs.set(ownerKey(row.workspaceId, row.importedById), {
        workspaceId: row.workspaceId,
        userId: row.importedById
      });
    }
  }

  const result = new Map<string, LibraryResourceOwner>();
  const pairList = [...pairs.values()];
  const memberships =
    pairList.length === 0
      ? []
      : await db.workspaceMembership.findMany({
          where: {
            status: "ACTIVE",
            OR: pairList.map((pair) => ({
              workspaceId: pair.workspaceId,
              userId: pair.userId
            }))
          },
          select: {
            workspaceId: true,
            userId: true,
            user: { select: { name: true } }
          }
        });
  const active = new Map(
    memberships.map((membership) => [
      ownerKey(membership.workspaceId, membership.userId),
      normalizeOwnerName(membership.user.name, LIBRARY_RESOURCE_MEMBER_LABEL)
    ])
  );

  const userIds = [...new Set(pairList.map((pair) => pair.userId))];
  const users =
    userIds.length === 0
      ? []
      : await db.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, name: true }
        });
  const userNames = new Map(users.map((user) => [user.id, user.name]));

  for (const row of rows) {
    if (!row.importedById) {
      result.set(ownerKey(row.workspaceId, "__null__"), {
        ownerId: null,
        ownerNameSnapshot: LIBRARY_RESOURCE_UNASSIGNED_OWNER
      });
      continue;
    }
    const key = ownerKey(row.workspaceId, row.importedById);
    const activeName = active.get(key);
    if (activeName) {
      result.set(key, { ownerId: row.importedById, ownerNameSnapshot: activeName });
      continue;
    }
    result.set(key, {
      ownerId: null,
      ownerNameSnapshot: normalizeOwnerName(
        userNames.get(row.importedById),
        LIBRARY_RESOURCE_FORMER_MEMBER_LABEL
      )
    });
  }

  return result;
}

function ownerForRow(
  owners: Map<string, LibraryResourceOwner>,
  row: BackfillPageRow
): LibraryResourceOwner {
  return (
    owners.get(
      row.importedById
        ? ownerKey(row.workspaceId, row.importedById)
        : ownerKey(row.workspaceId, "__null__")
    ) ?? {
      ownerId: null,
      ownerNameSnapshot: LIBRARY_RESOURCE_UNASSIGNED_OWNER
    }
  );
}

/**
 * Idempotent, batched backfill of LibraryResource for all WorkspacePaper rows.
 *
 * Preflight refuses to write anything if any Paper has a blank title; that is a
 * metadata conflict, not something to fabricate. Each batch is one transaction.
 * The unique `(workspaceId, paperId)` constraint and `upsert` make retries and
 * concurrent creation safe.
 */
export async function runLibraryResourceBackfill(
  db: PrismaClient,
  options: LibraryResourceBackfillOptions = {}
): Promise<LibraryResourceBackfillReport> {
  const started = Date.now();
  const startedAt = new Date(started).toISOString();
  const batchSize = Math.min(
    MAX_LIBRARY_RESOURCE_BATCH_SIZE,
    Math.max(1, Math.trunc(options.batchSize ?? DEFAULT_LIBRARY_RESOURCE_BATCH_SIZE))
  );
  const workspaceId = options.workspaceId?.trim() || null;
  const apply = options.apply ?? false;
  const workspaceWhere = workspaceId ? { workspaceId } : {};
  const workspaceFilter = workspaceId
    ? Prisma.sql`AND wp."workspaceId" = ${workspaceId}`
    : Prisma.empty;

  const workspacePapers = await db.workspacePaper.count({ where: workspaceWhere });
  const resourcesBefore = await db.libraryResource.count({ where: workspaceWhere });
  const missingBeforeRows = await db.$queryRaw<MissingRow[]>(Prisma.sql`
    SELECT COUNT(*)::int AS "count"
    FROM "WorkspacePaper" wp
    LEFT JOIN "LibraryResource" lr
      ON lr."workspaceId" = wp."workspaceId" AND lr."paperId" = wp."paperId"
    WHERE lr."id" IS NULL ${workspaceFilter}
  `);
  const stateMismatchBeforeRows = await db.$queryRaw<MissingRow[]>(Prisma.sql`
    SELECT COUNT(*)::int AS "count"
    FROM "WorkspacePaper" wp
    JOIN "LibraryResource" lr
      ON lr."workspaceId" = wp."workspaceId" AND lr."paperId" = wp."paperId"
    WHERE (
      (wp."state" = 'archived' AND lr."state" = 'ACTIVE')
      OR (wp."state" = 'visible' AND lr."state" = 'ARCHIVED')
    ) ${workspaceFilter}
  `);
  const conflictRows = await db.$queryRaw<ConflictRow[]>(Prisma.sql`
    SELECT
      wp."id" AS "workspacePaperId",
      wp."workspaceId" AS "workspaceId",
      wp."paperId" AS "paperId"
    FROM "WorkspacePaper" wp
    JOIN "Paper" p ON p."id" = wp."paperId"
    WHERE char_length(btrim(p."title")) = 0 ${workspaceFilter}
    ORDER BY wp."id" ASC
  `);
  const conflicts = conflictRows.slice(0, 100).map((row) => ({
    workspacePaperId: row.workspacePaperId,
    workspaceId: row.workspaceId,
    paperId: row.paperId,
    reason: "PAPER_TITLE_MISSING" as const
  }));

  const finish = (
    patch: Partial<LibraryResourceBackfillReport>
  ): LibraryResourceBackfillReport => {
    const finished = Date.now();
    return {
      ok: false,
      applied: false,
      workspaceId,
      startedAt,
      finishedAt: new Date(finished).toISOString(),
      durationMs: finished - started,
      batchSize,
      workspacePapers,
      resourcesBefore,
      resourcesAfter: resourcesBefore,
      created: 0,
      alreadyPresent: resourcesBefore,
      missingBefore: missingBeforeRows[0]?.count ?? 0,
      missingAfter: missingBeforeRows[0]?.count ?? 0,
      stateMismatchesBefore: stateMismatchBeforeRows[0]?.count ?? 0,
      stateMismatchesAfter: stateMismatchBeforeRows[0]?.count ?? 0,
      scanned: 0,
      conflicts,
      conflictsTruncated: conflictRows.length > conflicts.length,
      ...patch
    };
  };

  if (conflicts.length > 0) {
    return finish({ ok: false, applied: false });
  }

  let scanned = 0;
  if (apply) {
    let cursor: string | undefined;
    for (;;) {
      const page: BackfillPageRow[] = await db.workspacePaper.findMany({
        where: workspaceWhere,
        orderBy: { id: "asc" },
        take: batchSize,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        select: {
          id: true,
          workspaceId: true,
          paperId: true,
          state: true,
          importedById: true
        }
      });
      if (page.length === 0) break;

      const owners = await loadOwnerMap(db, page);
      await db.$transaction(async (tx) => {
        for (const row of page) {
          await ensureLibraryResourceForWorkspacePaper(tx, {
            workspaceId: row.workspaceId,
            paperId: row.paperId,
            state: row.state,
            // Backfill must not invent an archive timestamp.
            archivedAt: undefined,
            syncState: true,
            owner: ownerForRow(owners, row)
          });
        }
      });

      scanned += page.length;
      cursor = page[page.length - 1]!.id;
      if (page.length < batchSize) break;
    }
  }

  const resourcesAfter = await db.libraryResource.count({ where: workspaceWhere });
  const missingAfterRows = await db.$queryRaw<MissingRow[]>(Prisma.sql`
    SELECT COUNT(*)::int AS "count"
    FROM "WorkspacePaper" wp
    LEFT JOIN "LibraryResource" lr
      ON lr."workspaceId" = wp."workspaceId" AND lr."paperId" = wp."paperId"
    WHERE lr."id" IS NULL ${workspaceFilter}
  `);
  const stateMismatchAfterRows = await db.$queryRaw<MissingRow[]>(Prisma.sql`
    SELECT COUNT(*)::int AS "count"
    FROM "WorkspacePaper" wp
    JOIN "LibraryResource" lr
      ON lr."workspaceId" = wp."workspaceId" AND lr."paperId" = wp."paperId"
    WHERE (
      (wp."state" = 'archived' AND lr."state" = 'ACTIVE')
      OR (wp."state" = 'visible' AND lr."state" = 'ARCHIVED')
    ) ${workspaceFilter}
  `);

  const missingAfter = missingAfterRows[0]?.count ?? 0;
  const stateMismatchesAfter = stateMismatchAfterRows[0]?.count ?? 0;
  const created = Math.max(0, resourcesAfter - resourcesBefore);

  return finish({
    ok: !apply || (missingAfter === 0 && stateMismatchesAfter === 0),
    applied: apply,
    resourcesAfter,
    created,
    alreadyPresent: resourcesBefore,
    missingAfter,
    stateMismatchesAfter,
    scanned
  });
}
