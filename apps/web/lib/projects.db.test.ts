import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  ProjectError,
  createProject,
  deleteProject,
  filePaperInProject,
  getPaperProject,
  getProject,
  getProjectPaperRefs,
  listProjects,
  updateProject
} from "./projects";

/**
 * P2/T2-2 real-PostgreSQL tests. Skipped unless T2_2_TEST_DATABASE_URL points
 * at a disposable database whose name contains "test" or "t2_2".
 *
 *   createdb paper_viewer_t2_2_test
 *   DATABASE_URL=… DIRECT_URL=… pnpm --filter @paper-viewer/db prisma:migrate
 *   T2_2_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/web test -- projects.db
 */
const databaseUrl =
  process.env.T2_2_TEST_DATABASE_URL ??
  process.env.P2_T03_TEST_DATABASE_URL ??
  process.env.P5_T04_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|t2_2|p2_t03|p5_t04/i.test(databaseName)) {
    throw new Error(`Refusing to run destructive project tests against "${databaseName}".`);
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("The T2-2 test database URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const run = `t22-${Date.now()}`;
const WS1 = `${run}-ws-1`;
const WS2 = `${run}-ws-2`;
const USER1 = `${run}-user-1`;
const USER2 = `${run}-user-2`;
const USER3 = `${run}-user-3`;

let prisma: PrismaClient;
let p1: string;
let p2: string;
let p3: string;
let projectWs1: string;
let projectWs2: string;

async function expectProjectError(
  promise: Promise<unknown>,
  code: string,
  status: number
): Promise<void> {
  await expect(promise).rejects.toMatchObject({ code, status });
  await expect(promise).rejects.toBeInstanceOf(ProjectError);
}

describeDb("P2/T2-2 Project tenancy and filing", () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
    await prisma.user.createMany({
      data: [
        { id: USER1, email: `${USER1}@example.test`, name: "Alice", passwordHash: "test" },
        { id: USER2, email: `${USER2}@example.test`, name: "Bob", passwordHash: "test" },
        { id: USER3, email: `${USER3}@example.test`, name: "Carol", passwordHash: "test" }
      ]
    });
    await prisma.workspace.createMany({
      data: [
        { id: WS1, name: "T2-2 workspace one" },
        { id: WS2, name: "T2-2 workspace two" }
      ]
    });
    await prisma.workspaceMembership.createMany({
      data: [
        { workspaceId: WS1, userId: USER1, role: "owner" },
        { workspaceId: WS1, userId: USER2, role: "member" },
        { workspaceId: WS2, userId: USER3, role: "owner" }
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

    projectWs1 = (
      await createProject(prisma, {
        workspaceId: WS1,
        actorId: USER1,
        name: "Graph project"
      })
    ).id;
    projectWs2 = (
      await createProject(prisma, {
        workspaceId: WS2,
        actorId: USER3,
        name: "Foreign project"
      })
    ).id;
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.workspace.deleteMany({ where: { id: { in: [WS1, WS2] } } });
    await prisma.paper.deleteMany({ where: { id: { in: [p1, p2, p3] } } });
    await prisma.user.deleteMany({ where: { id: { in: [USER1, USER2, USER3] } } });
    await prisma.$disconnect();
  });

  it("keeps projects workspace-scoped and hides archived rows by default", async () => {
    const own = await listProjects(prisma, { workspaceId: WS1, viewerId: USER1, includeArchived: true });
    expect(own.map((project) => project.id)).toContain(projectWs1);
    expect(own.map((project) => project.id)).not.toContain(projectWs2);

    await updateProject(prisma, {
      workspaceId: WS1,
      viewerId: USER1,
      projectId: projectWs1,
      archived: true
    });
    const active = await listProjects(prisma, { workspaceId: WS1, viewerId: USER1 });
    expect(active.map((project) => project.id)).not.toContain(projectWs1);
    const all = await listProjects(prisma, { workspaceId: WS1, viewerId: USER1, includeArchived: true });
    expect(all.find((project) => project.id === projectWs1)?.archived).toBe(true);
    await updateProject(prisma, {
      workspaceId: WS1,
      viewerId: USER1,
      projectId: projectWs1,
      archived: false
    });
  });

  it("returns 404 for a cross-workspace project id without leaking it", async () => {
    await expectProjectError(
      getProject(prisma, { workspaceId: WS1, projectId: projectWs2, viewerId: USER1 }),
      "PROJECT_NOT_FOUND",
      404
    );
    await expectProjectError(
      updateProject(prisma, { workspaceId: WS1, projectId: projectWs2, name: "Hijacked", viewerId: USER1 }),
      "PROJECT_NOT_FOUND",
      404
    );
  });

  it("files a paper in the same workspace and unfiles it back to the root", async () => {
    const initial = await getPaperProject(prisma, { workspaceId: WS1, paperId: p2, viewerId: USER1 });
    expect(initial.projectId).toBeNull();

    await filePaperInProject(prisma, {
      workspaceId: WS1,
      viewerId: USER1,
      paperId: p2,
      projectId: projectWs1
    });
    const filed = await getPaperProject(prisma, { workspaceId: WS1, paperId: p2, viewerId: USER1 });
    expect(filed.projectId).toBe(projectWs1);
    expect(filed.project?.name).toBe("Graph project");

    await filePaperInProject(prisma, {
      workspaceId: WS1,
      viewerId: USER1,
      paperId: p2,
      projectId: null
    });
    expect(
      (await getPaperProject(prisma, { workspaceId: WS1, paperId: p2, viewerId: USER1 })).projectId
    ).toBeNull();
  });

  it("rejects a cross-workspace project or paper through the service", async () => {
    await expectProjectError(
      filePaperInProject(prisma, {
        workspaceId: WS1,
        viewerId: USER1,
        paperId: p1,
        projectId: projectWs2
      }),
      "PROJECT_NOT_FOUND",
      404
    );
    await expectProjectError(
      filePaperInProject(prisma, {
        workspaceId: WS1,
        viewerId: USER1,
        paperId: p3,
        projectId: projectWs1
      }),
      "PAPER_NOT_FOUND",
      404
    );
  });

  it("rejects a cross-workspace filing at the database level", async () => {
    await expect(
      prisma.$executeRaw`
        UPDATE "WorkspacePaper"
        SET "projectId" = ${projectWs2}
        WHERE "workspaceId" = ${WS1} AND "paperId" = ${p1}
      `
    ).rejects.toThrow();
    const row = await prisma.workspacePaper.findUnique({
      where: { workspaceId_paperId: { workspaceId: WS1, paperId: p1 } },
      select: { projectId: true }
    });
    expect(row?.projectId).toBeNull();
  });

  it("rejects filing into an archived project but always allows unfiling", async () => {
    await updateProject(prisma, {
      workspaceId: WS1,
      viewerId: USER1,
      projectId: projectWs1,
      archived: true
    });
    await expectProjectError(
      filePaperInProject(prisma, {
        workspaceId: WS1,
        viewerId: USER1,
        paperId: p2,
        projectId: projectWs1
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
    await updateProject(prisma, {
      workspaceId: WS1,
      viewerId: USER1,
      projectId: projectWs1,
      archived: false
    });
  });

  it("keeps an archived project's filings and resolves only that project's visible papers", async () => {
    await filePaperInProject(prisma, {
      workspaceId: WS1,
      viewerId: USER1,
      paperId: p1,
      projectId: projectWs1
    });
    await filePaperInProject(prisma, {
      workspaceId: WS1,
      viewerId: USER1,
      paperId: p2,
      projectId: projectWs1
    });
    await updateProject(prisma, {
      workspaceId: WS1,
      viewerId: USER1,
      projectId: projectWs1,
      archived: true
    });

    const resolved = await getProjectPaperRefs(prisma, {
      workspaceId: WS1,
      viewerId: USER1,
      projectId: projectWs1,
      limit: 25
    });
    expect(resolved?.papers.map((paper) => paper.id).sort()).toEqual([p1, p2].sort());

    // A foreign project never resolves, even though its id exists.
    expect(
      await getProjectPaperRefs(prisma, {
        workspaceId: WS1,
        viewerId: USER1,
        projectId: projectWs2,
        limit: 25
      })
    ).toBeNull();

    await updateProject(prisma, {
      workspaceId: WS1,
      viewerId: USER1,
      projectId: projectWs1,
      archived: false
    });
  });

  it("restricts hard delete to empty projects; archive retains filed papers", async () => {
    const empty = await createProject(prisma, {
      workspaceId: WS1,
      actorId: USER1,
      name: "Empty project"
    });
    await deleteProject(prisma, { workspaceId: WS1, projectId: empty.id });
    await expectProjectError(
      getProject(prisma, { workspaceId: WS1, projectId: empty.id, viewerId: USER1 }),
      "PROJECT_NOT_FOUND",
      404
    );

    await expectProjectError(
      deleteProject(prisma, { workspaceId: WS1, projectId: projectWs1 }),
      "PROJECT_NOT_EMPTY",
      409
    );
    const stillFiled = await getPaperProject(prisma, { workspaceId: WS1, paperId: p1, viewerId: USER1 });
    expect(stillFiled.projectId).toBe(projectWs1);

    await updateProject(prisma, {
      workspaceId: WS1,
      viewerId: USER1,
      projectId: projectWs1,
      archived: true
    });
    const archived = await getPaperProject(prisma, { workspaceId: WS1, paperId: p1, viewerId: USER1 });
    expect(archived.projectId).toBe(projectWs1);
    expect(archived.project?.archived).toBe(true);
  });

  it("leaves a pre-existing WorkspacePaper valid with projectId = null", async () => {
    // p2 was created without a project before any filing in this suite; it is
    // the same shape as every row that existed before the additive migration.
    await prisma.workspacePaper.update({
      where: { workspaceId_paperId: { workspaceId: WS1, paperId: p2 } },
      data: { projectId: null }
    });
    const row = await prisma.workspacePaper.findUnique({
      where: { workspaceId_paperId: { workspaceId: WS1, paperId: p2 } },
      select: { projectId: true, state: true }
    });
    expect(row).toEqual({ projectId: null, state: "visible" });
  });
});
