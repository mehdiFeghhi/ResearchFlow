import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  ResearchTaskError,
  archiveResearchTask,
  assignResearchTask,
  createResearchTask,
  getResearchTask,
  getResearchTaskProgress,
  listResearchTaskActivity,
  listResearchTaskDeliverables,
  listResearchTaskDependencyPage,
  listResearchTasks,
  transitionResearchTask,
  unassignResearchTask,
  updateResearchTask
} from "./research-tasks";
import { loadResearchTaskAnchorOptions } from "./research-task-anchors";

/**
 * P4-T01/T02 — real-PostgreSQL rehearsal for the ResearchTask foundation.
 *
 * Skipped unless `P4_T02_TEST_DATABASE_URL` (or the legacy P4_T01 variable)
 * points at a disposable database. It verifies the constraints Prisma cannot
 * express: tenant filtering, non-blank titles, completion consistency, the
 * optional creator/assignee FKs, single-active-assignment uniqueness, the
 * membership trigger, and D-11 retention of immutable name snapshots after
 * membership/user deletion.
 */
const databaseUrl =
  process.env.P4_T02_TEST_DATABASE_URL ?? process.env.P4_T01_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|p4_t0[12]/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive research-task tests against "${databaseName}": the database name must contain "test" or "p4_t01"/"p4_t02".`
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
const run = `p4t01-${Date.now()}`;
const WS1 = `${run}-ws-1`;
const WS2 = `${run}-ws-2`;
const USER1 = `${run}-user-1`;
const USER2 = `${run}-user-2`;
const USER3 = `${run}-user-3`;
const USER4 = `${run}-user-4`;
const MEMBERSHIP_1 = `${WS1}-${USER1}`;
const MEMBERSHIP_2 = `${WS2}-${USER2}`;
const MEMBERSHIP_3 = `${WS1}-${USER3}`;
const MEMBERSHIP_4 = `${WS1}-${USER4}`;

let prisma: PrismaClient;

describeDb("P4-T01/T02 ResearchTask database constraints", () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
    await prisma.user.createMany({
      data: [
        { id: USER1, email: `${USER1}@example.test`, name: "Alice", passwordHash: "test" },
        { id: USER2, email: `${USER2}@example.test`, name: "Bob", passwordHash: "test" },
        { id: USER3, email: `${USER3}@example.test`, name: "Carol", passwordHash: "test" },
        { id: USER4, email: `${USER4}@example.test`, name: "Dave", passwordHash: "test" }
      ]
    });
    await prisma.workspace.createMany({
      data: [
        { id: WS1, name: "Workspace one" },
        { id: WS2, name: "Workspace two" }
      ]
    });
    await prisma.workspaceMembership.createMany({
      data: [
        { id: MEMBERSHIP_1, workspaceId: WS1, userId: USER1, role: "owner" },
        { id: MEMBERSHIP_2, workspaceId: WS2, userId: USER2, role: "owner" },
        { id: MEMBERSHIP_3, workspaceId: WS1, userId: USER3, role: "member" },
        { id: MEMBERSHIP_4, workspaceId: WS1, userId: USER4, role: "member" }
      ]
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.workspace.deleteMany({ where: { id: { in: [WS1, WS2] } } });
    await prisma.user.deleteMany({ where: { id: { in: [USER1, USER2, USER3, USER4] } } });
    await prisma.paper.deleteMany({ where: { source: "wf3a-anchor-audit" } });
    await prisma.$disconnect();
  });

  it("stores a Workspace-scoped task with a creator snapshot and filters by tenant", async () => {
    const task = await prisma.researchTask.create({
      data: {
        workspaceId: WS1,
        title: "Read the primary paper",
        status: "IN_PROGRESS",
        priority: "HIGH",
        createdById: USER1,
        createdByNameSnapshot: "Alice"
      }
    });
    const other = await prisma.researchTask.create({
      data: {
        workspaceId: WS2,
        title: "Other workspace task",
        createdById: USER2,
        createdByNameSnapshot: "Bob"
      }
    });

    expect(await prisma.researchTask.count({ where: { workspaceId: WS1 } })).toBe(1);
    expect(await prisma.researchTask.count({ where: { workspaceId: WS2 } })).toBe(1);
    expect(task.workspaceId).toBe(WS1);
    expect(task.createdByNameSnapshot).toBe("Alice");

    // A guessed id from another Workspace is invisible under the tenant predicate.
    expect(
      await prisma.researchTask.findFirst({
        where: { id: other.id, workspaceId: WS1 }
      })
    ).toBeNull();
  });

  it("rejects blank titles and inconsistent completion metadata", async () => {
    await expect(
      prisma.researchTask.create({
        data: {
          workspaceId: WS1,
          title: "   ",
          createdByNameSnapshot: "Alice"
        }
      })
    ).rejects.toThrow();

    await expect(
      prisma.researchTask.create({
        data: {
          workspaceId: WS1,
          title: "Done without completion time",
          status: "DONE",
          createdByNameSnapshot: "Alice"
        }
      })
    ).rejects.toThrow();
  });

  it("applies a conditional human transition and refuses cross-tenant writes", async () => {
    const task = await prisma.researchTask.create({
      data: {
        workspaceId: WS1,
        title: "Transition me",
        createdById: USER1,
        createdByNameSnapshot: "Alice"
      }
    });

    const wrongTenant = await prisma.researchTask.updateMany({
      where: { id: task.id, workspaceId: WS2, status: "TODO" },
      data: { status: "IN_PROGRESS" }
    });
    expect(wrongTenant.count).toBe(0);

    const moved = await prisma.researchTask.updateMany({
      where: { id: task.id, workspaceId: WS1, status: "TODO" },
      data: { status: "DONE", completedAt: new Date() }
    });
    expect(moved.count).toBe(1);

    const stored = await prisma.researchTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(stored.status).toBe("DONE");
    expect(stored.completedAt).not.toBeNull();
  });

  it("assigns, reassigns and filters without creating more than one active assignment", async () => {
    const task = await createResearchTask(
      { workspaceId: WS1, actor: { id: USER1, name: "Alice" }, title: "Assignment task" },
      prisma
    );

    const assigned = await assignResearchTask(
      { workspaceId: WS1, taskId: task.id, assigneeId: USER3, actor: { id: USER1, name: "Alice" } },
      prisma
    );
    expect(assigned.assignee).toEqual({ id: USER3, name: "Carol", formerMember: false });

    const myTasks = await listResearchTasks(
      { workspaceId: WS1, assigneeId: "me", viewerId: USER3, includeArchived: false, limit: 10 },
      prisma
    );
    expect(myTasks.items.map((row) => row.id)).toContain(task.id);
    const someoneElse = await listResearchTasks(
      { workspaceId: WS1, assigneeId: "me", viewerId: USER4, includeArchived: false, limit: 10 },
      prisma
    );
    expect(someoneElse.items.map((row) => row.id)).not.toContain(task.id);

    const unassigned = await listResearchTasks(
      { workspaceId: WS1, assigneeId: "unassigned", includeArchived: false, limit: 10 },
      prisma
    );
    expect(unassigned.items.map((row) => row.id)).not.toContain(task.id);

    const reassigned = await assignResearchTask(
      { workspaceId: WS1, taskId: task.id, assigneeId: USER4, actor: { id: USER1, name: "Alice" } },
      prisma
    );
    expect(reassigned.assignee).toEqual({ id: USER4, name: "Dave", formerMember: false });

    const history = await prisma.taskAssignment.findMany({
      where: { workspaceId: WS1, taskId: task.id },
      orderBy: { createdAt: "asc" }
    });
    expect(history).toHaveLength(2);
    expect(history[0]?.assigneeNameSnapshot).toBe("Carol");
    expect(history[0]?.removedAt).not.toBeNull();
    expect(history[1]?.assigneeNameSnapshot).toBe("Dave");
    expect(history[1]?.removedAt).toBeNull();

    // Idempotent repeat: same active assignee does not append history.
    await assignResearchTask(
      { workspaceId: WS1, taskId: task.id, assigneeId: USER4, actor: { id: USER1, name: "Alice" } },
      prisma
    );
    expect(
      await prisma.taskAssignment.count({ where: { workspaceId: WS1, taskId: task.id } })
    ).toBe(2);

    await expect(
      assignResearchTask(
        { workspaceId: WS1, taskId: task.id, assigneeId: USER2, actor: { id: USER1, name: "Alice" } },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "ASSIGNEE_NOT_FOUND" });

    // The partial unique index refuses a second active row even outside the service.
    await expect(
      prisma.taskAssignment.create({
        data: {
          workspaceId: WS1,
          taskId: task.id,
          assigneeId: USER3,
          assigneeMembershipId: MEMBERSHIP_3,
          assigneeNameSnapshot: "Carol",
          assignedById: USER1,
          assignedByNameSnapshot: "Alice"
        }
      })
    ).rejects.toThrow();

    const cleared = await unassignResearchTask(
      {
        workspaceId: WS1,
        taskId: task.id,
        actor: { id: USER1, name: "Alice" }
      },
      prisma
    );
    expect(cleared.assignee).toBeNull();
  });

  it("never leaves two active assignments under concurrent assignment attempts", async () => {
    const task = await createResearchTask(
      { workspaceId: WS1, actor: { id: USER1, name: "Alice" }, title: "Concurrent assignment task" },
      prisma
    );

    const results = await Promise.allSettled([
      assignResearchTask(
        { workspaceId: WS1, taskId: task.id, assigneeId: USER3, actor: { id: USER1, name: "Alice" } },
        prisma
      ),
      assignResearchTask(
        { workspaceId: WS1, taskId: task.id, assigneeId: USER4, actor: { id: USER1, name: "Alice" } },
        prisma
      )
    ]);

    expect(results.some((result) => result.status === "fulfilled")).toBe(true);
    for (const result of results) {
      if (result.status === "rejected") {
        expect(result.reason).toMatchObject({ status: 409 });
      }
    }

    const active = await prisma.taskAssignment.count({
      where: { workspaceId: WS1, taskId: task.id, removedAt: null }
    });
    expect(active).toBe(1);
  });

  it("rejects a membership from another Workspace at the database boundary", async () => {
    const task = await createResearchTask(
      { workspaceId: WS1, actor: { id: USER1, name: "Alice" }, title: "Tenant guard task" },
      prisma
    );

    await expect(
      prisma.taskAssignment.create({
        data: {
          workspaceId: WS1,
          taskId: task.id,
          assigneeId: USER2,
          assigneeMembershipId: MEMBERSHIP_2,
          assigneeNameSnapshot: "Bob",
          assignedById: USER1,
          assignedByNameSnapshot: "Alice"
        }
      })
    ).rejects.toThrow();

    // Same workspace, but the user id does not match the membership's user.
    await expect(
      prisma.taskAssignment.create({
        data: {
          workspaceId: WS1,
          taskId: task.id,
          assigneeId: USER4,
          assigneeMembershipId: MEMBERSHIP_3,
          assigneeNameSnapshot: "Dave",
          assignedById: USER1,
          assignedByNameSnapshot: "Alice"
        }
      })
    ).rejects.toThrow();
  });

  it("closes the active assignment when the assignee membership is removed or disabled", async () => {
    const removedTask = await createResearchTask(
      { workspaceId: WS1, actor: { id: USER1, name: "Alice" }, title: "Removed member task" },
      prisma
    );
    await assignResearchTask(
      { workspaceId: WS1, taskId: removedTask.id, assigneeId: USER4, actor: { id: USER1, name: "Alice" } },
      prisma
    );

    await prisma.workspaceMembership.delete({ where: { id: MEMBERSHIP_4 } });

    const afterRemoval = await getResearchTask({ workspaceId: WS1, taskId: removedTask.id }, prisma);
    expect(afterRemoval.assignee).toBeNull();
    const removedHistory = await prisma.taskAssignment.findFirstOrThrow({
      where: { workspaceId: WS1, taskId: removedTask.id },
      orderBy: { createdAt: "desc" }
    });
    expect(removedHistory.removedAt).not.toBeNull();
    expect(removedHistory.assigneeId).toBe(USER4);
    expect(removedHistory.assigneeMembershipId).toBeNull();
    expect(removedHistory.assigneeNameSnapshot).toBe("Dave");

    const disabledTask = await createResearchTask(
      { workspaceId: WS1, actor: { id: USER1, name: "Alice" }, title: "Disabled member task" },
      prisma
    );
    await assignResearchTask(
      { workspaceId: WS1, taskId: disabledTask.id, assigneeId: USER3, actor: { id: USER1, name: "Alice" } },
      prisma
    );
    await prisma.workspaceMembership.update({
      where: { id: MEMBERSHIP_3 },
      data: { status: "DISABLED" }
    });
    const afterDisable = await getResearchTask({ workspaceId: WS1, taskId: disabledTask.id }, prisma);
    expect(afterDisable.assignee).toBeNull();
    const disabledHistory = await prisma.taskAssignment.findFirstOrThrow({
      where: { workspaceId: WS1, taskId: disabledTask.id },
      orderBy: { createdAt: "desc" }
    });
    expect(disabledHistory.removedAt).not.toBeNull();
    expect(disabledHistory.assigneeNameSnapshot).toBe("Carol");

    // Restore the active membership for the remaining service-lifecycle tests.
    await prisma.workspaceMembership.update({
      where: { id: MEMBERSHIP_3 },
      data: { status: "ACTIVE" }
    });
  });

  it("retains the task and creator name snapshot when the creator is deleted", async () => {
    const task = await prisma.researchTask.create({
      data: {
        workspaceId: WS1,
        title: "Attribution survives",
        createdById: USER1,
        createdByNameSnapshot: "Alice"
      }
    });
    await assignResearchTask(
      { workspaceId: WS1, taskId: task.id, assigneeId: USER3, actor: { id: USER1, name: "Alice" } },
      prisma
    );

    await prisma.user.delete({ where: { id: USER1 } });

    const stored = await prisma.researchTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(stored.createdById).toBeNull();
    expect(stored.createdByNameSnapshot).toBe("Alice");

    const assignment = await prisma.taskAssignment.findFirstOrThrow({
      where: { workspaceId: WS1, taskId: task.id, removedAt: null }
    });
    expect(assignment.assignedById).toBeNull();
    expect(assignment.assignedByNameSnapshot).toBe("Alice");
    expect(assignment.assigneeNameSnapshot).toBe("Carol");
  });

  it("rejects stale and invalid board transitions instead of overwriting", async () => {
    const task = await createResearchTask(
      {
        workspaceId: WS1,
        actor: { id: USER2, name: "Bob" },
        title: "Stale board transition"
      },
      prisma
    );

    await expect(
      transitionResearchTask(
        {
          workspaceId: WS1,
          taskId: task.id,
          actor: { id: USER2, name: "Bob" },
          from: "TODO",
          to: "DONE"
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 422, code: "INVALID_TRANSITION" });

    await transitionResearchTask(
      {
        workspaceId: WS1,
        taskId: task.id,
        actor: { id: USER2, name: "Bob" },
        from: "TODO",
        to: "IN_PROGRESS"
      },
      prisma
    );

    // A second board action still carrying the old "from" status loses cleanly.
    await expect(
      transitionResearchTask(
        {
          workspaceId: WS1,
          taskId: task.id,
          actor: { id: USER2, name: "Bob" },
          from: "TODO",
          to: "BLOCKED"
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 409, code: "TASK_CONFLICT" });

    const stored = await prisma.researchTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(stored.status).toBe("IN_PROGRESS");
  });

  it("runs the service lifecycle with tenant filtering, cursor paging and archive", async () => {
    const first = await createResearchTask(
      {
        workspaceId: WS1,
        actor: { id: USER2, name: "Bob" },
        title: "Service task one",
        priority: "URGENT"
      },
      prisma
    );
    const second = await createResearchTask(
      {
        workspaceId: WS1,
        actor: { id: USER2, name: "Bob" },
        title: "Service task two",
        priority: "URGENT"
      },
      prisma
    );

    const pageOne = await listResearchTasks(
      { workspaceId: WS1, priority: "URGENT", includeArchived: false, limit: 1 },
      prisma
    );
    expect(pageOne.items).toHaveLength(1);
    expect(pageOne.nextCursor).not.toBeNull();
    const pageTwo = await listResearchTasks(
      {
        workspaceId: WS1,
        priority: "URGENT",
        includeArchived: false,
        limit: 1,
        cursor: pageOne.nextCursor!
      },
      prisma
    );
    expect(pageTwo.items).toHaveLength(1);
    expect(new Set([pageOne.items[0]!.id, pageTwo.items[0]!.id])).toEqual(
      new Set([first.id, second.id])
    );

    const crossTenant = await listResearchTasks(
      { workspaceId: WS2, priority: "URGENT", includeArchived: false, limit: 10 },
      prisma
    );
    expect(crossTenant.items).toHaveLength(0);

    await expect(
      updateResearchTask(
        {
          workspaceId: WS2,
          taskId: first.id,
          actor: { id: USER2, name: "Bob" },
          title: "Hijacked"
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "TASK_NOT_FOUND" });

    const started = await transitionResearchTask(
      { workspaceId: WS1, taskId: first.id, actor: { id: USER2, name: "Bob" }, from: "TODO", to: "IN_PROGRESS" },
      prisma
    );
    expect(started.status).toBe("IN_PROGRESS");
    const done = await transitionResearchTask(
      { workspaceId: WS1, taskId: first.id, actor: { id: USER2, name: "Bob" }, from: "IN_PROGRESS", to: "DONE" },
      prisma
    );
    expect(done.status).toBe("DONE");
    expect(done.completedAt).not.toBeNull();
    await expect(
      transitionResearchTask(
        { workspaceId: WS1, taskId: first.id, actor: { id: USER2, name: "Bob" }, from: "DONE", to: "IN_PROGRESS" },
        prisma
      )
    ).rejects.toBeInstanceOf(ResearchTaskError);

    const archived = await archiveResearchTask({ workspaceId: WS1, taskId: second.id, actor: { id: USER2, name: "Bob" } }, prisma);
    expect(archived.archivedAt).not.toBeNull();
    const active = await listResearchTasks(
      { workspaceId: WS1, priority: "URGENT", includeArchived: false, limit: 10 },
      prisma
    );
    expect(active.items.map((task) => task.id)).not.toContain(second.id);
    const withArchived = await listResearchTasks(
      { workspaceId: WS1, priority: "URGENT", includeArchived: true, limit: 10 },
      prisma
    );
    expect(withArchived.items.map((task) => task.id)).toEqual(
      expect.arrayContaining([first.id, second.id])
    );
    await expect(getResearchTask({ workspaceId: WS1, taskId: second.id }, prisma)).rejects.toMatchObject({
      status: 404
    });
  });

  it("searches title and description with the same predicate for the list and progress", async () => {
    const marker = `WF3A-${Date.now()}`;
    const titleMatch = await createResearchTask(
      {
        workspaceId: WS1,
        actor: { id: USER3, name: "Carol" },
        title: `${marker} replication protocol`
      },
      prisma
    );
    const descriptionMatch = await createResearchTask(
      {
        workspaceId: WS1,
        actor: { id: USER3, name: "Carol" },
        title: "Unrelated title",
        description: `Notes about the ${marker} replication protocol`
      },
      prisma
    );
    await createResearchTask(
      {
        workspaceId: WS1,
        actor: { id: USER3, name: "Carol" },
        title: "Different work"
      },
      prisma
    );

    const list = await listResearchTasks(
      {
        workspaceId: WS1,
        q: marker.toLowerCase(),
        includeArchived: false,
        limit: 10
      },
      prisma
    );
    expect(new Set(list.items.map((task) => task.id))).toEqual(
      new Set([titleMatch.id, descriptionMatch.id])
    );

    const progress = await getResearchTaskProgress(
      {
        workspaceId: WS1,
        q: marker,
        includeArchived: false,
        limit: 10
      },
      prisma
    );
    expect(progress.totals.tasks).toBe(2);

    const archived = await archiveResearchTask(
      { workspaceId: WS1, taskId: descriptionMatch.id, actor: { id: USER3, name: "Carol" } },
      prisma
    );
    expect(archived.archivedAt).not.toBeNull();
    const active = await listResearchTasks(
      { workspaceId: WS1, q: marker, includeArchived: false, limit: 10 },
      prisma
    );
    expect(active.items.map((task) => task.id)).toEqual([titleMatch.id]);
    const withArchived = await listResearchTasks(
      { workspaceId: WS1, q: marker, includeArchived: true, limit: 10 },
      prisma
    );
    expect(new Set(withArchived.items.map((task) => task.id))).toEqual(
      new Set([titleMatch.id, descriptionMatch.id])
    );

    const crossTenant = await listResearchTasks(
      { workspaceId: WS2, q: marker, includeArchived: true, limit: 10 },
      prisma
    );
    expect(crossTenant.items).toHaveLength(0);
  });

  it("paginates deliverables and dependencies beyond the legacy embedded limits", async () => {
    const task = await createResearchTask(
      {
        workspaceId: WS1,
        actor: { id: USER3, name: "Carol" },
        title: "Pagination source"
      },
      prisma
    );
    await prisma.taskDeliverable.createMany({
      data: Array.from({ length: 25 }, (_, index) => ({
        workspaceId: WS1,
        taskId: task.id,
        kind: "TEXT" as const,
        text: `Pagination deliverable ${index}`,
        submittedById: USER3,
        submittedByNameSnapshot: "Carol"
      }))
    });

    const dependencyTasks = await Promise.all(
      Array.from({ length: 13 }, (_, index) =>
        prisma.researchTask.create({
          data: {
            workspaceId: WS1,
            title: `Pagination prerequisite ${index}`,
            createdById: USER3,
            createdByNameSnapshot: "Carol"
          }
        })
      )
    );
    await prisma.taskDependency.createMany({
      data: dependencyTasks.map((row) => ({
        workspaceId: WS1,
        taskId: task.id,
        dependsOnTaskId: row.id,
        createdById: USER3,
        createdByNameSnapshot: "Carol"
      }))
    });

    const deliverableFirst = await listResearchTaskDeliverables(
      { workspaceId: WS1, taskId: task.id, limit: 20 },
      prisma
    );
    expect(deliverableFirst.items).toHaveLength(20);
    expect(deliverableFirst.total).toBe(25);
    expect(deliverableFirst.nextCursor).not.toBeNull();
    const deliverableSecond = await listResearchTaskDeliverables(
      {
        workspaceId: WS1,
        taskId: task.id,
        limit: 20,
        cursor: deliverableFirst.nextCursor!
      },
      prisma
    );
    expect(deliverableSecond.items).toHaveLength(5);
    expect(deliverableSecond.nextCursor).toBeNull();
    expect(
      new Set([
        ...deliverableFirst.items.map((row) => row.id),
        ...deliverableSecond.items.map((row) => row.id)
      ]).size
    ).toBe(25);

    const blockedFirst = await listResearchTaskDependencyPage(
      {
        workspaceId: WS1,
        taskId: task.id,
        direction: "blockedBy",
        limit: 10
      },
      prisma
    );
    expect(blockedFirst.items).toHaveLength(10);
    expect(blockedFirst.total).toBe(13);
    expect(blockedFirst.nextCursor).not.toBeNull();
    const blockedSecond = await listResearchTaskDependencyPage(
      {
        workspaceId: WS1,
        taskId: task.id,
        direction: "blockedBy",
        limit: 10,
        cursor: blockedFirst.nextCursor!
      },
      prisma
    );
    expect(blockedSecond.items).toHaveLength(3);
    expect(blockedSecond.nextCursor).toBeNull();

    const detail = await getResearchTask(
      { workspaceId: WS1, taskId: task.id },
      prisma
    );
    expect(detail.deliverableTotal).toBe(25);
    expect(detail.blockedByTotal).toBe(13);
    expect(detail.deliverables).toHaveLength(20);
    expect(detail.blockedBy).toHaveLength(10);
  });

  it("offers only WORKSPACE resources as deliverable anchors", async () => {
    const marker = `wf3a-anchor-${Date.now()}`;
    const workspacePaper = await prisma.paper.create({
      data: {
        title: `${marker} workspace paper`,
        authors: [],
        source: "wf3a-anchor-audit",
        sourceId: `${marker}-workspace`
      }
    });
    const privatePaper = await prisma.paper.create({
      data: {
        title: `${marker} private paper`,
        authors: [],
        source: "wf3a-anchor-audit",
        sourceId: `${marker}-private`
      }
    });
    for (const [paper, scope] of [
      [workspacePaper, "WORKSPACE"],
      [privatePaper, "PRIVATE"]
    ] as const) {
      await prisma.workspacePaper.create({
        data: { workspaceId: WS1, paperId: paper.id, importedById: USER3 }
      });
      await prisma.libraryResource.create({
        data: {
          workspaceId: WS1,
          paperId: paper.id,
          category: "PAPER",
          title: paper.title,
          ownerId: USER3,
          ownerNameSnapshot: "Carol",
          accessScope: scope
        }
      });
    }

    const anchors = await loadResearchTaskAnchorOptions(
      { workspaceId: WS1, viewerId: USER3, limit: 500 },
      prisma
    );
    const titles = anchors.papers.map((row) => row.title);
    expect(titles).toContain(workspacePaper.title);
    expect(titles).not.toContain(privatePaper.title);
    expect(titles).not.toContain(`${marker} private paper`);
  });

  it("returns bounded, ordered, workspace-scoped task activity and rejects foreign tasks", async () => {
    const task = await createResearchTask(
      {
        workspaceId: WS1,
        actor: { id: USER3, name: "Carol" },
        title: "Activity task"
      },
      prisma
    );
    await updateResearchTask(
      {
        workspaceId: WS1,
        taskId: task.id,
        actor: { id: USER3, name: "Carol" },
        priority: "HIGH"
      },
      prisma
    );
    await transitionResearchTask(
      {
        workspaceId: WS1,
        taskId: task.id,
        actor: { id: USER3, name: "Carol" },
        from: "TODO",
        to: "IN_PROGRESS"
      },
      prisma
    );

    const first = await listResearchTaskActivity(
      { workspaceId: WS1, taskId: task.id, limit: 2 },
      prisma
    );
    expect(first.activities).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    expect(first.activities.every((row) => row.actor.name === "Carol")).toBe(true);

    const second = await listResearchTaskActivity(
      {
        workspaceId: WS1,
        taskId: task.id,
        limit: 2,
        cursor: first.nextCursor!
      },
      prisma
    );
    expect(second.activities).toHaveLength(1);
    expect(second.nextCursor).toBeNull();

    const combined = [...first.activities, ...second.activities];
    expect(new Set(combined.map((row) => row.id)).size).toBe(3);
    expect(new Set(combined.map((row) => row.type))).toEqual(
      new Set([
        "RESEARCH_TASK_CREATED",
        "RESEARCH_TASK_UPDATED",
        "RESEARCH_TASK_STATUS_CHANGED"
      ])
    );

    await expect(
      listResearchTaskActivity({ workspaceId: WS2, taskId: task.id }, prisma)
    ).rejects.toMatchObject({ status: 404, code: "TASK_NOT_FOUND" });

    await expect(
      listResearchTaskActivity(
        { workspaceId: WS1, taskId: task.id, cursor: "not-a-cursor" },
        prisma
      )
    ).rejects.toMatchObject({ status: 400, code: "INVALID_INPUT" });
  });
});
