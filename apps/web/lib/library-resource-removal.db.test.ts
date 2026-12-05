import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { removeLibraryResource } from "./library-resource-management";
import { listLibraryCatalog } from "./library-catalog";
import { resolveLibraryResourceAccess } from "./library-access";

/**
 * Research Library document removal — real-PostgreSQL acceptance tests.
 *
 * Removal is the reversible L1a-07 soft retirement, so the invariants to prove
 * are: the resource leaves the default Library shelf, the global Paper and
 * WorkspacePaper survive, every dependent row (bytes metadata, Document,
 * readings, Task/Project references, deliverables) is retained, other
 * Workspaces and other users' private rows are untouched, and authorization
 * fails closed. No storage object is deleted by the service.
 *
 * Set LIBRARY_REMOVAL_TEST_DATABASE_URL to a disposable PostgreSQL database
 * whose name contains "test". The suite is skipped otherwise.
 */
const databaseUrl = process.env.LIBRARY_REMOVAL_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive removal tests against "${databaseName}": the database name must contain "test".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("LIBRARY_REMOVAL_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const run = `lib-removal-${Date.now()}`;
const WS1 = `${run}-ws-1`;
const WS2 = `${run}-ws-2`;
const WS_ARCHIVED = `${run}-ws-archived`;
const USER_WS_OWNER = `${run}-ws-owner`;
const USER_ADMIN = `${run}-admin`;
const USER_OWNER = `${run}-owner`;
const USER_MEMBER = `${run}-member`;
const USER_OUTSIDER = `${run}-outsider`;

let prisma: PrismaClient;

interface Fixture {
  resourceId: string;
  paperId: string;
}

async function createPaper(label: string) {
  return prisma.paper.create({
    data: {
      title: `Library removal ${label} ${run}`,
      abstract: `Abstract ${label}`,
      authors: ["Removal Author"],
      source: "manual",
      sourceId: `${run}-${label}-${Math.random().toString(36).slice(2)}`
    }
  });
}

async function createResource(input: {
  workspaceId: string;
  paperId?: string;
  ownerId: string | null;
  ownerName: string;
  accessScope: "WORKSPACE" | "PRIVATE" | "TASK_PARTICIPANTS";
  label: string;
  state?: "ACTIVE" | "ARCHIVED";
}): Promise<Fixture> {
  const paperId = input.paperId ?? (await createPaper(input.label)).id;
  if (!input.paperId) {
    await prisma.workspacePaper.create({
      data: {
        workspaceId: input.workspaceId,
        paperId,
        importedById: input.ownerId,
        state: input.state === "ARCHIVED" ? "archived" : "visible"
      }
    });
  }
  const resource = await prisma.libraryResource.create({
    data: {
      workspaceId: input.workspaceId,
      paperId,
      category: "PAPER",
      title: `Resource ${input.label}`,
      description: `Description ${input.label}`,
      ownerId: input.ownerId,
      ownerNameSnapshot: input.ownerName,
      accessScope: input.accessScope,
      state: input.state ?? "ACTIVE",
      archivedAt: input.state === "ARCHIVED" ? new Date("2026-12-02T12:00:00.000Z") : null
    }
  });
  return { resourceId: resource.id, paperId };
}

async function addDependents(fixture: Fixture, ownerId: string, workspaceId = WS1) {
  await prisma.paperFile.create({
    data: {
      paperId: fixture.paperId,
      ownerWorkspaceId: workspaceId,
      objectKey: `workspaces/${workspaceId}/papers/${fixture.paperId}/files/removal.pdf`,
      fileName: "removal.pdf",
      contentType: "application/pdf",
      byteLength: 256,
      sha256: `${run}-${fixture.paperId}`,
      status: "ready"
    }
  });
  await prisma.document.create({ data: { workspaceId, paperId: fixture.paperId } });
  await prisma.readingStateRecord.create({
    data: { workspaceId, paperId: fixture.paperId, userId: ownerId, state: "reading" }
  });
  await prisma.annotation.create({
    data: {
      workspaceId,
      paperId: fixture.paperId,
      authorId: ownerId,
      type: "highlight",
      pageNumber: 1,
      position: { rects: [] },
      quotedText: "quoted"
    }
  });
  const project = await prisma.project.create({
    data: { workspaceId, name: `Removal Project ${run}`, createdById: ownerId }
  });
  await prisma.libraryResourceProject.create({
    data: {
      workspaceId,
      resourceId: fixture.resourceId,
      projectId: project.id,
      createdById: ownerId,
      createdByNameSnapshot: "Owner"
    }
  });
  const task = await prisma.researchTask.create({
    data: {
      workspaceId,
      title: `Removal Task ${run}`,
      createdById: ownerId,
      createdByNameSnapshot: "Owner"
    }
  });
  await prisma.libraryResourceTask.create({
    data: {
      workspaceId,
      resourceId: fixture.resourceId,
      taskId: task.id,
      createdById: ownerId,
      createdByNameSnapshot: "Owner"
    }
  });
  await prisma.taskDeliverable.create({
    data: {
      workspaceId,
      taskId: task.id,
      kind: "PAPER",
      paperId: fixture.paperId,
      submittedById: ownerId,
      submittedByNameSnapshot: "Owner"
    }
  });
  return { projectId: project.id, taskId: task.id };
}

function remove(userId: string, resourceId: string, workspaceId = WS1, confirm = true) {
  return removeLibraryResource({ userId, workspaceId, resourceId, confirm }, prisma);
}

async function counts(fixture: Fixture, workspaceId = WS1) {
  return {
    paper: await prisma.paper.count({ where: { id: fixture.paperId } }),
    workspacePaper: await prisma.workspacePaper.count({
      where: { workspaceId, paperId: fixture.paperId }
    }),
    file: await prisma.paperFile.count({
      where: { ownerWorkspaceId: workspaceId, paperId: fixture.paperId }
    }),
    document: await prisma.document.count({ where: { workspaceId, paperId: fixture.paperId } }),
    reading: await prisma.readingStateRecord.count({
      where: { workspaceId, paperId: fixture.paperId }
    }),
    annotation: await prisma.annotation.count({ where: { workspaceId, paperId: fixture.paperId } }),
    taskRef: await prisma.libraryResourceTask.count({
      where: { workspaceId, resourceId: fixture.resourceId }
    }),
    projectRef: await prisma.libraryResourceProject.count({
      where: { workspaceId, resourceId: fixture.resourceId }
    }),
    deliverable: await prisma.taskDeliverable.count({
      where: { workspaceId, paperId: fixture.paperId }
    })
  };
}

async function resourceState(resourceId: string) {
  return (await prisma.libraryResource.findUniqueOrThrow({ where: { id: resourceId } })).state;
}

async function workspacePaperState(workspaceId: string, paperId: string) {
  return (
    await prisma.workspacePaper.findUniqueOrThrow({
      where: { workspaceId_paperId: { workspaceId, paperId } }
    })
  ).state;
}

async function auditCount(resourceId: string) {
  return prisma.auditEvent.count({
    where: { workspaceId: WS1, action: "LIBRARY_RESOURCE_ARCHIVED", targetId: resourceId }
  });
}

describeDb("Research Library document removal (real PostgreSQL)", () => {
  let owned: Fixture;
  let adminTarget: Fixture;
  let foreign: Fixture;
  let privateOwned: Fixture;
  let privateOther: Fixture;
  let taskScoped: Fixture;
  let archivedWorkspace: Fixture;
  let sharedPaperWs1: Fixture;
  let sharedPaperWs2: Fixture;
  let ownerTarget: Fixture;
  let confirmTarget: Fixture;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });

    await prisma.user.createMany({
      data: [
        { id: USER_WS_OWNER, email: `${USER_WS_OWNER}@example.test`, name: "Workspace Owner", passwordHash: "test" },
        { id: USER_ADMIN, email: `${USER_ADMIN}@example.test`, name: "Workspace Admin", passwordHash: "test" },
        { id: USER_OWNER, email: `${USER_OWNER}@example.test`, name: "Resource Owner", passwordHash: "test" },
        { id: USER_MEMBER, email: `${USER_MEMBER}@example.test`, name: "Plain Member", passwordHash: "test" },
        { id: USER_OUTSIDER, email: `${USER_OUTSIDER}@example.test`, name: "Outsider", passwordHash: "test" }
      ]
    });
    await prisma.workspace.createMany({
      data: [
        { id: WS1, name: "Removal Workspace One", status: "ACTIVE" },
        { id: WS2, name: "Removal Workspace Two", status: "ACTIVE" },
        { id: WS_ARCHIVED, name: "Removal Archived Workspace", status: "ARCHIVED" }
      ]
    });
    await prisma.workspaceMembership.createMany({
      data: [
        { workspaceId: WS1, userId: USER_WS_OWNER, role: "owner" },
        { workspaceId: WS1, userId: USER_ADMIN, role: "admin" },
        { workspaceId: WS1, userId: USER_OWNER, role: "member" },
        { workspaceId: WS1, userId: USER_MEMBER, role: "member" },
        { workspaceId: WS2, userId: USER_OUTSIDER, role: "owner" },
        { workspaceId: WS_ARCHIVED, userId: USER_WS_OWNER, role: "owner" }
      ]
    });

    owned = await createResource({
      workspaceId: WS1,
      ownerId: USER_OWNER,
      ownerName: "Resource Owner",
      accessScope: "WORKSPACE",
      label: "owned"
    });
    await addDependents(owned, USER_OWNER);

    adminTarget = await createResource({
      workspaceId: WS1,
      ownerId: USER_OWNER,
      ownerName: "Resource Owner",
      accessScope: "WORKSPACE",
      label: "admin-target"
    });

    foreign = await createResource({
      workspaceId: WS2,
      ownerId: USER_OUTSIDER,
      ownerName: "Outsider",
      accessScope: "WORKSPACE",
      label: "foreign"
    });

    privateOwned = await createResource({
      workspaceId: WS1,
      ownerId: USER_OWNER,
      ownerName: "Resource Owner",
      accessScope: "PRIVATE",
      label: "private-owned"
    });
    privateOther = await createResource({
      workspaceId: WS1,
      ownerId: USER_MEMBER,
      ownerName: "Plain Member",
      accessScope: "PRIVATE",
      label: "private-other"
    });
    taskScoped = await createResource({
      workspaceId: WS1,
      ownerId: USER_OWNER,
      ownerName: "Resource Owner",
      accessScope: "TASK_PARTICIPANTS",
      label: "task"
    });
    archivedWorkspace = await createResource({
      workspaceId: WS_ARCHIVED,
      ownerId: USER_WS_OWNER,
      ownerName: "Workspace Owner",
      accessScope: "WORKSPACE",
      label: "archived-workspace"
    });

    // One global Paper associated with two Workspaces: removing it from WS1 must
    // not touch the WS2 association or its catalog row.
    const sharedPaper = await createPaper("shared");
    await prisma.workspacePaper.createMany({
      data: [
        { workspaceId: WS1, paperId: sharedPaper.id, importedById: USER_OWNER, state: "visible" },
        { workspaceId: WS2, paperId: sharedPaper.id, importedById: USER_OUTSIDER, state: "visible" }
      ]
    });
    const ws1Resource = await prisma.libraryResource.create({
      data: {
        workspaceId: WS1,
        paperId: sharedPaper.id,
        category: "PAPER",
        title: "Shared paper WS1",
        ownerId: USER_OWNER,
        ownerNameSnapshot: "Resource Owner",
        accessScope: "WORKSPACE"
      }
    });
    const ws2Resource = await prisma.libraryResource.create({
      data: {
        workspaceId: WS2,
        paperId: sharedPaper.id,
        category: "PAPER",
        title: "Shared paper WS2",
        ownerId: USER_OUTSIDER,
        ownerNameSnapshot: "Outsider",
        accessScope: "WORKSPACE"
      }
    });
    sharedPaperWs1 = { resourceId: ws1Resource.id, paperId: sharedPaper.id };
    sharedPaperWs2 = { resourceId: ws2Resource.id, paperId: sharedPaper.id };

    ownerTarget = await createResource({
      workspaceId: WS1,
      ownerId: USER_WS_OWNER,
      ownerName: "Workspace Owner",
      accessScope: "WORKSPACE",
      label: "owner-target"
    });

    confirmTarget = await createResource({
      workspaceId: WS1,
      ownerId: USER_OWNER,
      ownerName: "Resource Owner",
      accessScope: "WORKSPACE",
      label: "confirm-target"
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.workspace.deleteMany({ where: { id: { in: [WS1, WS2, WS_ARCHIVED] } } });
    await prisma.paper.deleteMany({ where: { sourceId: { startsWith: run } } });
    await prisma.user.deleteMany({
      where: {
        id: { in: [USER_WS_OWNER, USER_ADMIN, USER_OWNER, USER_MEMBER, USER_OUTSIDER] }
      }
    });
    await prisma.$disconnect();
  });

  it("removes from the active Library shelf while retaining every dependent record", async () => {
    const before = await counts(owned);

    const view = await remove(USER_OWNER, owned.resourceId);

    expect(view.state).toBe("ARCHIVED");
    expect(view.archivedAt).toBeInstanceOf(Date);
    expect(view.canRestore).toBe(true);
    expect(view.accessScope).toBe("WORKSPACE");
    expect(view.ownerId).toBe(USER_OWNER);

    expect(await resourceState(owned.resourceId)).toBe("ARCHIVED");
    expect(await workspacePaperState(WS1, owned.paperId)).toBe("archived");
    expect(await counts(owned)).toEqual(before);
    expect(before.paper).toBe(1);
    expect(before.workspacePaper).toBe(1);
    expect(before.file).toBe(1);
    expect(before.document).toBe(1);
    expect(before.taskRef).toBe(1);
    expect(before.projectRef).toBe(1);
    expect(before.deliverable).toBe(1);

    // The intended catalog entry is no longer in the default ACTIVE shelf.
    const active = await listLibraryCatalog({ userId: USER_OWNER, workspaceId: WS1 }, prisma);
    expect(active.ok).toBe(true);
    if (active.ok) {
      expect(active.rows.some((row) => row.resourceId === owned.resourceId)).toBe(false);
    }
    const archived = await listLibraryCatalog(
      { userId: USER_OWNER, workspaceId: WS1, shelf: "ARCHIVED" },
      prisma
    );
    expect(archived.ok).toBe(true);
    if (archived.ok) {
      expect(archived.rows.some((row) => row.resourceId === owned.resourceId)).toBe(true);
    }

    expect(await auditCount(owned.resourceId)).toBe(1);
    const audit = await prisma.auditEvent.findFirstOrThrow({
      where: { workspaceId: WS1, action: "LIBRARY_RESOURCE_ARCHIVED", targetId: owned.resourceId }
    });
    expect(audit.metadata).toMatchObject({
      resourceId: owned.resourceId,
      paperId: owned.paperId,
      fromState: "ACTIVE",
      toState: "ARCHIVED",
      workspacePaperState: "archived",
      confirmed: true
    });
  });

  it("is idempotent: repeating removal keeps the row archived and writes no second audit row", async () => {
    await remove(USER_WS_OWNER, adminTarget.resourceId);
    const audits = await auditCount(adminTarget.resourceId);
    const again = await remove(USER_WS_OWNER, adminTarget.resourceId);
    expect(again.state).toBe("ARCHIVED");
    expect(await auditCount(adminTarget.resourceId)).toBe(audits);
    expect(await workspacePaperState(WS1, adminTarget.paperId)).toBe("archived");
  });

  it("denies a plain non-owner member while leaving the resource intact", async () => {
    const before = await counts(ownerTarget, WS1);
    await expect(remove(USER_MEMBER, ownerTarget.resourceId)).rejects.toMatchObject({
      status: 403,
      code: "FORBIDDEN"
    });
    expect(await resourceState(ownerTarget.resourceId)).toBe("ACTIVE");
    expect(await workspacePaperState(WS1, ownerTarget.paperId)).toBe("visible");
    expect(await counts(ownerTarget, WS1)).toEqual(before);
  });

  it("allows a Workspace OWNER/ADMIN to remove another member's Workspace resource", async () => {
    const view = await remove(USER_ADMIN, ownerTarget.resourceId);
    expect(view.state).toBe("ARCHIVED");
    expect(await resourceState(ownerTarget.resourceId)).toBe("ARCHIVED");
  });

  it("requires explicit confirmation and writes no audit row on refusal", async () => {
    await expect(remove(USER_OWNER, confirmTarget.resourceId, WS1, false)).rejects.toMatchObject({
      status: 400,
      code: "CONFIRMATION_REQUIRED"
    });
    expect(await resourceState(confirmTarget.resourceId)).toBe("ACTIVE");
    expect(await workspacePaperState(WS1, confirmTarget.paperId)).toBe("visible");
    expect(await auditCount(confirmTarget.resourceId)).toBe(0);
  });

  it("rejects cross-Workspace ids and missing resources without leaking existence", async () => {
    await expect(remove(USER_OWNER, foreign.resourceId, WS1)).rejects.toMatchObject({
      status: 404,
      code: "NOT_FOUND"
    });
    await expect(remove(USER_MEMBER, foreign.resourceId, WS2)).rejects.toMatchObject({
      status: 404,
      code: "NOT_FOUND"
    });
    await expect(remove(USER_OWNER, `${run}-missing-resource`, WS1)).rejects.toMatchObject({
      status: 404,
      code: "NOT_FOUND"
    });
    expect(await resourceState(foreign.resourceId)).toBe("ACTIVE");
  });

  it("keeps another Workspace's association intact when the global Paper is removed here", async () => {
    await remove(USER_OWNER, sharedPaperWs1.resourceId);
    expect(await resourceState(sharedPaperWs1.resourceId)).toBe("ARCHIVED");
    expect(await workspacePaperState(WS1, sharedPaperWs1.paperId)).toBe("archived");

    expect(await resourceState(sharedPaperWs2.resourceId)).toBe("ACTIVE");
    expect(await workspacePaperState(WS2, sharedPaperWs2.paperId)).toBe("visible");
    expect(await prisma.paper.count({ where: { id: sharedPaperWs1.paperId } })).toBe(1);
  });

  it("keeps PRIVATE and TASK_PARTICIPANTS outside the enabled removal surface", async () => {
    // Even the owner of a PRIVATE row cannot remove it through the L1a
    // WORKSPACE management surface; the row is treated as not found, so there
    // is no existence oracle.
    await expect(remove(USER_OWNER, privateOwned.resourceId)).rejects.toMatchObject({
      status: 404,
      code: "NOT_FOUND"
    });
    await expect(remove(USER_OWNER, privateOther.resourceId)).rejects.toMatchObject({
      status: 404,
      code: "NOT_FOUND"
    });
    await expect(remove(USER_OWNER, taskScoped.resourceId)).rejects.toMatchObject({
      status: 404,
      code: "NOT_FOUND"
    });

    expect(await resourceState(privateOwned.resourceId)).toBe("ACTIVE");
    expect(await resourceState(privateOther.resourceId)).toBe("ACTIVE");
    expect(await resourceState(taskScoped.resourceId)).toBe("ACTIVE");
  });

  it("does not let a user remove another user's private Library entry", async () => {
    await expect(remove(USER_WS_OWNER, privateOther.resourceId)).rejects.toMatchObject({
      status: 404,
      code: "NOT_FOUND"
    });
    const row = await prisma.libraryResource.findUniqueOrThrow({
      where: { id: privateOther.resourceId }
    });
    expect(row.state).toBe("ACTIVE");
    expect(row.ownerId).toBe(USER_MEMBER);
    expect(row.accessScope).toBe("PRIVATE");
  });

  it("rejects removal in an archived Workspace and leaves the resource active", async () => {
    await expect(
      remove(USER_WS_OWNER, archivedWorkspace.resourceId, WS_ARCHIVED)
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
    expect(await resourceState(archivedWorkspace.resourceId)).toBe("ACTIVE");
  });

  it("keeps the archived row readable under the existing scope policy", async () => {
    const access = await resolveLibraryResourceAccess(
      {
        userId: USER_OWNER,
        workspaceId: WS1,
        resourceId: owned.resourceId,
        action: "read"
      },
      prisma
    );
    expect(access.ok).toBe(true);
    if (access.ok) {
      expect(access.permissions.read).toBe(true);
      expect(access.permissions.restore).toBe(true);
      expect(access.permissions.archive).toBe(false);
      expect(access.permissions.editDescription).toBe(false);
    }
  });
});
