import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  ProjectError,
  createProject,
  deleteProject,
  filePaperInProject,
  getPaperProject,
  getProjectOverview,
  getProjectPaperRefs,
  listProjectActivity,
  listProjectPage,
  listProjects,
  updateProject
} from "./projects";
import { createResearchTask, updateResearchTask } from "./research-tasks";

/**
 * Project Manager V1 real-PostgreSQL rehearsal.
 *
 * Skipped unless PM_V1_TEST_DATABASE_URL (or a legacy Project test variable)
 * points at a disposable database whose name contains "test".
 *
 * It verifies the constraints Prisma cannot express: composite tenant FKs, the
 * Project Lead same-Workspace/ACTIVE guard, the membership-departure snapshot,
 * archived-project association rules, deletion hardening and privacy-safe
 * Activity metadata.
 */
const databaseUrl =
  process.env.PM_V1_TEST_DATABASE_URL ??
  process.env.T2_2_TEST_DATABASE_URL ??
  process.env.P2_T03_TEST_DATABASE_URL ??
  process.env.P5_T04_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|t2_2|p2_t03|p5_t04|pm_v1/i.test(databaseName)) {
    throw new Error(`Refusing to run destructive project tests against "${databaseName}".`);
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("The Project test database URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const run = `pmv1-${Date.now()}`;
const WS1 = `${run}-ws-1`;
const WS2 = `${run}-ws-2`;
const USER1 = `${run}-user-1`;
const USER2 = `${run}-user-2`;
const USER3 = `${run}-user-3`;
const USER4 = `${run}-user-4`;
const MEMBERSHIP_1 = `${run}-m-1`;
const MEMBERSHIP_2 = `${run}-m-2`;
const MEMBERSHIP_3 = `${run}-m-3`;
const MEMBERSHIP_4 = `${run}-m-4`;

const alice = { id: USER1, name: "Alice" };
const owner = "owner" as const;

let prisma: PrismaClient;
let p1: string;
let p2: string;
let p3: string;

async function expectProjectError(
  promise: Promise<unknown>,
  code: string,
  status: number
): Promise<void> {
  await expect(promise).rejects.toMatchObject({ code, status });
  await expect(promise).rejects.toBeInstanceOf(ProjectError);
}

async function createTestProject(name: string, workspaceId = WS1) {
  return createProject(prisma, {
    workspaceId,
    actor: workspaceId === WS1 ? alice : { id: USER4, name: "Dave" },
    role: owner,
    viewerId: workspaceId === WS1 ? USER1 : USER4,
    name
  });
}

describeDb("Project Manager V1 database invariants", () => {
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
        { id: WS1, name: "Project workspace one" },
        { id: WS2, name: "Project workspace two" }
      ]
    });
    await prisma.workspaceMembership.createMany({
      data: [
        { id: MEMBERSHIP_1, workspaceId: WS1, userId: USER1, role: "owner" },
        { id: MEMBERSHIP_2, workspaceId: WS1, userId: USER2, role: "member" },
        { id: MEMBERSHIP_3, workspaceId: WS1, userId: USER3, role: "member" },
        { id: MEMBERSHIP_4, workspaceId: WS2, userId: USER4, role: "owner" }
      ]
    });

    const papers = await prisma.paper.createManyAndReturn({
      data: [
        { id: `${run}-paper-1`, title: "Filed paper", authors: [], source: "manual" },
        { id: `${run}-paper-2`, title: "Root paper", authors: [], source: "manual" },
        { id: `${run}-paper-3`, title: "Foreign paper", authors: [], source: "manual" }
      ],
      select: { id: true }
    });
    p1 = papers[0]!.id;
    p2 = papers[1]!.id;
    p3 = papers[2]!.id;

    await prisma.workspacePaper.createMany({
      data: [
        { workspaceId: WS1, paperId: p1 },
        { workspaceId: WS1, paperId: p2 },
        { workspaceId: WS2, paperId: p3 }
      ]
    });
    await prisma.libraryResource.createMany({
      data: [p1, p2].map((paperId) => ({
        workspaceId: WS1,
        paperId,
        category: "PAPER" as const,
        title: `Project test ${paperId}`,
        ownerId: USER1,
        ownerNameSnapshot: "Alice",
        accessScope: "WORKSPACE" as const
      }))
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.workspace.deleteMany({ where: { id: { in: [WS1, WS2] } } });
    await prisma.paper.deleteMany({ where: { id: { in: [p1, p2, p3] } } });
    await prisma.user.deleteMany({ where: { id: { in: [USER1, USER2, USER3, USER4] } } });
    await prisma.$disconnect();
  });

  it("lists Projects with search, archived filter and derived Task counts", async () => {
    const project = await createTestProject("Graph project");
    await createResearchTask(
      {
        workspaceId: WS1,
        actor: alice,
        title: "Read paper",
        projectId: project.id
      },
      prisma
    );
    const done = await createResearchTask(
      { workspaceId: WS1, actor: alice, title: "Write summary", projectId: project.id },
      prisma
    );
    await prisma.researchTask.update({
      where: { id: done.id },
      data: { status: "DONE", completedAt: new Date() }
    });

    const page = await listProjectPage(prisma, {
      workspaceId: WS1,
      viewerId: USER1,
      role: owner,
      q: "graph",
      limit: 10
    });
    const row = page.projects.find((entry) => entry.id === project.id);
    expect(row).toBeTruthy();
    expect(row?.taskCounts.total).toBe(2);
    expect(row?.taskCounts.active).toBe(1);
    expect(row?.taskCounts.completed).toBe(1);
    expect(row?.canManage).toBe(true);
    expect(row?.canDelete).toBe(false);

    await updateProject(prisma, {
      workspaceId: WS1,
      projectId: project.id,
      actor: alice,
      role: owner,
      viewerId: USER1,
      archived: true
    });
    const active = await listProjects(prisma, { workspaceId: WS1, viewerId: USER1 });
    expect(active.map((entry) => entry.id)).not.toContain(project.id);
    const all = await listProjects(prisma, {
      workspaceId: WS1,
      viewerId: USER1,
      includeArchived: true
    });
    expect(all.find((entry) => entry.id === project.id)?.archived).toBe(true);
    await updateProject(prisma, {
      workspaceId: WS1,
      projectId: project.id,
      actor: alice,
      role: owner,
      viewerId: USER1,
      archived: false
    });
  });

  it("returns a uniform not-found for a foreign Project id", async () => {
    const foreign = await createTestProject("Foreign project", WS2);
    await expectProjectError(
      getProjectOverview(prisma, {
        workspaceId: WS1,
        projectId: foreign.id,
        viewerId: USER1,
        role: owner
      }),
      "PROJECT_NOT_FOUND",
      404
    );
    await expectProjectError(
      updateProject(prisma, {
        workspaceId: WS1,
        projectId: foreign.id,
        actor: alice,
        role: owner,
        viewerId: USER1,
        name: "Hijacked"
      }),
      "PROJECT_NOT_FOUND",
      404
    );
  });

  it("assigns, reassigns and removes a Project Lead without changing roles", async () => {
    const project = await createTestProject("Lead project");

    const assigned = await updateProject(prisma, {
      workspaceId: WS1,
      projectId: project.id,
      actor: alice,
      role: owner,
      viewerId: USER1,
      leadMembershipId: MEMBERSHIP_2
    });
    expect(assigned.lead).toMatchObject({
      membershipId: MEMBERSHIP_2,
      userId: USER2,
      name: "Bob",
      state: "ACTIVE"
    });
    expect(
      (await prisma.workspaceMembership.findUniqueOrThrow({ where: { id: MEMBERSHIP_2 } })).role
    ).toBe("member");

    // Same lead is an idempotent no-op with no duplicate event.
    const before = await prisma.activity.count({
      where: { workspaceId: WS1, resourceId: project.id, type: "PROJECT_LEAD_ASSIGNED" }
    });
    await updateProject(prisma, {
      workspaceId: WS1,
      projectId: project.id,
      actor: alice,
      role: owner,
      viewerId: USER1,
      leadMembershipId: MEMBERSHIP_2
    });
    expect(
      await prisma.activity.count({
        where: { workspaceId: WS1, resourceId: project.id, type: "PROJECT_LEAD_ASSIGNED" }
      })
    ).toBe(before);

    const reassigned = await updateProject(prisma, {
      workspaceId: WS1,
      projectId: project.id,
      actor: alice,
      role: owner,
      viewerId: USER1,
      leadMembershipId: MEMBERSHIP_1
    });
    expect(reassigned.lead).toMatchObject({ membershipId: MEMBERSHIP_1, state: "ACTIVE" });

    const activity = await listProjectActivity(prisma, {
      workspaceId: WS1,
      projectId: project.id
    });
    const reassignEvent = activity.activities.find(
      (entry) => entry.type === "PROJECT_LEAD_REASSIGNED"
    );
    expect(reassignEvent?.metadata).toEqual({
      fromMembershipId: MEMBERSHIP_2,
      toMembershipId: MEMBERSHIP_1
    });
    expect(JSON.stringify(reassignEvent?.metadata)).not.toContain("Bob");

    const removed = await updateProject(prisma, {
      workspaceId: WS1,
      projectId: project.id,
      actor: alice,
      role: owner,
      viewerId: USER1,
      leadMembershipId: null
    });
    expect(removed.lead).toBeNull();
  });

  it("rejects non-member, foreign and disabled lead memberships", async () => {
    const project = await createTestProject("Lead validation project");
    await prisma.workspaceMembership.update({
      where: { id: MEMBERSHIP_3 },
      data: { status: "DISABLED" }
    });
    for (const membershipId of [MEMBERSHIP_4, MEMBERSHIP_3, `${run}-missing`]) {
      await expectProjectError(
        updateProject(prisma, {
          workspaceId: WS1,
          projectId: project.id,
          actor: alice,
          role: owner,
          viewerId: USER1,
          leadMembershipId: membershipId
        }),
        "LEAD_MEMBERSHIP_NOT_FOUND",
        404
      );
    }
  });

  it("clears the live lead and retains the snapshot when a membership is disabled", async () => {
    const project = await createTestProject("Departure project");
    await updateProject(prisma, {
      workspaceId: WS1,
      projectId: project.id,
      actor: alice,
      role: owner,
      viewerId: USER1,
      leadMembershipId: MEMBERSHIP_2
    });

    await prisma.workspaceMembership.update({
      where: { id: MEMBERSHIP_2 },
      data: { status: "DISABLED" }
    });
    const stored = await prisma.project.findUniqueOrThrow({ where: { id: project.id } });
    expect(stored.leadMembershipId).toBeNull();
    expect(stored.leadNameSnapshot).toBe("Bob");

    const overview = await getProjectOverview(prisma, {
      workspaceId: WS1,
      projectId: project.id,
      viewerId: USER1,
      role: owner
    });
    expect(overview.lead).toEqual({
      membershipId: null,
      userId: null,
      name: "Bob",
      state: "FORMER"
    });

    // Restore the member for later tests.
    await prisma.workspaceMembership.update({
      where: { id: MEMBERSHIP_2 },
      data: { status: "ACTIVE" }
    });
  });

  it("rejects lead changes and new Task associations while a Project is archived", async () => {
    const project = await createTestProject("Archived rules project");
    const task = await createResearchTask(
      { workspaceId: WS1, actor: alice, title: "Archived move", projectId: project.id },
      prisma
    );
    await updateProject(prisma, {
      workspaceId: WS1,
      projectId: project.id,
      actor: alice,
      role: owner,
      viewerId: USER1,
      archived: true
    });

    await expectProjectError(
      updateProject(prisma, {
        workspaceId: WS1,
        projectId: project.id,
        actor: alice,
        role: owner,
        viewerId: USER1,
        leadMembershipId: MEMBERSHIP_2
      }),
      "PROJECT_ARCHIVED",
      409
    );

    // Moving out of an archived Project is allowed.
    const movedOut = await updateResearchTask(
      {
        workspaceId: WS1,
        taskId: task.id,
        actor: alice,
        projectId: null
      },
      prisma
    );
    expect(movedOut.projectId).toBeNull();

    const standalone = await createResearchTask(
      { workspaceId: WS1, actor: alice, title: "Standalone" },
      prisma
    );
    await expect(
      updateResearchTask(
        {
          workspaceId: WS1,
          taskId: standalone.id,
          actor: alice,
          projectId: project.id
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 409, code: "PROJECT_ARCHIVED" });

    await updateProject(prisma, {
      workspaceId: WS1,
      projectId: project.id,
      actor: alice,
      role: owner,
      viewerId: USER1,
      archived: false
    });
  });

  it("rejects a cross-workspace Task association at the database boundary", async () => {
    const foreign = await createTestProject("Foreign FK project", WS2);
    const task = await createResearchTask(
      { workspaceId: WS1, actor: alice, title: "Tenant task" },
      prisma
    );
    await expect(
      prisma.$executeRaw`
        UPDATE "ResearchTask"
        SET "projectId" = ${foreign.id}
        WHERE "workspaceId" = ${WS1} AND "id" = ${task.id}
      `
    ).rejects.toThrow();
    const stored = await prisma.researchTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(stored.projectId).toBeNull();
  });

  it("hard-deletes only an empty Project and blocks Tasks/references", async () => {
    const empty = await createTestProject("Empty project");
    await deleteProject(prisma, {
      workspaceId: WS1,
      projectId: empty.id,
      actor: alice
    });
    await expectProjectError(
      getProjectOverview(prisma, {
        workspaceId: WS1,
        projectId: empty.id,
        viewerId: USER1,
        role: owner
      }),
      "PROJECT_NOT_FOUND",
      404
    );

    const withTask = await createTestProject("Task project");
    await createResearchTask(
      { workspaceId: WS1, actor: alice, title: "Blocking task", projectId: withTask.id },
      prisma
    );
    await expectProjectError(
      deleteProject(prisma, { workspaceId: WS1, projectId: withTask.id, actor: alice }),
      "PROJECT_NOT_EMPTY",
      409
    );

    const withPaper = await createTestProject("Paper project");
    await filePaperInProject(prisma, {
      workspaceId: WS1,
      viewerId: USER1,
      paperId: p1,
      projectId: withPaper.id
    });
    await expectProjectError(
      deleteProject(prisma, { workspaceId: WS1, projectId: withPaper.id, actor: alice }),
      "PROJECT_NOT_EMPTY",
      409
    );
  });

  it("keeps paper filing tenant-safe and blocks filing into an archived Project", async () => {
    const project = await createTestProject("Filing project");
    await filePaperInProject(prisma, {
      workspaceId: WS1,
      viewerId: USER1,
      paperId: p2,
      projectId: project.id
    });
    const filed = await getPaperProject(prisma, {
      workspaceId: WS1,
      paperId: p2,
      viewerId: USER1
    });
    expect(filed.projectId).toBe(project.id);
    expect(filed.project?.name).toBe("Filing project");

    const resolved = await getProjectPaperRefs(prisma, {
      workspaceId: WS1,
      projectId: project.id,
      viewerId: USER1,
      limit: 25
    });
    expect(resolved?.papers.map((paper) => paper.id)).toContain(p2);

    await updateProject(prisma, {
      workspaceId: WS1,
      projectId: project.id,
      actor: alice,
      role: owner,
      viewerId: USER1,
      archived: true
    });
    await expectProjectError(
      filePaperInProject(prisma, {
        workspaceId: WS1,
        viewerId: USER1,
        paperId: p2,
        projectId: project.id
      }),
      "PROJECT_ARCHIVED",
      409
    );
    await filePaperInProject(prisma, {
      workspaceId: WS1,
      viewerId: USER1,
      paperId: p2,
      projectId: null
    });
    await expectProjectError(
      filePaperInProject(prisma, {
        workspaceId: WS1,
        viewerId: USER1,
        paperId: p3,
        projectId: project.id
      }),
      "PAPER_NOT_FOUND",
      404
    );

    // Restore so later cleanup is not affected.
    await updateProject(prisma, {
      workspaceId: WS1,
      projectId: project.id,
      actor: alice,
      role: owner,
      viewerId: USER1,
      archived: false
    });
  });

  it("prevents Project deletion while an append-only Library reference exists", async () => {
    const project = await createTestProject("Reference project");
    const resource = await prisma.libraryResource.findFirstOrThrow({
      where: { workspaceId: WS1, paperId: p1 }
    });
    await prisma.libraryResourceProject.create({
      data: {
        workspaceId: WS1,
        resourceId: resource.id,
        projectId: project.id,
        createdById: USER1,
        createdByNameSnapshot: "Alice"
      }
    });
    await expect(
      prisma.project.delete({ where: { id: project.id } })
    ).rejects.toThrow();
    await expectProjectError(
      deleteProject(prisma, { workspaceId: WS1, projectId: project.id, actor: alice }),
      "PROJECT_NOT_EMPTY",
      409
    );
  });

  it("keeps Task Activity metadata privacy-safe for Project events", async () => {
    const project = await createTestProject("Privacy project");
    const task = await createResearchTask(
      { workspaceId: WS1, actor: alice, title: "Private title", projectId: project.id },
      prisma
    );
    await updateResearchTask(
      {
        workspaceId: WS1,
        taskId: task.id,
        actor: alice,
        projectId: null
      },
      prisma
    );
    const rows = await prisma.activity.findMany({
      where: {
        workspaceId: WS1,
        resourceType: "project",
        type: { in: ["PROJECT_TASK_ASSOCIATED", "PROJECT_TASK_REMOVED"] }
      }
    });
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(JSON.stringify(row.metadata)).not.toContain("Private title");
    }
  });
});
