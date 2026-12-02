import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  addTaskDependency,
  assignResearchTask,
  createResearchTask,
  createTaskDeliverable,
  getResearchTask
} from "./research-tasks";
import { listActivities } from "./background/activities";
import { leaveWorkspace, removeMember } from "./workspace-management";

/**
 * P4-T07 — real-PostgreSQL departure/attribution rehearsal.
 *
 * Verifies that every P4 child row survives voluntary leave, administrator
 * removal and direct user deletion, with snapshots preserved and no
 * reassignment or cascade deletion.
 */
const databaseUrl =
  process.env.P4_T07_TEST_DATABASE_URL ??
  process.env.P4_T05_TEST_DATABASE_URL ??
  process.env.P4_T04_TEST_DATABASE_URL ??
  process.env.P4_T03_TEST_DATABASE_URL ??
  process.env.P4_T02_TEST_DATABASE_URL ??
  process.env.P4_T01_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|p4_t0[1-7]/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive departure tests against "${databaseName}": the database name must contain "test" or "p4_t01"–"p4_t07".`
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
const run = `p4t07-${Date.now()}`;
const WS1 = `${run}-ws-1`;
const WS2 = `${run}-ws-2`;
const OWNER = `${run}-owner`;
const LEAVER = `${run}-leaver`;
const REMOVEE = `${run}-removee`;
const DIRECT = `${run}-direct`;
const PAPER = `${run}-paper`;

let prisma: PrismaClient;

const WORKSPACE = { id: WS1, name: "Departure workspace", status: "ACTIVE" as const, deletedAt: null };

async function task(title: string, actor = { id: OWNER, name: "Owner" }): Promise<string> {
  const created = await createResearchTask({ workspaceId: WS1, actor, title }, prisma);
  return created.id;
}

async function activities() {
  return (await listActivities(prisma, WS1, { resourceType: "research_task", limit: 200 }))
    .activities as Array<{
    type: string;
    actorId: string | null;
    actorNameSnapshot: string | null;
    resourceId: string | null;
    metadata: Record<string, unknown> | null;
  }>;
}

describeDb("P4-T07 departure and attribution", () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
    await prisma.user.createMany({
      data: [
        { id: OWNER, email: `${OWNER}@example.test`, name: "Owner", passwordHash: "test" },
        { id: LEAVER, email: `${LEAVER}@example.test`, name: "Leaver", passwordHash: "test" },
        { id: REMOVEE, email: `${REMOVEE}@example.test`, name: "Removee", passwordHash: "test" },
        { id: DIRECT, email: `${DIRECT}@example.test`, name: "Direct", passwordHash: "test" }
      ]
    });
    await prisma.workspace.createMany({
      data: [
        { id: WS1, name: "Departure workspace" },
        { id: WS2, name: "Other departure workspace" }
      ]
    });
    await prisma.workspaceMembership.createMany({
      data: [
        { id: `${WS1}-${OWNER}`, workspaceId: WS1, userId: OWNER, role: "owner" },
        { id: `${WS1}-${LEAVER}`, workspaceId: WS1, userId: LEAVER, role: "member" },
        { id: `${WS1}-${REMOVEE}`, workspaceId: WS1, userId: REMOVEE, role: "member" },
        { id: `${WS1}-${DIRECT}`, workspaceId: WS1, userId: DIRECT, role: "member" },
        { id: `${WS2}-${OWNER}`, workspaceId: WS2, userId: OWNER, role: "owner" }
      ]
    });
    await prisma.paper.create({
      data: { id: PAPER, title: "Departure paper", authors: ["A"], source: "manual" }
    });
    await prisma.workspacePaper.create({
      data: { id: `${WS1}-${PAPER}`, workspaceId: WS1, paperId: PAPER }
    });
    await prisma.libraryResource.create({
      data: {
        workspaceId: WS1,
        paperId: PAPER,
        category: "PAPER",
        title: "Departure paper",
        ownerId: OWNER,
        ownerNameSnapshot: "Owner",
        accessScope: "WORKSPACE"
      }
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.workspace.deleteMany({ where: { id: { in: [WS1, WS2] } } });
    await prisma.paper.deleteMany({ where: { id: PAPER } });
    await prisma.user.deleteMany({ where: { id: { in: [OWNER, LEAVER, REMOVEE, DIRECT] } } });
    await prisma.$disconnect();
  });

  it("voluntary leave closes the assignment, preserves children and emits one unassignment", async () => {
    const ownedTask = await task("Leaver-owned task", { id: LEAVER, name: "Leaver" });
    const prerequisite = await task("Leaver prerequisite");
    await addTaskDependency(
      {
        workspaceId: WS1,
        taskId: ownedTask,
        dependsOnTaskId: prerequisite,
        actor: { id: LEAVER, name: "Leaver" }
      },
      prisma
    );
    await createTaskDeliverable(
      {
        workspaceId: WS1,
        taskId: ownedTask,
        kind: "TEXT",
        text: "Leaver deliverable",
        actor: { id: LEAVER, name: "Leaver" }
      },
      prisma
    );
    await assignResearchTask(
      {
        workspaceId: WS1,
        taskId: ownedTask,
        assigneeId: LEAVER,
        actor: { id: OWNER, name: "Owner" }
      },
      prisma
    );

    const beforeActivityCount = (await activities()).length;
    await leaveWorkspace(
      { workspace: WORKSPACE, actor: { id: LEAVER, name: "Leaver" } },
      prisma
    );

    expect(
      await prisma.workspaceMembership.findUnique({
        where: { workspaceId_userId: { workspaceId: WS1, userId: LEAVER } }
      })
    ).toBeNull();

    const assignment = await prisma.taskAssignment.findFirstOrThrow({
      where: { workspaceId: WS1, taskId: ownedTask }
    });
    expect(assignment.removedAt).not.toBeNull();
    expect(assignment.assigneeNameSnapshot).toBe("Leaver");
    expect(assignment.assigneeMembershipId).toBeNull();

    const dependency = await prisma.taskDependency.findFirstOrThrow({
      where: { workspaceId: WS1, taskId: ownedTask }
    });
    expect(dependency.createdById).toBe(LEAVER);
    expect(dependency.createdByNameSnapshot).toBe("Leaver");

    const deliverable = await prisma.taskDeliverable.findFirstOrThrow({
      where: { workspaceId: WS1, taskId: ownedTask }
    });
    expect(deliverable.submittedById).toBe(LEAVER);
    expect(deliverable.submittedByNameSnapshot).toBe("Leaver");

    const afterLeave = await getResearchTask({ workspaceId: WS1, taskId: ownedTask }, prisma);
    expect(afterLeave.assignee).toBeNull();
    expect(afterLeave.createdBy).toMatchObject({ id: LEAVER, name: "Leaver", formerMember: false });

    const unassignments = (await activities()).filter(
      (row) =>
        row.type === "RESEARCH_TASK_UNASSIGNED" &&
        row.resourceId === ownedTask &&
        row.metadata?.reason === "member_removed"
    );
    expect(unassignments).toHaveLength(1);
    expect(unassignments[0]?.actorId).toBe(LEAVER);
    expect((await activities()).length).toBeGreaterThanOrEqual(beforeActivityCount);

    // Repeated voluntary leave is rejected before any new event.
    const countAfterLeave = (await activities()).length;
    await expect(
      leaveWorkspace({ workspace: WORKSPACE, actor: { id: LEAVER, name: "Leaver" } }, prisma)
    ).rejects.toMatchObject({ code: "MEMBER_NOT_FOUND" });
    expect((await activities()).length).toBe(countAfterLeave);

    // Deleting the user must retain every child row and its snapshot.
    await prisma.user.delete({ where: { id: LEAVER } });

    const historicalTask = await prisma.researchTask.findUniqueOrThrow({ where: { id: ownedTask } });
    expect(historicalTask.createdById).toBeNull();
    expect(historicalTask.createdByNameSnapshot).toBe("Leaver");

    const historicalAssignment = await prisma.taskAssignment.findFirstOrThrow({
      where: { workspaceId: WS1, taskId: ownedTask }
    });
    expect(historicalAssignment.assigneeId).toBeNull();
    expect(historicalAssignment.assigneeNameSnapshot).toBe("Leaver");
    expect(historicalAssignment.assignedByNameSnapshot).toBe("Owner");

    const historicalDependency = await prisma.taskDependency.findFirstOrThrow({
      where: { workspaceId: WS1, taskId: ownedTask }
    });
    expect(historicalDependency.createdById).toBeNull();
    expect(historicalDependency.createdByNameSnapshot).toBe("Leaver");

    const historicalDeliverable = await prisma.taskDeliverable.findFirstOrThrow({
      where: { workspaceId: WS1, taskId: ownedTask }
    });
    expect(historicalDeliverable.submittedById).toBeNull();
    expect(historicalDeliverable.submittedByNameSnapshot).toBe("Leaver");

    const afterDelete = await getResearchTask({ workspaceId: WS1, taskId: ownedTask }, prisma);
    expect(afterDelete.createdBy).toMatchObject({
      id: null,
      name: "Leaver",
      formerMember: true
    });
    expect(afterDelete.deliverables[0]?.submittedBy).toMatchObject({
      id: null,
      name: "Leaver",
      formerMember: true
    });

    const retainedActivity = (await activities()).find(
      (row) => row.resourceId === ownedTask && row.type === "RESEARCH_TASK_CREATED"
    );
    expect(retainedActivity).toMatchObject({
      actorId: null,
      actorNameSnapshot: "Leaver"
    });
  });

  it("administrator removal follows the same retention policy", async () => {
    const removedTask = await task("Removed task");
    await assignResearchTask(
      {
        workspaceId: WS1,
        taskId: removedTask,
        assigneeId: REMOVEE,
        actor: { id: OWNER, name: "Owner" }
      },
      prisma
    );

    await removeMember(
      {
        workspace: WORKSPACE,
        actor: { id: OWNER, name: "Owner" },
        targetUserId: REMOVEE
      },
      prisma
    );

    const assignment = await prisma.taskAssignment.findFirstOrThrow({
      where: { workspaceId: WS1, taskId: removedTask }
    });
    expect(assignment.removedAt).not.toBeNull();
    expect(assignment.assigneeId).toBe(REMOVEE);
    expect(assignment.assigneeMembershipId).toBeNull();
    expect(assignment.assigneeNameSnapshot).toBe("Removee");

    const event = (await activities()).find(
      (row) =>
        row.resourceId === removedTask &&
        row.type === "RESEARCH_TASK_UNASSIGNED" &&
        row.metadata?.reason === "member_removed"
    );
    expect(event).toMatchObject({ actorId: OWNER, actorNameSnapshot: "Owner" });
  });

  it("direct user deletion retains child rows and closes the active assignment", async () => {
    const directTask = await task("Direct deletion task");
    await assignResearchTask(
      {
        workspaceId: WS1,
        taskId: directTask,
        assigneeId: DIRECT,
        actor: { id: OWNER, name: "Owner" }
      },
      prisma
    );
    await createTaskDeliverable(
      {
        workspaceId: WS1,
        taskId: directTask,
        kind: "TEXT",
        text: "Direct deliverable",
        actor: { id: DIRECT, name: "Direct" }
      },
      prisma
    );

    await prisma.user.delete({ where: { id: DIRECT } });

    const assignment = await prisma.taskAssignment.findFirstOrThrow({
      where: { workspaceId: WS1, taskId: directTask }
    });
    expect(assignment.assigneeId).toBeNull();
    expect(assignment.assigneeMembershipId).toBeNull();
    expect(assignment.assigneeNameSnapshot).toBe("Direct");

    const deliverable = await prisma.taskDeliverable.findFirstOrThrow({
      where: { workspaceId: WS1, taskId: directTask }
    });
    expect(deliverable.submittedById).toBeNull();
    expect(deliverable.submittedByNameSnapshot).toBe("Direct");
    expect(await prisma.researchTask.count({ where: { id: directTask } })).toBe(1);
  });

  it("keeps historical task children isolated to their Workspace", async () => {
    const other = await createResearchTask(
      { workspaceId: WS2, actor: { id: OWNER, name: "Owner" }, title: "Other workspace" },
      prisma
    );
    expect(other.id).not.toBeNull();
    const ws2Activities = await listActivities(prisma, WS2, {
      resourceType: "research_task",
      limit: 50
    });
    expect(ws2Activities.activities).toHaveLength(1);
    const ws1Ids = (await activities()).map((row) => row.resourceId);
    expect(ws1Ids).not.toContain(other.id);
  });
});
