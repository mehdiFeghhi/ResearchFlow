import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { listLibraryCatalog, resolveLibraryCatalogResource } from "./library-catalog";

/**
 * L1a-05 real-PostgreSQL Library catalog tests. Skipped unless
 * L1A05_TEST_DATABASE_URL points at a disposable database containing "test"
 * or "l1a05".
 */
const databaseUrl = process.env.L1A05_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|l1a05/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive L1a-05 tests against "${databaseName}": the database name must contain "test" or "l1a05".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("L1A05_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const run = `l1a05-${Date.now()}`;
const WS1 = `${run}-ws-1`;
const WS2 = `${run}-ws-2`;
const WS3_ARCHIVED = `${run}-ws-3-archived`;
const USER_OWNER = `${run}-owner`;
const USER_ADMIN = `${run}-admin`;
const USER_MEMBER = `${run}-member`;
const USER_OUTSIDER = `${run}-outsider`;
const USER_INACTIVE = `${run}-inactive`;
const USER_NONMEMBER = `${run}-nonmember`;
const USER_WS3 = `${run}-ws3-owner`;

let prisma: PrismaClient;

interface Fixture {
  resourceId: string;
  paperId: string;
}

async function createResource(input: {
  workspaceId: string;
  ownerId: string | null;
  importedById: string | null;
  accessScope: "WORKSPACE" | "PRIVATE" | "TASK_PARTICIPANTS";
  state?: "ACTIVE" | "ARCHIVED";
  label: string;
  title: string;
  authors?: string[];
  source?: string;
}): Promise<Fixture> {
  const paper = await prisma.paper.create({
    data: {
      title: input.title,
      abstract: `Abstract ${input.label}`,
      authors: input.authors ?? [],
      source: input.source ?? "manual",
      sourceId: `${run}-${input.label}`
    }
  });
  await prisma.workspacePaper.create({
    data: {
      workspaceId: input.workspaceId,
      paperId: paper.id,
      importedById: input.importedById
    }
  });
  const resource = await prisma.libraryResource.create({
    data: {
      workspaceId: input.workspaceId,
      paperId: paper.id,
      category: "PAPER",
      title: paper.title,
      description: paper.abstract,
      ownerId: input.ownerId,
      ownerNameSnapshot: input.ownerId ? "Owner snapshot" : "Unassigned",
      accessScope: input.accessScope,
      state: input.state ?? "ACTIVE",
      archivedAt: input.state === "ARCHIVED" ? new Date("2026-12-01T12:00:00.000Z") : null
    }
  });
  return { resourceId: resource.id, paperId: paper.id };
}

describeDb("L1a-05 Library catalog real-PostgreSQL", () => {
  let activeA: Fixture;
  let activeB: Fixture;
  let archived: Fixture;
  let privateOwned: Fixture;
  let taskScoped: Fixture;
  let foreign: Fixture;
  let archivedWorkspace: Fixture;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });

    await prisma.user.createMany({
      data: [
        { id: USER_OWNER, email: `${USER_OWNER}@example.test`, name: "Owner", passwordHash: "test" },
        { id: USER_ADMIN, email: `${USER_ADMIN}@example.test`, name: "Admin", passwordHash: "test" },
        { id: USER_MEMBER, email: `${USER_MEMBER}@example.test`, name: "Member", passwordHash: "test" },
        { id: USER_OUTSIDER, email: `${USER_OUTSIDER}@example.test`, name: "Outsider", passwordHash: "test" },
        { id: USER_INACTIVE, email: `${USER_INACTIVE}@example.test`, name: "Inactive", passwordHash: "test" },
        { id: USER_NONMEMBER, email: `${USER_NONMEMBER}@example.test`, name: "No membership", passwordHash: "test" },
        { id: USER_WS3, email: `${USER_WS3}@example.test`, name: "Archived Workspace owner", passwordHash: "test" }
      ]
    });
    await prisma.workspace.createMany({
      data: [
        { id: WS1, name: "L1a05 workspace one", status: "ACTIVE" },
        { id: WS2, name: "L1a05 workspace two", status: "ACTIVE" },
        { id: WS3_ARCHIVED, name: "L1a05 archived workspace", status: "ARCHIVED" }
      ]
    });
    await prisma.workspaceMembership.createMany({
      data: [
        { workspaceId: WS1, userId: USER_OWNER, role: "owner" },
        { workspaceId: WS1, userId: USER_ADMIN, role: "admin" },
        { workspaceId: WS1, userId: USER_MEMBER, role: "member" },
        { workspaceId: WS1, userId: USER_INACTIVE, role: "member", status: "DISABLED" },
        { workspaceId: WS2, userId: USER_OUTSIDER, role: "owner" },
        { workspaceId: WS3_ARCHIVED, userId: USER_WS3, role: "owner" }
      ]
    });

    activeA = await createResource({
      workspaceId: WS1,
      ownerId: USER_MEMBER,
      importedById: USER_MEMBER,
      accessScope: "WORKSPACE",
      label: "active-a",
      title: `L1a05 Catalog Alpha ${run}`,
      authors: ["Ada Lovelace"]
    });
    activeB = await createResource({
      workspaceId: WS1,
      ownerId: USER_ADMIN,
      importedById: USER_ADMIN,
      accessScope: "WORKSPACE",
      label: "active-b",
      title: `L1a05 Distributed Systems ${run}`,
      authors: ["Grace Hopper"]
    });
    archived = await createResource({
      workspaceId: WS1,
      ownerId: USER_MEMBER,
      importedById: USER_MEMBER,
      accessScope: "WORKSPACE",
      state: "ARCHIVED",
      label: "archived",
      title: `L1a05 Archived Resource ${run}`,
      authors: ["Archived Author"]
    });
    privateOwned = await createResource({
      workspaceId: WS1,
      ownerId: USER_MEMBER,
      importedById: USER_MEMBER,
      accessScope: "PRIVATE",
      label: "private",
      title: `L1a05 Private Ledger ${run}`,
      authors: ["Private Author"]
    });
    taskScoped = await createResource({
      workspaceId: WS1,
      ownerId: USER_MEMBER,
      importedById: USER_MEMBER,
      accessScope: "TASK_PARTICIPANTS",
      label: "task",
      title: `L1a05 Task Scoped ${run}`,
      authors: ["Task Author"]
    });
    foreign = await createResource({
      workspaceId: WS2,
      ownerId: USER_OUTSIDER,
      importedById: USER_OUTSIDER,
      accessScope: "WORKSPACE",
      label: "foreign",
      title: `L1a05 Foreign Workspace ${run}`,
      authors: ["Foreign Author"]
    });
    archivedWorkspace = await createResource({
      workspaceId: WS3_ARCHIVED,
      ownerId: USER_WS3,
      importedById: USER_WS3,
      accessScope: "WORKSPACE",
      label: "archived-workspace",
      title: `L1a05 Archived Workspace ${run}`,
      authors: ["Workspace Author"]
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.workspace.deleteMany({ where: { id: { in: [WS1, WS2, WS3_ARCHIVED] } } });
    await prisma.paper.deleteMany({ where: { sourceId: { startsWith: run } } });
    await prisma.user.deleteMany({
      where: {
        id: {
          in: [
            USER_OWNER,
            USER_ADMIN,
            USER_MEMBER,
            USER_OUTSIDER,
            USER_INACTIVE,
            USER_NONMEMBER,
            USER_WS3
          ]
        }
      }
    });
    await prisma.$disconnect();
  });

  function list(
    userId: string,
    workspaceId: string,
    overrides: Partial<Parameters<typeof listLibraryCatalog>[0]> = {}
  ) {
    return listLibraryCatalog(
      { userId, workspaceId, pageSize: 20, ...overrides },
      prisma
    );
  }

  it("shows active WORKSPACE resources to an active member and hides PRIVATE/TASK", async () => {
    const result = await list(USER_MEMBER, WS1);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const ids = result.rows.map((row) => row.resourceId);
    expect(ids).toContain(activeA.resourceId);
    expect(ids).toContain(activeB.resourceId);
    expect(ids).not.toContain(archived.resourceId);
    expect(ids).not.toContain(privateOwned.resourceId);
    expect(ids).not.toContain(taskScoped.resourceId);
    expect(ids).not.toContain(foreign.resourceId);
    expect(ids).not.toContain(archivedWorkspace.resourceId);
    expect(result.total).toBe(2);
    expect(result.hasAnyReadable).toBe(true);
  });

  it("never exposes another Workspace's resources", async () => {
    const outsider = await list(USER_OUTSIDER, WS2);
    expect(outsider.ok).toBe(true);
    if (!outsider.ok) return;
    expect(outsider.rows.map((row) => row.resourceId)).toEqual([foreign.resourceId]);

    // A member of WS1 using WS2 as the context has no membership there; the
    // service refuses before running any catalog query.
    expect(await list(USER_MEMBER, WS2)).toEqual({
      ok: false,
      reason: "WORKSPACE_INACCESSIBLE"
    });
  });

  it("denies listing without an active membership", async () => {
    expect(await list(USER_NONMEMBER, WS1)).toEqual({
      ok: false,
      reason: "WORKSPACE_INACCESSIBLE"
    });
    expect(await list(USER_INACTIVE, WS1)).toEqual({
      ok: false,
      reason: "WORKSPACE_INACCESSIBLE"
    });
  });

  it("keeps an archived resource readable through the archived shelf", async () => {
    const result = await list(USER_MEMBER, WS1, { shelf: "ARCHIVED" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows.map((row) => row.resourceId)).toEqual([archived.resourceId]);
    expect(result.rows[0]?.state).toBe("ARCHIVED");
  });

  it("supports an all-states list without exposing PRIVATE/TASK", async () => {
    const result = await list(USER_MEMBER, WS1, { shelf: "ALL" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const ids = result.rows.map((row) => row.resourceId);
    expect(ids).toContain(activeA.resourceId);
    expect(ids).toContain(activeB.resourceId);
    expect(ids).toContain(archived.resourceId);
    expect(ids).not.toContain(privateOwned.resourceId);
    expect(ids).not.toContain(taskScoped.resourceId);
  });

  it("searches readable titles and authors without leaking inaccessible matches", async () => {
    const byTitle = await list(USER_MEMBER, WS1, { query: "Distributed" });
    expect(byTitle.ok).toBe(true);
    if (!byTitle.ok) return;
    expect(byTitle.rows.map((row) => row.resourceId)).toEqual([activeB.resourceId]);

    const byAuthor = await list(USER_MEMBER, WS1, { query: "Grace" });
    expect(byAuthor.ok).toBe(true);
    if (!byAuthor.ok) return;
    expect(byAuthor.rows.map((row) => row.resourceId)).toEqual([activeB.resourceId]);

    for (const query of ["Private Ledger", "Private Author", "Task Scoped", "Foreign Workspace"]) {
      const denied = await list(USER_MEMBER, WS1, { query });
      expect(denied.ok).toBe(true);
      if (!denied.ok) return;
      expect(denied.rows).toEqual([]);
      expect(denied.total).toBe(0);
    }
  });

  it("does not include inaccessible resources in counts or facets", async () => {
    const result = await list(USER_MEMBER, WS1);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.categoryFacets).toEqual([{ value: "PAPER", count: 2 }]);
    expect(result.stateFacets).toEqual([
      { value: "ACTIVE", count: 2 },
      { value: "ARCHIVED", count: 1 }
    ]);
    expect(result.sourceFacets.reduce((sum, facet) => sum + facet.count, 0)).toBe(2);
    expect(result.saverFacets.reduce((sum, facet) => sum + facet.count, 0)).toBe(2);
    expect(result.saverFacets.map((facet) => facet.id).sort()).toEqual(
      [USER_ADMIN, USER_MEMBER].sort()
    );
  });

  it("paginates deterministically and clamps an out-of-range page", async () => {
    const first = await list(USER_MEMBER, WS1, { pageSize: 1, page: 1 });
    const second = await list(USER_MEMBER, WS1, { pageSize: 1, page: 2 });
    const beyond = await list(USER_MEMBER, WS1, { pageSize: 1, page: 99 });
    expect(first.ok && second.ok && beyond.ok).toBe(true);
    if (!first.ok || !second.ok || !beyond.ok) return;

    expect(first.total).toBe(2);
    expect(first.pageCount).toBe(2);
    expect(first.rows).toHaveLength(1);
    expect(second.rows).toHaveLength(1);
    expect(first.rows[0]?.resourceId).not.toBe(second.rows[0]?.resourceId);
    expect(beyond.page).toBe(2);
    expect(beyond.rows.map((row) => row.resourceId)).toEqual(
      second.rows.map((row) => row.resourceId)
    );
  });

  it("opens an authorized WORKSPACE resource and rejects every other kind identically", async () => {
    const allowed = await resolveLibraryCatalogResource(
      { userId: USER_MEMBER, workspaceId: WS1, resourceId: activeA.resourceId },
      prisma
    );
    expect(allowed).toEqual({
      ok: true,
      resourceId: activeA.resourceId,
      paperId: activeA.paperId
    });

    const archivedRead = await resolveLibraryCatalogResource(
      { userId: USER_MEMBER, workspaceId: WS1, resourceId: archived.resourceId },
      prisma
    );
    expect(archivedRead.ok).toBe(true);

    const denials = await Promise.all([
      resolveLibraryCatalogResource(
        { userId: USER_MEMBER, workspaceId: WS1, resourceId: privateOwned.resourceId },
        prisma
      ),
      resolveLibraryCatalogResource(
        { userId: USER_MEMBER, workspaceId: WS1, resourceId: taskScoped.resourceId },
        prisma
      ),
      resolveLibraryCatalogResource(
        { userId: USER_MEMBER, workspaceId: WS1, resourceId: foreign.resourceId },
        prisma
      ),
      resolveLibraryCatalogResource(
        { userId: USER_MEMBER, workspaceId: WS1, resourceId: `${run}-unknown` },
        prisma
      ),
      resolveLibraryCatalogResource(
        { userId: USER_NONMEMBER, workspaceId: WS1, resourceId: activeA.resourceId },
        prisma
      )
    ]);
    for (const denial of denials) {
      expect(denial).toMatchObject({
        ok: false,
        status: 404,
        reason: "NOT_FOUND",
        message: "Library resource not found"
      });
      expect(denial).not.toHaveProperty("paperId");
    }
  });

  it("keeps an archived Workspace readable for browsing", async () => {
    const result = await list(USER_WS3, WS3_ARCHIVED);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows.map((row) => row.resourceId)).toEqual([archivedWorkspace.resourceId]);
  });
});
