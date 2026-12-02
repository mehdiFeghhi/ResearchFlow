import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  archiveLibraryResource,
  getLibraryResourceManagementView,
  restoreLibraryResource
} from "./library-resource-management";
import { resolveLibraryResourceAccess } from "./library-access";

/**
 * L1a-07 real-PostgreSQL lifecycle tests: reversible archive/restore,
 * WorkspacePaper synchronization, audit, idempotency, authorization and the
 * preservation of references, files and document rows.
 */
const databaseUrl = process.env.L1A07_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|l1a07/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive L1a-07 tests against "${databaseName}": the database name must contain "test" or "l1a07".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("L1A07_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const run = `l1a07-${Date.now()}`;
const WS1 = `${run}-ws-1`;
const WS2 = `${run}-ws-2`;
const WS_ARCHIVED = `${run}-ws-archived`;
const USER_OWNER = `${run}-ws-owner`;
const USER_ADMIN = `${run}-admin`;
const USER_MEMBER = `${run}-member`;
const USER_OUTSIDER = `${run}-outsider`;

let prisma: PrismaClient;

interface Fixture {
  resourceId: string;
  paperId: string;
}

async function createResource(input: {
  workspaceId: string;
  ownerId: string | null;
  ownerName: string;
  accessScope: "WORKSPACE" | "PRIVATE" | "TASK_PARTICIPANTS";
  label: string;
  state?: "ACTIVE" | "ARCHIVED";
}): Promise<Fixture> {
  const paper = await prisma.paper.create({
    data: {
      title: `L1a07 ${input.label} ${run}`,
      abstract: `Abstract ${input.label}`,
      authors: ["L1a-07 Author"],
      source: "manual",
      sourceId: `${run}-${input.label}`
    }
  });
  await prisma.workspacePaper.create({
    data: {
      workspaceId: input.workspaceId,
      paperId: paper.id,
      importedById: input.ownerId,
      state: input.state === "ARCHIVED" ? "archived" : "visible"
    }
  });
  const resource = await prisma.libraryResource.create({
    data: {
      workspaceId: input.workspaceId,
      paperId: paper.id,
      category: "PAPER",
      title: paper.title,
      description: `Description ${input.label}`,
      ownerId: input.ownerId,
      ownerNameSnapshot: input.ownerName,
      accessScope: input.accessScope,
      state: input.state ?? "ACTIVE",
      archivedAt: input.state === "ARCHIVED" ? new Date("2026-12-01T12:00:00.000Z") : null
    }
  });
  return { resourceId: resource.id, paperId: paper.id };
}

async function addDependents(fixture: Fixture, ownerId: string) {
  await prisma.paperFile.create({
    data: {
      paperId: fixture.paperId,
      ownerWorkspaceId: WS1,
      objectKey: `workspaces/${WS1}/papers/${fixture.paperId}/l1a07.pdf`,
      fileName: "l1a07.pdf",
      contentType: "application/pdf",
      byteLength: 128,
      sha256: `${run}-sha`,
      status: "ready"
    }
  });
  await prisma.document.create({ data: { workspaceId: WS1, paperId: fixture.paperId } });
  await prisma.readingStateRecord.create({
    data: { workspaceId: WS1, paperId: fixture.paperId, userId: ownerId, state: "reading" }
  });
  const project = await prisma.project.create({
    data: { workspaceId: WS1, name: `L1a07 Project ${run}`, createdById: ownerId }
  });
  await prisma.libraryResourceProject.create({
    data: {
      workspaceId: WS1,
      resourceId: fixture.resourceId,
      projectId: project.id,
      createdById: ownerId,
      createdByNameSnapshot: "Owner"
    }
  });
  const task = await prisma.researchTask.create({
    data: {
      workspaceId: WS1,
      title: `L1a07 Task ${run}`,
      createdById: ownerId,
      createdByNameSnapshot: "Owner"
    }
  });
  await prisma.libraryResourceTask.create({
    data: {
      workspaceId: WS1,
      resourceId: fixture.resourceId,
      taskId: task.id,
      createdById: ownerId,
      createdByNameSnapshot: "Owner"
    }
  });
}

function auditRows(resourceId: string, action: string) {
  return prisma.auditEvent.findMany({
    where: { workspaceId: WS1, action: action as never, targetId: resourceId },
    orderBy: { createdAt: "asc" }
  });
}

describeDb("L1a-07 Library lifecycle real-PostgreSQL", () => {
  let owned: Fixture;
  let adminTarget: Fixture;
  let unowned: Fixture;
  let privateOwned: Fixture;
  let taskScoped: Fixture;
  let foreign: Fixture;
  let archivedWorkspaceResource: Fixture;
  let archivedSeed: Fixture;
  let ownerTarget: Fixture;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });

    await prisma.user.createMany({
      data: [
        { id: USER_OWNER, email: `${USER_OWNER}@example.test`, name: "Workspace Owner", passwordHash: "test" },
        { id: USER_ADMIN, email: `${USER_ADMIN}@example.test`, name: "Workspace Admin", passwordHash: "test" },
        { id: USER_MEMBER, email: `${USER_MEMBER}@example.test`, name: "Plain Member", passwordHash: "test" },
        { id: USER_OUTSIDER, email: `${USER_OUTSIDER}@example.test`, name: "Outsider", passwordHash: "test" }
      ]
    });
    await prisma.workspace.createMany({
      data: [
        { id: WS1, name: "L1a07 Workspace One", status: "ACTIVE" },
        { id: WS2, name: "L1a07 Workspace Two", status: "ACTIVE" },
        { id: WS_ARCHIVED, name: "L1a07 Archived Workspace", status: "ARCHIVED" }
      ]
    });
    await prisma.workspaceMembership.createMany({
      data: [
        { workspaceId: WS1, userId: USER_OWNER, role: "owner" },
        { workspaceId: WS1, userId: USER_ADMIN, role: "admin" },
        { workspaceId: WS1, userId: USER_MEMBER, role: "member" },
        { workspaceId: WS2, userId: USER_OUTSIDER, role: "owner" },
        { workspaceId: WS_ARCHIVED, userId: USER_OWNER, role: "owner" }
      ]
    });

    owned = await createResource({
      workspaceId: WS1,
      ownerId: USER_MEMBER,
      ownerName: "Plain Member",
      accessScope: "WORKSPACE",
      label: "owned"
    });
    await addDependents(owned, USER_MEMBER);
    adminTarget = await createResource({
      workspaceId: WS1,
      ownerId: USER_MEMBER,
      ownerName: "Plain Member",
      accessScope: "WORKSPACE",
      label: "admin-target"
    });
    unowned = await createResource({
      workspaceId: WS1,
      ownerId: null,
      ownerName: "Unassigned",
      accessScope: "WORKSPACE",
      label: "unowned"
    });
    privateOwned = await createResource({
      workspaceId: WS1,
      ownerId: USER_MEMBER,
      ownerName: "Plain Member",
      accessScope: "PRIVATE",
      label: "private"
    });
    taskScoped = await createResource({
      workspaceId: WS1,
      ownerId: USER_MEMBER,
      ownerName: "Plain Member",
      accessScope: "TASK_PARTICIPANTS",
      label: "task"
    });
    foreign = await createResource({
      workspaceId: WS2,
      ownerId: USER_OUTSIDER,
      ownerName: "Outsider",
      accessScope: "WORKSPACE",
      label: "foreign"
    });
    archivedWorkspaceResource = await createResource({
      workspaceId: WS_ARCHIVED,
      ownerId: USER_OWNER,
      ownerName: "Workspace Owner",
      accessScope: "WORKSPACE",
      label: "archived-workspace"
    });
    archivedSeed = await createResource({
      workspaceId: WS1,
      ownerId: USER_MEMBER,
      ownerName: "Plain Member",
      accessScope: "WORKSPACE",
      label: "archived-seed",
      state: "ARCHIVED"
    });
    ownerTarget = await createResource({
      workspaceId: WS1,
      ownerId: USER_OWNER,
      ownerName: "Workspace Owner",
      accessScope: "WORKSPACE",
      label: "owner-target"
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.workspace.deleteMany({ where: { id: { in: [WS1, WS2, WS_ARCHIVED] } } });
    await prisma.paper.deleteMany({ where: { sourceId: { startsWith: run } } });
    await prisma.user.deleteMany({
      where: { id: { in: [USER_OWNER, USER_ADMIN, USER_MEMBER, USER_OUTSIDER] } }
    });
    await prisma.$disconnect();
  });

  function lifecycle(
    userId: string,
    resourceId: string,
    action: "archive" | "restore",
    confirm = true
  ) {
    return action === "archive"
      ? archiveLibraryResource({ userId, workspaceId: WS1, resourceId, confirm }, prisma)
      : restoreLibraryResource({ userId, workspaceId: WS1, resourceId, confirm }, prisma);
  }

  it("archives transactionally, synchronizes WorkspacePaper, and preserves every dependent record", async () => {
    const beforeResource = await prisma.libraryResource.findUniqueOrThrow({
      where: { id: owned.resourceId }
    });
    const before = {
      paper: await prisma.paper.count({ where: { id: owned.paperId } }),
      workspacePaper: await prisma.workspacePaper.count({
        where: { workspaceId: WS1, paperId: owned.paperId }
      }),
      file: await prisma.paperFile.count({ where: { paperId: owned.paperId } }),
      document: await prisma.document.count({ where: { workspaceId: WS1, paperId: owned.paperId } }),
      readingState: await prisma.readingStateRecord.count({
        where: { workspaceId: WS1, paperId: owned.paperId }
      }),
      taskRef: await prisma.libraryResourceTask.count({
        where: { workspaceId: WS1, resourceId: owned.resourceId }
      }),
      projectRef: await prisma.libraryResourceProject.count({
        where: { workspaceId: WS1, resourceId: owned.resourceId }
      })
    };

    const archived = await lifecycle(USER_MEMBER, owned.resourceId, "archive");
    expect(archived.state).toBe("ARCHIVED");
    expect(archived.archivedAt).toBeInstanceOf(Date);
    expect(archived.canRestore).toBe(true);
    expect(archived.canArchive).toBe(false);

    const resource = await prisma.libraryResource.findUniqueOrThrow({
      where: { id: owned.resourceId }
    });
    expect(resource).toMatchObject({
      state: "ARCHIVED",
      accessScope: "WORKSPACE",
      ownerId: USER_MEMBER,
      ownerNameSnapshot: "Plain Member",
      description: beforeResource.description
    });
    expect(resource.archivedAt).toBeInstanceOf(Date);

    const wp = await prisma.workspacePaper.findUniqueOrThrow({
      where: { workspaceId_paperId: { workspaceId: WS1, paperId: owned.paperId } }
    });
    expect(wp.state).toBe("archived");

    const after = {
      paper: await prisma.paper.count({ where: { id: owned.paperId } }),
      workspacePaper: await prisma.workspacePaper.count({
        where: { workspaceId: WS1, paperId: owned.paperId }
      }),
      file: await prisma.paperFile.count({ where: { paperId: owned.paperId } }),
      document: await prisma.document.count({ where: { workspaceId: WS1, paperId: owned.paperId } }),
      readingState: await prisma.readingStateRecord.count({
        where: { workspaceId: WS1, paperId: owned.paperId }
      }),
      taskRef: await prisma.libraryResourceTask.count({
        where: { workspaceId: WS1, resourceId: owned.resourceId }
      }),
      projectRef: await prisma.libraryResourceProject.count({
        where: { workspaceId: WS1, resourceId: owned.resourceId }
      })
    };
    expect(after).toEqual(before);

    const audits = await auditRows(owned.resourceId, "LIBRARY_RESOURCE_ARCHIVED");
    expect(audits).toHaveLength(1);
    expect(audits[0]?.metadata).toMatchObject({
      resourceId: owned.resourceId,
      paperId: owned.paperId,
      fromState: "ACTIVE",
      toState: "ARCHIVED",
      workspacePaperState: "archived",
      confirmed: true
    });

    // Archived still readable according to scope, but read-only except restore.
    const access = await resolveLibraryResourceAccess(
      { userId: USER_MEMBER, workspaceId: WS1, resourceId: owned.resourceId, action: "read" },
      prisma
    );
    expect(access.ok).toBe(true);
    if (access.ok) {
      expect(access.permissions.read).toBe(true);
      expect(access.permissions.editDescription).toBe(false);
      expect(access.permissions.restore).toBe(true);
      expect(access.permissions.archive).toBe(false);
    }
  });

  it("restores transactionally, synchronizes WorkspacePaper and writes one audit row", async () => {
    await lifecycle(USER_MEMBER, owned.resourceId, "archive");
    const restored = await lifecycle(USER_MEMBER, owned.resourceId, "restore");
    expect(restored.state).toBe("ACTIVE");
    expect(restored.archivedAt).toBeNull();
    expect(restored.canArchive).toBe(true);

    const resource = await prisma.libraryResource.findUniqueOrThrow({
      where: { id: owned.resourceId }
    });
    expect(resource.state).toBe("ACTIVE");
    expect(resource.archivedAt).toBeNull();
    expect(resource.accessScope).toBe("WORKSPACE");
    const wp = await prisma.workspacePaper.findUniqueOrThrow({
      where: { workspaceId_paperId: { workspaceId: WS1, paperId: owned.paperId } }
    });
    expect(wp.state).toBe("visible");

    const audits = await auditRows(owned.resourceId, "LIBRARY_RESOURCE_RESTORED");
    expect(audits).toHaveLength(1);
    expect(audits[0]?.metadata).toMatchObject({
      fromState: "ARCHIVED",
      toState: "ACTIVE",
      workspacePaperState: "visible",
      archivedAt: null
    });
  });

  it("treats repeated archive/restore as deterministic no-ops without extra audit rows", async () => {
    const archiveOnce = await lifecycle(USER_MEMBER, adminTarget.resourceId, "archive");
    expect(archiveOnce.state).toBe("ARCHIVED");
    const archiveAgain = await lifecycle(USER_MEMBER, adminTarget.resourceId, "archive");
    expect(archiveAgain.state).toBe("ARCHIVED");
    expect(await auditRows(adminTarget.resourceId, "LIBRARY_RESOURCE_ARCHIVED")).toHaveLength(1);

    const restoreOnce = await lifecycle(USER_MEMBER, adminTarget.resourceId, "restore");
    expect(restoreOnce.state).toBe("ACTIVE");
    const restoreAgain = await lifecycle(USER_MEMBER, adminTarget.resourceId, "restore");
    expect(restoreAgain.state).toBe("ACTIVE");
    expect(await auditRows(adminTarget.resourceId, "LIBRARY_RESOURCE_RESTORED")).toHaveLength(1);
  });

  it("lets OWNER/ADMIN archive and restore a WORKSPACE resource, but denies a plain non-owner", async () => {
    await expect(lifecycle(USER_MEMBER, ownerTarget.resourceId, "archive")).rejects.toMatchObject({
      status: 403,
      code: "FORBIDDEN"
    });
    const archived = await lifecycle(USER_ADMIN, ownerTarget.resourceId, "archive");
    expect(archived.state).toBe("ARCHIVED");
    const restored = await lifecycle(USER_ADMIN, ownerTarget.resourceId, "restore");
    expect(restored.state).toBe("ACTIVE");
  });

  it("allows OWNER/ADMIN governance archive of an unowned WORKSPACE resource", async () => {
    const archived = await lifecycle(USER_ADMIN, unowned.resourceId, "archive");
    expect(archived.state).toBe("ARCHIVED");
    const restored = await lifecycle(USER_ADMIN, unowned.resourceId, "restore");
    expect(restored.state).toBe("ACTIVE");
  });

  it("requires explicit confirmation and writes no audit row on refusal", async () => {
    const before = await prisma.libraryResource.findUniqueOrThrow({
      where: { id: ownerTarget.resourceId }
    });
    const auditsBefore = await auditRows(ownerTarget.resourceId, "LIBRARY_RESOURCE_ARCHIVED");
    await expect(
      lifecycle(USER_ADMIN, ownerTarget.resourceId, "archive", false)
    ).rejects.toMatchObject({ status: 400, code: "CONFIRMATION_REQUIRED" });
    const after = await prisma.libraryResource.findUniqueOrThrow({
      where: { id: ownerTarget.resourceId }
    });
    expect(after.state).toBe(before.state);
    expect(after.updatedAt).toEqual(before.updatedAt);
    expect(
      await auditRows(ownerTarget.resourceId, "LIBRARY_RESOURCE_ARCHIVED")
    ).toHaveLength(auditsBefore.length);
  });

  it("denies non-members, cross-Workspace ids and archived-Workspace writes", async () => {
    await expect(
      archiveLibraryResource(
        { userId: USER_OUTSIDER, workspaceId: WS1, resourceId: owned.resourceId, confirm: true },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });

    await expect(
      archiveLibraryResource(
        { userId: USER_MEMBER, workspaceId: WS1, resourceId: foreign.resourceId, confirm: true },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });

    await expect(
      archiveLibraryResource(
        {
          userId: USER_OWNER,
          workspaceId: WS_ARCHIVED,
          resourceId: archivedWorkspaceResource.resourceId,
          confirm: true
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
    const archivedWorkspaceRow = await prisma.libraryResource.findUniqueOrThrow({
      where: { id: archivedWorkspaceResource.resourceId }
    });
    expect(archivedWorkspaceRow.state).toBe("ACTIVE");
  });

  it("keeps PRIVATE and TASK_PARTICIPANTS outside the lifecycle surface", async () => {
    for (const fixture of [privateOwned, taskScoped]) {
      await expect(lifecycle(USER_MEMBER, fixture.resourceId, "archive")).rejects.toMatchObject({
        status: 404,
        code: "NOT_FOUND"
      });
      const row = await prisma.libraryResource.findUniqueOrThrow({
        where: { id: fixture.resourceId }
      });
      expect(row.state).toBe("ACTIVE");
      expect(row.accessScope).toBe(
        fixture === privateOwned ? "PRIVATE" : "TASK_PARTICIPANTS"
      );
    }
  });

  it("preserves archived state and allows owner restore of a pre-existing archived resource", async () => {
    const view = await getLibraryResourceManagementView(
      { userId: USER_MEMBER, workspaceId: WS1, resourceId: archivedSeed.resourceId },
      prisma
    );
    expect(view.state).toBe("ARCHIVED");
    expect(view.canRestore).toBe(true);
    expect(view.canArchive).toBe(false);

    const restored = await lifecycle(USER_MEMBER, archivedSeed.resourceId, "restore");
    expect(restored.state).toBe("ACTIVE");
    const wp = await prisma.workspacePaper.findUniqueOrThrow({
      where: { workspaceId_paperId: { workspaceId: WS1, paperId: archivedSeed.paperId } }
    });
    expect(wp.state).toBe("visible");
  });
});
