import { prisma } from "@paper-viewer/db";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import {
  PROJECT_DESCRIPTION_MAX,
  PROJECT_LIST_DEFAULT_LIMIT,
  PROJECT_LIST_MAX_LIMIT,
  PROJECT_NAME_MAX,
  PROJECT_SORT_ORDER_MAX,
  normalizeProjectLeadSnapshot,
  projectLeadState,
  type ProjectLeadStateValue
} from "@paper-viewer/core/projects";
import { canManageProjects, type WorkspaceRole } from "@paper-viewer/core/permissions";
import { RESEARCH_TASK_ACTIVE_STATUSES } from "@paper-viewer/core/research-tasks";
import { decodeActivityCursor, encodeActivityCursor } from "./background/activities";
import { libraryResourceReadScopeWhere } from "./library-access";
import { recordProjectActivity } from "./project-activity";

export {
  PROJECT_DESCRIPTION_MAX,
  PROJECT_NAME_MAX,
  PROJECT_SORT_ORDER_MAX
} from "@paper-viewer/core/projects";

/**
 * Project Manager V1 — Workspace-authoritative Project service.
 *
 * Project access is Workspace membership (ADR-005); there is no ProjectMember.
 * Every lookup is keyed by the authoritative route workspace id, so a foreign
 * project id is indistinguishable from a missing one (404, never an existence
 * oracle). The composite database FKs are the structural tenancy guarantee; the
 * explicit checks below produce stable API errors before they are hit.
 *
 * Project progress is derived from canonical `ResearchTask` rows. There is no
 * persisted project percentage or duplicate task ownership.
 *
 * Project Lead is an optional responsibility assignment, not a Workspace role
 * and not a permission bundle. Assigning one is OWNER/ADMIN only; the lead does
 * not gain Task-assignment or Task-edit authority.
 */

export type ProjectErrorCode =
  | "INVALID_INPUT"
  | "PROJECT_NOT_FOUND"
  | "PROJECT_ARCHIVED"
  | "PROJECT_NOT_EMPTY"
  | "PAPER_NOT_FOUND"
  | "LEAD_MEMBERSHIP_NOT_FOUND";

export class ProjectError extends Error {
  readonly code: ProjectErrorCode;
  readonly status: number;

  constructor(code: ProjectErrorCode, message: string, status: number) {
    super(message);
    this.name = "ProjectError";
    this.code = code;
    this.status = status;
  }
}

export interface ProjectLeadSummaryDto {
  /** Null after a membership is disabled/deleted, or for a retained snapshot. */
  membershipId: string | null;
  /** Null after a membership is disabled/deleted. */
  userId: string | null;
  name: string;
  state: ProjectLeadStateValue;
}

export interface ProjectTaskCountsDto {
  total: number;
  active: number;
  completed: number;
  cancelled: number;
  overdue: number;
  unassigned: number;
}

export interface ProjectListRowDto {
  id: string;
  name: string;
  description: string | null;
  archived: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  lead: ProjectLeadSummaryDto | null;
  paperCount: number;
  taskCounts: ProjectTaskCountsDto;
  canManage: boolean;
  canDelete: boolean;
}

export interface ProjectOverviewDto extends ProjectListRowDto {
  workspaceId: string;
  permissions: {
    canManage: boolean;
    canDelete: boolean;
    canAssociateTask: boolean;
    canAssignLead: boolean;
  };
}

export interface ProjectListPage {
  projects: ProjectListRowDto[];
  nextCursor: string | null;
  limit: number;
}

export interface ProjectSummaryDto {
  id: string;
  name: string;
  archived: boolean;
  sortOrder: number;
}

export type ProjectPaperRef = { id: string; title: string };

type ProjectDb = Prisma.TransactionClient | PrismaClient;

type ProjectRow = {
  id: string;
  workspaceId: string;
  name: string;
  description: string | null;
  archived: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
  leadMembershipId: string | null;
  leadNameSnapshot: string | null;
  leadMembership: {
    id: string;
    userId: string;
    status: "ACTIVE" | "DISABLED";
    user: { id: string; name: string | null; email: string };
  } | null;
  workspacePapers: Array<{ id: string }>;
  _count: {
    tasks: number;
    workspacePapers: number;
    libraryResourceRefs: number;
  };
};

function projectRowSelect(viewerId: string) {
  return {
    id: true,
    workspaceId: true,
    name: true,
    description: true,
    archived: true,
    sortOrder: true,
    createdAt: true,
    updatedAt: true,
    leadMembershipId: true,
    leadNameSnapshot: true,
    leadMembership: {
      select: {
        id: true,
        userId: true,
        status: true,
        user: { select: { id: true, name: true, email: true } }
      }
    },
    workspacePapers: {
      where: {
        state: "visible" as const,
        libraryResource: { is: libraryResourceReadScopeWhere(viewerId) }
      },
      select: { id: true }
    },
    _count: {
      select: {
        tasks: true,
        workspacePapers: true,
        libraryResourceRefs: true
      }
    }
  } satisfies Prisma.ProjectSelect;
}

function emptyTaskCounts(): ProjectTaskCountsDto {
  return { total: 0, active: 0, completed: 0, cancelled: 0, overdue: 0, unassigned: 0 };
}

function normalizeName(value: string): string {
  const name = value.trim();
  if (name.length === 0 || name.length > PROJECT_NAME_MAX) {
    throw new ProjectError(
      "INVALID_INPUT",
      `Project name must be between 1 and ${PROJECT_NAME_MAX} characters.`,
      400
    );
  }
  return name;
}

function normalizeDescription(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const description = value.trim();
  if (description.length > PROJECT_DESCRIPTION_MAX) {
    throw new ProjectError(
      "INVALID_INPUT",
      `Project description must be at most ${PROJECT_DESCRIPTION_MAX} characters.`,
      400
    );
  }
  return description.length === 0 ? null : description;
}

function normalizeSortOrder(value: number | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || value < 0 || value > PROJECT_SORT_ORDER_MAX) {
    throw new ProjectError(
      "INVALID_INPUT",
      `Project sort order must be an integer between 0 and ${PROJECT_SORT_ORDER_MAX}.`,
      400
    );
  }
  return value;
}

function normalizeSearch(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const q = value.trim();
  if (q.length === 0) return undefined;
  if (q.length > 200) {
    throw new ProjectError("INVALID_INPUT", "Search must be at most 200 characters.", 400);
  }
  return q;
}

function normalizeLimit(value: number | undefined): number {
  if (value === undefined) return PROJECT_LIST_DEFAULT_LIMIT;
  if (!Number.isInteger(value) || value < 1) {
    throw new ProjectError("INVALID_INPUT", "Limit must be a positive integer.", 400);
  }
  return Math.min(value, PROJECT_LIST_MAX_LIMIT);
}

const projectCursorSchema = z.object({
  v: z.literal(1),
  archived: z.boolean(),
  sortOrder: z.number().int(),
  name: z.string(),
  id: z.string().min(1)
});

type ProjectCursor = z.infer<typeof projectCursorSchema>;

function encodeProjectCursor(cursor: ProjectCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

function decodeProjectCursor(raw: string): ProjectCursor {
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    throw new ProjectError("INVALID_INPUT", "Invalid cursor", 400);
  }
  const parsed = projectCursorSchema.safeParse(decoded);
  if (!parsed.success || encodeProjectCursor(parsed.data) !== raw) {
    throw new ProjectError("INVALID_INPUT", "Invalid cursor", 400);
  }
  return parsed.data;
}

function cursorWhere(cursor: string | undefined): Prisma.ProjectWhereInput {
  if (cursor === undefined) return {};
  const payload = decodeProjectCursor(cursor);
  const afterSameArchive: Prisma.ProjectWhereInput = {
    OR: [
      { sortOrder: { gt: payload.sortOrder } },
      { sortOrder: payload.sortOrder, name: { gt: payload.name } },
      { sortOrder: payload.sortOrder, name: payload.name, id: { gt: payload.id } }
    ]
  };
  // `archived` is a boolean, so PostgreSQL ordering is false then true. After a
  // cursor in the active set every archived row follows; after an archived row
  // only later archived rows follow.
  return payload.archived
    ? { archived: true, AND: [afterSameArchive] }
    : {
        OR: [
          { archived: false, AND: [afterSameArchive] },
          { archived: true }
        ]
      };
}

function leadSummary(row: ProjectRow): ProjectLeadSummaryDto | null {
  const status = row.leadMembership?.status ?? null;
  const state = projectLeadState(row.leadMembershipId, row.leadNameSnapshot, status);
  if (state === null) return null;
  if (state === "ACTIVE" && row.leadMembership) {
    return {
      membershipId: row.leadMembership.id,
      userId: row.leadMembership.userId,
      name: row.leadMembership.user.name?.trim() || row.leadMembership.user.email,
      state
    };
  }
  const snapshot = row.leadNameSnapshot?.trim();
  const fallback = row.leadMembership?.user.name?.trim() || row.leadMembership?.user.email || "";
  return {
    membershipId: null,
    userId: null,
    name: snapshot || fallback,
    state: "FORMER"
  };
}

function toListRow(
  row: ProjectRow,
  taskCounts: ProjectTaskCountsDto,
  role: WorkspaceRole | null
): ProjectListRowDto {
  const canManage = canManageProjects(role);
  const canDelete =
    canManage &&
    row._count.tasks === 0 &&
    row._count.workspacePapers === 0 &&
    row._count.libraryResourceRefs === 0;
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    archived: row.archived,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    lead: leadSummary(row),
    paperCount: row.workspacePapers.length,
    taskCounts,
    canManage,
    canDelete
  };
}

function toOverview(
  row: ProjectRow,
  taskCounts: ProjectTaskCountsDto,
  role: WorkspaceRole | null,
  writable: boolean
): ProjectOverviewDto {
  const base = toListRow(row, taskCounts, role);
  return {
    ...base,
    workspaceId: row.workspaceId,
    permissions: {
      canManage: base.canManage,
      canDelete: base.canDelete,
      canAssociateTask: !row.archived && writable && role !== null,
      canAssignLead: base.canManage && !row.archived && writable
    }
  };
}

/**
 * One bounded aggregate set for a page of Projects: status counts, overdue and
 * unassigned. This avoids a per-project query (N+1) while keeping the totals in
 * sync with the canonical Task Manager filters.
 */
async function loadTaskCounts(
  db: ProjectDb,
  workspaceId: string,
  projectIds: string[],
  now: Date
): Promise<Map<string, ProjectTaskCountsDto>> {
  const result = new Map<string, ProjectTaskCountsDto>();
  for (const id of projectIds) result.set(id, emptyTaskCounts());
  if (projectIds.length === 0) return result;

  const [statusGroups, overdueGroups, unassignedGroups] = await Promise.all([
    db.researchTask.groupBy({
      by: ["projectId", "status"],
      where: {
        workspaceId,
        projectId: { in: projectIds },
        archivedAt: null
      },
      _count: { _all: true }
    }),
    db.researchTask.groupBy({
      by: ["projectId"],
      where: {
        workspaceId,
        projectId: { in: projectIds },
        archivedAt: null,
        status: { in: [...RESEARCH_TASK_ACTIVE_STATUSES] },
        dueAt: { not: null, lt: now }
      },
      _count: { _all: true }
    }),
    db.researchTask.groupBy({
      by: ["projectId"],
      where: {
        workspaceId,
        projectId: { in: projectIds },
        archivedAt: null,
        status: { in: [...RESEARCH_TASK_ACTIVE_STATUSES] },
        assignments: {
          none: { removedAt: null, assigneeMembershipId: { not: null } }
        }
      },
      _count: { _all: true }
    })
  ]);

  for (const group of statusGroups) {
    if (group.projectId === null) continue;
    const counts = result.get(group.projectId);
    if (!counts) continue;
    const count = group._count._all;
    counts.total += count;
    if ((RESEARCH_TASK_ACTIVE_STATUSES as readonly string[]).includes(group.status)) {
      counts.active += count;
    } else if (group.status === "DONE") {
      counts.completed += count;
    } else if (group.status === "CANCELLED") {
      counts.cancelled += count;
    }
  }
  for (const group of overdueGroups) {
    if (group.projectId === null) continue;
    const counts = result.get(group.projectId);
    if (counts) counts.overdue = group._count._all;
  }
  for (const group of unassignedGroups) {
    if (group.projectId === null) continue;
    const counts = result.get(group.projectId);
    if (counts) counts.unassigned = group._count._all;
  }
  return result;
}

export async function listProjectPage(
  db: ProjectDb,
  params: {
    workspaceId: string;
    viewerId: string;
    role: WorkspaceRole | null;
    q?: string;
    includeArchived?: boolean;
    cursor?: string;
    limit?: number;
    now?: Date;
  }
): Promise<ProjectListPage> {
  const q = normalizeSearch(params.q);
  const limit = normalizeLimit(params.limit);
  const now = params.now ?? new Date();

  const rows = await db.project.findMany({
    where: {
      workspaceId: params.workspaceId,
      ...(params.includeArchived ? {} : { archived: false }),
      ...(q
        ? {
            AND: [
              {
                OR: [
                  { name: { contains: q, mode: "insensitive" } },
                  { description: { contains: q, mode: "insensitive" } }
                ]
              }
            ]
          }
        : {}),
      ...cursorWhere(params.cursor)
    },
    select: projectRowSelect(params.viewerId),
    orderBy: [{ archived: "asc" }, { sortOrder: "asc" }, { name: "asc" }, { id: "asc" }],
    take: limit + 1
  });

  const page = rows.length > limit ? rows.slice(0, limit) : rows;
  const last = page.at(-1);
  const counts = await loadTaskCounts(
    db,
    params.workspaceId,
    page.map((row) => row.id),
    now
  );

  return {
    projects: page.map((row) =>
      toListRow(row, counts.get(row.id) ?? emptyTaskCounts(), params.role)
    ),
    nextCursor:
      rows.length > limit && last
        ? encodeProjectCursor({
            v: 1,
            archived: last.archived,
            sortOrder: last.sortOrder,
            name: last.name,
            id: last.id
          })
        : null,
    limit
  };
}

/**
 * Existing picker/retrieval compatibility wrapper. Paginates in bounded pages
 * (up to 500 rows) so the picker is complete in normal workspaces while still
 * refusing a single unbounded query.
 */
export async function listProjects(
  db: ProjectDb,
  params: { workspaceId: string; viewerId: string; includeArchived?: boolean; role?: WorkspaceRole | null }
): Promise<ProjectListRowDto[]> {
  const rows: ProjectListRowDto[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 5; page += 1) {
    const result = await listProjectPage(db, {
      workspaceId: params.workspaceId,
      viewerId: params.viewerId,
      role: params.role ?? null,
      ...(params.includeArchived === undefined
        ? {}
        : { includeArchived: params.includeArchived }),
      limit: 100,
      ...(cursor === undefined ? {} : { cursor })
    });
    rows.push(...result.projects);
    cursor = result.nextCursor ?? undefined;
    if (cursor === undefined) break;
  }
  return rows;
}

/** Active Workspace memberships selectable as Project Lead. */
export async function listProjectLeadCandidates(
  db: ProjectDb,
  workspaceId: string
): Promise<
  Array<{ membershipId: string; userId: string; name: string; role: string }>
> {
  const rows = await db.workspaceMembership.findMany({
    where: { workspaceId, status: "ACTIVE" },
    select: {
      id: true,
      userId: true,
      role: true,
      user: { select: { name: true, email: true } }
    },
    orderBy: [{ role: "asc" }, { createdAt: "asc" }]
  });
  return rows.map((row) => ({
    membershipId: row.id,
    userId: row.userId,
    name: row.user.name?.trim() || row.user.email,
    role: row.role
  }));
}

export async function getProjectOverview(
  db: ProjectDb,
  params: {
    workspaceId: string;
    projectId: string;
    viewerId: string;
    role: WorkspaceRole | null;
    writable?: boolean;
    now?: Date;
  }
): Promise<ProjectOverviewDto> {
  const row = await db.project.findFirst({
    where: { id: params.projectId, workspaceId: params.workspaceId },
    select: projectRowSelect(params.viewerId)
  });
  if (!row) {
    throw new ProjectError("PROJECT_NOT_FOUND", "Project not found", 404);
  }
  const counts = await loadTaskCounts(
    db,
    params.workspaceId,
    [row.id],
    params.now ?? new Date()
  );
  return toOverview(
    row,
    counts.get(row.id) ?? emptyTaskCounts(),
    params.role,
    params.writable ?? true
  );
}

export async function createProject(
  db: PrismaClient,
  params: {
    workspaceId: string;
    actor: { id: string; name: string | null };
    role: WorkspaceRole | null;
    viewerId: string;
    writable?: boolean;
    name: string;
    description?: string | null;
    sortOrder?: number;
  }
): Promise<ProjectOverviewDto> {
  const name = normalizeName(params.name);
  const description = normalizeDescription(params.description);
  const sortOrder = normalizeSortOrder(params.sortOrder) ?? 0;

  return db.$transaction(async (tx) => {
    const row = await tx.project.create({
      data: {
        workspaceId: params.workspaceId,
        createdById: params.actor.id,
        name,
        description,
        sortOrder
      },
      select: projectRowSelect(params.viewerId)
    });
    await recordProjectActivity(tx, {
      workspaceId: params.workspaceId,
      actor: params.actor,
      type: "PROJECT_CREATED",
      projectId: row.id
    });
    return toOverview(row, emptyTaskCounts(), params.role, params.writable ?? true);
  });
}

async function lockWorkspace(tx: Prisma.TransactionClient, workspaceId: string): Promise<void> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))::text AS "lock"`;
}

async function lockProjectForUpdate(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  projectId: string
): Promise<{ id: string; archived: boolean; leadMembershipId: string | null; leadNameSnapshot: string | null } | null> {
  const rows = await tx.$queryRaw<
    Array<{
      id: string;
      archived: boolean;
      leadMembershipId: string | null;
      leadNameSnapshot: string | null;
    }>
  >`SELECT "id", "archived", "leadMembershipId", "leadNameSnapshot"
      FROM "Project"
     WHERE "id" = ${projectId} AND "workspaceId" = ${workspaceId}
     FOR UPDATE`;
  return rows[0] ?? null;
}

async function lockActiveMembership(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  membershipId: string
): Promise<{ id: string; userId: string; name: string | null; email: string; status: "ACTIVE" | "DISABLED" } | null> {
  const rows = await tx.$queryRaw<
    Array<{
      id: string;
      userId: string;
      name: string | null;
      email: string;
      status: "ACTIVE" | "DISABLED";
    }>
  >`SELECT m."id", m."userId", u."name", u."email", m."status"
      FROM "WorkspaceMembership" m
      JOIN "User" u ON u."id" = m."userId"
     WHERE m."id" = ${membershipId} AND m."workspaceId" = ${workspaceId}
     FOR SHARE OF m`;
  return rows[0] ?? null;
}

export type UpdateProjectInput = {
  workspaceId: string;
  projectId: string;
  actor: { id: string; name: string | null };
  role: WorkspaceRole | null;
  viewerId: string;
  writable?: boolean;
  name?: string;
  description?: string | null;
  archived?: boolean;
  sortOrder?: number;
  leadMembershipId?: string | null;
};

export async function updateProject(
  db: PrismaClient,
  params: UpdateProjectInput
): Promise<ProjectOverviewDto> {
  const data: Prisma.ProjectUncheckedUpdateInput = {};
  const changedFields: string[] = [];
  if (params.name !== undefined) {
    data.name = normalizeName(params.name);
    changedFields.push("name");
  }
  if (params.description !== undefined) {
    data.description = normalizeDescription(params.description);
    changedFields.push("description");
  }
  if (params.sortOrder !== undefined) {
    data.sortOrder = normalizeSortOrder(params.sortOrder)!;
    changedFields.push("sortOrder");
  }
  if (
    changedFields.length === 0 &&
    params.archived === undefined &&
    params.leadMembershipId === undefined
  ) {
    throw new ProjectError("INVALID_INPUT", "No project fields to update.", 400);
  }

  return db.$transaction(async (tx) => {
    await lockWorkspace(tx, params.workspaceId);

    // Membership-first lock order matches the membership disable/delete
    // trigger, which holds the membership row and then updates led Projects.
    let targetMembership:
      | { id: string; userId: string; name: string | null; email: string; status: "ACTIVE" | "DISABLED" }
      | null = null;
    if (params.leadMembershipId !== undefined && params.leadMembershipId !== null) {
      targetMembership = await lockActiveMembership(
        tx,
        params.workspaceId,
        params.leadMembershipId
      );
      if (!targetMembership || targetMembership.status !== "ACTIVE") {
        throw new ProjectError(
          "LEAD_MEMBERSHIP_NOT_FOUND",
          "Lead membership not found",
          404
        );
      }
    }

    const locked = await lockProjectForUpdate(tx, params.workspaceId, params.projectId);
    if (!locked) {
      throw new ProjectError("PROJECT_NOT_FOUND", "Project not found", 404);
    }
    const currentlyArchived = locked.archived;

    if (params.archived === true && params.leadMembershipId !== undefined) {
      throw new ProjectError(
        "INVALID_INPUT",
        "Archive and Project Lead assignment must be separate operations.",
        400
      );
    }
    if (params.archived === false && params.leadMembershipId !== undefined) {
      throw new ProjectError(
        "INVALID_INPUT",
        "Restore and Project Lead assignment must be separate operations.",
        400
      );
    }

    if (params.archived !== undefined && params.archived !== currentlyArchived) {
      data.archived = params.archived;
      await recordProjectActivity(tx, {
        workspaceId: params.workspaceId,
        actor: params.actor,
        type: params.archived ? "PROJECT_ARCHIVED" : "PROJECT_RESTORED",
        projectId: params.projectId
      });
    }

    if (params.leadMembershipId !== undefined) {
      if (currentlyArchived) {
        throw new ProjectError(
          "PROJECT_ARCHIVED",
          "Cannot change the Project Lead of an archived Project",
          409
        );
      }

      if (params.leadMembershipId === null) {
        if (locked.leadMembershipId !== null || locked.leadNameSnapshot !== null) {
          data.leadMembershipId = null;
          data.leadNameSnapshot = null;
          await recordProjectActivity(tx, {
            workspaceId: params.workspaceId,
            actor: params.actor,
            type: "PROJECT_LEAD_REMOVED",
            projectId: params.projectId,
            metadata: { fromMembershipId: locked.leadMembershipId }
          });
        }
      } else if (targetMembership) {
        if (locked.leadMembershipId === targetMembership.id) {
          // Idempotent same-lead assignment: no duplicate event.
        } else {
          const snapshot = normalizeProjectLeadSnapshot(
            targetMembership.name || targetMembership.email,
            targetMembership.id
          );
          data.leadMembershipId = targetMembership.id;
          data.leadNameSnapshot = snapshot;
          await recordProjectActivity(tx, {
            workspaceId: params.workspaceId,
            actor: params.actor,
            type:
              locked.leadMembershipId === null
                ? "PROJECT_LEAD_ASSIGNED"
                : "PROJECT_LEAD_REASSIGNED",
            projectId: params.projectId,
            metadata: {
              ...(locked.leadMembershipId === null
                ? {}
                : { fromMembershipId: locked.leadMembershipId }),
              toMembershipId: targetMembership.id
            }
          });
        }
      }
    }

    if (changedFields.length > 0) {
      await recordProjectActivity(tx, {
        workspaceId: params.workspaceId,
        actor: params.actor,
        type: "PROJECT_UPDATED",
        projectId: params.projectId,
        metadata: { fields: changedFields.join(",") }
      });
    }

    if (Object.keys(data).length > 0) {
      await tx.project.update({ where: { id: params.projectId }, data });
    }

    return getProjectOverview(tx, {
      workspaceId: params.workspaceId,
      projectId: params.projectId,
      viewerId: params.viewerId,
      role: params.role,
      writable: params.writable ?? true
    });
  });
}

export async function deleteProject(
  db: PrismaClient,
  params: {
    workspaceId: string;
    projectId: string;
    actor: { id: string; name: string | null };
  }
): Promise<void> {
  await db.$transaction(async (tx) => {
    await lockWorkspace(tx, params.workspaceId);
    const locked = await lockProjectForUpdate(tx, params.workspaceId, params.projectId);
    if (!locked) {
      throw new ProjectError("PROJECT_NOT_FOUND", "Project not found", 404);
    }

    const counts = await tx.project.findUniqueOrThrow({
      where: { id: params.projectId },
      select: {
        _count: {
          select: {
            tasks: true,
            workspacePapers: true,
            libraryResourceRefs: true
          }
        }
      }
    });
    if (
      counts._count.tasks > 0 ||
      counts._count.workspacePapers > 0 ||
      counts._count.libraryResourceRefs > 0
    ) {
      throw new ProjectError(
        "PROJECT_NOT_EMPTY",
        "Project still has tasks, papers, or library references. Archive it instead.",
        409
      );
    }

    await recordProjectActivity(tx, {
      workspaceId: params.workspaceId,
      actor: params.actor,
      type: "PROJECT_DELETED",
      projectId: params.projectId
    });

    try {
      await tx.project.delete({ where: { id: params.projectId } });
    } catch (error) {
      // A concurrent association between the count and the delete is still
      // rejected by the RESTRICT FKs; map it to the stable retryable error.
      if (
        error instanceof Error &&
        "code" in error &&
        (error as { code?: string }).code === "P2003"
      ) {
        throw new ProjectError(
          "PROJECT_NOT_EMPTY",
          "Project still has tasks, papers, or library references. Archive it instead.",
          409
        );
      }
      throw error;
    }
  });
}

export interface ProjectActivityItem {
  id: string;
  type: string;
  actor: { id: string | null; name: string; formerMember: boolean };
  metadata: Record<string, string | number | boolean | null> | null;
  createdAt: string;
}

export interface ProjectActivityPage {
  activities: ProjectActivityItem[];
  nextCursor: string | null;
  limit: number;
}

export const DEFAULT_PROJECT_ACTIVITY_LIMIT = 50;
export const MAX_PROJECT_ACTIVITY_LIMIT = 100;

const PROJECT_ACTIVITY_METADATA_KEYS = new Set([
  "fields",
  "taskId",
  "fromProjectId",
  "toProjectId",
  "fromMembershipId",
  "toMembershipId"
]);

export async function listProjectActivity(
  db: ProjectDb,
  params: {
    workspaceId: string;
    projectId: string;
    cursor?: string;
    limit?: number;
  }
): Promise<ProjectActivityPage> {
  const project = await db.project.findFirst({
    where: { id: params.projectId, workspaceId: params.workspaceId },
    select: { id: true }
  });
  if (!project) {
    throw new ProjectError("PROJECT_NOT_FOUND", "Project not found", 404);
  }

  let activityCursorWhere: Prisma.ActivityWhereInput = {};
  if (params.cursor) {
    let payload;
    try {
      payload = decodeActivityCursor(params.cursor);
    } catch {
      throw new ProjectError("INVALID_INPUT", "Invalid cursor", 400);
    }
    const createdAt = new Date(payload.createdAt);
    activityCursorWhere = {
      OR: [
        { createdAt: { lt: createdAt } },
        { createdAt, id: { lt: payload.id } }
      ]
    };
  }

  const limit = Math.min(
    Math.max(params.limit ?? DEFAULT_PROJECT_ACTIVITY_LIMIT, 1),
    MAX_PROJECT_ACTIVITY_LIMIT
  );
  const rows = await db.activity.findMany({
    where: {
      workspaceId: params.workspaceId,
      resourceType: "project",
      resourceId: params.projectId,
      ...activityCursorWhere
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    select: {
      id: true,
      type: true,
      actorId: true,
      actorNameSnapshot: true,
      metadata: true,
      createdAt: true
    }
  });

  const page = rows.length > limit ? rows.slice(0, limit) : rows;
  const last = page.at(-1);

  return {
    activities: page.map((row) => {
      let metadata: Record<string, string | number | boolean | null> | null = null;
      if (row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)) {
        const source = row.metadata as Record<string, unknown>;
        const filtered: Record<string, string | number | boolean | null> = {};
        for (const key of PROJECT_ACTIVITY_METADATA_KEYS) {
          const value = source[key];
          if (
            typeof value === "string" ||
            typeof value === "boolean" ||
            value === null ||
            (typeof value === "number" && Number.isFinite(value))
          ) {
            filtered[key] = value as string | number | boolean | null;
          }
        }
        metadata = Object.keys(filtered).length > 0 ? filtered : null;
      }
      return {
        id: row.id,
        type: row.type,
        actor: {
          id: row.actorId,
          name: row.actorNameSnapshot?.trim() || row.actorId || "",
          formerMember: row.actorId === null
        },
        metadata,
        createdAt: row.createdAt.toISOString()
      };
    }),
    nextCursor:
      rows.length > limit && last
        ? encodeActivityCursor({
            v: 1,
            createdAt: last.createdAt.toISOString(),
            id: last.id
          })
        : null,
    limit
  };
}

/**
 * File a library paper into a project, or unfile it with `projectId = null`.
 *
 * The paper must already be a visible `WorkspacePaper` in the authoritative
 * workspace. The project must also belong to that workspace; a foreign id is
 * reported as not found. Filing into an archived project is rejected, while
 * unfiling is always allowed. The Project row is locked before the archived
 * check, closing the original TOCTOU window.
 */
export async function filePaperInProject(
  db: PrismaClient,
  params: { workspaceId: string; paperId: string; projectId: string | null; viewerId: string }
): Promise<{ paperId: string; projectId: string | null }> {
  return db.$transaction(async (tx) => {
    await lockWorkspace(tx, params.workspaceId);

    const row = await tx.workspacePaper.findUnique({
      where: {
        workspaceId_paperId: { workspaceId: params.workspaceId, paperId: params.paperId },
        libraryResource: { is: libraryResourceReadScopeWhere(params.viewerId) }
      },
      select: { paperId: true, state: true }
    });
    if (!row || row.state !== "visible") {
      throw new ProjectError("PAPER_NOT_FOUND", "Paper not found", 404);
    }

    if (params.projectId !== null) {
      const locked = await lockProjectForUpdate(tx, params.workspaceId, params.projectId);
      if (!locked) {
        throw new ProjectError("PROJECT_NOT_FOUND", "Project not found", 404);
      }
      if (locked.archived) {
        throw new ProjectError(
          "PROJECT_ARCHIVED",
          "Cannot file a paper into an archived project",
          409
        );
      }
    }

    const updated = await tx.workspacePaper.updateMany({
      where: { workspaceId: params.workspaceId, paperId: params.paperId },
      data: { projectId: params.projectId }
    });
    if (updated.count === 0) {
      throw new ProjectError("PAPER_NOT_FOUND", "Paper not found", 404);
    }
    return { paperId: params.paperId, projectId: params.projectId };
  });
}

export async function getPaperProject(
  db: ProjectDb,
  params: { workspaceId: string; paperId: string; viewerId: string }
): Promise<{
  paperId: string;
  projectId: string | null;
  project: ProjectSummaryDto | null;
}> {
  const row = await db.workspacePaper.findUnique({
    where: {
      workspaceId_paperId: { workspaceId: params.workspaceId, paperId: params.paperId },
      libraryResource: { is: libraryResourceReadScopeWhere(params.viewerId) }
    },
    select: {
      paperId: true,
      state: true,
      project: {
        select: { id: true, name: true, archived: true, sortOrder: true }
      }
    }
  });
  if (!row || row.state !== "visible") {
    throw new ProjectError("PAPER_NOT_FOUND", "Paper not found", 404);
  }
  return {
    paperId: row.paperId,
    projectId: row.project?.id ?? null,
    project: row.project
  };
}

/**
 * Resolve the papers visible through a project for retrieval/API callers.
 *
 * Returns null when the project is missing or belongs to another workspace.
 * Only `state = "visible"` `WorkspacePaper` rows in the authoritative workspace
 * are returned, so project scope can never widen paper visibility or fall back
 * to workspace-wide retrieval.
 */
export async function getProjectPaperRefs(
  db: ProjectDb,
  params: { workspaceId: string; projectId: string; viewerId: string; limit: number }
): Promise<{ project: ProjectSummaryDto; papers: ProjectPaperRef[] } | null> {
  const project = await db.project.findFirst({
    where: { id: params.projectId, workspaceId: params.workspaceId },
    select: { id: true, name: true, archived: true, sortOrder: true }
  });
  if (!project) return null;

  const rows = await db.workspacePaper.findMany({
    where: {
      workspaceId: params.workspaceId,
      projectId: params.projectId,
      state: "visible",
      libraryResource: { is: libraryResourceReadScopeWhere(params.viewerId) }
    },
    select: { paperId: true, paper: { select: { title: true } } },
    orderBy: [{ createdAt: "desc" }, { paperId: "asc" }],
    take: params.limit
  });

  return {
    project,
    papers: rows.map((row) => ({ id: row.paperId, title: row.paper.title }))
  };
}
