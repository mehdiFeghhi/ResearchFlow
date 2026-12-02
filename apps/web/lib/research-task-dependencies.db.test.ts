import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  ResearchTaskError,
  addTaskDependency,
  archiveResearchTask,
  createResearchTask,
  getResearchTask,
  listResearchTaskDependencies,
  removeTaskDependency
} from "./research-tasks";

/**
 * P4-T03 — real-PostgreSQL dependency integrity.
 *
 * Skipped unless `P4_T03_TEST_DATABASE_URL` (or a P4 test URL) points at a
 * disposable database. It exercises the actual composite FKs, unique key,
 * CHECK/cycle trigger, advisory-lock transaction and archive behavior.
 */
const databaseUrl =
  process.env.P4_T03_TEST_DATABASE_URL ??
  process.env.P4_T02_TEST_DATABASE_URL ??
  process.env.P4_T01_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|p4_t0[123]/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive dependency tests against "${databaseName}": the database name must contain "test" or "p4_t01"/"p4_t02"/"p4_t03".`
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
const run = `p4t03-${Date.now()}`;
const WS1 = `${run}-ws-1`;
const WS2 = `${run}-ws-2`;
const OWNER = `${run}-owner`;
const MEMBER = `${run}-member`;

let prisma: PrismaClient;

async function task(title: string, workspaceId = WS1): Promise<string> {
  const created = await createResearchTask(
    {
      workspaceId,
      actor: { id: OWNER, name: "Owner" },
      title
    },
    prisma
  );
  return created.id;
}

describeDb("P4-T03 TaskDependency database integrity", () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
    await prisma.user.createMany({
      data: [
        { id: OWNER, email: `${OWNER}@example.test`, name: "Owner", passwordHash: "test" },
        { id: MEMBER, email: `${MEMBER}@example.test`, name: "Member", passwordHash: "test" }
      ]
    });
    await prisma.workspace.createMany({
      data: [
        { id: WS1, name: "Dependency workspace one" },
        { id: WS2, name: "Dependency workspace two" }
      ]
    });
    await prisma.workspaceMembership.createMany({
      data: [
        { id: `${WS1}-${OWNER}`, workspaceId: WS1, userId: OWNER, role: "owner" },
        { id: `${WS1}-${MEMBER}`, workspaceId: WS1, userId: MEMBER, role: "member" },
        { id: `${WS2}-${OWNER}`, workspaceId: WS2, userId: OWNER, role: "owner" }
      ]
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.workspace.deleteMany({ where: { id: { in: [WS1, WS2] } } });
    await prisma.user.deleteMany({ where: { id: { in: [OWNER, MEMBER] } } });
    await prisma.$disconnect();
  });

  it("creates a dependency, exposes both directions and does not change status", async () => {
    const prerequisite = await task("Prerequisite");
    const dependent = await task("Dependent");

    const result = await addTaskDependency(
      {
        workspaceId: WS1,
        taskId: dependent,
        dependsOnTaskId: prerequisite,
        actor: { id: OWNER, name: "Owner" }
      },
      prisma
    );

    expect(result.status).toBe("TODO");
    expect(result.blockedBy).toEqual([
      expect.objectContaining({
        task: expect.objectContaining({ id: prerequisite, title: "Prerequisite", archived: false })
      })
    ]);
    expect(result.blocks).toEqual([]);

    const prerequisiteView = await getResearchTask({ workspaceId: WS1, taskId: prerequisite }, prisma);
    expect(prerequisiteView.blocks).toEqual([
      expect.objectContaining({
        task: expect.objectContaining({ id: dependent, title: "Dependent" })
      })
    ]);

    const summary = await listResearchTaskDependencies(
      { workspaceId: WS1, taskId: dependent },
      prisma
    );
    expect(summary.blockedBy).toHaveLength(1);
    expect(summary.blocks).toHaveLength(0);
  });

  it("rejects self, duplicate, cross-workspace and archived endpoints", async () => {
    const a = await task("Self A");
    await expect(
      addTaskDependency(
        { workspaceId: WS1, taskId: a, dependsOnTaskId: a, actor: { id: OWNER, name: "Owner" } },
        prisma
      )
    ).rejects.toMatchObject({ status: 400, code: "TASK_DEPENDENCY_SELF" });

    const b = await task("Duplicate B");
    await addTaskDependency(
      { workspaceId: WS1, taskId: a, dependsOnTaskId: b, actor: { id: OWNER, name: "Owner" } },
      prisma
    );
    await expect(
      addTaskDependency(
        { workspaceId: WS1, taskId: a, dependsOnTaskId: b, actor: { id: OWNER, name: "Owner" } },
        prisma
      )
    ).rejects.toMatchObject({ status: 409, code: "TASK_DEPENDENCY_EXISTS" });

    const otherWorkspaceTask = await task("Other workspace", WS2);
    await expect(
      addTaskDependency(
        {
          workspaceId: WS1,
          taskId: a,
          dependsOnTaskId: otherWorkspaceTask,
          actor: { id: OWNER, name: "Owner" }
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "TASK_NOT_FOUND" });

    await expect(
      prisma.taskDependency.create({
        data: {
          workspaceId: WS1,
          taskId: a,
          dependsOnTaskId: otherWorkspaceTask,
          createdById: OWNER,
          createdByNameSnapshot: "Owner"
        }
      })
    ).rejects.toThrow();

    const archived = await task("Archived endpoint");
    await archiveResearchTask({ workspaceId: WS1, taskId: archived, actor: { id: OWNER, name: "Owner" } }, prisma);
    await expect(
      addTaskDependency(
        {
          workspaceId: WS1,
          taskId: a,
          dependsOnTaskId: archived,
          actor: { id: OWNER, name: "Owner" }
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 409, code: "TASK_ARCHIVED" });
  });

  it("rejects direct, transitive and database-triggered cycles", async () => {
    const a = await task("Cycle A");
    const b = await task("Cycle B");
    const c = await task("Cycle C");

    await addTaskDependency(
      { workspaceId: WS1, taskId: a, dependsOnTaskId: b, actor: { id: OWNER, name: "Owner" } },
      prisma
    );
    await expect(
      addTaskDependency(
        { workspaceId: WS1, taskId: b, dependsOnTaskId: a, actor: { id: OWNER, name: "Owner" } },
        prisma
      )
    ).rejects.toMatchObject({ status: 409, code: "TASK_DEPENDENCY_CYCLE" });

    await addTaskDependency(
      { workspaceId: WS1, taskId: b, dependsOnTaskId: c, actor: { id: OWNER, name: "Owner" } },
      prisma
    );
    await expect(
      addTaskDependency(
        { workspaceId: WS1, taskId: c, dependsOnTaskId: a, actor: { id: OWNER, name: "Owner" } },
        prisma
      )
    ).rejects.toMatchObject({ status: 409, code: "TASK_DEPENDENCY_CYCLE" });

    // Bypassing the service still hits the recursive DB trigger.
    await expect(
      prisma.taskDependency.create({
        data: {
          workspaceId: WS1,
          taskId: c,
          dependsOnTaskId: a,
          createdById: OWNER,
          createdByNameSnapshot: "Owner"
        }
      })
    ).rejects.toThrow();
  });

  it("serializes concurrent opposite edges so exactly one survives", async () => {
    const a = await task("Concurrent A");
    const b = await task("Concurrent B");

    const results = await Promise.allSettled([
      addTaskDependency(
        { workspaceId: WS1, taskId: a, dependsOnTaskId: b, actor: { id: OWNER, name: "Owner" } },
        prisma
      ),
      addTaskDependency(
        { workspaceId: WS1, taskId: b, dependsOnTaskId: a, actor: { id: OWNER, name: "Owner" } },
        prisma
      )
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    for (const result of results) {
      if (result.status === "rejected") {
        expect(result.reason).toBeInstanceOf(ResearchTaskError);
        expect(result.reason).toMatchObject({ status: 409, code: "TASK_DEPENDENCY_CYCLE" });
      }
    }
    expect(
      await prisma.taskDependency.count({
        where: {
          workspaceId: WS1,
          OR: [
            { taskId: a, dependsOnTaskId: b },
            { taskId: b, dependsOnTaskId: a }
          ]
        }
      })
    ).toBe(1);
  });

  it("removes only the scoped dependency and preserves archived history", async () => {
    const prerequisite = await task("Remove prerequisite");
    const dependent = await task("Remove dependent");
    const created = await addTaskDependency(
      {
        workspaceId: WS1,
        taskId: dependent,
        dependsOnTaskId: prerequisite,
        actor: { id: OWNER, name: "Owner" }
      },
      prisma
    );
    const dependencyId = created.blockedBy[0]!.dependencyId;

    await expect(
      removeTaskDependency(
        {
          workspaceId: WS1,
          taskId: prerequisite,
          dependencyId,
          actor: { id: OWNER, name: "Owner" }
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "TASK_DEPENDENCY_NOT_FOUND" });

    await archiveResearchTask({ workspaceId: WS1, taskId: dependent, actor: { id: OWNER, name: "Owner" } }, prisma);
    const archivedView = await getResearchTask(
      { workspaceId: WS1, taskId: dependent, includeArchived: true },
      prisma
    );
    expect(archivedView.blockedBy).toHaveLength(1);
    expect(
      await prisma.taskDependency.count({ where: { workspaceId: WS1, taskId: dependent } })
    ).toBe(1);

    await expect(
      removeTaskDependency(
        {
          workspaceId: WS1,
          taskId: dependent,
          dependencyId,
          actor: { id: OWNER, name: "Owner" }
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 409, code: "TASK_ARCHIVED" });
  });

  it("retains dependency rows and creator snapshots after creator deletion", async () => {
    const prerequisite = await task("Attribution prerequisite");
    const dependent = await task("Attribution dependent");
    await addTaskDependency(
      {
        workspaceId: WS1,
        taskId: dependent,
        dependsOnTaskId: prerequisite,
        actor: { id: OWNER, name: "Owner" }
      },
      prisma
    );

    // Remove the owner membership before deleting the user so the workspace
    // still exists for the assertion.
    await prisma.workspaceMembership.deleteMany({ where: { workspaceId: WS1, userId: OWNER } });
    await prisma.user.delete({ where: { id: OWNER } });

    const stored = await prisma.taskDependency.findFirstOrThrow({
      where: { workspaceId: WS1, taskId: dependent, dependsOnTaskId: prerequisite }
    });
    expect(stored.createdById).toBeNull();
    expect(stored.createdByNameSnapshot).toBe("Owner");

    const view = await getResearchTask({ workspaceId: WS1, taskId: dependent }, prisma);
    expect(view.blockedBy).toHaveLength(1);
  });
});
