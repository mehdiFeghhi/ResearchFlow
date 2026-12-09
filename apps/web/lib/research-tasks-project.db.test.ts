import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { createProject } from "./projects";
import {
  createResearchTask,
  getResearchTask,
  listResearchTasks,
  updateResearchTask
} from "./research-tasks";

/**
 * Project Manager V1 — real-PostgreSQL Task↔Project association tests.
 *
 * Skipped unless PM_V1_TEST_DATABASE_URL points at a disposable database with
 * the full migration history applied.
 */
const databaseUrl = process.env.PM_V1_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|pm_v1/i.test(databaseName)) {
    throw new Error(`Refusing to run destructive Task/Project tests against "${databaseName}".`);
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("PM_V1_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}
if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const run = `pmtask-${Date.now()}`;
const WS1 = `${run}-ws-1`;
const WS2 = `${run}-ws-2`;
const USER1 = `${run}-user-1`;
const USER2 = `${run}-user-2`;

const alice = { id: USER1, name: "Alice" };
const owner = "owner" as const;

let prisma: PrismaClient;

async function project(name: string, workspaceId = WS1) {
  return createProject(prisma, {
    workspaceId,
    actor: workspaceId === WS1 ? alice : { id: USER2, name: "Bob" },
    role: owner,
    viewerId: workspaceId === WS1 ? USER1 : USER2,
    name
  });
}

describeDb("Project Manager V1 Task association", () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
    await prisma.user.createMany({
      data: [
        { id: USER1, email: `${USER1}@example.test`, name: "Alice", passwordHash: "test" },
        { id: USER2, email: `${USER2}@example.test`, name: "Bob", passwordHash: "test" }
      ]
    });
    await prisma.workspace.createMany({
      data: [
        { id: WS1, name: "Task project workspace" },
        { id: WS2, name: "Foreign task project workspace" }
      ]
    });
    await prisma.workspaceMembership.createMany({
      data: [
        { workspaceId: WS1, userId: USER1, role: "owner" },
        { workspaceId: WS2, userId: USER2, role: "owner" }
      ]
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.workspace.deleteMany({ where: { id: { in: [WS1, WS2] } } });
    await prisma.user.deleteMany({ where: { id: { in: [USER1, USER2] } } });
    await prisma.$disconnect();
  });

  it("creates standalone and project Tasks, then filters by Project", async () => {
    const alpha = await project("Alpha");
    const beta = await project("Beta");

    const standalone = await createResearchTask(
      { workspaceId: WS1, actor: alice, title: "Standalone" },
      prisma
    );
    expect(standalone.projectId).toBeNull();
    expect(standalone.project).toBeNull();

    const inAlpha = await createResearchTask(
      { workspaceId: WS1, actor: alice, title: "Alpha task", projectId: alpha.id },
      prisma
    );
    expect(inAlpha.projectId).toBe(alpha.id);
    expect(inAlpha.project).toEqual({ id: alpha.id, name: "Alpha", archived: false });

    // Repeating the same Project is an idempotent no-op with no new event.
    const associationEvents = await prisma.activity.count({
      where: { workspaceId: WS1, resourceId: alpha.id, type: "PROJECT_TASK_ASSOCIATED" }
    });
    const noop = await updateResearchTask(
      { workspaceId: WS1, taskId: inAlpha.id, actor: alice, projectId: alpha.id },
      prisma
    );
    expect(noop.projectId).toBe(alpha.id);
    expect(
      await prisma.activity.count({
        where: { workspaceId: WS1, resourceId: alpha.id, type: "PROJECT_TASK_ASSOCIATED" }
      })
    ).toBe(associationEvents);

    const alphaPage = await listResearchTasks(
      { workspaceId: WS1, projectId: alpha.id, includeArchived: false, limit: 10 },
      prisma
    );
    expect(alphaPage.items.map((row) => row.id)).toEqual([inAlpha.id]);

    const betaPage = await listResearchTasks(
      { workspaceId: WS1, projectId: beta.id, includeArchived: false, limit: 10 },
      prisma
    );
    expect(betaPage.items).toEqual([]);
  });

  it("moves between Projects, removes, and records from/to Activity", async () => {
    const alpha = await project("Move alpha");
    const beta = await project("Move beta");
    const task = await createResearchTask(
      { workspaceId: WS1, actor: alice, title: "Move me", projectId: alpha.id },
      prisma
    );

    const moved = await updateResearchTask(
      { workspaceId: WS1, taskId: task.id, actor: alice, projectId: beta.id },
      prisma
    );
    expect(moved.projectId).toBe(beta.id);

    const unfiled = await updateResearchTask(
      { workspaceId: WS1, taskId: task.id, actor: alice, projectId: null },
      prisma
    );
    expect(unfiled.projectId).toBeNull();

    const events = await prisma.activity.findMany({
      where: {
        workspaceId: WS1,
        resourceId: { in: [alpha.id, beta.id] },
        type: { in: ["PROJECT_TASK_ASSOCIATED", "PROJECT_TASK_MOVED", "PROJECT_TASK_REMOVED"] }
      },
      orderBy: { createdAt: "asc" }
    });
    expect(events.map((event) => event.type)).toEqual([
      "PROJECT_TASK_ASSOCIATED",
      "PROJECT_TASK_MOVED",
      "PROJECT_TASK_REMOVED"
    ]);
    expect(events[1]?.metadata).toMatchObject({
      taskId: task.id,
      fromProjectId: alpha.id,
      toProjectId: beta.id
    });
  });

  it("rejects cross-workspace and archived destinations and keeps the Task unchanged", async () => {
    const foreign = await project("Foreign", WS2);
    const archived = await project("Archived");
    await prisma.project.update({ where: { id: archived.id }, data: { archived: true } });
    const task = await createResearchTask(
      { workspaceId: WS1, actor: alice, title: "Guard task" },
      prisma
    );

    await expect(
      updateResearchTask(
        { workspaceId: WS1, taskId: task.id, actor: alice, projectId: foreign.id },
        prisma
      )
    ).rejects.toMatchObject({ code: "PROJECT_NOT_FOUND", status: 404 });

    await expect(
      updateResearchTask(
        { workspaceId: WS1, taskId: task.id, actor: alice, projectId: archived.id },
        prisma
      )
    ).rejects.toMatchObject({ code: "PROJECT_ARCHIVED", status: 409 });

    const stored = await getResearchTask({ workspaceId: WS1, taskId: task.id }, prisma);
    expect(stored.projectId).toBeNull();
  });

  it("rejects a cross-workspace Project filter with a uniform 404", async () => {
    const foreign = await project("Filter foreign", WS2);
    await expect(
      listResearchTasks(
        { workspaceId: WS1, projectId: foreign.id, includeArchived: false, limit: 10 },
        prisma
      )
    ).rejects.toMatchObject({ code: "PROJECT_NOT_FOUND", status: 404 });
  });

  it("serializes concurrent moves without splitting Task ownership", async () => {
    const one = await project("Concurrent one");
    const two = await project("Concurrent two");
    const task = await createResearchTask(
      { workspaceId: WS1, actor: alice, title: "Concurrent move", projectId: one.id },
      prisma
    );

    const results = await Promise.allSettled([
      updateResearchTask(
        { workspaceId: WS1, taskId: task.id, actor: alice, projectId: two.id },
        prisma
      ),
      updateResearchTask(
        { workspaceId: WS1, taskId: task.id, actor: alice, projectId: one.id },
        prisma
      )
    ]);
    expect(results.some((result) => result.status === "fulfilled")).toBe(true);

    const stored = await getResearchTask({ workspaceId: WS1, taskId: task.id }, prisma);
    expect([one.id, two.id]).toContain(stored.projectId);

    const activeEvents = await prisma.activity.count({
      where: {
        workspaceId: WS1,
        type: { in: ["PROJECT_TASK_ASSOCIATED", "PROJECT_TASK_MOVED", "PROJECT_TASK_REMOVED"] },
        OR: [{ resourceId: one.id }, { resourceId: two.id }]
      }
    });
    expect(activeEvents).toBeGreaterThan(0);
  });
});
