import { describe, expect, it } from "vitest";
import {
  evaluateLibraryResourcePolicy,
  isLibraryResourceActionAllowed,
  type LibraryAccessMembership,
  type LibraryAccessResource,
  type LibraryAccessWorkspace
} from "./library-access";

const WORKSPACE = { id: "ws-1", status: "ACTIVE", deletedAt: null } satisfies LibraryAccessWorkspace;
const MEMBERSHIP = {
  id: "m-1",
  workspaceId: "ws-1",
  userId: "u-member",
  role: "member",
  status: "ACTIVE"
} satisfies LibraryAccessMembership;
const RESOURCE = {
  id: "r-1",
  workspaceId: "ws-1",
  accessScope: "WORKSPACE",
  state: "ACTIVE",
  ownerId: "u-owner"
} satisfies LibraryAccessResource;

function policy(overrides: {
  resource?: Partial<LibraryAccessResource>;
  membership?: Partial<LibraryAccessMembership>;
  workspace?: Partial<LibraryAccessWorkspace>;
} = {}) {
  return evaluateLibraryResourcePolicy({
    resource: { ...RESOURCE, ...overrides.resource },
    membership: { ...MEMBERSHIP, ...overrides.membership },
    workspace: { ...WORKSPACE, ...overrides.workspace }
  });
}

describe("LibraryResource policy", () => {
  it("lets an active WORKSPACE member read but not curate Topics", () => {
    const result = policy();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.permissions).toEqual({
      read: true,
      editDescription: false,
      editTopics: false,
      changeAccessScope: false,
      archive: false,
      restore: false,
      transferOwner: false
    });
  });

  it("allows editTopics only for the owner, OWNER or ADMIN on WORKSPACE resources", () => {
    const owner = policy({
      membership: { role: "member", userId: "u-owner" },
      resource: { ownerId: "u-owner" }
    });
    const roleOwner = policy({ membership: { role: "owner", userId: "u-ws-owner" } });
    const roleAdmin = policy({ membership: { role: "admin", userId: "u-admin" } });
    const member = policy({ membership: { role: "member", userId: "u-member" } });
    expect(owner.ok && owner.permissions.editTopics).toBe(true);
    expect(roleOwner.ok && roleOwner.permissions.editTopics).toBe(true);
    expect(roleAdmin.ok && roleAdmin.permissions.editTopics).toBe(true);
    expect(member.ok && member.permissions.editTopics).toBe(false);
  });

  it("matches L0-02C: owner-only for owned resources, OWNER/ADMIN for unowned WORKSPACE", () => {
    const owner = policy({
      membership: { role: "member", userId: "u-owner" },
      resource: { ownerId: "u-owner" }
    });
    const roleOwnerOnOwned = policy({
      membership: { role: "owner", userId: "u-ws-owner" },
      resource: { ownerId: "u-owner" }
    });
    const roleAdminOnOwned = policy({
      membership: { role: "admin", userId: "u-admin" },
      resource: { ownerId: "u-owner" }
    });
    const unownedOwnerRole = policy({
      membership: { role: "owner", userId: "u-ws-owner" },
      resource: { ownerId: null }
    });
    const unownedAdmin = policy({
      membership: { role: "admin", userId: "u-admin" },
      resource: { ownerId: null }
    });
    const unownedMember = policy({
      membership: { role: "member", userId: "u-member" },
      resource: { ownerId: null }
    });

    expect(owner.ok && owner.permissions.changeAccessScope).toBe(true);
    expect(roleOwnerOnOwned.ok && roleOwnerOnOwned.permissions.changeAccessScope).toBe(false);
    expect(roleAdminOnOwned.ok && roleAdminOnOwned.permissions.changeAccessScope).toBe(false);
    expect(unownedOwnerRole.ok && unownedOwnerRole.permissions.changeAccessScope).toBe(true);
    expect(unownedAdmin.ok && unownedAdmin.permissions.changeAccessScope).toBe(true);
    expect(unownedMember.ok && unownedMember.permissions.changeAccessScope).toBe(false);
  });

  it("lets a non-owner OWNER/ADMIN edit metadata and archive/restore WORKSPACE resources", () => {
    const result = policy({ membership: { role: "admin", userId: "u-admin" } });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.permissions).toMatchObject({
      read: true,
      editDescription: true,
      editTopics: true,
      archive: true,
      restore: false,
      changeAccessScope: false,
      transferOwner: false
    });
  });

  it("lets a WORKSPACE owner (even a member role) manage scope and transfer", () => {
    const result = policy({
      membership: { role: "member", userId: "u-owner" },
      resource: { ownerId: "u-owner" }
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.permissions).toMatchObject({
      read: true,
      editDescription: true,
      editTopics: true,
      changeAccessScope: true,
      archive: true,
      transferOwner: true
    });
  });

  it("lets OWNER/ADMIN manage and change scope for an unowned WORKSPACE resource", () => {
    const unowned = { ownerId: null };
    const admin = policy({
      membership: { role: "admin", userId: "u-admin" },
      resource: unowned
    });
    const member = policy({ membership: { role: "member" }, resource: unowned });
    expect(admin.ok && admin.permissions.changeAccessScope).toBe(true);
    expect(admin.ok && admin.permissions.transferOwner).toBe(true);
    expect(admin.ok && admin.permissions.editDescription).toBe(true);
    expect(admin.ok && admin.permissions.editTopics).toBe(true);
    expect(member.ok && member.permissions.changeAccessScope).toBe(false);
    expect(member.ok && member.permissions.transferOwner).toBe(false);
    expect(member.ok && member.permissions.editTopics).toBe(false);
  });

  it("makes PRIVATE owner-only with no OWNER/ADMIN override", () => {
    const owner = policy({
      resource: { accessScope: "PRIVATE", ownerId: "u-owner" },
      membership: { role: "member", userId: "u-owner" }
    });
    expect(owner.ok).toBe(true);
    expect(owner.ok && owner.permissions).toMatchObject({
      read: true,
      editDescription: true,
      editTopics: true,
      changeAccessScope: true,
      archive: true,
      transferOwner: true
    });

    for (const role of ["owner", "admin", "member"] as const) {
      const nonOwner = policy({
        resource: { accessScope: "PRIVATE", ownerId: "u-owner" },
        membership: { role, userId: `u-${role}-nonowner` }
      });
      expect(nonOwner).toMatchObject({ ok: false, status: 404, reason: "NOT_FOUND" });
    }
  });

  it("fails closed for a null-owner PRIVATE resource", () => {
    const result = policy({
      resource: { accessScope: "PRIVATE", ownerId: null },
      membership: { role: "owner", userId: "u-owner" }
    });
    expect(result).toMatchObject({ ok: false, status: 404, reason: "NOT_FOUND" });
  });

  it("always fails TASK_PARTICIPANTS closed in L1a", () => {
    for (const role of ["owner", "admin", "member"] as const) {
      const result = policy({
        resource: { accessScope: "TASK_PARTICIPANTS", ownerId: "u-owner" },
        membership: { role, userId: "u-owner" }
      });
      expect(result).toMatchObject({ ok: false, status: 404, reason: "NOT_FOUND" });
    }
  });

  it("fails closed for inactive membership, mismatched workspace and invalid scope/state/role", () => {
    expect(policy({ membership: { status: "DISABLED" } })).toMatchObject({
      ok: false,
      status: 404
    });
    expect(policy({ resource: { workspaceId: "ws-2" } })).toMatchObject({
      ok: false,
      status: 404
    });
    expect(
      policy({
        resource: { workspaceId: "ws-2" },
        membership: { role: "admin", userId: "u-admin" }
      })
    ).toMatchObject({ ok: false, status: 404 });
    expect(policy({ resource: { accessScope: "ALIEN" } })).toMatchObject({
      ok: false,
      status: 404
    });
    expect(policy({ resource: { state: "DRAFT" } })).toMatchObject({
      ok: false,
      status: 404
    });
    expect(policy({ membership: { role: "superuser" } })).toMatchObject({
      ok: false,
      status: 404
    });
  });

  it("keeps archived resources readable but read-only except owner/admin restore", () => {
    const read = policy({
      resource: { state: "ARCHIVED" },
      membership: { role: "admin", userId: "u-admin" }
    });
    expect(read.ok && read.permissions.read).toBe(true);
    expect(read.ok && read.permissions.editDescription).toBe(false);
    expect(read.ok && read.permissions.archive).toBe(false);
    expect(read.ok && read.permissions.restore).toBe(true);
    expect(read.ok && read.permissions.changeAccessScope).toBe(false);

    // Even an unowned archived resource cannot be scope-changed by an admin.
    const archivedUnownedAdmin = policy({
      resource: { ownerId: null, state: "ARCHIVED" },
      membership: { role: "admin", userId: "u-admin" }
    });
    expect(
      archivedUnownedAdmin.ok && archivedUnownedAdmin.permissions.changeAccessScope
    ).toBe(false);

    const memberRestore = policy({
      resource: { state: "ARCHIVED" },
      membership: { role: "member", userId: "u-member" }
    });
    expect(memberRestore.ok && memberRestore.permissions.restore).toBe(false);
  });

  it("makes an archived Workspace read-only for every management action", () => {
    const result = policy({
      workspace: { status: "ARCHIVED" },
      membership: { role: "owner", userId: "u-owner" },
      resource: { ownerId: "u-owner", state: "ARCHIVED" }
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.permissions).toEqual({
      read: true,
      editDescription: false,
      editTopics: false,
      changeAccessScope: false,
      archive: false,
      restore: false,
      transferOwner: false
    });

    // The L0-02C unowned-OWNER/ADMIN carve-out cannot bypass an archived
    // Workspace.
    const unownedAdmin = policy({
      workspace: { status: "ARCHIVED" },
      membership: { role: "admin", userId: "u-admin" },
      resource: { ownerId: null }
    });
    expect(unownedAdmin.ok && unownedAdmin.permissions.changeAccessScope).toBe(false);
  });

  it("fails unknown actions closed", () => {
    const result = policy();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(isLibraryResourceActionAllowed(result.permissions, "delete" as never)).toBe(false);
  });
});
