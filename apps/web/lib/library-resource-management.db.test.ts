import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  changeLibraryResourceAccessScope,
  getLibraryResourceManagementView,
  transferLibraryResourceOwner,
  updateLibraryResourceDescription,
  updateLibraryResourceWithVersionGuard
} from "./library-resource-management";

/**
 * L1a-06 real-PostgreSQL tests for ownership, metadata and scope management.
 * Skipped unless L1A06_TEST_DATABASE_URL points at a disposable database.
 */
const databaseUrl = process.env.L1A06_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|l1a06/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive L1a-06 tests against "${databaseName}": the database name must contain "test" or "l1a06".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("L1A06_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const run = `l1a06-${Date.now()}`;
const WS1 = `${run}-ws-1`;
const WS2 = `${run}-ws-2`;
const USER_WS_OWNER = `${run}-ws-owner`;
const USER_ADMIN = `${run}-admin`;
const USER_MEMBER = `${run}-member`;
const USER_DEPARTED = `${run}-departed`;
const USER_OUTSIDER = `${run}-outsider`;
const USER_NONMEMBER = `${run}-nonmember`;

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
      title: `L1a06 ${input.label} ${run}`,
      abstract: `Abstract for ${input.label}`,
      authors: ["L1a-06 Author"],
      source: "manual",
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
      description: `Description for ${input.label}`,
      ownerId: input.ownerId,
      ownerNameSnapshot: input.ownerName,
      accessScope: input.accessScope,
      state: input.state ?? "ACTIVE",
      archivedAt: input.state === "ARCHIVED" ? new Date("2026-12-01T12:00:00.000Z") : null
    }
  });
  return { resourceId: resource.id, paperId: paper.id };
}

function auditCount(resourceId: string, action: string) {
  return prisma.auditEvent.count({
    where: { workspaceId: WS1, action: action as never, targetId: resourceId }
  });
}

describeDb("L1a-06 Library resource management real-PostgreSQL", () => {
  let ownedByMember: Fixture;
  let ownedByWorkspaceOwner: Fixture;
  let unowned: Fixture;
  let privateOwned: Fixture;
  let taskScoped: Fixture;
  let foreign: Fixture;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });

    await prisma.user.createMany({
      data: [
        {
          id: USER_WS_OWNER,
          email: `${USER_WS_OWNER}@example.test`,
          name: "Workspace Owner",
          passwordHash: "test"
        },
        {
          id: USER_ADMIN,
          email: `${USER_ADMIN}@example.test`,
          name: "Workspace Admin",
          passwordHash: "test"
        },
        {
          id: USER_MEMBER,
          email: `${USER_MEMBER}@example.test`,
          name: "Plain Member",
          passwordHash: "test"
        },
        {
          id: USER_DEPARTED,
          email: `${USER_DEPARTED}@example.test`,
          name: "Departed Member",
          passwordHash: "test"
        },
        {
          id: USER_OUTSIDER,
          email: `${USER_OUTSIDER}@example.test`,
          name: "Other Workspace Owner",
          passwordHash: "test"
        },
        {
          id: USER_NONMEMBER,
          email: `${USER_NONMEMBER}@example.test`,
          name: "No Membership",
          passwordHash: "test"
        }
      ]
    });
    await prisma.workspace.createMany({
      data: [
        { id: WS1, name: "L1a06 Workspace One", status: "ACTIVE" },
        { id: WS2, name: "L1a06 Workspace Two", status: "ACTIVE" }
      ]
    });
    await prisma.workspaceMembership.createMany({
      data: [
        { workspaceId: WS1, userId: USER_WS_OWNER, role: "owner" },
        { workspaceId: WS1, userId: USER_ADMIN, role: "admin" },
        { workspaceId: WS1, userId: USER_MEMBER, role: "member" },
        { workspaceId: WS1, userId: USER_DEPARTED, role: "member", status: "DISABLED" },
        { workspaceId: WS2, userId: USER_OUTSIDER, role: "owner" }
      ]
    });

    ownedByMember = await createResource({
      workspaceId: WS1,
      ownerId: USER_MEMBER,
      ownerName: "Plain Member",
      accessScope: "WORKSPACE",
      label: "owned-by-member"
    });
    ownedByWorkspaceOwner = await createResource({
      workspaceId: WS1,
      ownerId: USER_WS_OWNER,
      ownerName: "Workspace Owner",
      accessScope: "WORKSPACE",
      label: "owned-by-workspace-owner"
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
      ownerName: "Other Workspace Owner",
      accessScope: "WORKSPACE",
      label: "foreign"
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.workspace.deleteMany({ where: { id: { in: [WS1, WS2] } } });
    await prisma.paper.deleteMany({ where: { sourceId: { startsWith: run } } });
    await prisma.user.deleteMany({
      where: {
        id: {
          in: [
            USER_WS_OWNER,
            USER_ADMIN,
            USER_MEMBER,
            USER_DEPARTED,
            USER_OUTSIDER,
            USER_NONMEMBER
          ]
        }
      }
    });
    await prisma.$disconnect();
  });

  function view(userId: string, resourceId: string) {
    return getLibraryResourceManagementView(
      { userId, workspaceId: WS1, resourceId },
      prisma
    );
  }

  it("lets the owner edit the description and writes exactly one content-free audit row", async () => {
    const before = await prisma.libraryResource.findUniqueOrThrow({
      where: { id: ownedByMember.resourceId }
    });

    const updated = await updateLibraryResourceDescription(
      {
        userId: USER_MEMBER,
        workspaceId: WS1,
        resourceId: ownedByMember.resourceId,
        description: "  Updated catalog description  "
      },
      prisma
    );
    expect(updated.description).toBe("Updated catalog description");
    expect(updated.permissions.changeAccessScope).toBe(true);

    const audits = await prisma.auditEvent.findMany({
      where: {
        workspaceId: WS1,
        action: "LIBRARY_METADATA_UPDATED",
        targetId: ownedByMember.resourceId
      }
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]?.metadata).toEqual({
      resourceId: ownedByMember.resourceId,
      paperId: ownedByMember.paperId,
      field: "description",
      fromLength: before.description!.length,
      toLength: "Updated catalog description".length
    });
    expect(JSON.stringify(audits[0]?.metadata)).not.toContain("Updated catalog description");

    // Re-saving the same value is a no-op, not a second audit event.
    await updateLibraryResourceDescription(
      {
        userId: USER_MEMBER,
        workspaceId: WS1,
        resourceId: ownedByMember.resourceId,
        description: "Updated catalog description"
      },
      prisma
    );
    expect(
      await auditCount(ownedByMember.resourceId, "LIBRARY_METADATA_UPDATED")
    ).toBe(1);
  });

  it("denies metadata changes to a plain non-owner member and writes no audit row", async () => {
    await expect(
      updateLibraryResourceDescription(
        {
          userId: USER_ADMIN,
          workspaceId: WS1,
          resourceId: ownedByMember.resourceId,
          description: "Admin overwrite"
        },
        prisma
      )
    ).resolves.toMatchObject({ canEditDescription: true });

    // A plain member is not an owner/admin.
    const otherMemberResource = await createResource({
      workspaceId: WS1,
      ownerId: USER_WS_OWNER,
      ownerName: "Workspace Owner",
      accessScope: "WORKSPACE",
      label: "admin-edit-target"
    });
    await expect(
      updateLibraryResourceDescription(
        {
          userId: USER_MEMBER,
          workspaceId: WS1,
          resourceId: otherMemberResource.resourceId,
          description: "Member overwrite"
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
    expect(await auditCount(otherMemberResource.resourceId, "LIBRARY_METADATA_UPDATED")).toBe(0);
  });

  it("lets a non-owner OWNER/ADMIN edit metadata but not scope or ownership", async () => {
    const updated = await updateLibraryResourceDescription(
      {
        userId: USER_ADMIN,
        workspaceId: WS1,
        resourceId: ownedByMember.resourceId,
        description: "Admin-curated description"
      },
      prisma
    );
    expect(updated.description).toBe("Admin-curated description");

    for (const userId of [USER_WS_OWNER, USER_ADMIN]) {
      await expect(
        changeLibraryResourceAccessScope(
          {
            userId,
            workspaceId: WS1,
            resourceId: ownedByMember.resourceId,
            accessScope: "PRIVATE",
            confirm: true
          },
          prisma
        )
      ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
    }

    await expect(
      transferLibraryResourceOwner(
        {
          userId: USER_ADMIN,
          workspaceId: WS1,
          resourceId: ownedByMember.resourceId,
          ownerId: USER_ADMIN
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
  });

  it("lets the owner transfer ownership to an active member and audits it", async () => {
    const transferred = await transferLibraryResourceOwner(
      {
        userId: USER_MEMBER,
        workspaceId: WS1,
        resourceId: ownedByMember.resourceId,
        ownerId: USER_ADMIN
      },
      prisma
    );
    expect(transferred.ownerId).toBe(USER_ADMIN);
    expect(transferred.ownerName).toBe("Workspace Admin");
    expect(transferred.ownerIsActiveMember).toBe(true);

    const audit = await prisma.auditEvent.findFirstOrThrow({
      where: {
        workspaceId: WS1,
        action: "OWNERSHIP_TRANSFERRED",
        targetId: ownedByMember.resourceId
      }
    });
    expect(audit.metadata).toMatchObject({
      resourceId: ownedByMember.resourceId,
      paperId: ownedByMember.paperId,
      fromOwnerId: USER_MEMBER,
      toOwnerId: USER_ADMIN,
      fromOwnerName: "Plain Member",
      toOwnerName: "Workspace Admin"
    });

    // The old owner is now a non-owner and cannot transfer again.
    await expect(
      transferLibraryResourceOwner(
        {
          userId: USER_MEMBER,
          workspaceId: WS1,
          resourceId: ownedByMember.resourceId,
          ownerId: USER_MEMBER
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
  });

  it("rejects a new owner who is not an active member of the same Workspace", async () => {
    const before = await auditCount(ownedByWorkspaceOwner.resourceId, "OWNERSHIP_TRANSFERRED");
    await expect(
      transferLibraryResourceOwner(
        {
          userId: USER_WS_OWNER,
          workspaceId: WS1,
          resourceId: ownedByWorkspaceOwner.resourceId,
          ownerId: USER_NONMEMBER
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 400, code: "INVALID_OWNER" });
    await expect(
      transferLibraryResourceOwner(
        {
          userId: USER_WS_OWNER,
          workspaceId: WS1,
          resourceId: ownedByWorkspaceOwner.resourceId,
          ownerId: USER_OUTSIDER
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 400, code: "INVALID_OWNER" });
    expect(await auditCount(ownedByWorkspaceOwner.resourceId, "OWNERSHIP_TRANSFERRED")).toBe(
      before
    );
  });

  it("lets OWNER/ADMIN assign a steward and change scope for an unowned WORKSPACE resource", async () => {
    // L0-02C allows OWNER/ADMIN to change scope for an unowned resource. The
    // L1a release still rejects the target scope with 409, but the actor must
    // pass authorization first; a 403 here would prove the old deviation.
    for (const userId of [USER_WS_OWNER, USER_ADMIN]) {
      await expect(
        changeLibraryResourceAccessScope(
          {
            userId,
            workspaceId: WS1,
            resourceId: unowned.resourceId,
            accessScope: "PRIVATE",
            confirm: true
          },
          prisma
        )
      ).rejects.toMatchObject({ status: 409, code: "SCOPE_UNAVAILABLE" });
    }

    const assigned = await transferLibraryResourceOwner(
      {
        userId: USER_ADMIN,
        workspaceId: WS1,
        resourceId: unowned.resourceId,
        ownerId: USER_MEMBER
      },
      prisma
    );
    expect(assigned.ownerId).toBe(USER_MEMBER);
    expect(await auditCount(unowned.resourceId, "OWNERSHIP_TRANSFERRED")).toBe(1);

    // Once owned by another member, OWNER/ADMIN lose scope-change authority.
    await expect(
      changeLibraryResourceAccessScope(
        {
          userId: USER_ADMIN,
          workspaceId: WS1,
          resourceId: unowned.resourceId,
          accessScope: "PRIVATE",
          confirm: true
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
  });

  it("preserves attribution and lets governance transfer a departed owner's WORKSPACE resource", async () => {
    const departedResource = await createResource({
      workspaceId: WS1,
      ownerId: USER_DEPARTED,
      ownerName: "Departed Member",
      accessScope: "WORKSPACE",
      label: "departed-owner"
    });

    await expect(view(USER_DEPARTED, departedResource.resourceId)).rejects.toMatchObject({
      status: 404,
      code: "NOT_FOUND"
    });

    const before = await view(USER_ADMIN, departedResource.resourceId);
    expect(before.ownerId).toBe(USER_DEPARTED);
    expect(before.ownerName).toBe("Departed Member");
    expect(before.ownerIsActiveMember).toBe(false);
    expect(before.canTransferOwner).toBe(true);

    const reassigned = await transferLibraryResourceOwner(
      {
        userId: USER_ADMIN,
        workspaceId: WS1,
        resourceId: departedResource.resourceId,
        ownerId: USER_MEMBER
      },
      prisma
    );
    expect(reassigned.ownerId).toBe(USER_MEMBER);
    expect(reassigned.ownerName).toBe("Plain Member");
    const audit = await prisma.auditEvent.findFirstOrThrow({
      where: {
        workspaceId: WS1,
        action: "OWNERSHIP_TRANSFERRED",
        targetId: departedResource.resourceId
      }
    });
    expect(audit.metadata).toMatchObject({
      fromOwnerId: USER_DEPARTED,
      fromOwnerName: "Departed Member",
      toOwnerId: USER_MEMBER
    });
  });

  it("keeps PRIVATE and TASK_PARTICIPANTS resources outside the L1a management surface", async () => {
    for (const fixture of [privateOwned, taskScoped]) {
      await expect(view(USER_MEMBER, fixture.resourceId)).rejects.toMatchObject({
        status: 404,
        code: "NOT_FOUND"
      });
      await expect(
        updateLibraryResourceDescription(
          {
            userId: USER_MEMBER,
            workspaceId: WS1,
            resourceId: fixture.resourceId,
            description: "Should not apply"
          },
          prisma
        )
      ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
      await expect(
        changeLibraryResourceAccessScope(
          {
            userId: USER_MEMBER,
            workspaceId: WS1,
            resourceId: fixture.resourceId,
            accessScope: "WORKSPACE",
            confirm: true
          },
          prisma
        )
      ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
    }
    await expect(view(USER_ADMIN, privateOwned.resourceId)).rejects.toMatchObject({
      status: 404,
      code: "NOT_FOUND"
    });

    const rows = await prisma.libraryResource.findMany({
      where: { id: { in: [privateOwned.resourceId, taskScoped.resourceId] } },
      select: { accessScope: true }
    });
    expect(rows.map((row) => row.accessScope).sort()).toEqual(["PRIVATE", "TASK_PARTICIPANTS"]);
  });

  it("rejects PRIVATE/TASK scope activation while the release gate is closed", async () => {
    const before = await prisma.libraryResource.findUniqueOrThrow({
      where: { id: ownedByWorkspaceOwner.resourceId }
    });

    await expect(
      changeLibraryResourceAccessScope(
        {
          userId: USER_WS_OWNER,
          workspaceId: WS1,
          resourceId: ownedByWorkspaceOwner.resourceId,
          accessScope: "PRIVATE",
          confirm: true
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 409, code: "SCOPE_UNAVAILABLE" });
    await expect(
      changeLibraryResourceAccessScope(
        {
          userId: USER_WS_OWNER,
          workspaceId: WS1,
          resourceId: ownedByWorkspaceOwner.resourceId,
          accessScope: "TASK_PARTICIPANTS",
          confirm: true
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 409, code: "SCOPE_UNAVAILABLE" });
    await expect(
      changeLibraryResourceAccessScope(
        {
          userId: USER_WS_OWNER,
          workspaceId: WS1,
          resourceId: ownedByWorkspaceOwner.resourceId,
          accessScope: "WORKSPACE",
          confirm: true
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 400, code: "NO_CHANGE" });

    const after = await prisma.libraryResource.findUniqueOrThrow({
      where: { id: ownedByWorkspaceOwner.resourceId }
    });
    expect(after.accessScope).toBe(before.accessScope);
    expect(after.updatedAt).toEqual(before.updatedAt);
    expect(await auditCount(ownedByWorkspaceOwner.resourceId, "LIBRARY_SCOPE_CHANGED")).toBe(0);
  });

  it("rejects stale writes through the compare-and-set guard", async () => {
    const stale = await prisma.libraryResource.findUniqueOrThrow({
      where: { id: ownedByWorkspaceOwner.resourceId }
    });
    await prisma.libraryResource.update({
      where: { id: stale.id },
      data: { description: "Newer value" }
    });

    await expect(
      updateLibraryResourceWithVersionGuard(prisma, stale, { description: "Stale value" })
    ).rejects.toMatchObject({ status: 409, code: "CONFLICT" });

    const final = await prisma.libraryResource.findUniqueOrThrow({
      where: { id: stale.id }
    });
    expect(final.description).toBe("Newer value");
  });

  it("denies cross-Workspace management and does not resolve foreign ids", async () => {
    await expect(view(USER_OUTSIDER, ownedByWorkspaceOwner.resourceId)).rejects.toMatchObject({
      status: 404,
      code: "NOT_FOUND"
    });
    const foreignView = await getLibraryResourceManagementView(
      { userId: USER_OUTSIDER, workspaceId: WS2, resourceId: foreign.resourceId },
      prisma
    );
    expect(foreignView.resourceId).toBe(foreign.resourceId);
    await expect(view(USER_MEMBER, foreign.resourceId)).rejects.toMatchObject({
      status: 404,
      code: "NOT_FOUND"
    });
    await expect(
      transferLibraryResourceOwner(
        {
          userId: USER_OUTSIDER,
          workspaceId: WS2,
          resourceId: ownedByWorkspaceOwner.resourceId,
          ownerId: USER_OUTSIDER
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
  });
});
