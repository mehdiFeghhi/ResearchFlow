import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { canAccessPaperForUser, canUsePaperForEmbedding } from "./paper-access";
import {
  listReadableLibraryPaperIds,
  resolveLibraryResourceAccessForPaper
} from "./library-access";
import { listProjects, getProjectPaperRefs } from "./projects";
import { retrieve } from "./retrieval";
import { listContributions } from "./contributions";
import { listReadingReports } from "./research-outputs";

/**
 * L1a-04 real-PostgreSQL composition tests. Skipped unless
 * L1A04_TEST_DATABASE_URL points at a disposable database containing "test"
 * or "l1a04".
 */
const databaseUrl = process.env.L1A04_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|l1a04/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive L1a-04 tests against "${databaseName}": the database name must contain "test" or "l1a04".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("L1A04_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const run = `l1a04-${Date.now()}`;
const WS1 = `${run}-ws-1`;
const WS2 = `${run}-ws-2`;
const USER_OWNER = `${run}-owner`;
const USER_ADMIN = `${run}-admin`;
const USER_MEMBER = `${run}-member`;
const USER_OUTSIDER = `${run}-outsider`;

let prisma: PrismaClient;
let pWorkspace: string;
let pPrivate: string;
let pTask: string;
let pWs2: string;
let projectId: string;

async function seedPaper(
  workspaceId: string,
  label: string,
  identity: { title: string; abstract: string | null }
): Promise<string> {
  const paper = await prisma.paper.create({
    data: {
      title: identity.title,
      abstract: identity.abstract,
      authors: [],
      source: "test",
      sourceId: `${run}-${label}`
    }
  });
  await prisma.workspacePaper.create({
    data: { workspaceId, paperId: paper.id }
  });
  return paper.id;
}

async function createResource(
  workspaceId: string,
  paperId: string,
  accessScope: "WORKSPACE" | "PRIVATE" | "TASK_PARTICIPANTS",
  ownerId: string | null
) {
  const paper = await prisma.paper.findUniqueOrThrow({ where: { id: paperId } });
  await prisma.libraryResource.create({
    data: {
      workspaceId,
      paperId,
      category: "PAPER",
      title: paper.title,
      description: paper.abstract,
      ownerId,
      ownerNameSnapshot: ownerId ? "Owner" : "Unassigned",
      accessScope,
      state: "ACTIVE"
    }
  });
}

describeDb("L1a-04 access composition", () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
    await prisma.user.createMany({
      data: [
        { id: USER_OWNER, email: `${USER_OWNER}@example.test`, name: "Owner", passwordHash: "test" },
        { id: USER_ADMIN, email: `${USER_ADMIN}@example.test`, name: "Admin", passwordHash: "test" },
        { id: USER_MEMBER, email: `${USER_MEMBER}@example.test`, name: "Member", passwordHash: "test" },
        { id: USER_OUTSIDER, email: `${USER_OUTSIDER}@example.test`, name: "Outsider", passwordHash: "test" }
      ]
    });
    await prisma.workspace.createMany({
      data: [
        { id: WS1, name: "L1a04 workspace one", status: "ACTIVE" },
        { id: WS2, name: "L1a04 workspace two", status: "ACTIVE" }
      ]
    });
    await prisma.workspaceMembership.createMany({
      data: [
        { workspaceId: WS1, userId: USER_OWNER, role: "owner" },
        { workspaceId: WS1, userId: USER_ADMIN, role: "admin" },
        { workspaceId: WS1, userId: USER_MEMBER, role: "member" },
        { workspaceId: WS2, userId: USER_OUTSIDER, role: "owner" }
      ]
    });

    pWorkspace = await seedPaper(WS1, "workspace", {
      title: "Workspace paper",
      abstract: "Workspace abstract"
    });
    pPrivate = await seedPaper(WS1, "private", {
      title: "Private paper",
      abstract: "Private abstract"
    });
    pTask = await seedPaper(WS1, "task", {
      title: "Task paper",
      abstract: "Task abstract"
    });
    pWs2 = await seedPaper(WS2, "foreign", {
      title: "Foreign paper",
      abstract: "Foreign abstract"
    });

    await createResource(WS1, pWorkspace, "WORKSPACE", USER_MEMBER);
    await createResource(WS1, pPrivate, "PRIVATE", USER_MEMBER);
    await createResource(WS1, pTask, "TASK_PARTICIPANTS", USER_MEMBER);
    await createResource(WS2, pWs2, "WORKSPACE", USER_OUTSIDER);

    await prisma.paperFileExtract.createMany({
      data: [
        { paperId: pWorkspace, ownerWorkspaceId: WS1, textContent: "workspace searchable token" },
        { paperId: pPrivate, ownerWorkspaceId: WS1, textContent: "private searchable token" },
        { paperId: pTask, ownerWorkspaceId: WS1, textContent: "task searchable token" }
      ]
    });

    const project = await prisma.project.create({
      data: { workspaceId: WS1, name: "Composition project", createdById: USER_OWNER }
    });
    projectId = project.id;
    await prisma.workspacePaper.update({
      where: { workspaceId_paperId: { workspaceId: WS1, paperId: pWorkspace } },
      data: { projectId }
    });
    await prisma.workspacePaper.update({
      where: { workspaceId_paperId: { workspaceId: WS1, paperId: pPrivate } },
      data: { projectId }
    });

    await prisma.annotation.create({
      data: {
        workspaceId: WS1,
        paperId: pPrivate,
        authorId: USER_MEMBER,
        type: "highlight",
        pageNumber: 1,
        position: {},
        quotedText: "private annotation",
        visibility: "WORKSPACE"
      }
    });
    await prisma.annotation.create({
      data: {
        workspaceId: WS1,
        paperId: pWorkspace,
        authorId: USER_MEMBER,
        type: "highlight",
        pageNumber: 1,
        position: {},
        quotedText: "workspace annotation",
        visibility: "WORKSPACE"
      }
    });

    await prisma.readingReport.create({
      data: {
        workspaceId: WS1,
        paperId: pPrivate,
        authorId: USER_MEMBER,
        authorNameSnapshot: "Member",
        title: "Private-paper report",
        body: "body",
        visibility: "WORKSPACE"
      }
    });
    await prisma.readingReport.create({
      data: {
        workspaceId: WS1,
        paperId: pWorkspace,
        authorId: USER_MEMBER,
        authorNameSnapshot: "Member",
        title: "Workspace-paper report",
        body: "body",
        visibility: "WORKSPACE"
      }
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.readingReport.deleteMany({ where: { workspaceId: WS1 } });
    await prisma.annotation.deleteMany({ where: { workspaceId: WS1 } });
    await prisma.workspacePaper.updateMany({
      where: { workspaceId: WS1 },
      data: { projectId: null }
    });
    await prisma.project.deleteMany({ where: { workspaceId: WS1 } });
    await prisma.workspace.deleteMany({ where: { id: { in: [WS1, WS2] } } });
    await prisma.paper.deleteMany({ where: { source: "test", sourceId: { startsWith: run } } });
    await prisma.user.deleteMany({
      where: { id: { in: [USER_OWNER, USER_ADMIN, USER_MEMBER, USER_OUTSIDER] } }
    });
    await prisma.$disconnect();
  });

  it("composes the central paper predicate for saved WORKSPACE/PRIVATE/TASK resources", async () => {
    expect(await canAccessPaperForUser(USER_ADMIN, WS1, pWorkspace, prisma)).toBe(true);
    expect(await canAccessPaperForUser(USER_MEMBER, WS1, pPrivate, prisma)).toBe(true);
    expect(await canAccessPaperForUser(USER_ADMIN, WS1, pPrivate, prisma)).toBe(false);
    expect(await canAccessPaperForUser(USER_OWNER, WS1, pPrivate, prisma)).toBe(false);
    expect(await canAccessPaperForUser(USER_MEMBER, WS1, pTask, prisma)).toBe(false);
    expect(await canAccessPaperForUser(USER_MEMBER, WS1, pWs2, prisma)).toBe(false);

    expect(await canUsePaperForEmbedding(USER_MEMBER, WS1, pPrivate, prisma)).toBe(true);
    expect(await canUsePaperForEmbedding(USER_ADMIN, WS1, pPrivate, prisma)).toBe(false);
  });

  it("resolves resources by paper id without leaking existence", async () => {
    const owner = await resolveLibraryResourceAccessForPaper({
      userId: USER_MEMBER,
      workspaceId: WS1,
      paperId: pPrivate
    }, prisma);
    const admin = await resolveLibraryResourceAccessForPaper({
      userId: USER_ADMIN,
      workspaceId: WS1,
      paperId: pPrivate
    }, prisma);
    const foreign = await resolveLibraryResourceAccessForPaper({
      userId: USER_MEMBER,
      workspaceId: WS1,
      paperId: pWs2
    }, prisma);
    expect(owner.ok).toBe(true);
    expect(admin).toMatchObject({ ok: false, status: 404, reason: "NOT_FOUND" });
    expect(foreign).toMatchObject({ ok: false, status: 404, reason: "NOT_FOUND" });
    expect(admin).not.toHaveProperty("resource");
  });

  it("filters project counts and project paper lists by Library read access", async () => {
    const adminProjects = await listProjects(prisma, {
      workspaceId: WS1,
      viewerId: USER_ADMIN,
      includeArchived: true
    });
    const memberProjects = await listProjects(prisma, {
      workspaceId: WS1,
      viewerId: USER_MEMBER,
      includeArchived: true
    });
    expect(adminProjects.find((project) => project.id === projectId)?.paperCount).toBe(1);
    expect(memberProjects.find((project) => project.id === projectId)?.paperCount).toBe(2);

    const adminPapers = await getProjectPaperRefs(prisma, {
      workspaceId: WS1,
      projectId,
      viewerId: USER_ADMIN,
      limit: 25
    });
    const memberPapers = await getProjectPaperRefs(prisma, {
      workspaceId: WS1,
      projectId,
      viewerId: USER_MEMBER,
      limit: 25
    });
    expect(adminPapers?.papers.map((paper) => paper.id)).toEqual([pWorkspace]);
    expect(memberPapers?.papers.map((paper) => paper.id).sort()).toEqual(
      [pWorkspace, pPrivate].sort()
    );
  });

  it("excludes private resources from retrieval and hides direct paper scope", async () => {
    const adminWorkspace = await retrieve({
      workspaceId: WS1,
      viewerId: USER_ADMIN,
      scope: "workspace",
      query: "searchable token"
    }, prisma);
    expect(adminWorkspace.items.map((item) => item.paperId)).toEqual([pWorkspace]);

    const memberWorkspace = await retrieve({
      workspaceId: WS1,
      viewerId: USER_MEMBER,
      scope: "workspace",
      query: "searchable token"
    }, prisma);
    expect(new Set(memberWorkspace.items.map((item) => item.paperId))).toEqual(
      new Set([pWorkspace, pPrivate])
    );

    await expect(
      retrieve({
        workspaceId: WS1,
        viewerId: USER_ADMIN,
        scope: "paper",
        scopeId: pPrivate,
        query: "searchable token"
      }, prisma)
    ).rejects.toMatchObject({ status: 404, code: "PAPER_NOT_FOUND" });

    const project = await retrieve({
      workspaceId: WS1,
      viewerId: USER_ADMIN,
      scope: "project",
      scopeId: projectId,
      query: "searchable token"
    }, prisma);
    expect(project.items.map((item) => item.paperId)).toEqual([pWorkspace]);
  });

  it("filters contribution history and reading reports anchored to private resources", async () => {
    const adminContributions = await listContributions(
      {
        workspaceId: WS1,
        viewerId: USER_ADMIN,
        limit: 50
      },
      prisma
    );
    const memberContributions = await listContributions(
      {
        workspaceId: WS1,
        viewerId: USER_MEMBER,
        limit: 50
      },
      prisma
    );
    expect(adminContributions.items.every((item) => item.paperId !== pPrivate)).toBe(true);
    expect(memberContributions.items.some((item) => item.paperId === pPrivate)).toBe(true);

    const adminReports = await listReadingReports(
      {
        workspaceId: WS1,
        viewerId: USER_ADMIN,
        filters: { includeArchived: true, limit: 50 }
      },
      prisma
    );
    const memberReports = await listReadingReports(
      {
        workspaceId: WS1,
        viewerId: USER_MEMBER,
        filters: { includeArchived: true, limit: 50 }
      },
      prisma
    );
    expect(adminReports.items.every((report) => report.paper?.id !== pPrivate)).toBe(true);
    expect(memberReports.items.some((report) => report.paper?.id === pPrivate)).toBe(true);
  });

  it("exposes only readable paper ids for list/activity composition", async () => {
    expect(new Set(await listReadableLibraryPaperIds(USER_ADMIN, WS1, prisma))).toEqual(
      new Set([pWorkspace])
    );
    expect(new Set(await listReadableLibraryPaperIds(USER_MEMBER, WS1, prisma))).toEqual(
      new Set([pWorkspace, pPrivate])
    );
  });
});
