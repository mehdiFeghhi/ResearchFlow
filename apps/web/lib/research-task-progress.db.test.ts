import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  getResearchTaskProgress,
  listResearchTasks,
  type ResearchTaskFilters
} from "./research-tasks";

/**
 * P4-T08 — real-PostgreSQL rollup and tenant-isolation rehearsal.
 *
 * Skipped unless `P4_T08_TEST_DATABASE_URL` (or the P4-T02 variable) points at
 * a disposable database. The suite verifies that status/assignee aggregates
 * cannot double count historical assignments, exclude archived work, match the
 * filtered list, and never include another Workspace's tasks.
 */
const databaseUrl =
  process.env.P4_T08_TEST_DATABASE_URL ??
  process.env.P4_T02_TEST_DATABASE_URL ??
  process.env.P4_T01_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|p4_t0[128]/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive progress tests against "${databaseName}": the database name must contain "test" or "p4_t0[128]".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("The P4 test database URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) {
  assertDisposableDatabase(databaseUrl);
}

const describeDb = databaseUrl ? describe : describe.skip;
const run = `p4t08-${Date.now()}`;
const WS1 = `${run}-ws-1`;
const WS2 = `${run}-ws-2`;
const WS3 = `${run}-ws-3`;
const WS4 = `${run}-ws-4`;
const USER1 = `${run}-user-1`;
const USER2 = `${run}-user-2`;
const USER3 = `${run}-user-3`;
const USER4 = `${run}-user-4`;
const USER5 = `${run}-user-5`;
const MEMBERSHIP_1 = `${WS1}-${USER1}`;
const MEMBERSHIP_2 = `${WS1}-${USER2}`;
const MEMBERSHIP_3 = `${WS1}-${USER3}`;
const MEMBERSHIP_4 = `${WS2}-${USER4}`;
const MEMBERSHIP_5 = `${WS3}-${USER5}`;

const NOW = new Date("2026-11-29T12:00:00.000Z");
const PAST = new Date("2020-01-01T00:00:00.000Z");
const FUTURE = new Date("2030-01-01T00:00:00.000Z");

let prisma: PrismaClient;

async function createTask(input: {
  workspaceId: string;
  title: string;
  status: "TODO" | "IN_PROGRESS" | "BLOCKED" | "DONE" | "CANCELLED";
  creatorId: string;
  creatorName: string;
  dueAt?: Date | null;
  archivedAt?: Date | null;
  createdAt?: Date;
}) {
  return prisma.researchTask.create({
    data: {
      workspaceId: input.workspaceId,
      title: input.title,
      status: input.status,
      priority: "MEDIUM",
      dueAt: input.dueAt ?? null,
      createdById: input.creatorId,
      createdByNameSnapshot: input.creatorName,
      completedAt: input.status === "DONE" ? NOW : null,
      archivedAt: input.archivedAt ?? null,
      ...(input.createdAt ? { createdAt: input.createdAt } : {})
    }
  });
}

async function assign(input: {
  workspaceId: string;
  taskId: string;
  membershipId: string;
  userId: string;
  name: string;
  removedAt?: Date | null;
}) {
  return prisma.taskAssignment.create({
    data: {
      workspaceId: input.workspaceId,
      taskId: input.taskId,
      assigneeId: input.userId,
      assigneeMembershipId: input.membershipId,
      assigneeNameSnapshot: input.name,
      assignedById: USER1,
      assignedByNameSnapshot: "Alice",
      ...(input.removedAt === undefined ? {} : { removedAt: input.removedAt })
    }
  });
}

async function progressFor(
  workspaceId: string,
  filters: Partial<ResearchTaskFilters> = {},
  viewerId?: string
) {
  return getResearchTaskProgress(
    {
      workspaceId,
      includeArchived: false,
      limit: 50,
      now: NOW,
      ...(viewerId ? { viewerId } : {}),
      ...filters
    },
    prisma
  );
}

describeDb("P4-T08 ResearchTask progress rollups", () => {
  let todoId: string;
  let inProgressId: string;
  let blockedId: string;
  let doneId: string;
  let cancelledId: string;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
    await prisma.user.createMany({
      data: [
        { id: USER1, email: `${USER1}@example.test`, name: "Alice", passwordHash: "test" },
        { id: USER2, email: `${USER2}@example.test`, name: "Bob", passwordHash: "test" },
        { id: USER3, email: `${USER3}@example.test`, name: "Carol", passwordHash: "test" },
        { id: USER4, email: `${USER4}@example.test`, name: "Dave", passwordHash: "test" },
        { id: USER5, email: `${USER5}@example.test`, name: "Eve", passwordHash: "test" }
      ]
    });
    await prisma.workspace.createMany({
      data: [
        { id: WS1, name: "Progress workspace one" },
        { id: WS2, name: "Progress workspace two" },
        { id: WS3, name: "Progress workspace three" },
        { id: WS4, name: "Progress workspace four" }
      ]
    });
    await prisma.workspaceMembership.createMany({
      data: [
        { id: MEMBERSHIP_1, workspaceId: WS1, userId: USER1, role: "owner" },
        { id: MEMBERSHIP_2, workspaceId: WS1, userId: USER2, role: "member" },
        { id: MEMBERSHIP_3, workspaceId: WS1, userId: USER3, role: "member" },
        { id: MEMBERSHIP_4, workspaceId: WS2, userId: USER4, role: "owner" },
        { id: MEMBERSHIP_5, workspaceId: WS3, userId: USER5, role: "owner" }
      ]
    });

    const todo = await createTask({
      workspaceId: WS1,
      title: "Unassigned to-do",
      status: "TODO",
      creatorId: USER1,
      creatorName: "Alice",
      dueAt: FUTURE
    });
    const inProgress = await createTask({
      workspaceId: WS1,
      title: "Overdue in progress",
      status: "IN_PROGRESS",
      creatorId: USER1,
      creatorName: "Alice",
      dueAt: PAST
    });
    const blocked = await createTask({
      workspaceId: WS1,
      title: "Blocked future",
      status: "BLOCKED",
      creatorId: USER1,
      creatorName: "Alice",
      dueAt: FUTURE
    });
    const done = await createTask({
      workspaceId: WS1,
      title: "Completed work",
      status: "DONE",
      creatorId: USER1,
      creatorName: "Alice",
      dueAt: PAST
    });
    const cancelled = await createTask({
      workspaceId: WS1,
      title: "Cancelled work",
      status: "CANCELLED",
      creatorId: USER1,
      creatorName: "Alice",
      dueAt: PAST
    });
    todoId = todo.id;
    inProgressId = inProgress.id;
    blockedId = blocked.id;
    doneId = done.id;
    cancelledId = cancelled.id;

    await assign({
      workspaceId: WS1,
      taskId: inProgressId,
      membershipId: MEMBERSHIP_2,
      userId: USER2,
      name: "Bob"
    });
    // Historical rows must not multiply the active aggregate.
    await assign({
      workspaceId: WS1,
      taskId: inProgressId,
      membershipId: MEMBERSHIP_3,
      userId: USER3,
      name: "Carol",
      removedAt: new Date("2026-01-01T00:00:00.000Z")
    });
    await assign({
      workspaceId: WS1,
      taskId: inProgressId,
      membershipId: MEMBERSHIP_2,
      userId: USER2,
      name: "Bob",
      removedAt: new Date("2026-02-01T00:00:00.000Z")
    });
    await assign({
      workspaceId: WS1,
      taskId: blockedId,
      membershipId: MEMBERSHIP_2,
      userId: USER2,
      name: "Bob"
    });
    await assign({
      workspaceId: WS1,
      taskId: doneId,
      membershipId: MEMBERSHIP_3,
      userId: USER3,
      name: "Carol"
    });

    // Archived tasks stay outside every progress metric.
    const archivedTodo = await createTask({
      workspaceId: WS1,
      title: "Archived overdue task",
      status: "TODO",
      creatorId: USER1,
      creatorName: "Alice",
      dueAt: PAST,
      archivedAt: new Date("2026-10-01T00:00:00.000Z")
    });
    await assign({
      workspaceId: WS1,
      taskId: archivedTodo.id,
      membershipId: MEMBERSHIP_3,
      userId: USER3,
      name: "Carol"
    });
    await createTask({
      workspaceId: WS1,
      title: "Archived completed task",
      status: "DONE",
      creatorId: USER1,
      creatorName: "Alice",
      dueAt: PAST,
      archivedAt: new Date("2026-10-02T00:00:00.000Z")
    });

    // Other Workspaces must never contribute to WS1 aggregates.
    const otherTodo = await createTask({
      workspaceId: WS2,
      title: "Other workspace to-do",
      status: "TODO",
      creatorId: USER4,
      creatorName: "Dave",
      dueAt: PAST
    });
    await assign({
      workspaceId: WS2,
      taskId: otherTodo.id,
      membershipId: MEMBERSHIP_4,
      userId: USER4,
      name: "Dave"
    });
    await createTask({
      workspaceId: WS2,
      title: "Other workspace done",
      status: "DONE",
      creatorId: USER4,
      creatorName: "Dave"
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.workspace.deleteMany({
      where: { id: { in: [WS1, WS2, WS3, WS4] } }
    });
    await prisma.user.deleteMany({
      where: { id: { in: [USER1, USER2, USER3, USER4, USER5] } }
    });
    await prisma.$disconnect();
  });

  it("counts statuses and active/completed/blocked/overdue without archived work", async () => {
    const progress = await progressFor(WS1);

    expect(progress.byStatus).toEqual({
      TODO: 1,
      IN_PROGRESS: 1,
      BLOCKED: 1,
      DONE: 1,
      CANCELLED: 1
    });
    expect(progress.totals).toEqual({
      tasks: 5,
      active: 3,
      completed: 1,
      blocked: 1,
      cancelled: 1,
      overdue: 1,
      unassigned: 2
    });
    expect(progress.archivedExcluded).toBe(2);
    expect(progress.generatedAt).toBe(NOW.toISOString());
  });

  it("groups by the single active assignee plus an explicit unassigned bucket", async () => {
    const progress = await progressFor(WS1);
    const byName = new Map(
      progress.byAssignee.map((row) => [row.assignee?.name ?? "unassigned", row])
    );

    expect(byName.get("Bob")).toMatchObject({
      total: 2,
      active: 2,
      completed: 0,
      blocked: 1,
      cancelled: 0,
      overdue: 1
    });
    expect(byName.get("Carol")).toMatchObject({
      total: 1,
      active: 0,
      completed: 1,
      blocked: 0,
      cancelled: 0,
      overdue: 0
    });
    expect(byName.get("unassigned")).toMatchObject({
      assignee: null,
      total: 2,
      active: 1,
      completed: 0,
      blocked: 0,
      cancelled: 1,
      overdue: 0
    });

    // Historical assignment rows did not multiply the overdue in-progress task.
    expect(progress.byAssignee.reduce((sum, row) => sum + row.total, 0)).toBe(5);
    expect(progress.byAssignee.reduce((sum, row) => sum + row.overdue, 0)).toBe(1);
  });

  it("applies status, assignee, overdue and due-before filters to both dimensions", async () => {
    const done = await progressFor(WS1, { status: "DONE" });
    expect(done.totals.tasks).toBe(1);
    expect(done.byStatus.DONE).toBe(1);
    expect(done.byAssignee.map((row) => row.assignee?.name)).toEqual(["Carol"]);

    const mine = await progressFor(WS1, { assigneeId: "me" }, USER2);
    expect(mine.totals.tasks).toBe(2);
    expect(mine.totals.active).toBe(2);
    expect(mine.totals.overdue).toBe(1);
    expect(mine.totals.unassigned).toBe(0);

    const unassigned = await progressFor(WS1, { assigneeId: "unassigned" });
    expect(unassigned.totals.tasks).toBe(2);
    expect(unassigned.byAssignee).toHaveLength(1);
    expect(unassigned.byAssignee[0]?.assignee).toBeNull();

    const overdue = await progressFor(WS1, { overdue: true });
    expect(overdue.totals.tasks).toBe(1);
    expect(overdue.byStatus.IN_PROGRESS).toBe(1);
    expect(overdue.byAssignee[0]?.assignee?.name).toBe("Bob");

    const dueBefore = await progressFor(WS1, {
      dueBefore: new Date("2021-01-01T00:00:00.000Z")
    });
    expect(dueBefore.totals).toMatchObject({
      tasks: 3,
      active: 1,
      completed: 1,
      cancelled: 1,
      overdue: 1
    });
  });

  it("matches the filtered task list and keeps aggregate totals independent of pagination", async () => {
    const filterSets: Array<Partial<ResearchTaskFilters>> = [
      {},
      { status: "TODO" },
      { assigneeId: "me" },
      { overdue: true },
      { priority: "MEDIUM", includeArchived: false }
    ];

    for (const filters of filterSets) {
      const progress = await progressFor(WS1, filters, USER2);
      const page = await listResearchTasks(
        {
          workspaceId: WS1,
          includeArchived: false,
          limit: 1,
          viewerId: USER2,
          now: NOW,
          ...filters
        },
        prisma
      );
      expect(page.items).toHaveLength(Math.min(1, progress.totals.tasks));
      const all = await listResearchTasks(
        {
          workspaceId: WS1,
          includeArchived: false,
          limit: 100,
          viewerId: USER2,
          now: NOW,
          ...filters
        },
        prisma
      );
      expect(all.items).toHaveLength(progress.totals.tasks);
      expect(all.items.filter((task) => task.overdue)).toHaveLength(progress.totals.overdue);
    }
  });

  it("isolates Workspaces and handles an empty Workspace without a denominator error", async () => {
    const ws1 = await progressFor(WS1);
    const ws2 = await progressFor(WS2);
    const empty = await progressFor(WS3);

    expect(ws1.totals.tasks).toBe(5);
    expect(ws2.totals.tasks).toBe(2);
    expect(ws2.byStatus).toEqual({
      TODO: 1,
      IN_PROGRESS: 0,
      BLOCKED: 0,
      DONE: 1,
      CANCELLED: 0
    });
    expect(new Set(ws2.byAssignee.map((row) => row.assignee?.name ?? null))).toEqual(
      new Set(["Dave", null])
    );
    expect(empty.totals).toEqual({
      tasks: 0,
      active: 0,
      completed: 0,
      blocked: 0,
      cancelled: 0,
      overdue: 0,
      unassigned: 0
    });
    expect(empty.byStatus).toEqual({
      TODO: 0,
      IN_PROGRESS: 0,
      BLOCKED: 0,
      DONE: 0,
      CANCELLED: 0
    });
    expect(empty.byAssignee).toEqual([]);
    expect(empty.archivedExcluded).toBe(0);
  });

  it("keeps list sorting deterministic when timestamps tie", async () => {
    const tiedAt = new Date("2026-05-01T00:00:00.000Z");
    const first = await createTask({
      workspaceId: WS4,
      title: "Tied first",
      status: "TODO",
      creatorId: USER5,
      creatorName: "Eve",
      createdAt: tiedAt
    });
    const second = await createTask({
      workspaceId: WS4,
      title: "Tied second",
      status: "TODO",
      creatorId: USER5,
      creatorName: "Eve",
      createdAt: tiedAt
    });

    const page = await listResearchTasks(
      { workspaceId: WS4, includeArchived: false, limit: 10, now: NOW },
      prisma
    );
    expect(page.items.map((task) => task.id)).toEqual(
      [first.id, second.id].sort().reverse()
    );
  });

  it("returns the archived task count separately without treating it as active work", async () => {
    const progress = await progressFor(WS1, { includeArchived: true });
    expect(progress.totals.tasks).toBe(5);
    expect(progress.archivedExcluded).toBe(2);
    expect(progress.totals.active).toBe(3);
    expect(progress.byStatus.TODO).toBe(1);
    expect(
      [todoId, inProgressId, blockedId, doneId, cancelledId].every(
        (id) => typeof id === "string" && id.length > 0
      )
    ).toBe(true);
  });
});
