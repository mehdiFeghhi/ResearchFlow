import { prisma } from "@paper-viewer/db";
import {
  RESEARCH_TASK_ACTIVE_STATUSES,
  RESEARCH_TASK_PRIORITIES,
  RESEARCH_TASK_STATUSES,
  TASK_DELIVERABLE_SUMMARY_LIMIT,
  TASK_DEPENDENCY_SUMMARY_LIMIT,
  canTransitionResearchTask,
  isResearchTaskOverdue,
  isTaskDependencySelf,
  type ResearchTaskPriorityValue,
  type ResearchTaskStatusValue,
  type TaskDeliverableKindValue
} from "@paper-viewer/core/research-tasks";
import { visibleAnnotationWhere } from "@paper-viewer/core/visibility";
import { Prisma, type PrismaClient, type ResearchTask } from "@prisma/client";
import { z } from "zod";
import { recordResearchTaskActivity } from "./research-task-activity";
import { recordProjectActivity } from "./project-activity";
import { decodeActivityCursor, encodeActivityCursor } from "./background/activities";
import type {
  ResearchTaskActivityItem,
  ResearchTaskActivityPage
} from "./research-task-activity-contract";
import { libraryResourceReadScopeWhere } from "./library-access";

/**
 * P4-T01 — Workspace-scoped service for the human ResearchTask domain.
 *
 * There is deliberately no import from `lib/background/*`, no worker handler
 * and no `BackgroundTask` query. The route layer owns the role/creator
 * authorization decision; this module owns the tenant predicate, cursor,
 * lifecycle persistence and DTO shape.
 */

export const DEFAULT_RESEARCH_TASK_LIMIT = 50;
export const MAX_RESEARCH_TASK_LIMIT = 100;
export const DEFAULT_RESEARCH_TASK_DELIVERABLE_LIMIT = 20;
export const MAX_RESEARCH_TASK_DELIVERABLE_LIMIT = 100;
export const DEFAULT_RESEARCH_TASK_DEPENDENCY_LIMIT = 20;
export const MAX_RESEARCH_TASK_DEPENDENCY_LIMIT = 100;

export type ResearchTaskDependencySummary = {
  dependencyId: string;
  task: {
    id: string;
    title: string;
    status: ResearchTaskStatusValue;
    archived: boolean;
  };
};

export type TaskDeliverableDto = {
  id: string;
  kind: TaskDeliverableKindValue;
  status: "ACTIVE" | "WITHDRAWN";
  text: string | null;
  paper: { id: string; title: string } | null;
  annotation: {
    id: string;
    paperId: string;
    paperTitle: string;
    quotedText: string | null;
  } | null;
  topic: { id: string; name: string } | null;
  submittedBy: { id: string | null; name: string; formerMember: boolean };
  submittedAt: string;
  withdrawnBy: { id: string | null; name: string; formerMember: boolean } | null;
  withdrawnAt: string | null;
};

export type ResearchTaskDto = {
  id: string;
  title: string;
  description: string | null;
  status: ResearchTaskStatusValue;
  priority: ResearchTaskPriorityValue;
  dueAt: string | null;
  /** Project Manager V1 — zero-or-one Project. Null is standalone. */
  projectId: string | null;
  project: { id: string; name: string; archived: boolean } | null;
  createdBy: { id: string | null; name: string; formerMember: boolean };
  assignee: { id: string | null; name: string; formerMember: boolean } | null;
  blockedBy: ResearchTaskDependencySummary[];
  blocks: ResearchTaskDependencySummary[];
  deliverables: TaskDeliverableDto[];
  /** Accurate totals independent of the bounded summaries above. */
  blockedByTotal: number;
  blocksTotal: number;
  deliverableTotal: number;
  completedAt: string | null;
  archivedAt: string | null;
  /** P4-T08: server-computed at response time; never a client-only status. */
  overdue: boolean;
  createdAt: string;
  updatedAt: string;
};

export type ResearchTaskPage = {
  items: ResearchTaskDto[];
  nextCursor: string | null;
  limit: number;
};

export type ResearchTaskFilters = {
  /** Bounded case-insensitive title/description search. */
  q?: string;
  status?: ResearchTaskStatusValue;
  priority?: ResearchTaskPriorityValue;
  /** `me`, `unassigned`, or a Workspace user id. */
  assigneeId?: string;
  /** Project Manager V1 — restrict to one Project in the route Workspace. */
  projectId?: string;
  /** Inclusive upper bound on the stored due instant. */
  dueBefore?: Date;
  /** Active (TODO/IN_PROGRESS/BLOCKED) tasks whose due instant has passed. */
  overdue?: boolean;
  includeArchived: boolean;
  cursor?: string;
  limit: number;
};

export type ResearchTaskProgressStatusCounts = Record<ResearchTaskStatusValue, number>;

export type ResearchTaskProgressTotals = {
  tasks: number;
  active: number;
  completed: number;
  blocked: number;
  cancelled: number;
  overdue: number;
  unassigned: number;
};

export type ResearchTaskProgressAssignee = {
  /** `null` is the explicit unassigned bucket, never a missing join. */
  assignee: { id: string | null; name: string; formerMember: boolean } | null;
  total: number;
  active: number;
  completed: number;
  blocked: number;
  cancelled: number;
  overdue: number;
};

export type ResearchTaskProgressDto = {
  totals: ResearchTaskProgressTotals;
  byStatus: ResearchTaskProgressStatusCounts;
  byAssignee: ResearchTaskProgressAssignee[];
  /** Archived tasks matching the non-archive filters, reported separately. */
  archivedExcluded: number;
  generatedAt: string;
};

/**
 * Minimal delegate surface shared by PrismaClient and an interactive
 * transaction. It keeps the service testable with a real disposable database
 * and lets assignment reuse the same DTO reader inside `$transaction`.
 */
export type ResearchTaskDb = Pick<
  Prisma.TransactionClient,
  | "activity"
  | "researchTask"
  | "project"
  | "taskAssignment"
  | "taskDeliverable"
  | "taskDependency"
  | "workspaceMembership"
>;

export class ResearchTaskError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string
  ) {
    super(message);
    this.name = "ResearchTaskError";
  }
}

/**
 * Project Manager V1 — a Project filter must resolve in the route Workspace.
 * Archived Projects remain filterable so their historical Tasks stay readable.
 */
async function assertProjectFilter(
  db: ResearchTaskDb,
  workspaceId: string,
  projectId: string | undefined
): Promise<void> {
  if (projectId === undefined) return;
  const project = await db.project.findFirst({
    where: { id: projectId, workspaceId },
    select: { id: true }
  });
  if (!project) {
    throw new ResearchTaskError("Project not found", 404, "PROJECT_NOT_FOUND");
  }
}

const activeAssignmentSelect = {
  id: true,
  assigneeId: true,
  assigneeMembershipId: true,
  assigneeNameSnapshot: true,
  createdAt: true
} satisfies Prisma.TaskAssignmentSelect;

const dependencyTaskSelect = {
  id: true,
  title: true,
  status: true,
  archivedAt: true
} satisfies Prisma.ResearchTaskSelect;

const deliverableSelect = {
  id: true,
  kind: true,
  status: true,
  text: true,
  createdAt: true,
  withdrawnAt: true,
  submittedById: true,
  submittedByNameSnapshot: true,
  withdrawnById: true,
  withdrawnByNameSnapshot: true,
  paper: {
    select: {
      paperId: true,
      libraryResource: { select: { accessScope: true } },
      paper: { select: { id: true, title: true } }
    }
  },
  annotation: {
    select: {
      id: true,
      paperId: true,
      quotedText: true,
      workspacePaper: {
        select: {
          libraryResource: { select: { accessScope: true } },
          paper: { select: { id: true, title: true } }
        }
      }
    }
  },
  topic: { select: { id: true, name: true } }
} satisfies Prisma.TaskDeliverableSelect;

const taskSelect = {
  id: true,
  title: true,
  description: true,
  status: true,
  priority: true,
  dueAt: true,
  projectId: true,
  project: { select: { id: true, name: true, archived: true } },
  createdById: true,
  createdByNameSnapshot: true,
  completedAt: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
  assignments: {
    where: { removedAt: null, assigneeMembershipId: { not: null } },
    orderBy: { createdAt: "desc" },
    take: 1,
    select: activeAssignmentSelect
  },
  dependencies: {
    orderBy: { createdAt: "asc" },
    take: TASK_DEPENDENCY_SUMMARY_LIMIT,
    select: {
      id: true,
      dependsOnTask: { select: dependencyTaskSelect }
    }
  },
  dependents: {
    orderBy: { createdAt: "asc" },
    take: TASK_DEPENDENCY_SUMMARY_LIMIT,
    select: {
      id: true,
      task: { select: dependencyTaskSelect }
    }
  },
  deliverables: {
    orderBy: { createdAt: "desc" },
    take: TASK_DELIVERABLE_SUMMARY_LIMIT,
    select: deliverableSelect
  },
  _count: {
    select: {
      dependencies: true,
      dependents: true,
      deliverables: true
    }
  }
} satisfies Prisma.ResearchTaskSelect;

type TaskRow = Prisma.ResearchTaskGetPayload<{ select: typeof taskSelect }>;
type ActiveAssignmentRow = TaskRow["assignments"][number];
type DependencyLinkRow = TaskRow["dependencies"][number];
type DependentLinkRow = TaskRow["dependents"][number];
type DeliverableRow = TaskRow["deliverables"][number];

function toIso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

function serializeActiveAssignment(
  assignment: ActiveAssignmentRow | undefined
): ResearchTaskDto["assignee"] {
  if (!assignment) {
    return null;
  }
  return {
    id: assignment.assigneeId,
    // D-11: retain the name captured when the assignment was made.
    name: assignment.assigneeNameSnapshot,
    formerMember: assignment.assigneeId === null
  };
}

function dependencyTaskSummary(task: {
  id: string;
  title: string;
  status: string;
  archivedAt: Date | null;
}): ResearchTaskDependencySummary["task"] {
  return {
    id: task.id,
    title: task.title,
    status: task.status as ResearchTaskStatusValue,
    archived: task.archivedAt !== null
  };
}

function serializeDependencyLinks(links: DependencyLinkRow[]): ResearchTaskDependencySummary[] {
  return links.map((link) => ({
    dependencyId: link.id,
    task: dependencyTaskSummary(link.dependsOnTask)
  }));
}

function serializeDependentLinks(links: DependentLinkRow[]): ResearchTaskDependencySummary[] {
  return links.map((link) => ({
    dependencyId: link.id,
    task: dependencyTaskSummary(link.task)
  }));
}

function serializeDeliverable(row: DeliverableRow): TaskDeliverableDto {
  return {
    id: row.id,
    kind: row.kind as TaskDeliverableKindValue,
    status: row.status,
    text: row.text,
    paper:
      row.paper && row.paper.libraryResource?.accessScope === "WORKSPACE"
        ? { id: row.paper.paperId, title: row.paper.paper.title }
        : null,
    annotation:
      row.annotation &&
      row.annotation.workspacePaper.libraryResource?.accessScope === "WORKSPACE"
        ? {
            id: row.annotation.id,
            paperId: row.annotation.paperId,
            paperTitle: row.annotation.workspacePaper.paper.title,
            quotedText: row.annotation.quotedText
          }
        : null,
    topic: row.topic ? { id: row.topic.id, name: row.topic.name } : null,
    submittedBy: {
      id: row.submittedById,
      // D-11: immutable snapshot.
      name: row.submittedByNameSnapshot,
      formerMember: row.submittedById === null
    },
    submittedAt: row.createdAt.toISOString(),
    withdrawnBy:
      row.withdrawnAt === null
        ? null
        : {
            id: row.withdrawnById,
            name: row.withdrawnByNameSnapshot ?? row.withdrawnById ?? row.submittedByNameSnapshot,
            formerMember: row.withdrawnById === null
          },
    withdrawnAt: toIso(row.withdrawnAt)
  };
}

export function serializeResearchTask(
  task: TaskRow,
  now: Date = new Date()
): ResearchTaskDto {
  const status = task.status as ResearchTaskStatusValue;
  return {
    id: task.id,
    title: task.title,
    description: task.description,
    status,
    priority: task.priority as ResearchTaskPriorityValue,
    dueAt: toIso(task.dueAt),
    projectId: task.projectId,
    project: task.project
      ? { id: task.project.id, name: task.project.name, archived: task.project.archived }
      : null,
    createdBy: {
      id: task.createdById,
      // D-11: the immutable snapshot, not the mutable current user name.
      name: task.createdByNameSnapshot,
      formerMember: task.createdById === null
    },
    assignee: serializeActiveAssignment(task.assignments[0]),
    blockedBy: serializeDependencyLinks(task.dependencies),
    blocks: serializeDependentLinks(task.dependents),
    deliverables: task.deliverables.map(serializeDeliverable),
    blockedByTotal: task._count.dependencies,
    blocksTotal: task._count.dependents,
    deliverableTotal: task._count.deliverables,
    completedAt: toIso(task.completedAt),
    archivedAt: toIso(task.archivedAt),
    overdue: isResearchTaskOverdue(status, task.dueAt, now),
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString()
  };
}

const cursorSchema = z.object({
  v: z.literal(1),
  createdAt: z.string().datetime(),
  id: z.string().min(1)
});

type ResearchTaskCursor = z.infer<typeof cursorSchema>;

export function encodeResearchTaskCursor(cursor: ResearchTaskCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

export function decodeResearchTaskCursor(raw: string): ResearchTaskCursor {
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    throw new ResearchTaskError("Invalid cursor", 400, "INVALID_INPUT");
  }
  const parsed = cursorSchema.safeParse(decoded);
  if (!parsed.success || encodeResearchTaskCursor(parsed.data) !== raw) {
    throw new ResearchTaskError("Invalid cursor", 400, "INVALID_INPUT");
  }
  return parsed.data;
}

const querySchema = z.object({
  q: z.string().trim().min(1).max(200).optional(),
  status: z.enum(RESEARCH_TASK_STATUSES).optional(),
  priority: z.enum(RESEARCH_TASK_PRIORITIES).optional(),
  assigneeId: z.string().min(1).max(200).optional(),
  projectId: z.string().min(1).max(200).optional(),
  includeArchived: z.enum(["true", "false", "1", "0"]).optional(),
  overdue: z.enum(["true", "false", "1", "0"]).optional(),
  dueBefore: z.string().datetime().optional(),
  cursor: z.string().min(1).optional()
});

/** Parse the list contract; unknown enum values and malformed cursors are 400. */
export function parseResearchTaskQuery(url: URL): ResearchTaskFilters {
  const parsed = querySchema.safeParse({
    q: url.searchParams.get("q")?.trim() || undefined,
    status: url.searchParams.get("status") ?? undefined,
    priority: url.searchParams.get("priority") ?? undefined,
    assigneeId: url.searchParams.get("assigneeId") ?? undefined,
    projectId: url.searchParams.get("projectId") ?? undefined,
    includeArchived: url.searchParams.get("includeArchived") ?? undefined,
    overdue: url.searchParams.get("overdue") ?? undefined,
    dueBefore: url.searchParams.get("dueBefore") ?? undefined,
    cursor: url.searchParams.get("cursor") ?? undefined
  });
  if (!parsed.success) {
    throw new ResearchTaskError("Validation failed", 400, "INVALID_INPUT");
  }

  const rawLimit = url.searchParams.get("limit");
  let limit = DEFAULT_RESEARCH_TASK_LIMIT;
  if (rawLimit !== null && rawLimit.trim() !== "") {
    const numeric = Number(rawLimit);
    if (!Number.isInteger(numeric) || numeric < 1) {
      throw new ResearchTaskError("Validation failed", 400, "INVALID_INPUT");
    }
    limit = Math.min(numeric, MAX_RESEARCH_TASK_LIMIT);
  }

  const cursor = parsed.data.cursor ? decodeResearchTaskCursor(parsed.data.cursor) : undefined;
  return {
    ...(parsed.data.q === undefined ? {} : { q: parsed.data.q }),
    ...(parsed.data.status === undefined ? {} : { status: parsed.data.status }),
    ...(parsed.data.priority === undefined ? {} : { priority: parsed.data.priority }),
    ...(parsed.data.assigneeId === undefined ? {} : { assigneeId: parsed.data.assigneeId }),
    ...(parsed.data.projectId === undefined ? {} : { projectId: parsed.data.projectId }),
    ...(parsed.data.dueBefore === undefined
      ? {}
      : { dueBefore: new Date(parsed.data.dueBefore) }),
    ...(parsed.data.overdue === undefined
      ? {}
      : { overdue: parsed.data.overdue === "true" || parsed.data.overdue === "1" }),
    includeArchived: parsed.data.includeArchived === "true" || parsed.data.includeArchived === "1",
    ...(cursor === undefined ? {} : { cursor: encodeResearchTaskCursor(cursor) }),
    limit
  };
}

const ACTIVE_ASSIGNMENT_WHERE = {
  removedAt: null,
  assigneeMembershipId: { not: null }
} satisfies Prisma.TaskAssignmentWhereInput;

function assignmentWhere(
  assigneeId: string | undefined,
  viewerId: string | undefined
): Prisma.ResearchTaskWhereInput {
  if (assigneeId === undefined || assigneeId === "") {
    return {};
  }
  if (assigneeId === "unassigned") {
    return { assignments: { none: ACTIVE_ASSIGNMENT_WHERE } };
  }
  const targetUserId = assigneeId === "me" ? viewerId : assigneeId;
  if (!targetUserId) {
    throw new ResearchTaskError("Viewer is required for the 'me' filter", 400, "INVALID_INPUT");
  }
  return {
    assignments: {
      some: { ...ACTIVE_ASSIGNMENT_WHERE, assigneeId: targetUserId }
    }
  };
}

function cursorWhere(cursor: string | undefined): Prisma.ResearchTaskWhereInput {
  if (cursor === undefined) {
    return {};
  }
  const payload = decodeResearchTaskCursor(cursor);
  const createdAt = new Date(payload.createdAt);
  return {
    OR: [
      { createdAt: { lt: createdAt } },
      { createdAt, id: { lt: payload.id } }
    ]
  };
}

/**
 * Shared Workspace-scoped predicate used by the list and progress rollups so
 * a displayed total cannot drift from the rows the same filters return.
 */
export function buildResearchTaskWhere(
  filters: ResearchTaskFilters & { workspaceId: string },
  viewerId?: string,
  options: { includeArchived?: boolean; now?: Date } = {}
): Prisma.ResearchTaskWhereInput {
  const includeArchived = options.includeArchived ?? filters.includeArchived;
  const now = options.now ?? new Date();
  const and: Prisma.ResearchTaskWhereInput[] = [];

  if (filters.q) {
    // Search is intentionally kept inside AND: the cursor predicate also uses
    // OR at the top level, and spreading it must not overwrite the search.
    and.push({
      OR: [
        { title: { contains: filters.q, mode: "insensitive" } },
        { description: { contains: filters.q, mode: "insensitive" } }
      ]
    });
  }
  if (filters.overdue) {
    and.push({
      status: { in: [...RESEARCH_TASK_ACTIVE_STATUSES] },
      dueAt: { not: null, lt: now }
    });
  }
  if (filters.dueBefore) {
    and.push({ dueAt: { not: null, lte: filters.dueBefore } });
  }

  return {
    workspaceId: filters.workspaceId,
    ...(includeArchived ? {} : { archivedAt: null }),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.priority ? { priority: filters.priority } : {}),
    ...(filters.projectId ? { projectId: filters.projectId } : {}),
    ...assignmentWhere(filters.assigneeId, viewerId),
    ...(and.length > 0 ? { AND: and } : {})
  };
}

export async function listResearchTasks(
  filters: ResearchTaskFilters & { workspaceId: string; viewerId?: string; now?: Date },
  db: ResearchTaskDb = prisma
): Promise<ResearchTaskPage> {
  await assertProjectFilter(db, filters.workspaceId, filters.projectId);
  const now = filters.now ?? new Date();
  const rows = await db.researchTask.findMany({
    where: {
      ...buildResearchTaskWhere(filters, filters.viewerId, { now }),
      ...cursorWhere(filters.cursor)
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: filters.limit + 1,
    select: taskSelect
  });

  const hasMore = rows.length > filters.limit;
  const pageRows = hasMore ? rows.slice(0, filters.limit) : rows;
  const last = pageRows.at(-1);
  return {
    items: pageRows.map((row) => serializeResearchTask(row, now)),
    nextCursor:
      hasMore && last
        ? encodeResearchTaskCursor({
            v: 1,
            createdAt: last.createdAt.toISOString(),
            id: last.id
          })
        : null,
    limit: filters.limit
  };
}

type AssigneeProgressRow = {
  assigneeId: string | null;
  assigneeName: string | null;
  total: number;
  todo: number;
  inProgress: number;
  blocked: number;
  done: number;
  cancelled: number;
  overdue: number;
};

/**
 * P4-T08 — bounded, database-side progress rollups for the current filters.
 *
 * Three fixed queries are issued regardless of task count:
 *   1. status counts (`groupBy`);
 *   2. archived matches reported separately (`count`);
 *   3. one row per active assignee / unassigned bucket (aggregate SQL).
 *
 * The assignee join matches only the single active assignment row (the partial
 * unique index guarantees at most one), so joins cannot multiply task counts.
 * Archived tasks are always excluded from status/active/completed/blocked/
 * overdue metrics; callers receive `archivedExcluded` for transparency.
 */
export async function getResearchTaskProgress(
  filters: ResearchTaskFilters & {
    workspaceId: string;
    viewerId?: string;
    now?: Date;
  },
  db: PrismaClient = prisma
): Promise<ResearchTaskProgressDto> {
  await assertProjectFilter(db, filters.workspaceId, filters.projectId);
  const now = filters.now ?? new Date();
  // Progress always describes current work: archived rows are never active,
  // completed, blocked or overdue, even when the list includes them.
  const activeWhere = buildResearchTaskWhere(filters, filters.viewerId, {
    includeArchived: false,
    now
  });
  const archivedWhere = {
    ...buildResearchTaskWhere(filters, filters.viewerId, {
      includeArchived: true,
      now
    }),
    archivedAt: { not: null }
  } satisfies Prisma.ResearchTaskWhereInput;

  const activeStatusExpression = Prisma.join(
    RESEARCH_TASK_ACTIVE_STATUSES.map(
      (status) => Prisma.sql`${status}::"ResearchTaskStatus"`
    )
  );

  const conditions: Prisma.Sql[] = [
    Prisma.sql`t."workspaceId" = ${filters.workspaceId}`,
    Prisma.sql`t."archivedAt" IS NULL`
  ];
  if (filters.q) {
    const pattern = `%${filters.q}%`;
    conditions.push(
      Prisma.sql`(t."title" ILIKE ${pattern} OR t."description" ILIKE ${pattern})`
    );
  }
  if (filters.status) {
    conditions.push(Prisma.sql`t."status" = ${filters.status}::"ResearchTaskStatus"`);
  }
  if (filters.priority) {
    conditions.push(Prisma.sql`t."priority" = ${filters.priority}::"ResearchTaskPriority"`);
  }
  if (filters.projectId) {
    conditions.push(Prisma.sql`t."projectId" = ${filters.projectId}`);
  }
  if (filters.assigneeId) {
    if (filters.assigneeId === "unassigned") {
      conditions.push(Prisma.sql`NOT EXISTS (
        SELECT 1
          FROM "TaskAssignment" ua
         WHERE ua."workspaceId" = t."workspaceId"
           AND ua."taskId" = t."id"
           AND ua."removedAt" IS NULL
           AND ua."assigneeMembershipId" IS NOT NULL
      )`);
    } else {
      const targetUserId =
        filters.assigneeId === "me" ? filters.viewerId : filters.assigneeId;
      if (!targetUserId) {
        throw new ResearchTaskError(
          "Viewer is required for the 'me' filter",
          400,
          "INVALID_INPUT"
        );
      }
      conditions.push(Prisma.sql`EXISTS (
        SELECT 1
          FROM "TaskAssignment" ua
         WHERE ua."workspaceId" = t."workspaceId"
           AND ua."taskId" = t."id"
           AND ua."removedAt" IS NULL
           AND ua."assigneeMembershipId" IS NOT NULL
           AND ua."assigneeId" = ${targetUserId}
      )`);
    }
  }
  if (filters.dueBefore) {
    conditions.push(
      Prisma.sql`t."dueAt" IS NOT NULL AND t."dueAt" <= ${filters.dueBefore}`
    );
  }
  if (filters.overdue) {
    conditions.push(Prisma.sql`t."dueAt" IS NOT NULL
      AND t."dueAt" < ${now}
      AND t."status" IN (${activeStatusExpression})`);
  }

  const [statusGroups, archivedExcluded, assigneeRows] = await Promise.all([
    db.researchTask.groupBy({
      by: ["status"],
      where: activeWhere,
      _count: { _all: true }
    }),
    db.researchTask.count({ where: archivedWhere }),
    db.$queryRaw<AssigneeProgressRow[]>(Prisma.sql`
      SELECT
        a."assigneeId" AS "assigneeId",
        a."assigneeNameSnapshot" AS "assigneeName",
        COUNT(*)::int AS "total",
        COUNT(*) FILTER (WHERE t."status" = 'TODO')::int AS "todo",
        COUNT(*) FILTER (WHERE t."status" = 'IN_PROGRESS')::int AS "inProgress",
        COUNT(*) FILTER (WHERE t."status" = 'BLOCKED')::int AS "blocked",
        COUNT(*) FILTER (WHERE t."status" = 'DONE')::int AS "done",
        COUNT(*) FILTER (WHERE t."status" = 'CANCELLED')::int AS "cancelled",
        COUNT(*) FILTER (
          WHERE t."dueAt" IS NOT NULL
            AND t."dueAt" < ${now}
            AND t."status" IN (${activeStatusExpression})
        )::int AS "overdue"
      FROM "ResearchTask" t
      LEFT JOIN "TaskAssignment" a
        ON a."workspaceId" = t."workspaceId"
       AND a."taskId" = t."id"
       AND a."removedAt" IS NULL
       AND a."assigneeMembershipId" IS NOT NULL
      WHERE ${Prisma.join(conditions, " AND ")}
      GROUP BY a."assigneeId", a."assigneeNameSnapshot"
      ORDER BY COUNT(*) DESC, a."assigneeNameSnapshot" ASC NULLS FIRST, a."assigneeId" ASC NULLS FIRST
    `)
  ]);

  const byStatus = Object.fromEntries(
    RESEARCH_TASK_STATUSES.map((status) => [status, 0])
  ) as ResearchTaskProgressStatusCounts;
  for (const row of statusGroups) {
    byStatus[row.status as ResearchTaskStatusValue] = row._count._all;
  }

  const tasks = RESEARCH_TASK_STATUSES.reduce((sum, status) => sum + byStatus[status], 0);
  const active = byStatus.TODO + byStatus.IN_PROGRESS + byStatus.BLOCKED;
  const overdue = assigneeRows.reduce((sum, row) => sum + row.overdue, 0);
  const unassigned = assigneeRows.reduce(
    (sum, row) => sum + (row.assigneeId === null ? row.total : 0),
    0
  );

  return {
    totals: {
      tasks,
      active,
      completed: byStatus.DONE,
      blocked: byStatus.BLOCKED,
      cancelled: byStatus.CANCELLED,
      overdue,
      unassigned
    },
    byStatus,
    byAssignee: assigneeRows.map((row) => ({
      assignee:
        row.assigneeId === null && row.assigneeName === null
          ? null
          : {
              id: row.assigneeId,
              name: row.assigneeName ?? "Former member",
              formerMember: row.assigneeId === null
            },
      total: row.total,
      active: row.todo + row.inProgress + row.blocked,
      completed: row.done,
      blocked: row.blocked,
      cancelled: row.cancelled,
      overdue: row.overdue
    })),
    archivedExcluded,
    generatedAt: now.toISOString()
  };
}

export async function getResearchTask(
  params: {
    workspaceId: string;
    taskId: string;
    includeArchived?: boolean;
    now?: Date;
  },
  db: ResearchTaskDb = prisma
): Promise<ResearchTaskDto> {
  const task = await db.researchTask.findFirst({
    where: {
      id: params.taskId,
      workspaceId: params.workspaceId,
      ...(params.includeArchived ? {} : { archivedAt: null })
    },
    select: taskSelect
  });
  if (!task) {
    throw new ResearchTaskError("Task not found", 404, "TASK_NOT_FOUND");
  }
  return serializeResearchTask(task, params.now ?? new Date());
}

export type ResearchTaskWriteRow = ResearchTask & {
  assignments: Array<{
    id: string;
    assigneeId: string | null;
    assigneeMembershipId: string | null;
    assigneeNameSnapshot: string;
    removedAt: Date | null;
  }>;
};

/**
 * Raw row used only to authorize a write before the conditional update. The
 * active assignment is included so the transition route can recognize the
 * current assignee without a second query.
 */
export async function findResearchTaskForWrite(
  params: { workspaceId: string; taskId: string },
  db: ResearchTaskDb = prisma
): Promise<ResearchTaskWriteRow | null> {
  return db.researchTask.findFirst({
    where: { id: params.taskId, workspaceId: params.workspaceId },
    include: {
      assignments: {
        where: { removedAt: null, assigneeMembershipId: { not: null } },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          id: true,
          assigneeId: true,
          assigneeMembershipId: true,
          assigneeNameSnapshot: true,
          removedAt: true
        }
      }
    }
  });
}

async function lockTaskWorkspace(
  tx: Prisma.TransactionClient,
  workspaceId: string
): Promise<void> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))::text AS "lock"`;
}

async function lockTaskProject(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  projectId: string
): Promise<{ id: string; archived: boolean } | null> {
  const rows = await tx.$queryRaw<Array<{ id: string; archived: boolean }>>`
    SELECT "id", "archived" FROM "Project"
     WHERE "id" = ${projectId} AND "workspaceId" = ${workspaceId}
     FOR UPDATE`;
  return rows[0] ?? null;
}

export type CreateResearchTaskInput = {
  workspaceId: string;
  actor: { id: string; name: string | null };
  title: string;
  description?: string | null;
  priority?: ResearchTaskPriorityValue;
  dueAt?: Date | null;
  /** Project Manager V1 — optional Project in the same Workspace. */
  projectId?: string | null;
};

export async function createResearchTask(
  input: CreateResearchTaskInput,
  db: PrismaClient = prisma
): Promise<ResearchTaskDto> {
  const title = input.title.trim();
  if (title === "") {
    throw new ResearchTaskError("Title is required", 400, "INVALID_INPUT");
  }
  return db.$transaction(async (tx) => {
    if (input.projectId !== undefined && input.projectId !== null) {
      await lockTaskWorkspace(tx, input.workspaceId);
      const project = await lockTaskProject(tx, input.workspaceId, input.projectId);
      if (!project) {
        throw new ResearchTaskError("Project not found", 404, "PROJECT_NOT_FOUND");
      }
      if (project.archived) {
        throw new ResearchTaskError(
          "Cannot add a task to an archived project",
          409,
          "PROJECT_ARCHIVED"
        );
      }
    }

    const task = await tx.researchTask.create({
      data: {
        workspaceId: input.workspaceId,
        title: title.slice(0, 300),
        description: input.description?.trim() || null,
        ...(input.priority ? { priority: input.priority } : {}),
        ...(input.dueAt === undefined ? {} : { dueAt: input.dueAt }),
        ...(input.projectId === undefined || input.projectId === null
          ? {}
          : { projectId: input.projectId }),
        createdById: input.actor.id,
        createdByNameSnapshot: (input.actor.name?.trim() || input.actor.id).slice(0, 200)
      },
      select: taskSelect
    });
    await recordResearchTaskActivity(tx, {
      workspaceId: input.workspaceId,
      actor: input.actor,
      type: "RESEARCH_TASK_CREATED",
      taskId: task.id,
      metadata: { status: task.status }
    });
    if (task.projectId !== null) {
      await recordProjectActivity(tx, {
        workspaceId: input.workspaceId,
        actor: input.actor,
        type: "PROJECT_TASK_ASSOCIATED",
        projectId: task.projectId,
        metadata: { taskId: task.id, toProjectId: task.projectId }
      });
    }
    return serializeResearchTask(task);
  });
}

export type UpdateResearchTaskInput = {
  workspaceId: string;
  taskId: string;
  actor: { id: string; name: string | null };
  title?: string;
  description?: string | null;
  priority?: ResearchTaskPriorityValue;
  dueAt?: Date | null;
  /** Project Manager V1 — set, move, or clear (`null`) the Project. */
  projectId?: string | null;
};

export async function updateResearchTask(
  input: UpdateResearchTaskInput,
  db: PrismaClient = prisma
): Promise<ResearchTaskDto> {
  const data: Prisma.ResearchTaskUncheckedUpdateManyInput = {};
  const changedFields: string[] = [];
  if (input.title !== undefined) {
    const title = input.title.trim();
    if (title === "") {
      throw new ResearchTaskError("Title is required", 400, "INVALID_INPUT");
    }
    data.title = title.slice(0, 300);
    changedFields.push("title");
  }
  if (input.description !== undefined) {
    data.description = input.description?.trim() || null;
    changedFields.push("description");
  }
  if (input.priority !== undefined) {
    data.priority = input.priority;
    changedFields.push("priority");
  }
  if (input.dueAt !== undefined) {
    data.dueAt = input.dueAt;
    changedFields.push("dueAt");
  }

  return db.$transaction(async (tx) => {
    await lockTaskWorkspace(tx, input.workspaceId);

    // Readable pre-check keeps the task-first not-found semantics used by the
    // route. The authoritative read/lock happens below in Project→Task order.
    const preExisting = await tx.researchTask.findFirst({
      where: { id: input.taskId, workspaceId: input.workspaceId },
      select: { id: true, archivedAt: true }
    });
    if (!preExisting) {
      throw new ResearchTaskError("Task not found", 404, "TASK_NOT_FOUND");
    }
    if (preExisting.archivedAt !== null) {
      throw new ResearchTaskError("Task is archived", 409, "TASK_ARCHIVED");
    }

    // Lock the destination Project before the Task, matching the documented
    // lock order. A null target (unfile) needs no Project lock.
    let destination: { id: string; archived: boolean } | null = null;
    if (input.projectId !== undefined && input.projectId !== null) {
      destination = await lockTaskProject(tx, input.workspaceId, input.projectId);
      if (!destination) {
        throw new ResearchTaskError("Project not found", 404, "PROJECT_NOT_FOUND");
      }
    }

    const lockedRows = await tx.$queryRaw<
      Array<{ id: string; projectId: string | null; archivedAt: Date | null }>
    >`SELECT "id", "projectId", "archivedAt" FROM "ResearchTask"
       WHERE "id" = ${input.taskId} AND "workspaceId" = ${input.workspaceId}
       FOR UPDATE`;
    const current = lockedRows[0];
    if (!current) {
      throw new ResearchTaskError("Task not found", 404, "TASK_NOT_FOUND");
    }
    if (current.archivedAt !== null) {
      throw new ResearchTaskError("Task is archived", 409, "TASK_ARCHIVED");
    }

    const fromProjectId = current.projectId;
    let projectChanged = false;
    if (input.projectId !== undefined && input.projectId !== fromProjectId) {
      if (input.projectId !== null) {
        if (destination?.archived) {
          throw new ResearchTaskError(
            "Cannot move a task into an archived project",
            409,
            "PROJECT_ARCHIVED"
          );
        }
      }
      data.projectId = input.projectId;
      projectChanged = true;
    }

    if (Object.keys(data).length === 0) {
      // Repeating the current Project id is an idempotent no-op, not an error.
      if (input.projectId !== undefined) {
        return getResearchTask(
          { workspaceId: input.workspaceId, taskId: input.taskId },
          tx
        );
      }
      throw new ResearchTaskError("No changes supplied", 400, "INVALID_INPUT");
    }

    const updated = await tx.researchTask.updateMany({
      where: { id: input.taskId, workspaceId: input.workspaceId, archivedAt: null },
      data
    });
    if (updated.count !== 1) {
      throw new ResearchTaskError("Task changed concurrently", 409, "TASK_CONFLICT");
    }

    if (changedFields.length > 0) {
      await recordResearchTaskActivity(tx, {
        workspaceId: input.workspaceId,
        actor: input.actor,
        type: "RESEARCH_TASK_UPDATED",
        taskId: input.taskId,
        metadata: { fields: changedFields.sort().join(",") }
      });
    }

    if (projectChanged && input.projectId !== undefined) {
      if (fromProjectId === null && input.projectId !== null) {
        await recordProjectActivity(tx, {
          workspaceId: input.workspaceId,
          actor: input.actor,
          type: "PROJECT_TASK_ASSOCIATED",
          projectId: input.projectId,
          metadata: { taskId: input.taskId, toProjectId: input.projectId }
        });
      } else if (input.projectId === null && fromProjectId !== null) {
        await recordProjectActivity(tx, {
          workspaceId: input.workspaceId,
          actor: input.actor,
          type: "PROJECT_TASK_REMOVED",
          projectId: fromProjectId,
          metadata: { taskId: input.taskId, fromProjectId }
        });
      } else if (fromProjectId !== null && input.projectId !== null) {
        await recordProjectActivity(tx, {
          workspaceId: input.workspaceId,
          actor: input.actor,
          type: "PROJECT_TASK_MOVED",
          projectId: input.projectId,
          metadata: {
            taskId: input.taskId,
            fromProjectId,
            toProjectId: input.projectId
          }
        });
      }
    }

    return getResearchTask({ workspaceId: input.workspaceId, taskId: input.taskId }, tx);
  });
}

export async function transitionResearchTask(
  params: {
    workspaceId: string;
    taskId: string;
    actor: { id: string; name: string | null };
    from: ResearchTaskStatusValue;
    to: ResearchTaskStatusValue;
  },
  db: PrismaClient = prisma
): Promise<ResearchTaskDto> {
  if (params.from === params.to) {
    return getResearchTask({ workspaceId: params.workspaceId, taskId: params.taskId }, db);
  }
  if (!canTransitionResearchTask(params.from, params.to)) {
    throw new ResearchTaskError("Invalid status transition", 422, "INVALID_TRANSITION");
  }

  const completedAt = params.to === "DONE" ? new Date() : null;
  return db.$transaction(async (tx) => {
    const updated = await tx.researchTask.updateMany({
      // Status is part of the predicate: a concurrent transition loses cleanly
      // instead of overwriting a newer human decision.
      where: {
        id: params.taskId,
        workspaceId: params.workspaceId,
        status: params.from,
        archivedAt: null
      },
      data: { status: params.to, completedAt }
    });
    if (updated.count !== 1) {
      throw new ResearchTaskError("Task changed concurrently", 409, "TASK_CONFLICT");
    }
    await recordResearchTaskActivity(tx, {
      workspaceId: params.workspaceId,
      actor: params.actor,
      type: "RESEARCH_TASK_STATUS_CHANGED",
      taskId: params.taskId,
      metadata: { fromStatus: params.from, toStatus: params.to }
    });
    return getResearchTask({ workspaceId: params.workspaceId, taskId: params.taskId }, tx);
  });
}

/** Archive is a soft, reversible-in-principle state; no row is deleted. */
export async function archiveResearchTask(
  params: {
    workspaceId: string;
    taskId: string;
    actor: { id: string; name: string | null };
  },
  db: PrismaClient = prisma
): Promise<ResearchTaskDto> {
  return db.$transaction(async (tx) => {
    const updated = await tx.researchTask.updateMany({
      where: { id: params.taskId, workspaceId: params.workspaceId, archivedAt: null },
      data: { archivedAt: new Date() }
    });
    if (updated.count === 0) {
      const existing = await tx.researchTask.findFirst({
        where: { id: params.taskId, workspaceId: params.workspaceId },
        select: taskSelect
      });
      if (!existing) {
        throw new ResearchTaskError("Task not found", 404, "TASK_NOT_FOUND");
      }
      return serializeResearchTask(existing);
    }
    await recordResearchTaskActivity(tx, {
      workspaceId: params.workspaceId,
      actor: params.actor,
      type: "RESEARCH_TASK_ARCHIVED",
      taskId: params.taskId,
      metadata: { reason: "archived" }
    });
    return getResearchTask(
      { workspaceId: params.workspaceId, taskId: params.taskId, includeArchived: true },
      tx
    );
  });
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

export type AssignResearchTaskInput = {
  workspaceId: string;
  taskId: string;
  assigneeId: string;
  actor: { id: string; name: string | null };
};

/**
 * P4-T02 — assign or reassign the single active assignee.
 *
 * The transaction closes the previous active row (history retained), verifies
 * the target is an ACTIVE member of this Workspace, and inserts a fresh row
 * with immutable assignee/assigner name snapshots. The partial unique index is
 * the final concurrency guard; a simultaneous second assignment is mapped to a
 * stable 409 rather than producing two active rows.
 */
export async function assignResearchTask(
  input: AssignResearchTaskInput,
  db: PrismaClient = prisma
): Promise<ResearchTaskDto> {
  try {
    return await db.$transaction(async (tx) => {
      const task = await tx.researchTask.findFirst({
        where: { id: input.taskId, workspaceId: input.workspaceId },
        select: { id: true, archivedAt: true }
      });
      if (!task) {
        throw new ResearchTaskError("Task not found", 404, "TASK_NOT_FOUND");
      }
      if (task.archivedAt !== null) {
        throw new ResearchTaskError("Task is archived", 409, "TASK_ARCHIVED");
      }

      const membership = await tx.workspaceMembership.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId: input.workspaceId,
            userId: input.assigneeId
          }
        },
        include: { user: { select: { id: true, name: true } } }
      });
      if (!membership || membership.status !== "ACTIVE") {
        // Uniform 404: an outsider and a nonexistent user are indistinguishable.
        throw new ResearchTaskError("Assignee not found", 404, "ASSIGNEE_NOT_FOUND");
      }

      const active = await tx.taskAssignment.findFirst({
        where: { ...ACTIVE_ASSIGNMENT_WHERE, workspaceId: input.workspaceId, taskId: input.taskId },
        orderBy: { createdAt: "desc" }
      });

      if (
        active &&
        active.assigneeId === membership.userId &&
        active.assigneeMembershipId === membership.id
      ) {
        // Double-click/idempotent repeat: do not create a duplicate history row.
        return getResearchTask({ workspaceId: input.workspaceId, taskId: input.taskId }, tx);
      }

      if (active) {
        const closed = await tx.taskAssignment.updateMany({
          where: {
            id: active.id,
            workspaceId: input.workspaceId,
            taskId: input.taskId,
            removedAt: null
          },
          data: { removedAt: new Date() }
        });
        if (closed.count !== 1) {
          throw new ResearchTaskError(
            "Task assignment changed concurrently",
            409,
            "TASK_ASSIGNMENT_CONFLICT"
          );
        }
      }

      await tx.taskAssignment.create({
        data: {
          workspaceId: input.workspaceId,
          taskId: input.taskId,
          assigneeId: membership.userId,
          assigneeMembershipId: membership.id,
          assigneeNameSnapshot: (membership.user.name?.trim() || membership.user.id).slice(0, 200),
          assignedById: input.actor.id,
          assignedByNameSnapshot: (input.actor.name?.trim() || input.actor.id).slice(0, 200)
        }
      });

      await recordResearchTaskActivity(tx, {
        workspaceId: input.workspaceId,
        actor: input.actor,
        type: "RESEARCH_TASK_ASSIGNED",
        taskId: input.taskId,
        metadata: {
          assigneeId: membership.userId,
          ...(active?.assigneeId ? { previousAssigneeId: active.assigneeId } : {}),
          reassigned: Boolean(active)
        }
      });

      return getResearchTask({ workspaceId: input.workspaceId, taskId: input.taskId }, tx);
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ResearchTaskError(
        "Task assignment changed concurrently",
        409,
        "TASK_ASSIGNMENT_CONFLICT"
      );
    }
    throw error;
  }
}

/** Close the active assignment; retained as history. Idempotent when unassigned. */
export async function unassignResearchTask(
  params: {
    workspaceId: string;
    taskId: string;
    actor: { id: string; name: string | null };
  },
  db: PrismaClient = prisma
): Promise<ResearchTaskDto> {
  return db.$transaction(async (tx) => {
    const task = await tx.researchTask.findFirst({
      where: { id: params.taskId, workspaceId: params.workspaceId },
      select: { id: true, archivedAt: true }
    });
    if (!task) {
      throw new ResearchTaskError("Task not found", 404, "TASK_NOT_FOUND");
    }
    if (task.archivedAt !== null) {
      throw new ResearchTaskError("Task is archived", 409, "TASK_ARCHIVED");
    }

    const active = await tx.taskAssignment.findFirst({
      where: {
        ...ACTIVE_ASSIGNMENT_WHERE,
        workspaceId: params.workspaceId,
        taskId: params.taskId
      },
      select: { assigneeId: true }
    });
    const updated = await tx.taskAssignment.updateMany({
      where: {
        ...ACTIVE_ASSIGNMENT_WHERE,
        workspaceId: params.workspaceId,
        taskId: params.taskId
      },
      data: { removedAt: new Date() }
    });
    if (active && updated.count > 0) {
      await recordResearchTaskActivity(tx, {
        workspaceId: params.workspaceId,
        actor: params.actor,
        type: "RESEARCH_TASK_UNASSIGNED",
        taskId: params.taskId,
        metadata: { assigneeId: active.assigneeId, reason: "manual" }
      });
    }

    return getResearchTask({ workspaceId: params.workspaceId, taskId: params.taskId }, tx);
  });
}

async function acquireWorkspaceLock(
  tx: Prisma.TransactionClient,
  workspaceId: string
): Promise<void> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))::text AS "lock"`;
}

type DependencyTaskRow = {
  id: string;
  archivedAt: Date | null;
};

/** Read the bounded blocked-by/blocking summary for one task. */
export async function listResearchTaskDependencies(
  params: { workspaceId: string; taskId: string },
  db: ResearchTaskDb = prisma
): Promise<Pick<ResearchTaskDto, "blockedBy" | "blocks">> {
  const task = await getResearchTask(
    { workspaceId: params.workspaceId, taskId: params.taskId, includeArchived: true },
    db
  );
  return { blockedBy: task.blockedBy, blocks: task.blocks };
}

export type AddTaskDependencyInput = {
  workspaceId: string;
  taskId: string;
  dependsOnTaskId: string;
  actor: { id: string; name: string | null };
};

/**
 * P4-T03 — create one dependency edge.
 *
 * Under a per-Workspace advisory lock, both task rows are locked, archived
 * endpoints are rejected, duplicates are rejected, and a recursive query proves
 * that the prerequisite cannot reach the dependent task. The database CHECK,
 * unique key and cycle trigger remain the final integrity boundary.
 */
export async function addTaskDependency(
  input: AddTaskDependencyInput,
  db: PrismaClient = prisma
): Promise<ResearchTaskDto> {
  if (isTaskDependencySelf(input.taskId, input.dependsOnTaskId)) {
    throw new ResearchTaskError("A task cannot depend on itself", 400, "TASK_DEPENDENCY_SELF");
  }

  try {
    return await db.$transaction(async (tx) => {
      await acquireWorkspaceLock(tx, input.workspaceId);

      const tasks = await tx.$queryRaw<DependencyTaskRow[]>`
        SELECT "id", "archivedAt"
          FROM "ResearchTask"
         WHERE "workspaceId" = ${input.workspaceId}
           AND "id" IN (${input.taskId}, ${input.dependsOnTaskId})
         FOR UPDATE
      `;
      if (tasks.length !== 2) {
        throw new ResearchTaskError("Task not found", 404, "TASK_NOT_FOUND");
      }
      if (tasks.some((task) => task.archivedAt !== null)) {
        throw new ResearchTaskError("Task is archived", 409, "TASK_ARCHIVED");
      }

      const existing = await tx.taskDependency.findUnique({
        where: {
          workspaceId_taskId_dependsOnTaskId: {
            workspaceId: input.workspaceId,
            taskId: input.taskId,
            dependsOnTaskId: input.dependsOnTaskId
          }
        },
        select: { id: true }
      });
      if (existing) {
        throw new ResearchTaskError(
          "That dependency already exists",
          409,
          "TASK_DEPENDENCY_EXISTS"
        );
      }

      const rows = await tx.$queryRaw<Array<{ cycle: boolean }>>`
        WITH RECURSIVE reach(id) AS (
          SELECT ${input.dependsOnTaskId}
          UNION
          SELECT d."dependsOnTaskId"
            FROM "TaskDependency" d
            JOIN reach r ON d."taskId" = r.id
           WHERE d."workspaceId" = ${input.workspaceId}
        )
        SELECT EXISTS (SELECT 1 FROM reach WHERE id = ${input.taskId}) AS "cycle"
      `;
      if (rows[0]?.cycle) {
        throw new ResearchTaskError(
          "This dependency would create a cycle",
          409,
          "TASK_DEPENDENCY_CYCLE"
        );
      }

      const dependency = await tx.taskDependency.create({
        data: {
          workspaceId: input.workspaceId,
          taskId: input.taskId,
          dependsOnTaskId: input.dependsOnTaskId,
          createdById: input.actor.id,
          createdByNameSnapshot: (input.actor.name?.trim() || input.actor.id).slice(0, 200)
        },
        select: { id: true }
      });

      await recordResearchTaskActivity(tx, {
        workspaceId: input.workspaceId,
        actor: input.actor,
        type: "RESEARCH_TASK_DEPENDENCY_ADDED",
        taskId: input.taskId,
        metadata: {
          dependencyId: dependency.id,
          dependsOnTaskId: input.dependsOnTaskId
        }
      });

      return getResearchTask({ workspaceId: input.workspaceId, taskId: input.taskId }, tx);
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ResearchTaskError(
        "That dependency already exists",
        409,
        "TASK_DEPENDENCY_EXISTS"
      );
    }
    throw error;
  }
}

/** Remove one dependency edge from a non-archived task. */
export async function removeTaskDependency(
  params: {
    workspaceId: string;
    taskId: string;
    dependencyId: string;
    actor: { id: string; name: string | null };
  },
  db: PrismaClient = prisma
): Promise<ResearchTaskDto> {
  return db.$transaction(async (tx) => {
    await acquireWorkspaceLock(tx, params.workspaceId);

    const task = await tx.researchTask.findFirst({
      where: { id: params.taskId, workspaceId: params.workspaceId },
      select: { id: true, archivedAt: true }
    });
    if (!task) {
      throw new ResearchTaskError("Task not found", 404, "TASK_NOT_FOUND");
    }
    if (task.archivedAt !== null) {
      throw new ResearchTaskError("Task is archived", 409, "TASK_ARCHIVED");
    }

    const dependency = await tx.taskDependency.findFirst({
      where: {
        id: params.dependencyId,
        workspaceId: params.workspaceId,
        taskId: params.taskId
      },
      select: { id: true, dependsOnTaskId: true }
    });
    if (!dependency) {
      throw new ResearchTaskError(
        "Dependency not found",
        404,
        "TASK_DEPENDENCY_NOT_FOUND"
      );
    }

    await tx.taskDependency.delete({ where: { id: dependency.id } });
    await recordResearchTaskActivity(tx, {
      workspaceId: params.workspaceId,
      actor: params.actor,
      type: "RESEARCH_TASK_DEPENDENCY_REMOVED",
      taskId: params.taskId,
      metadata: {
        dependencyId: dependency.id,
        dependsOnTaskId: dependency.dependsOnTaskId
      }
    });
    return getResearchTask({ workspaceId: params.workspaceId, taskId: params.taskId }, tx);
  });
}

/** Read the bounded deliverable list for one task, including withdrawn rows. */
export type ResearchTaskDeliverablePage = {
  items: TaskDeliverableDto[];
  nextCursor: string | null;
  limit: number;
  total: number;
};

/**
 * WF-3A remediation — bounded, explicit deliverable pagination.
 *
 * The embedded task DTO still carries a small first-page summary for list
 * surfaces, but the detail page uses this cursor page so records beyond the old
 * 20-row limit remain discoverable. The task is re-verified in the Workspace
 * before any row is read.
 */
export async function listResearchTaskDeliverables(
  params: { workspaceId: string; taskId: string; cursor?: string; limit?: number },
  db: ResearchTaskDb = prisma
): Promise<ResearchTaskDeliverablePage> {
  const task = await db.researchTask.findFirst({
    where: { id: params.taskId, workspaceId: params.workspaceId },
    select: { id: true }
  });
  if (!task) {
    throw new ResearchTaskError("Task not found", 404, "TASK_NOT_FOUND");
  }

  const limit = Math.min(
    Math.max(params.limit ?? DEFAULT_RESEARCH_TASK_DELIVERABLE_LIMIT, 1),
    MAX_RESEARCH_TASK_DELIVERABLE_LIMIT
  );
  const cursor = params.cursor ? decodeResearchTaskCursor(params.cursor) : undefined;
  const cursorWhere: Prisma.TaskDeliverableWhereInput = cursor
    ? {
        OR: [
          { createdAt: { lt: new Date(cursor.createdAt) } },
          { createdAt: new Date(cursor.createdAt), id: { lt: cursor.id } }
        ]
      }
    : {};

  const where: Prisma.TaskDeliverableWhereInput = {
    workspaceId: params.workspaceId,
    taskId: params.taskId,
    ...cursorWhere
  };
  const [rows, total] = await Promise.all([
    db.taskDeliverable.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      select: deliverableSelect
    }),
    db.taskDeliverable.count({
      where: { workspaceId: params.workspaceId, taskId: params.taskId }
    })
  ]);

  const page = rows.length > limit ? rows.slice(0, limit) : rows;
  const last = page.at(-1);
  return {
    items: page.map(serializeDeliverable),
    nextCursor:
      rows.length > limit && last
        ? encodeResearchTaskCursor({
            v: 1,
            createdAt: last.createdAt.toISOString(),
            id: last.id
          })
        : null,
    limit,
    total
  };
}

export type ResearchTaskDependencyDirection = "blockedBy" | "blocks";

type DependencyPageTaskRow = {
  id: string;
  title: string;
  status: string;
  archivedAt: Date | null;
};

export type ResearchTaskDependencyPage = {
  direction: ResearchTaskDependencyDirection;
  items: ResearchTaskDependencySummary[];
  nextCursor: string | null;
  limit: number;
  total: number;
};

/**
 * WF-3A remediation — bounded dependency pagination for both directions.
 * The embedded task DTO keeps its small summary; the detail editor uses this
 * page so blockers beyond the old 10-row limit remain discoverable.
 */
export async function listResearchTaskDependencyPage(
  params: {
    workspaceId: string;
    taskId: string;
    direction: ResearchTaskDependencyDirection;
    cursor?: string;
    limit?: number;
  },
  db: ResearchTaskDb = prisma
): Promise<ResearchTaskDependencyPage> {
  const task = await db.researchTask.findFirst({
    where: { id: params.taskId, workspaceId: params.workspaceId },
    select: { id: true }
  });
  if (!task) {
    throw new ResearchTaskError("Task not found", 404, "TASK_NOT_FOUND");
  }

  const limit = Math.min(
    Math.max(params.limit ?? DEFAULT_RESEARCH_TASK_DEPENDENCY_LIMIT, 1),
    MAX_RESEARCH_TASK_DEPENDENCY_LIMIT
  );
  const cursor = params.cursor ? decodeResearchTaskCursor(params.cursor) : undefined;
  const cursorWhere = cursor
    ? {
        OR: [
          { createdAt: { lt: new Date(cursor.createdAt) } },
          { createdAt: new Date(cursor.createdAt), id: { lt: cursor.id } }
        ]
      }
    : {};
  const baseWhere: Prisma.TaskDependencyWhereInput =
    params.direction === "blockedBy"
      ? { workspaceId: params.workspaceId, taskId: params.taskId }
      : { workspaceId: params.workspaceId, dependsOnTaskId: params.taskId };

  const [rows, total] = await Promise.all([
    params.direction === "blockedBy"
      ? db.taskDependency.findMany({
          where: { ...baseWhere, ...cursorWhere },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: limit + 1,
          select: {
            id: true,
            createdAt: true,
            dependsOnTask: { select: dependencyTaskSelect }
          }
        })
      : db.taskDependency.findMany({
          where: { ...baseWhere, ...cursorWhere },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: limit + 1,
          select: {
            id: true,
            createdAt: true,
            task: { select: dependencyTaskSelect }
          }
        }),
    db.taskDependency.count({ where: baseWhere })
  ]);

  const page = rows.length > limit ? rows.slice(0, limit) : rows;
  const last = page.at(-1);
  const items =
    params.direction === "blockedBy"
      ? (page as Array<{ id: string; dependsOnTask: DependencyPageTaskRow }>).map((row) => ({
          dependencyId: row.id,
          task: dependencyTaskSummary(row.dependsOnTask)
        }))
      : (page as Array<{ id: string; task: DependencyPageTaskRow }>).map((row) => ({
          dependencyId: row.id,
          task: dependencyTaskSummary(row.task)
        }));

  return {
    direction: params.direction,
    items,
    nextCursor:
      rows.length > limit && last
        ? encodeResearchTaskCursor({
            v: 1,
            createdAt: last.createdAt.toISOString(),
            id: last.id
          })
        : null,
    limit,
    total
  };
}

export async function findTaskDeliverableForWrite(
  params: { workspaceId: string; taskId: string; deliverableId: string },
  db: ResearchTaskDb = prisma
): Promise<{ id: string; status: "ACTIVE" | "WITHDRAWN"; submittedById: string | null } | null> {
  return db.taskDeliverable.findFirst({
    where: {
      id: params.deliverableId,
      workspaceId: params.workspaceId,
      taskId: params.taskId
    },
    select: { id: true, status: true, submittedById: true }
  });
}

type ValidatedDeliverableAnchor = {
  paperId: string | null;
  annotationId: string | null;
  topicId: string | null;
  text: string | null;
};

async function validateDeliverableAnchor(
  tx: Prisma.TransactionClient,
  input: {
    workspaceId: string;
    kind: TaskDeliverableKindValue;
    paperId?: string;
    annotationId?: string;
    topicId?: string;
    text?: string;
    actorId: string;
  }
): Promise<ValidatedDeliverableAnchor> {
  switch (input.kind) {
    case "PAPER": {
      if (!input.paperId) {
        throw new ResearchTaskError("A paper anchor is required", 400, "DELIVERABLE_INVALID_ANCHOR");
      }
      const paper = await tx.workspacePaper.findUnique({
        where: {
          workspaceId_paperId: { workspaceId: input.workspaceId, paperId: input.paperId },
          libraryResource: { is: libraryResourceReadScopeWhere(input.actorId) }
        },
        select: {
          paperId: true,
          libraryResource: { select: { accessScope: true } }
        }
      });
      if (!paper || paper.libraryResource?.accessScope !== "WORKSPACE") {
        throw new ResearchTaskError("Anchor not found", 404, "DELIVERABLE_ANCHOR_NOT_FOUND");
      }
      return { paperId: input.paperId, annotationId: null, topicId: null, text: null };
    }
    case "ANNOTATION": {
      if (!input.paperId || !input.annotationId) {
        throw new ResearchTaskError(
          "A paper and annotation anchor are required",
          400,
          "DELIVERABLE_INVALID_ANCHOR"
        );
      }
      // Visibility-filtered: a member may not turn another member's PERSONAL
      // annotation into a shared deliverable anchor.
      const annotation = await tx.annotation.findFirst({
        where: {
          id: input.annotationId,
          workspaceId: input.workspaceId,
          paperId: input.paperId,
          workspacePaper: {
            libraryResource: { is: libraryResourceReadScopeWhere(input.actorId) }
          },
          ...visibleAnnotationWhere(input.actorId)
        },
        select: {
          id: true,
          workspacePaper: { select: { libraryResource: { select: { accessScope: true } } } }
        }
      });
      if (
        !annotation ||
        annotation.workspacePaper.libraryResource?.accessScope !== "WORKSPACE"
      ) {
        throw new ResearchTaskError("Anchor not found", 404, "DELIVERABLE_ANCHOR_NOT_FOUND");
      }
      return { paperId: input.paperId, annotationId: input.annotationId, topicId: null, text: null };
    }
    case "TOPIC": {
      if (!input.topicId) {
        throw new ResearchTaskError("A topic anchor is required", 400, "DELIVERABLE_INVALID_ANCHOR");
      }
      const topic = await tx.topic.findUnique({
        where: { workspaceId_id: { workspaceId: input.workspaceId, id: input.topicId } },
        select: { id: true }
      });
      if (!topic) {
        throw new ResearchTaskError("Anchor not found", 404, "DELIVERABLE_ANCHOR_NOT_FOUND");
      }
      return { paperId: null, annotationId: null, topicId: input.topicId, text: null };
    }
    case "TEXT": {
      const text = input.text?.trim() ?? "";
      if (text === "") {
        throw new ResearchTaskError("Deliverable text is required", 400, "DELIVERABLE_INVALID_ANCHOR");
      }
      return { paperId: null, annotationId: null, topicId: null, text };
    }
  }
}

export type CreateTaskDeliverableInput = {
  workspaceId: string;
  taskId: string;
  kind: TaskDeliverableKindValue;
  paperId?: string;
  annotationId?: string;
  topicId?: string;
  text?: string;
  actor: { id: string; name: string | null };
};

/**
 * P4-T04 — submit one typed deliverable.
 *
 * A task may legitimately accumulate several deliverables (e.g. a paper and a
 * text summary); there is no invented uniqueness constraint. Replacement is
 * explicit: withdraw the old row, then submit a new one.
 */
export async function createTaskDeliverable(
  input: CreateTaskDeliverableInput,
  db: PrismaClient = prisma
): Promise<ResearchTaskDto> {
  return db.$transaction(async (tx) => {
    const task = await tx.researchTask.findFirst({
      where: { id: input.taskId, workspaceId: input.workspaceId },
      select: { id: true, archivedAt: true }
    });
    if (!task) {
      throw new ResearchTaskError("Task not found", 404, "TASK_NOT_FOUND");
    }
    if (task.archivedAt !== null) {
      throw new ResearchTaskError("Task is archived", 409, "TASK_ARCHIVED");
    }

    const anchor = await validateDeliverableAnchor(tx, {
      workspaceId: input.workspaceId,
      kind: input.kind,
      ...(input.paperId === undefined ? {} : { paperId: input.paperId }),
      ...(input.annotationId === undefined ? {} : { annotationId: input.annotationId }),
      ...(input.topicId === undefined ? {} : { topicId: input.topicId }),
      ...(input.text === undefined ? {} : { text: input.text }),
      actorId: input.actor.id
    });

    const deliverable = await tx.taskDeliverable.create({
      data: {
        workspaceId: input.workspaceId,
        taskId: input.taskId,
        kind: input.kind,
        ...anchor,
        submittedById: input.actor.id,
        submittedByNameSnapshot: (input.actor.name?.trim() || input.actor.id).slice(0, 200)
      },
      select: { id: true, kind: true }
    });

    await recordResearchTaskActivity(tx, {
      workspaceId: input.workspaceId,
      actor: input.actor,
      type: "RESEARCH_TASK_DELIVERABLE_SUBMITTED",
      taskId: input.taskId,
      metadata: {
        deliverableId: deliverable.id,
        kind: deliverable.kind,
        ...(anchor.paperId ? { paperId: anchor.paperId } : {}),
        ...(anchor.annotationId ? { annotationId: anchor.annotationId } : {}),
        ...(anchor.topicId ? { topicId: anchor.topicId } : {})
      }
    });

    return getResearchTask({ workspaceId: input.workspaceId, taskId: input.taskId }, tx);
  });
}

/** Soft-withdraw a deliverable; repeated withdrawal is an idempotent no-op. */
export async function withdrawTaskDeliverable(
  params: {
    workspaceId: string;
    taskId: string;
    deliverableId: string;
    actor: { id: string; name: string | null };
  },
  db: PrismaClient = prisma
): Promise<ResearchTaskDto> {
  return db.$transaction(async (tx) => {
    const task = await tx.researchTask.findFirst({
      where: { id: params.taskId, workspaceId: params.workspaceId },
      select: { id: true, archivedAt: true }
    });
    if (!task) {
      throw new ResearchTaskError("Task not found", 404, "TASK_NOT_FOUND");
    }
    if (task.archivedAt !== null) {
      throw new ResearchTaskError("Task is archived", 409, "TASK_ARCHIVED");
    }

    const deliverable = await tx.taskDeliverable.findFirst({
      where: {
        id: params.deliverableId,
        workspaceId: params.workspaceId,
        taskId: params.taskId
      },
      select: { id: true, status: true, kind: true }
    });
    if (!deliverable) {
      throw new ResearchTaskError("Deliverable not found", 404, "DELIVERABLE_NOT_FOUND");
    }
    if (deliverable.status === "WITHDRAWN") {
      return getResearchTask({ workspaceId: params.workspaceId, taskId: params.taskId }, tx);
    }

    const withdrawnAt = new Date();
    const updated = await tx.taskDeliverable.updateMany({
      where: {
        id: params.deliverableId,
        workspaceId: params.workspaceId,
        taskId: params.taskId,
        status: "ACTIVE"
      },
      data: {
        status: "WITHDRAWN",
        withdrawnAt,
        withdrawnById: params.actor.id,
        withdrawnByNameSnapshot: (params.actor.name?.trim() || params.actor.id).slice(0, 200)
      }
    });
    if (updated.count !== 1) {
      throw new ResearchTaskError(
        "Deliverable changed concurrently",
        409,
        "DELIVERABLE_CONFLICT"
      );
    }

    await recordResearchTaskActivity(tx, {
      workspaceId: params.workspaceId,
      actor: params.actor,
      type: "RESEARCH_TASK_DELIVERABLE_WITHDRAWN",
      taskId: params.taskId,
      metadata: {
        deliverableId: deliverable.id,
        kind: deliverable.kind,
        reason: "withdrawn"
      }
    });

    return getResearchTask({ workspaceId: params.workspaceId, taskId: params.taskId }, tx);
  });
}

export type { ResearchTaskActivityItem, ResearchTaskActivityPage };

export const DEFAULT_RESEARCH_TASK_ACTIVITY_LIMIT = 20;
export const MAX_RESEARCH_TASK_ACTIVITY_LIMIT = 100;

/**
 * WF-3A — task-scoped activity history.
 *
 * The task is re-verified in the authoritative Workspace before any activity
 * row is read. This mirrors the detail route: a foreign or missing task id is
 * a uniform not-found, and the global session-default activity endpoint is not
 * reused for Workspace-authoritative pages.
 */
export async function listResearchTaskActivity(
  params: {
    workspaceId: string;
    taskId: string;
    cursor?: string;
    limit?: number;
  },
  db: ResearchTaskDb = prisma
): Promise<ResearchTaskActivityPage> {
  const task = await db.researchTask.findFirst({
    where: { id: params.taskId, workspaceId: params.workspaceId },
    select: { id: true }
  });
  if (!task) {
    throw new ResearchTaskError("Task not found", 404, "TASK_NOT_FOUND");
  }

  let cursorWhere: Prisma.ActivityWhereInput = {};
  if (params.cursor) {
    let payload;
    try {
      payload = decodeActivityCursor(params.cursor);
    } catch {
      throw new ResearchTaskError("Invalid cursor", 400, "INVALID_INPUT");
    }
    const createdAt = new Date(payload.createdAt);
    cursorWhere = {
      OR: [
        { createdAt: { lt: createdAt } },
        { createdAt, id: { lt: payload.id } }
      ]
    };
  }

  const limit = Math.min(
    Math.max(params.limit ?? DEFAULT_RESEARCH_TASK_ACTIVITY_LIMIT, 1),
    MAX_RESEARCH_TASK_ACTIVITY_LIMIT
  );
  const rows = await db.activity.findMany({
    where: {
      workspaceId: params.workspaceId,
      resourceType: "research_task",
      resourceId: params.taskId,
      ...cursorWhere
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
      const metadata =
        row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
          ? (row.metadata as Record<string, string | number | boolean | null>)
          : null;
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

/** Stable API error shape shared by the ResearchTask routes. */
export function researchTaskErrorResponse(error: unknown): Response {
  if (error instanceof ResearchTaskError) {
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  }
  throw error;
}
