import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  LibraryAccessError,
  libraryAccessErrorResponse,
  requireLibraryResourceAccess,
  resolveLibraryResourceAccess
} from "./library-access";

/**
 * L1a-03 real-PostgreSQL resolver tests. Skipped unless
 * L1A03_TEST_DATABASE_URL points at a disposable database containing "test"
 * or "l1a03".
 */
const databaseUrl = process.env.L1A03_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|l1a03/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive L1a-03 tests against "${databaseName}": the database name must contain "test" or "l1a03".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("L1A03_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) {
  assertDisposableDatabase(databaseUrl);
}

const describeDb = databaseUrl ? describe : describe.skip;
const run = `l1a03-${Date.now()}`;
const WS1 = `${run}-ws-1`;
const WS2 = `${run}-ws-2`;
const WS3 = `${run}-ws-3-archived`;
const USER_OWNER = `${run}-owner`;
const USER_ADMIN = `${run}-admin`;
const USER_MEMBER = `${run}-member`;
const USER_OUTSIDER = `${run}-outsider`;
const USER_INACTIVE = `${run}-inactive`;
const USER_NONMEMBER = `${run}-nonmember`;
const USER_WS3 = `${run}-ws3-owner`;
const USER_WS3_ADMIN = `${run}-ws3-admin`;

let prisma: PrismaClient;

interface ResourceFixture {
  id: string;
  paperId: string;
}

async function createResource(input: {
  workspaceId: string;
  ownerId: string | null;
  accessScope: "WORKSPACE" | "PRIVATE" | "TASK_PARTICIPANTS";
  state?: "ACTIVE" | "ARCHIVED";
  label: string;
}): Promise<ResourceFixture> {
  const paper = await prisma.paper.create({
    data: {
      title: `L1a03 ${input.label}`,
      abstract: `Abstract ${input.label}`,
      authors: [],
      source: "test",
      sourceId: `${run}-${input.label}`
    }
  });
  await prisma.workspacePaper.create({
    data: {
      workspaceId: input.workspaceId,
      paperId: paper.id,
      importedById: input.ownerId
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
  return { id: resource.id, paperId: paper.id };
}

describeDb("L1a-03 authoritative LibraryResource access resolver", () => {
  let workspaceOwnedByMember: ResourceFixture;
  let workspaceUnowned: ResourceFixture;
  let privateOwnedByMember: ResourceFixture;
  let privateNullOwner: ResourceFixture;
  let taskScoped: ResourceFixture;
  let workspaceWs2: ResourceFixture;
  let archivedResource: ResourceFixture;
  let archivedUnownedResource: ResourceFixture;
  let archivedWorkspaceResource: ResourceFixture;
  let archivedWorkspaceUnownedResource: ResourceFixture;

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
        { id: USER_WS3, email: `${USER_WS3}@example.test`, name: "Archived workspace owner", passwordHash: "test" },
        { id: USER_WS3_ADMIN, email: `${USER_WS3_ADMIN}@example.test`, name: "Archived workspace admin", passwordHash: "test" }
      ]
    });
    await prisma.workspace.createMany({
      data: [
        { id: WS1, name: "L1a03 workspace one", status: "ACTIVE" },
        { id: WS2, name: "L1a03 workspace two", status: "ACTIVE" },
        { id: WS3, name: "L1a03 archived workspace", status: "ARCHIVED" }
      ]
    });
    await prisma.workspaceMembership.createMany({
      data: [
        { workspaceId: WS1, userId: USER_OWNER, role: "owner" },
        { workspaceId: WS1, userId: USER_ADMIN, role: "admin" },
        { workspaceId: WS1, userId: USER_MEMBER, role: "member" },
        { workspaceId: WS1, userId: USER_INACTIVE, role: "member", status: "DISABLED" },
        { workspaceId: WS2, userId: USER_OUTSIDER, role: "owner" },
        { workspaceId: WS3, userId: USER_WS3, role: "owner" },
        { workspaceId: WS3, userId: USER_WS3_ADMIN, role: "admin" }
      ]
    });

    workspaceOwnedByMember = await createResource({
      workspaceId: WS1,
      ownerId: USER_MEMBER,
      accessScope: "WORKSPACE",
      label: "ws-owned-by-member"
    });
    workspaceUnowned = await createResource({
      workspaceId: WS1,
      ownerId: null,
      accessScope: "WORKSPACE",
      label: "ws-unowned"
    });
    privateOwnedByMember = await createResource({
      workspaceId: WS1,
      ownerId: USER_MEMBER,
      accessScope: "PRIVATE",
      label: "private-member"
    });
    privateNullOwner = await createResource({
      workspaceId: WS1,
      ownerId: null,
      accessScope: "PRIVATE",
      label: "private-null"
    });
    taskScoped = await createResource({
      workspaceId: WS1,
      ownerId: USER_MEMBER,
      accessScope: "TASK_PARTICIPANTS",
      label: "task-scoped"
    });
    workspaceWs2 = await createResource({
      workspaceId: WS2,
      ownerId: USER_OUTSIDER,
      accessScope: "WORKSPACE",
      label: "ws2-owned"
    });
    archivedResource = await createResource({
      workspaceId: WS1,
      ownerId: USER_MEMBER,
      accessScope: "WORKSPACE",
      state: "ARCHIVED",
      label: "archived-resource"
    });
    archivedUnownedResource = await createResource({
      workspaceId: WS1,
      ownerId: null,
      accessScope: "WORKSPACE",
      state: "ARCHIVED",
      label: "archived-unowned-resource"
    });
    archivedWorkspaceResource = await createResource({
      workspaceId: WS3,
      ownerId: USER_WS3,
      accessScope: "WORKSPACE",
      label: "archived-workspace-resource"
    });
    archivedWorkspaceUnownedResource = await createResource({
      workspaceId: WS3,
      ownerId: null,
      accessScope: "WORKSPACE",
      label: "archived-workspace-unowned-resource"
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.workspace.deleteMany({ where: { id: { in: [WS1, WS2, WS3] } } });
    await prisma.paper.deleteMany({ where: { source: "test", sourceId: { startsWith: run } } });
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
            USER_WS3,
            USER_WS3_ADMIN
          ]
        }
      }
    });
    await prisma.$disconnect();
  });

  function resolve(userId: string, workspaceId: string, resourceId: string, action?: Parameters<typeof resolveLibraryResourceAccess>[0]["action"]) {
    return resolveLibraryResourceAccess(
      { userId, workspaceId, resourceId, ...(action ? { action } : {}) },
      prisma
    );
  }

  it("allows an active Workspace member to read a WORKSPACE resource", async () => {
    const result = await resolve(USER_MEMBER, WS1, workspaceUnowned.id);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.resource.id).toBe(workspaceUnowned.id);
    expect(result.permissions.read).toBe(true);
    expect(result.permissions.editTopics).toBe(false);
    expect(result.permissions.editDescription).toBe(false);
  });

  it("hides a WORKSPACE resource from another Workspace, a non-member, and an inactive member", async () => {
    const foreignWorkspace = await resolve(USER_OUTSIDER, WS1, workspaceOwnedByMember.id);
    const wrongScope = await resolve(USER_OUTSIDER, WS2, workspaceOwnedByMember.id);
    const nonMember = await resolve(USER_NONMEMBER, WS1, workspaceOwnedByMember.id);
    const inactive = await resolve(USER_INACTIVE, WS1, workspaceOwnedByMember.id);

    expect(foreignWorkspace).toMatchObject({ ok: false, status: 404, reason: "NOT_FOUND" });
    expect(wrongScope).toMatchObject({ ok: false, status: 404, reason: "NOT_FOUND" });
    expect(nonMember).toMatchObject({ ok: false, status: 404, reason: "NOT_FOUND" });
    expect(inactive).toMatchObject({ ok: false, status: 404, reason: "NOT_FOUND" });
    expect(foreignWorkspace).not.toHaveProperty("resource");
  });

  it("does not reveal a cross-Workspace resource id", async () => {
    const result = await resolve(USER_MEMBER, WS1, workspaceWs2.id);
    expect(result).toMatchObject({ ok: false, status: 404, reason: "NOT_FOUND" });
    const other = await resolve(USER_OUTSIDER, WS2, workspaceOwnedByMember.id);
    expect(other).toMatchObject({ ok: false, status: 404, reason: "NOT_FOUND" });
    const own = await resolve(USER_OUTSIDER, WS2, workspaceWs2.id);
    expect(own.ok).toBe(true);
  });

  it("allows only the PRIVATE owner; OWNER and ADMIN do not override", async () => {
    const owner = await resolve(USER_MEMBER, WS1, privateOwnedByMember.id);
    expect(owner.ok).toBe(true);
    if (!owner.ok) return;
    expect(owner.permissions).toMatchObject({
      read: true,
      editDescription: true,
      editTopics: true,
      changeAccessScope: true,
      archive: true,
      transferOwner: true
    });

    const workspaceOwner = await resolve(USER_OWNER, WS1, privateOwnedByMember.id);
    const workspaceAdmin = await resolve(USER_ADMIN, WS1, privateOwnedByMember.id);
    const outsider = await resolve(USER_OUTSIDER, WS2, privateOwnedByMember.id);
    expect(workspaceOwner).toMatchObject({ ok: false, status: 404, reason: "NOT_FOUND" });
    expect(workspaceAdmin).toMatchObject({ ok: false, status: 404, reason: "NOT_FOUND" });
    expect(outsider).toMatchObject({ ok: false, status: 404, reason: "NOT_FOUND" });
  });

  it("fails closed for a null-owner PRIVATE resource", async () => {
    for (const user of [USER_OWNER, USER_ADMIN, USER_MEMBER]) {
      const result = await resolve(user, WS1, privateNullOwner.id);
      expect(result).toMatchObject({ ok: false, status: 404, reason: "NOT_FOUND" });
    }
  });

  it("always fails TASK_PARTICIPANTS closed in L1a", async () => {
    for (const user of [USER_OWNER, USER_ADMIN, USER_MEMBER]) {
      const result = await resolve(user, WS1, taskScoped.id);
      expect(result).toMatchObject({ ok: false, status: 404, reason: "NOT_FOUND" });
    }
  });

  it("keeps management within the approved WORKSPACE/PRIVATE matrix", async () => {
    const ownerDescription = await resolve(USER_MEMBER, WS1, workspaceOwnedByMember.id, "editDescription");
    const ownerScope = await resolve(USER_MEMBER, WS1, workspaceOwnedByMember.id, "changeAccessScope");
    const ownerTransfer = await resolve(USER_MEMBER, WS1, workspaceOwnedByMember.id, "transferOwner");
    expect(ownerDescription.ok).toBe(true);
    expect(ownerScope.ok).toBe(true);
    expect(ownerTransfer.ok).toBe(true);

    const adminDescription = await resolve(USER_ADMIN, WS1, workspaceOwnedByMember.id, "editDescription");
    const adminScope = await resolve(USER_ADMIN, WS1, workspaceOwnedByMember.id, "changeAccessScope");
    const adminTransfer = await resolve(USER_ADMIN, WS1, workspaceOwnedByMember.id, "transferOwner");
    expect(adminDescription.ok).toBe(true);
    expect(adminScope).toMatchObject({ ok: false, status: 403, reason: "FORBIDDEN" });
    expect(adminTransfer).toMatchObject({ ok: false, status: 403, reason: "FORBIDDEN" });

    const ownerTopics = await resolve(USER_MEMBER, WS1, workspaceOwnedByMember.id, "editTopics");
    const adminTopics = await resolve(USER_ADMIN, WS1, workspaceOwnedByMember.id, "editTopics");
    const memberDescription = await resolve(USER_MEMBER, WS1, workspaceUnowned.id, "editDescription");
    const memberTopics = await resolve(USER_MEMBER, WS1, workspaceUnowned.id, "editTopics");
    const memberScope = await resolve(USER_MEMBER, WS1, workspaceUnowned.id, "changeAccessScope");
    const memberTransfer = await resolve(USER_MEMBER, WS1, workspaceUnowned.id, "transferOwner");
    const ownerRoleOwnedScope = await resolve(
      USER_OWNER,
      WS1,
      workspaceOwnedByMember.id,
      "changeAccessScope"
    );
    const ownerRoleUnownedScope = await resolve(USER_OWNER, WS1, workspaceUnowned.id, "changeAccessScope");
    const adminUnownedScope = await resolve(USER_ADMIN, WS1, workspaceUnowned.id, "changeAccessScope");
    const adminUnownedTransfer = await resolve(USER_ADMIN, WS1, workspaceUnowned.id, "transferOwner");
    expect(ownerTopics.ok).toBe(true);
    expect(adminTopics.ok).toBe(true);
    expect(memberDescription).toMatchObject({ ok: false, status: 403, reason: "FORBIDDEN" });
    expect(memberTopics).toMatchObject({ ok: false, status: 403, reason: "FORBIDDEN" });
    expect(memberScope).toMatchObject({ ok: false, status: 403, reason: "FORBIDDEN" });
    expect(memberTransfer).toMatchObject({ ok: false, status: 403, reason: "FORBIDDEN" });
    expect(ownerRoleOwnedScope).toMatchObject({ ok: false, status: 403, reason: "FORBIDDEN" });
    expect(ownerRoleUnownedScope.ok).toBe(true);
    expect(adminUnownedScope.ok).toBe(true);
    expect(adminUnownedTransfer.ok).toBe(true);

    const privateScope = await resolve(USER_MEMBER, WS1, privateOwnedByMember.id, "changeAccessScope");
    const adminPrivateRead = await resolve(USER_ADMIN, WS1, privateOwnedByMember.id);
    expect(privateScope.ok).toBe(true);
    expect(adminPrivateRead).toMatchObject({ ok: false, status: 404 });
  });

  it("enforces L0-02C cross-Workspace, archived-resource and archived-Workspace boundaries", async () => {
    const crossWorkspace = await resolve(
      USER_OUTSIDER,
      WS2,
      workspaceUnowned.id,
      "changeAccessScope"
    );
    const crossWorkspaceAdmin = await resolve(
      USER_ADMIN,
      WS2,
      workspaceUnowned.id,
      "changeAccessScope"
    );
    expect(crossWorkspace).toMatchObject({ ok: false, status: 404, reason: "NOT_FOUND" });
    expect(crossWorkspaceAdmin).toMatchObject({ ok: false, status: 404, reason: "NOT_FOUND" });

    const archivedUnownedAdmin = await resolve(
      USER_ADMIN,
      WS1,
      archivedUnownedResource.id,
      "changeAccessScope"
    );
    expect(archivedUnownedAdmin).toMatchObject({
      ok: false,
      status: 403,
      reason: "RESOURCE_READ_ONLY"
    });

    for (const userId of [USER_WS3, USER_WS3_ADMIN]) {
      const archivedWorkspace = await resolve(
        userId,
        WS3,
        archivedWorkspaceUnownedResource.id,
        "changeAccessScope"
      );
      expect(archivedWorkspace).toMatchObject({
        ok: false,
        status: 403,
        reason: "WORKSPACE_READ_ONLY"
      });
    }
  });

  it("keeps archived resources readable and only allows restore", async () => {
    const read = await resolve(USER_MEMBER, WS1, archivedResource.id);
    expect(read.ok).toBe(true);

    const edit = await resolve(USER_MEMBER, WS1, archivedResource.id, "editDescription");
    const archive = await resolve(USER_MEMBER, WS1, archivedResource.id, "archive");
    const restore = await resolve(USER_MEMBER, WS1, archivedResource.id, "restore");
    expect(edit).toMatchObject({ ok: false, status: 403, reason: "RESOURCE_READ_ONLY" });
    expect(archive).toMatchObject({ ok: false, status: 403, reason: "RESOURCE_READ_ONLY" });
    expect(restore.ok).toBe(true);
  });

  it("keeps an archived Workspace read-only for management", async () => {
    const read = await resolve(USER_WS3, WS3, archivedWorkspaceResource.id);
    const edit = await resolve(USER_WS3, WS3, archivedWorkspaceResource.id, "editDescription");
    const archive = await resolve(USER_WS3, WS3, archivedWorkspaceResource.id, "archive");
    expect(read.ok).toBe(true);
    expect(edit).toMatchObject({ ok: false, status: 403, reason: "WORKSPACE_READ_ONLY" });
    expect(archive).toMatchObject({ ok: false, status: 403, reason: "WORKSPACE_READ_ONLY" });
  });

  it("throws a consistent 404 error and response for unauthorized access", async () => {
    await expect(
      requireLibraryResourceAccess(
        { userId: USER_OUTSIDER, workspaceId: WS1, resourceId: workspaceOwnedByMember.id },
        prisma
      )
    ).rejects.toBeInstanceOf(LibraryAccessError);

    const error = new LibraryAccessError({
      ok: false,
      status: 404,
      reason: "NOT_FOUND",
      message: "Library resource not found"
    });
    const response = libraryAccessErrorResponse(error);
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: "Library resource not found" });
  });
});
