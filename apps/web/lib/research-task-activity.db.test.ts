import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  addTaskDependency,
  archiveResearchTask,
  assignResearchTask,
  createResearchTask,
  createTaskDeliverable,
  removeTaskDependency,
  transitionResearchTask,
  unassignResearchTask,
  updateResearchTask,
  withdrawTaskDeliverable
} from "./research-tasks";
import { listActivities, recordActivity } from "./background/activities";
import { removeMember } from "./workspace-management";

/**
 * P4-T05 — real-PostgreSQL activity/notification integration.
 *
 * Skipped unless a P4 test URL points at a disposable database.
 */
const databaseUrl =
  process.env.P4_T05_TEST_DATABASE_URL ??
  process.env.P4_T04_TEST_DATABASE_URL ??
  process.env.P4_T03_TEST_DATABASE_URL ??
  process.env.P4_T02_TEST_DATABASE_URL ??
  process.env.P4_T01_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|p4_t0[12345]/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive activity tests against "${databaseName}": the database name must contain "test" or "p4_t01"–"p4_t05".`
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
const run = `p4t05-${Date.now()}`;
const WS1 = `${run}-ws-1`;
const WS2 = `${run}-ws-2`;
const OWNER = `${run}-owner`;
const MEMBER = `${run}-member`;
const LEAVER = `${run}-leaver`;
const PAPER = `${run}-paper`;
const TOPIC = `${run}-topic`;
const ANNOTATION = `${run}-annotation`;

let prisma: PrismaClient;

async function researchActivities(workspaceId = WS1) {
  const page = await listActivities(prisma, workspaceId, {
    resourceType: "research_task",
    limit: 200
  });
  return page.activities as Array<{
    type: string;
    actorId: string | null;
    actorNameSnapshot: string | null;
    resourceId: string | null;
    metadata: Record<string, unknown> | null;
  }>;
}

async function task(title: string, actor = { id: OWNER, name: "Owner" }): Promise<string> {
  const created = await createResearchTask(
    { workspaceId: WS1, actor, title },
    prisma
  );
  return created.id;
}

describeDb("P4-T05 ResearchTask activity events", () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
    await prisma.user.createMany({
      data: [
        { id: OWNER, email: `${OWNER}@example.test`, name: "Owner", passwordHash: "test" },
        { id: MEMBER, email: `${MEMBER}@example.test`, name: "Member", passwordHash: "test" },
        { id: LEAVER, email: `${LEAVER}@example.test`, name: "Leaver", passwordHash: "test" }
      ]
    });
    await prisma.workspace.createMany({
      data: [
        { id: WS1, name: "Activity workspace one" },
        { id: WS2, name: "Activity workspace two" }
      ]
    });
    await prisma.workspaceMembership.createMany({
      data: [
        { id: `${WS1}-${OWNER}`, workspaceId: WS1, userId: OWNER, role: "owner" },
        { id: `${WS1}-${MEMBER}`, workspaceId: WS1, userId: MEMBER, role: "member" },
        { id: `${WS1}-${LEAVER}`, workspaceId: WS1, userId: LEAVER, role: "member" },
        { id: `${WS2}-${OWNER}`, workspaceId: WS2, userId: OWNER, role: "owner" }
      ]
    });
    await prisma.paper.create({
      data: { id: PAPER, title: "Activity paper", authors: ["A"], source: "manual" }
    });
    await prisma.workspacePaper.create({
      data: { id: `${WS1}-${PAPER}`, workspaceId: WS1, paperId: PAPER }
    });
    await prisma.libraryResource.create({
      data: {
        workspaceId: WS1,
        paperId: PAPER,
        category: "PAPER",
        title: "Activity paper",
        ownerId: OWNER,
        ownerNameSnapshot: "Owner",
        accessScope: "WORKSPACE"
      }
    });
    await prisma.topic.create({
      data: { id: TOPIC, workspaceId: WS1, name: "Activity topic", slug: `a-${run}`, depth: 0 }
    });
    await prisma.annotation.create({
      data: {
        id: ANNOTATION,
        workspaceId: WS1,
        paperId: PAPER,
        authorId: MEMBER,
        visibility: "WORKSPACE",
        type: "highlight",
        pageNumber: 1,
        position: { pageNumber: 1, rects: [] },
        quotedText: "SECRET QUOTED TEXT"
      }
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.workspace.deleteMany({ where: { id: { in: [WS1, WS2] } } });
    await prisma.paper.deleteMany({ where: { id: PAPER } });
    await prisma.user.deleteMany({ where: { id: { in: [OWNER, MEMBER, LEAVER] } } });
    await prisma.$disconnect();
  });

  it("emits created/updated/status/archive events with snapshot metadata", async () => {
    const taskId = await task("Event lifecycle", { id: LEAVER, name: "Leaver" });

    let events = await researchActivities();
    const created = events.find((row) => row.resourceId === taskId && row.type === "RESEARCH_TASK_CREATED");
    expect(created?.actorNameSnapshot).toBe("Leaver");
    expect(created?.metadata).toEqual({ status: "TODO" });
    expect(JSON.stringify(created?.metadata)).not.toContain("Event lifecycle");

    await updateResearchTask(
      { workspaceId: WS1, taskId, actor: { id: OWNER, name: "Owner" }, title: "Renamed" },
      prisma
    );
    await transitionResearchTask(
      {
        workspaceId: WS1,
        taskId,
        actor: { id: OWNER, name: "Owner" },
        from: "TODO",
        to: "IN_PROGRESS"
      },
      prisma
    );
    await archiveResearchTask(
      { workspaceId: WS1, taskId, actor: { id: OWNER, name: "Owner" } },
      prisma
    );

    events = await researchActivities();
    expect(events.find((row) => row.resourceId === taskId && row.type === "RESEARCH_TASK_UPDATED")?.metadata)
      .toEqual({ fields: "title" });
    expect(
      events.find((row) => row.resourceId === taskId && row.type === "RESEARCH_TASK_STATUS_CHANGED")?.metadata
    ).toEqual({ fromStatus: "TODO", toStatus: "IN_PROGRESS" });
    expect(
      events.find((row) => row.resourceId === taskId && row.type === "RESEARCH_TASK_ARCHIVED")?.metadata
    ).toEqual({ reason: "archived" });
  });

  it("emits assignment, reassignment, idempotent no-op and unassignment events", async () => {
    const taskId = await task("Assignment events");
    await assignResearchTask(
      {
        workspaceId: WS1,
        taskId,
        assigneeId: MEMBER,
        actor: { id: OWNER, name: "Owner" }
      },
      prisma
    );
    await assignResearchTask(
      {
        workspaceId: WS1,
        taskId,
        assigneeId: MEMBER,
        actor: { id: OWNER, name: "Owner" }
      },
      prisma
    );
    await assignResearchTask(
      {
        workspaceId: WS1,
        taskId,
        assigneeId: OWNER,
        actor: { id: OWNER, name: "Owner" }
      },
      prisma
    );
    await unassignResearchTask(
      { workspaceId: WS1, taskId, actor: { id: OWNER, name: "Owner" } },
      prisma
    );

    const events = (await researchActivities()).filter(
      (row) => row.resourceId === taskId && row.type.startsWith("RESEARCH_TASK_ASSIGNED")
    );
    expect(events.filter((row) => row.type === "RESEARCH_TASK_ASSIGNED")).toHaveLength(2);
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "RESEARCH_TASK_ASSIGNED",
        metadata: expect.objectContaining({ assigneeId: MEMBER, reassigned: false })
      })
    );
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "RESEARCH_TASK_ASSIGNED",
        metadata: expect.objectContaining({ assigneeId: OWNER, previousAssigneeId: MEMBER, reassigned: true })
      })
    );
    expect(
      (await researchActivities()).find(
        (row) => row.resourceId === taskId && row.type === "RESEARCH_TASK_UNASSIGNED"
      )?.metadata
    ).toEqual({ assigneeId: OWNER, reason: "manual" });
  });

  it("emits dependency and deliverable events without content leakage", async () => {
    const prerequisite = await task("Event prerequisite");
    const taskId = await task("Event deliverable task");
    const dependency = await addTaskDependency(
      {
        workspaceId: WS1,
        taskId,
        dependsOnTaskId: prerequisite,
        actor: { id: OWNER, name: "Owner" }
      },
      prisma
    );
    const dependencyId = dependency.blockedBy[0]!.dependencyId;
    await removeTaskDependency(
      {
        workspaceId: WS1,
        taskId,
        dependencyId,
        actor: { id: OWNER, name: "Owner" }
      },
      prisma
    );

    const submitted = await createTaskDeliverable(
      {
        workspaceId: WS1,
        taskId,
        kind: "TEXT",
        text: "SECRET DELIVERABLE TEXT",
        actor: { id: OWNER, name: "Owner" }
      },
      prisma
    );
    const deliverableId = submitted.deliverables[0]!.id;
    await withdrawTaskDeliverable(
      {
        workspaceId: WS1,
        taskId,
        deliverableId,
        actor: { id: OWNER, name: "Owner" }
      },
      prisma
    );

    const events = await researchActivities();
    expect(events.find((row) => row.resourceId === taskId && row.type === "RESEARCH_TASK_DEPENDENCY_ADDED")?.metadata)
      .toEqual(expect.objectContaining({ dependencyId, dependsOnTaskId: prerequisite }));
    expect(events.find((row) => row.resourceId === taskId && row.type === "RESEARCH_TASK_DEPENDENCY_REMOVED")?.metadata)
      .toEqual(expect.objectContaining({ dependencyId, dependsOnTaskId: prerequisite }));
    expect(events.find((row) => row.resourceId === taskId && row.type === "RESEARCH_TASK_DELIVERABLE_SUBMITTED")?.metadata)
      .toEqual(expect.objectContaining({ deliverableId, kind: "TEXT" }));
    expect(events.find((row) => row.resourceId === taskId && row.type === "RESEARCH_TASK_DELIVERABLE_WITHDRAWN")?.metadata)
      .toEqual(expect.objectContaining({ deliverableId, kind: "TEXT" }));
    expect(JSON.stringify(events.filter((row) => row.resourceId === taskId))).not.toMatch(
      /SECRET DELIVERABLE|SECRET QUOTED TEXT|title|description/i
    );
  });

  it("emits nothing for failed/rolled-back mutations", async () => {
    const a = await task("Failure A");
    const b = await task("Failure B");
    await addTaskDependency(
      { workspaceId: WS1, taskId: a, dependsOnTaskId: b, actor: { id: OWNER, name: "Owner" } },
      prisma
    );
    const before = (await researchActivities()).length;

    await expect(
      addTaskDependency(
        { workspaceId: WS1, taskId: a, dependsOnTaskId: b, actor: { id: OWNER, name: "Owner" } },
        prisma
      )
    ).rejects.toMatchObject({ code: "TASK_DEPENDENCY_EXISTS" });
    await expect(
      transitionResearchTask(
        {
          workspaceId: WS1,
          taskId: a,
          actor: { id: OWNER, name: "Owner" },
          from: "DONE",
          to: "IN_PROGRESS"
        },
        prisma
      )
    ).rejects.toBeDefined();
    expect((await researchActivities()).length).toBe(before);
  });

  it("closes assignments on member removal with an unassigned event", async () => {
    const taskId = await task("Departure event");
    await assignResearchTask(
      {
        workspaceId: WS1,
        taskId,
        assigneeId: LEAVER,
        actor: { id: OWNER, name: "Owner" }
      },
      prisma
    );

    await removeMember(
      {
        workspace: { id: WS1, name: "Activity workspace one", status: "ACTIVE", deletedAt: null },
        actor: { id: OWNER, name: "Owner" },
        targetUserId: LEAVER
      },
      prisma
    );

    const events = await researchActivities();
    expect(
      events.find((row) => row.resourceId === taskId && row.type === "RESEARCH_TASK_UNASSIGNED")
    ).toMatchObject({
      actorId: OWNER,
      actorNameSnapshot: "Owner",
      metadata: { assigneeId: LEAVER, reason: "member_removed" }
    });
  });

  it("retains actor attribution after user deletion and isolates workspaces", async () => {
    const otherTask = await createResearchTask(
      { workspaceId: WS2, actor: { id: OWNER, name: "Owner" }, title: "Other workspace task" },
      prisma
    );

    await prisma.user.delete({ where: { id: LEAVER } });

    const ws1Events = await researchActivities(WS1);
    const createdByLeaver = ws1Events.find(
      (row) => row.actorNameSnapshot === "Leaver" && row.type === "RESEARCH_TASK_CREATED"
    );
    expect(createdByLeaver?.actorId).toBeNull();
    expect(createdByLeaver?.actorNameSnapshot).toBe("Leaver");

    const ws2Events = await researchActivities(WS2);
    expect(ws2Events.some((row) => row.resourceId === otherTask.id)).toBe(true);
    expect(ws1Events.some((row) => row.resourceId === otherTask.id)).toBe(false);
  });

  it("paginates in stable order and keeps machine TASK_* rows separate", async () => {
    await recordActivity(prisma, {
      workspaceId: WS1,
      actorId: OWNER,
      actorName: "Owner",
      type: "TASK_CREATED",
      resourceType: "background_task",
      resourceId: "machine-job-1"
    });

    const first = await listActivities(prisma, WS1, {
      resourceType: "research_task",
      limit: 2
    });
    expect(first.activities).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const second = await listActivities(prisma, WS1, {
      resourceType: "research_task",
      limit: 2,
      cursor: first.nextCursor!
    });
    expect(second.activities.length).toBeGreaterThan(0);
    expect(
      new Set([
        ...(first.activities as Array<{ id: string }>).map((row) => row.id),
        ...(second.activities as Array<{ id: string }>).map((row) => row.id)
      ]).size
    ).toBe(first.activities.length + second.activities.length);

    const machine = await listActivities(prisma, WS1, {
      type: "TASK_CREATED",
      resourceType: "background_task",
      limit: 10
    });
    expect(machine.activities).toHaveLength(1);
  });
});
