import { prisma } from "@paper-viewer/db";
import { Prisma } from "@prisma/client";
import {
  canViewAllActivity,
  canViewWorkspaceActivityReport,
  localDateRangeToUtc,
  resolveDateRange,
  resolveTimeZone,
  type ActivityReviewStatusValue,
  type ActivitySourceValue,
  type TimeReportPreset,
  type TimeReportScope
} from "@paper-viewer/core/activity-tracking";
import type { WorkspaceRole } from "@paper-viewer/core/permissions";
import { ActivityError, type ActivityReportDto, type ReportDayDto, type ReportGroupDto } from "./types";

/**
 * M8 — reporting from canonical ActivitySession rows.
 *
 * Totals are aggregated in PostgreSQL, not loaded into application memory.
 * Duration is computed from the persisted timer fields; a running session
 * contributes its current segment, a paused one only its banked time. Review
 * state is reported separately, so recorded = confirmed + pending.
 *
 * Project/Task scope totals are visible to any Workspace member (the Project
 * and Task surfaces are already Workspace-visible). The by-member breakdown is
 * restricted to OWNER/ADMIN; a member sees only their own row. Workspace scope
 * is OWNER/ADMIN only.
 */

export type ReportFilters = {
  projectId?: string;
  taskId?: string;
  categoryId?: string;
  userId?: string;
  source?: ActivitySourceValue;
  reviewStatus?: ActivityReviewStatusValue;
};

type RawGroupRow = {
  key: string | null;
  recorded: bigint | number;
  confirmed: bigint | number;
  pending: bigint | number;
  count: bigint | number;
};

function toNumber(value: bigint | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return typeof value === "bigint" ? Number(value) : Number(value);
}

function toGroup(rows: RawGroupRow[], labelFor: (key: string | null) => string): ReportGroupDto[] {
  return rows.map((row) => ({
    key: row.key,
    label: row.key === null ? labelFor(null) : labelFor(row.key),
    recordedSeconds: toNumber(row.recorded),
    confirmedSeconds: toNumber(row.confirmed),
    pendingSeconds: toNumber(row.pending),
    sessionCount: toNumber(row.count)
  }));
}

export async function getActivityReport(params: {
  workspaceId: string;
  viewer: { id: string };
  role: WorkspaceRole;
  scope: TimeReportScope;
  preset?: TimeReportPreset;
  fromKey?: string;
  toKey?: string;
  timezone?: string | null;
  userTimezone?: string | null;
  filters?: ReportFilters;
  now?: Date;
}): Promise<ActivityReportDto> {
  const { workspaceId, viewer, role, scope } = params;
  const filters = params.filters ?? {};

  if (scope === "workspace" && !canViewWorkspaceActivityReport(role)) {
    throw new ActivityError("INVALID_INPUT", "Workspace reports require OWNER/ADMIN.", 403);
  }

  const timezone = resolveTimeZone(params.timezone, params.userTimezone);
  const now = params.now ?? new Date();
  let range;
  if (params.preset === "custom" || (!params.preset && params.fromKey && params.toKey)) {
    if (!params.fromKey || !params.toKey) {
      throw new ActivityError("INVALID_INPUT", "A custom range needs from and to dates.", 400);
    }
    range = localDateRangeToUtc(params.fromKey, params.toKey, timezone);
  } else {
    range = resolveDateRange(params.preset ?? "this_week", timezone, now);
  }

  let project: { id: string; name: string } | null = null;
  let task: { id: string; title: string } | null = null;

  if (scope === "project") {
    if (!filters.projectId) {
      throw new ActivityError("INVALID_INPUT", "A project report needs a projectId.", 400);
    }
    const row = await prisma.project.findUnique({
      where: { workspaceId_id: { workspaceId, id: filters.projectId } },
      select: { id: true, name: true }
    });
    if (!row) throw new ActivityError("PROJECT_NOT_FOUND", "Project not found", 404);
    project = row;
  }
  if (scope === "task") {
    if (!filters.taskId) {
      throw new ActivityError("INVALID_INPUT", "A task report needs a taskId.", 400);
    }
    const row = await prisma.researchTask.findUnique({
      where: { workspaceId_id: { workspaceId, id: filters.taskId } },
      select: { id: true, title: true }
    });
    if (!row) throw new ActivityError("TASK_NOT_FOUND", "Task not found", 404);
    task = row;
  }

  // A member may read team project/task totals, but must not narrow those
  // reports to another member's sessions. Only OWNER/ADMIN can use the member
  // filter; the UI already hides it, and this is the server-side enforcement
  // for the JSON and CSV endpoints.
  if (
    scope !== "personal" &&
    typeof filters.userId === "string" &&
    filters.userId !== viewer.id &&
    !canViewAllActivity(role)
  ) {
    throw new ActivityError("INVALID_INPUT", "Only OWNER/ADMIN can filter another member.", 403);
  }
  const scopeUserId =
    scope === "personal" ? viewer.id : filters.userId;
  const conditions: Prisma.Sql[] = [
    Prisma.sql`e."workspaceId" = ${workspaceId}`,
    Prisma.sql`e."deletedAt" IS NULL`,
    Prisma.sql`e."startedAt" >= ${range.from}`,
    Prisma.sql`e."startedAt" < ${range.toExclusive}`
  ];
  if (scopeUserId) conditions.push(Prisma.sql`e."userId" = ${scopeUserId}`);
  if (filters.projectId) conditions.push(Prisma.sql`e."projectId" = ${filters.projectId}`);
  if (filters.taskId) conditions.push(Prisma.sql`e."taskId" = ${filters.taskId}`);
  if (filters.categoryId) conditions.push(Prisma.sql`e."categoryId" = ${filters.categoryId}`);
  if (filters.source) conditions.push(Prisma.sql`e."source" = ${filters.source}::"ActivitySource"`);
  if (filters.reviewStatus) {
    conditions.push(
      Prisma.sql`e."reviewStatus" = ${filters.reviewStatus}::"ActivityReviewStatus"`
    );
  }
  const where = Prisma.join(conditions, " AND ");

  const duration = Prisma.sql`(CASE
    WHEN e."endedAt" IS NOT NULL THEN e."accumulatedSeconds"
    WHEN e."pausedAt" IS NULL AND e."resumedAt" IS NOT NULL
      THEN e."accumulatedSeconds" + GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (${now}::timestamptz - e."resumedAt"))))::int
    ELSE e."accumulatedSeconds"
  END)`;

  const totalsRows = await prisma.$queryRaw<
    Array<{
      recorded: bigint | number;
      confirmed: bigint | number;
      pending: bigint | number;
      count: bigint | number;
      unassigned: bigint | number;
    }>
  >(Prisma.sql`
    SELECT
      COALESCE(SUM(${duration}), 0)::bigint AS recorded,
      COALESCE(SUM(CASE WHEN e."reviewStatus" = 'CONFIRMED' THEN ${duration} ELSE 0 END), 0)::bigint AS confirmed,
      COALESCE(SUM(CASE WHEN e."reviewStatus" = 'PENDING_REVIEW' THEN ${duration} ELSE 0 END), 0)::bigint AS pending,
      COUNT(*)::int AS count,
      COALESCE(SUM(CASE WHEN e."projectId" IS NULL AND e."taskId" IS NULL THEN ${duration} ELSE 0 END), 0)::bigint AS unassigned
    FROM "ActivitySession" e
    WHERE ${where}
  `);
  const totals = totalsRows[0] ?? {
    recorded: 0,
    confirmed: 0,
    pending: 0,
    count: 0,
    unassigned: 0
  };
  const sessionCount = toNumber(totals.count);
  const recordedSeconds = toNumber(totals.recorded);

  async function groupBy(keyExpr: Prisma.Sql, extraConditions: Prisma.Sql[] = []) {
    const groupWhere =
      extraConditions.length > 0
        ? Prisma.join([where, ...extraConditions], " AND ")
        : where;
    return prisma.$queryRaw<RawGroupRow[]>(Prisma.sql`
      SELECT ${keyExpr} AS key,
        COALESCE(SUM(${duration}), 0)::bigint AS recorded,
        COALESCE(SUM(CASE WHEN e."reviewStatus" = 'CONFIRMED' THEN ${duration} ELSE 0 END), 0)::bigint AS confirmed,
        COALESCE(SUM(CASE WHEN e."reviewStatus" = 'PENDING_REVIEW' THEN ${duration} ELSE 0 END), 0)::bigint AS pending,
        COUNT(*)::int AS count
      FROM "ActivitySession" e
      WHERE ${groupWhere}
      GROUP BY 1
      ORDER BY 1
    `);
  }

  const [projectRows, taskRows, memberRows, categoryRows, sourceRows, dayRows, weekRows] =
    await Promise.all([
      groupBy(Prisma.sql`e."projectId"`),
      groupBy(Prisma.sql`e."taskId"`),
      groupBy(
        Prisma.sql`e."userId"`,
        canViewAllActivity(role) ? [] : [Prisma.sql`e."userId" = ${viewer.id}`]
      ),
      groupBy(Prisma.sql`e."categoryId"`),
      groupBy(Prisma.sql`e."source"::text`),
      groupBy(
        Prisma.sql`to_char((e."startedAt" AT TIME ZONE ${timezone}::text)::date, 'YYYY-MM-DD')`
      ),
      groupBy(
        Prisma.sql`to_char(date_trunc('week', e."startedAt" AT TIME ZONE ${timezone}::text)::date, 'YYYY-MM-DD')`
      )
    ]);

  const projectIds = projectRows.map((row) => row.key).filter((key): key is string => Boolean(key));
  const taskIds = taskRows.map((row) => row.key).filter((key): key is string => Boolean(key));
  const userIds = memberRows.map((row) => row.key).filter((key): key is string => Boolean(key));
  const categoryIds = categoryRows
    .map((row) => row.key)
    .filter((key): key is string => Boolean(key));

  const [projects, tasks, users, categories] = await Promise.all([
    projectIds.length
      ? prisma.project.findMany({
          where: { workspaceId, id: { in: projectIds } },
          select: { id: true, name: true }
        })
      : Promise.resolve([]),
    taskIds.length
      ? prisma.researchTask.findMany({
          where: { workspaceId, id: { in: taskIds } },
          select: { id: true, title: true }
        })
      : Promise.resolve([]),
    userIds.length
      ? prisma.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, name: true, email: true }
        })
      : Promise.resolve([]),
    categoryIds.length
      ? prisma.activityCategory.findMany({
          where: { workspaceId, id: { in: categoryIds } },
          select: { id: true, name: true }
        })
      : Promise.resolve([])
  ]);
  const projectNames = new Map(projects.map((row) => [row.id, row.name]));
  const taskNames = new Map(tasks.map((row) => [row.id, row.title]));
  const userNames = new Map(
    users.map((row) => [row.id, row.name?.trim() || row.email])
  );
  const categoryNames = new Map(categories.map((row) => [row.id, row.name]));

  const observedConditions: Prisma.Sql[] = [
    Prisma.sql`p."workspaceId" = ${workspaceId}`,
    Prisma.sql`p."lastHeartbeatAt" >= ${range.from}`,
    Prisma.sql`p."lastHeartbeatAt" < ${range.toExclusive}`
  ];
  if (scopeUserId) observedConditions.push(Prisma.sql`p."userId" = ${scopeUserId}`);
  if (scope === "project" && filters.projectId) {
    observedConditions.push(Prisma.sql`p."contextType" = 'PROJECT'`);
    observedConditions.push(Prisma.sql`p."contextId" = ${filters.projectId}`);
  }
  if (scope === "task" && filters.taskId) {
    observedConditions.push(Prisma.sql`p."contextType" = 'TASK'`);
    observedConditions.push(Prisma.sql`p."contextId" = ${filters.taskId}`);
  }
  const observedRows = await prisma.$queryRaw<Array<{ observed: bigint | number }>>(Prisma.sql`
    SELECT COALESCE(SUM(p."observedSeconds"), 0)::bigint AS observed
    FROM "ActivityPresence" p
    WHERE ${Prisma.join(observedConditions, " AND ")}
  `);

  const dayMap = new Map<string, ReportDayDto>();
  for (const row of dayRows) {
    if (!row.key) continue;
    dayMap.set(row.key, {
      date: row.key,
      recordedSeconds: toNumber(row.recorded),
      confirmedSeconds: toNumber(row.confirmed),
      pendingSeconds: toNumber(row.pending),
      sessionCount: toNumber(row.count)
    });
  }

  return {
    scope,
    timezone,
    from: range.from.toISOString(),
    to: range.toExclusive.toISOString(),
    fromKey: range.fromKey,
    toKey: range.toKey,
    totals: {
      recordedSeconds,
      confirmedSeconds: toNumber(totals.confirmed),
      pendingSeconds: toNumber(totals.pending),
      sessionCount,
      averageSessionSeconds: sessionCount > 0 ? Math.floor(recordedSeconds / sessionCount) : 0,
      unassignedSeconds: toNumber(totals.unassigned),
      observedSeconds: toNumber(observedRows[0]?.observed ?? 0)
    },
    byProject: toGroup(projectRows, (key) => (key ? projectNames.get(key) ?? key : "Unassigned")),
    byTask: toGroup(taskRows, (key) => (key ? taskNames.get(key) ?? key : "Unassigned")),
    byMember: toGroup(memberRows, (key) => (key ? userNames.get(key) ?? key : "Former member")),
    byCategory: toGroup(categoryRows, (key) =>
      key ? categoryNames.get(key) ?? key : "Uncategorized"
    ),
    bySource: toGroup(sourceRows, (key) => key ?? "Unknown"),
    byDay: [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
    byWeek: toGroup(weekRows, (key) => key ?? "Unknown").map((row) => ({
      date: row.key ?? "",
      recordedSeconds: row.recordedSeconds,
      confirmedSeconds: row.confirmedSeconds,
      pendingSeconds: row.pendingSeconds,
      sessionCount: row.sessionCount
    })),
    project,
    task
  };
}

/** CSV export of the same report. Descriptions are included per session. */
export async function exportActivityReportCsv(params: {
  workspaceId: string;
  viewer: { id: string };
  role: WorkspaceRole;
  scope: TimeReportScope;
  preset?: TimeReportPreset;
  fromKey?: string;
  toKey?: string;
  timezone?: string | null;
  userTimezone?: string | null;
  filters?: ReportFilters;
}): Promise<string> {
  const report = await getActivityReport(params);
  const scopeUserId = params.scope === "personal" ? params.viewer.id : params.filters?.userId;
  const rows = await prisma.activitySession.findMany({
    where: {
      workspaceId: params.workspaceId,
      deletedAt: null,
      startedAt: { gte: new Date(report.from), lt: new Date(report.to) },
      ...(scopeUserId ? { userId: scopeUserId } : {}),
      ...(params.filters?.projectId ? { projectId: params.filters.projectId } : {}),
      ...(params.filters?.taskId ? { taskId: params.filters.taskId } : {}),
      ...(params.filters?.categoryId ? { categoryId: params.filters.categoryId } : {}),
      ...(params.filters?.source ? { source: params.filters.source } : {}),
      ...(params.filters?.reviewStatus ? { reviewStatus: params.filters.reviewStatus } : {})
    },
    include: {
      user: { select: { name: true, email: true } },
      project: { select: { name: true } },
      task: { select: { title: true } },
      category: { select: { name: true } }
    },
    orderBy: [{ startedAt: "asc" }, { id: "asc" }],
    take: 10_000
  });

  const header = [
    "date",
    "start",
    "end",
    "member",
    "project",
    "task",
    "category",
    "source",
    "review_status",
    "duration_seconds",
    "description"
  ];
  const lines = [header.join(",")];
  for (const row of rows) {
    const duration =
      row.endedAt !== null
        ? row.accumulatedSeconds
        : row.pausedAt !== null || row.resumedAt === null
          ? row.accumulatedSeconds
          : row.accumulatedSeconds +
            Math.max(0, Math.floor((Date.now() - row.resumedAt.getTime()) / 1000));
    lines.push(
      [
        row.startedAt.toISOString().slice(0, 10),
        row.startedAt.toISOString(),
        row.endedAt?.toISOString() ?? "",
        row.user?.name ?? row.user?.email ?? row.userNameSnapshot,
        row.project?.name ?? "",
        row.task?.title ?? "",
        row.category?.name ?? "",
        row.source,
        row.reviewStatus,
        String(duration),
        row.description
      ]
        .map(csvCell)
        .join(",")
    );
  }
  return lines.join("\n");
}

function csvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}
