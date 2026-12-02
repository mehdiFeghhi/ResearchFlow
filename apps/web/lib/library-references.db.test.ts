import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  createLibraryProjectReference,
  createLibraryTaskReference,
  getLibraryReferenceManagementData,
  listLibraryResourceReferences,
  listWorkspaceProjectReferences,
  listWorkspaceTaskReferences,
  removeLibraryProjectReference,
  removeLibraryTaskReference
} from "./library-references";
import { archiveLibraryResource } from "./library-resource-management";

/**
 * L1a-08 real-PostgreSQL tests for typed Task/Project Library references.
 * Skipped unless L1A08_TEST_DATABASE_URL points at a disposable database.
 */
const databaseUrl = process.env.L1A08_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|l1a08/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive L1a-08 tests against "${databaseName}": the database name must contain "test" or "l1a08".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("L1A08_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const run = `l1a08-${Date.now()}`;
const WS1 = `${run}-ws-1`;
const WS2 = `${run}-ws-2`;
const WS_ARCHIVED = `${run}-ws-archived`;
const USER_OWNER = `${run}-ws-owner`;
const USER_ADMIN = `${run}-admin`;
const USER_A = `${run}-member-a`;
const USER_B = `${run}-member-b`;
const USER_OUTSIDER = `${run}-outsider`;

let prisma: PrismaClient;
let membershipAId: string;
let membershipBId: string;

interface Fixture {
  resourceId: string;
  paperId: string;
}

async function createResource(input: {
  workspaceId: string;
  ownerId: string | null;
  ownerName: string;
  label: string;
  accessScope?: "WORKSPACE" | "PRIVATE" | "TASK_PARTICIPANTS";
  state?: "ACTIVE" | "ARCHIVED";
}): Promise<Fixture> {
  const paper = await prisma.paper.create({
    data: {
      title: `L1a08 ${input.label} ${run}`,
      authors: ["L1a-08 Author"],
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
      ownerId: input.ownerId,
      ownerNameSnapshot: input.ownerName,
      accessScope: input.accessScope ?? "WORKSPACE",
      state: input.state ?? "ACTIVE",
      archivedAt: input.state === "ARCHIVED" ? new Date("2026-12-01T12:00:00.000Z") : null
    }
  });
  return { resourceId: resource.id, paperId: paper.id };
}

async function createTask(workspaceId: string, title: string, createdById: string) {
  return prisma.researchTask.create({
    data: {
      workspaceId,
      title: `${title} ${run}`,
      createdById,
      createdByNameSnapshot: "Creator"
    }
  });
}

async function createProject(workspaceId: string, name: string, createdById: string) {
  return prisma.project.create({
    data: { workspaceId, name: `${name} ${run}`, createdById }
  });
}

function auditRows(action: string, targetId?: string) {
  return prisma.auditEvent.findMany({
    where: {
      workspaceId: WS1,
      action: action as never,
      ...(targetId ? { targetId } : {})
    }
  });
}

describeDb("L1a-08 Task/Project Library references real-PostgreSQL", () => {
  let resourceA: Fixture;
  let resourceB: Fixture;
  let privateResource: Fixture;
  let taskResource: Fixture;
  let taskA: { id: string };
  let taskB: { id: string };
  let projectA: { id: string };
  let foreignTask: { id: string };
  let foreignProject: { id: string };

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });

    await prisma.user.createMany({
      data: [
        { id: USER_OWNER, email: `${USER_OWNER}@example.test`, name: "Workspace Owner", passwordHash: "test" },
        { id: USER_ADMIN, email: `${USER_ADMIN}@example.test`, name: "Workspace Admin", passwordHash: "test" },
        { id: USER_A, email: `${USER_A}@example.test`, name: "Member A", passwordHash: "test" },
        { id: USER_B, email: `${USER_B}@example.test`, name: "Member B", passwordHash: "test" },
        { id: USER_OUTSIDER, email: `${USER_OUTSIDER}@example.test`, name: "Outsider", passwordHash: "test" }
      ]
    });
    await prisma.workspace.createMany({
      data: [
        { id: WS1, name: "L1a08 Workspace One", status: "ACTIVE" },
        { id: WS2, name: "L1a08 Workspace Two", status: "ACTIVE" },
        { id: WS_ARCHIVED, name: "L1a08 Archived Workspace", status: "ARCHIVED" }
      ]
    });
    const memberships = await Promise.all([
      prisma.workspaceMembership.create({
        data: { workspaceId: WS1, userId: USER_OWNER, role: "owner" }
      }),
      prisma.workspaceMembership.create({
        data: { workspaceId: WS1, userId: USER_ADMIN, role: "admin" }
      }),
      prisma.workspaceMembership.create({
        data: { workspaceId: WS1, userId: USER_A, role: "member" }
      }),
      prisma.workspaceMembership.create({
        data: { workspaceId: WS1, userId: USER_B, role: "member" }
      }),
      prisma.workspaceMembership.create({
        data: { workspaceId: WS2, userId: USER_OUTSIDER, role: "owner" }
      }),
      prisma.workspaceMembership.create({
        data: { workspaceId: WS_ARCHIVED, userId: USER_OWNER, role: "owner" }
      })
    ]);
    membershipAId = memberships[2]!.id;
    membershipBId = memberships[3]!.id;

    resourceA = await createResource({
      workspaceId: WS1,
      ownerId: USER_A,
      ownerName: "Member A",
      label: "resource-a"
    });
    resourceB = await createResource({
      workspaceId: WS1,
      ownerId: USER_B,
      ownerName: "Member B",
      label: "resource-b"
    });
    privateResource = await createResource({
      workspaceId: WS1,
      ownerId: USER_A,
      ownerName: "Member A",
      label: "private",
      accessScope: "PRIVATE"
    });
    taskResource = await createResource({
      workspaceId: WS1,
      ownerId: USER_A,
      ownerName: "Member A",
      label: "task-scoped",
      accessScope: "TASK_PARTICIPANTS"
    });

    taskA = await createTask(WS1, "Task A", USER_A);
    taskB = await createTask(WS1, "Task B", USER_B);
    projectA = await createProject(WS1, "Project A", USER_OWNER);
    foreignTask = await createTask(WS2, "Foreign Task", USER_OUTSIDER);
    foreignProject = await createProject(WS2, "Foreign Project", USER_OUTSIDER);

    // Member B is an active assignee on Task A, so the reference policy must
    // treat them as a task editor even though they are not the creator.
    await prisma.taskAssignment.create({
      data: {
        workspaceId: WS1,
        taskId: taskA.id,
        assigneeId: USER_B,
        assigneeMembershipId: membershipBId,
        assigneeNameSnapshot: "Member B",
        assignedById: USER_A,
        assignedByNameSnapshot: "Member A"
      }
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.workspace.deleteMany({ where: { id: { in: [WS1, WS2, WS_ARCHIVED] } } });
    await prisma.paper.deleteMany({ where: { sourceId: { startsWith: run } } });
    await prisma.user.deleteMany({
      where: { id: { in: [USER_OWNER, USER_ADMIN, USER_A, USER_B, USER_OUTSIDER] } }
    });
    await prisma.$disconnect();
  });

  it("creates a same-Workspace Task reference idempotently and audits it once", async () => {
    const first = await createLibraryTaskReference(
      { userId: USER_A, workspaceId: WS1, resourceId: resourceA.resourceId, targetId: taskA.id },
      prisma
    );
    expect(first.created).toBe(true);
    expect(first.reference.id).toBe(taskA.id);
    expect(first.reference.canRemove).toBe(true);

    const second = await createLibraryTaskReference(
      { userId: USER_A, workspaceId: WS1, resourceId: resourceA.resourceId, targetId: taskA.id },
      prisma
    );
    expect(second.created).toBe(false);
    expect(second.reference.referenceId).toBe(first.reference.referenceId);

    expect(await prisma.libraryResourceTask.count({
      where: { workspaceId: WS1, resourceId: resourceA.resourceId, taskId: taskA.id, removedAt: null }
    })).toBe(1);
    expect(await auditRows("LIBRARY_REFERENCE_CREATED", first.reference.referenceId)).toHaveLength(1);
  });

  it("creates a same-Workspace Project reference idempotently", async () => {
    const first = await createLibraryProjectReference(
      { userId: USER_B, workspaceId: WS1, resourceId: resourceA.resourceId, targetId: projectA.id },
      prisma
    );
    expect(first.created).toBe(true);
    const second = await createLibraryProjectReference(
      { userId: USER_B, workspaceId: WS1, resourceId: resourceA.resourceId, targetId: projectA.id },
      prisma
    );
    expect(second.created).toBe(false);
    expect(second.reference.referenceId).toBe(first.reference.referenceId);
    expect(await auditRows("LIBRARY_REFERENCE_CREATED", first.reference.referenceId)).toHaveLength(1);
  });

  it("supports many-to-many task and project references across multiple resources", async () => {
    await createLibraryTaskReference(
      { userId: USER_B, workspaceId: WS1, resourceId: resourceA.resourceId, targetId: taskB.id },
      prisma
    );
    await createLibraryTaskReference(
      { userId: USER_B, workspaceId: WS1, resourceId: resourceB.resourceId, targetId: taskB.id },
      prisma
    );
    await createLibraryProjectReference(
      { userId: USER_A, workspaceId: WS1, resourceId: resourceB.resourceId, targetId: projectA.id },
      prisma
    );

    const refsA = await listLibraryResourceReferences(
      { userId: USER_A, workspaceId: WS1, resourceId: resourceA.resourceId },
      prisma
    );
    expect(refsA.tasks.map((ref) => ref.id)).toEqual([taskA.id, taskB.id]);
    expect(refsA.projects.map((ref) => ref.id)).toEqual([projectA.id]);

    const taskGroups = await listWorkspaceTaskReferences(
      { workspaceId: WS1, viewerId: USER_A },
      prisma
    );
    expect(taskGroups.find((group) => group.id === taskB.id)?.resources.map((r) => r.resourceId)).toEqual(
      [resourceA.resourceId, resourceB.resourceId]
    );

    const projectGroups = await listWorkspaceProjectReferences(
      { workspaceId: WS1, viewerId: USER_A },
      prisma
    );
    expect(
      projectGroups.find((group) => group.id === projectA.id)?.resources.map((r) => r.resourceId)
    ).toEqual([resourceA.resourceId, resourceB.resourceId]);
  });

  it("soft-removes, preserves history, and re-adds as a new interval", async () => {
    const refs = await listLibraryResourceReferences(
      { userId: USER_A, workspaceId: WS1, resourceId: resourceA.resourceId },
      prisma
    );
    const original = refs.tasks.find((ref) => ref.id === taskA.id)!;

    const removed = await removeLibraryTaskReference(
      { userId: USER_A, workspaceId: WS1, resourceId: resourceA.resourceId, targetId: taskA.id },
      prisma
    );
    expect(removed.removed).toBe(true);
    const repeated = await removeLibraryTaskReference(
      { userId: USER_A, workspaceId: WS1, resourceId: resourceA.resourceId, targetId: taskA.id },
      prisma
    );
    expect(repeated.removed).toBe(false);

    const history = await prisma.libraryResourceTask.findMany({
      where: { workspaceId: WS1, resourceId: resourceA.resourceId, taskId: taskA.id }
    });
    expect(history).toHaveLength(1);
    expect(history[0]?.removedAt).not.toBeNull();
    expect(history[0]?.removedByNameSnapshot).toBe("Member A");
    expect(await auditRows("LIBRARY_REFERENCE_REMOVED", original.referenceId)).toHaveLength(1);

    const readded = await createLibraryTaskReference(
      { userId: USER_A, workspaceId: WS1, resourceId: resourceA.resourceId, targetId: taskA.id },
      prisma
    );
    expect(readded.created).toBe(true);
    expect(readded.reference.referenceId).not.toBe(original.referenceId);
    expect(
      await prisma.libraryResourceTask.count({
        where: { workspaceId: WS1, resourceId: resourceA.resourceId, taskId: taskA.id }
      })
    ).toBe(2);
  });

  it("enforces task editor authority and assignee eligibility independently of resource access", async () => {
    // Member A can read resourceA but is not an editor on taskB (created by B).
    await expect(
      createLibraryTaskReference(
        { userId: USER_A, workspaceId: WS1, resourceId: resourceA.resourceId, targetId: taskB.id },
        prisma
      )
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });

    // Member B is an active assignee on taskA and may add/remove.
    const added = await createLibraryTaskReference(
      { userId: USER_B, workspaceId: WS1, resourceId: resourceB.resourceId, targetId: taskA.id },
      prisma
    );
    expect(added.created).toBe(true);
    const removed = await removeLibraryTaskReference(
      { userId: USER_B, workspaceId: WS1, resourceId: resourceB.resourceId, targetId: taskA.id },
      prisma
    );
    expect(removed.removed).toBe(true);

    // OWNER/ADMIN may manage any task reference.
    const adminAdded = await createLibraryTaskReference(
      { userId: USER_ADMIN, workspaceId: WS1, resourceId: resourceB.resourceId, targetId: taskA.id },
      prisma
    );
    expect(adminAdded.created).toBe(true);
  });

  it("lets any active member curate Project references but denies non-members", async () => {
    const added = await createLibraryProjectReference(
      { userId: USER_B, workspaceId: WS1, resourceId: resourceB.resourceId, targetId: projectA.id },
      prisma
    );
    expect(added.created).toBe(false); // already active from the many-to-many test

    await expect(
      createLibraryProjectReference(
        { userId: USER_OUTSIDER, workspaceId: WS1, resourceId: resourceA.resourceId, targetId: projectA.id },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
  });

  it("rejects cross-Workspace targets and enforces the composite FK at the database boundary", async () => {
    await expect(
      createLibraryTaskReference(
        { userId: USER_A, workspaceId: WS1, resourceId: resourceA.resourceId, targetId: foreignTask.id },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "TARGET_NOT_FOUND" });

    await expect(
      createLibraryProjectReference(
        { userId: USER_A, workspaceId: WS1, resourceId: resourceA.resourceId, targetId: foreignProject.id },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "TARGET_NOT_FOUND" });

    await expect(
      prisma.libraryResourceTask.create({
        data: {
          workspaceId: WS1,
          resourceId: resourceA.resourceId,
          taskId: foreignTask.id,
          createdByNameSnapshot: "Cross workspace"
        }
      })
    ).rejects.toThrow();
  });

  it("never exposes PRIVATE or TASK_PARTICIPANTS resources through reference operations or lists", async () => {
    for (const resource of [privateResource, taskResource]) {
      await expect(
        createLibraryTaskReference(
          { userId: USER_A, workspaceId: WS1, resourceId: resource.resourceId, targetId: taskA.id },
          prisma
        )
      ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
      await expect(
        createLibraryProjectReference(
          { userId: USER_A, workspaceId: WS1, resourceId: resource.resourceId, targetId: projectA.id },
          prisma
        )
      ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
      await expect(
        listLibraryResourceReferences(
          { userId: USER_A, workspaceId: WS1, resourceId: resource.resourceId },
          prisma
        )
      ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
    }
  });

  it("denies mutations on an archived resource and preserves existing references", async () => {
    await archiveLibraryResource(
      { userId: USER_B, workspaceId: WS1, resourceId: resourceB.resourceId, confirm: true },
      prisma
    );
    const activeRefs = await prisma.libraryResourceTask.count({
      where: { workspaceId: WS1, resourceId: resourceB.resourceId, removedAt: null }
    });
    expect(activeRefs).toBeGreaterThan(0);

    await expect(
      createLibraryTaskReference(
        { userId: USER_A, workspaceId: WS1, resourceId: resourceB.resourceId, targetId: taskA.id },
        prisma
      )
    ).rejects.toMatchObject({ status: 409, code: "RESOURCE_ARCHIVED" });
    await expect(
      removeLibraryProjectReference(
        { userId: USER_A, workspaceId: WS1, resourceId: resourceB.resourceId, targetId: projectA.id },
        prisma
      )
    ).rejects.toMatchObject({ status: 409, code: "RESOURCE_ARCHIVED" });

    const listed = await listLibraryResourceReferences(
      { userId: USER_A, workspaceId: WS1, resourceId: resourceB.resourceId },
      prisma
    );
    expect(listed.projects.some((ref) => ref.id === projectA.id)).toBe(true);
    const management = await getLibraryReferenceManagementData(
      { userId: USER_A, workspaceId: WS1, resourceId: resourceB.resourceId },
      prisma
    );
    expect(management.canAddTask).toBe(false);
    expect(management.canAddProject).toBe(false);
    expect(management.canRemoveTask).toBe(false);
    expect(management.canRemoveProject).toBe(false);
  });

  it("denies references on archived Tasks/Projects and archived Workspaces", async () => {
    await prisma.researchTask.update({
      where: { workspaceId_id: { workspaceId: WS1, id: taskB.id } },
      data: { archivedAt: new Date() }
    });
    await expect(
      createLibraryTaskReference(
        { userId: USER_A, workspaceId: WS1, resourceId: resourceA.resourceId, targetId: taskB.id },
        prisma
      )
    ).rejects.toMatchObject({ status: 409, code: "TASK_ARCHIVED" });

    await prisma.project.update({
      where: { workspaceId_id: { workspaceId: WS1, id: projectA.id } },
      data: { archived: true }
    });
    await expect(
      createLibraryProjectReference(
        { userId: USER_A, workspaceId: WS1, resourceId: resourceA.resourceId, targetId: projectA.id },
        prisma
      )
    ).rejects.toMatchObject({ status: 409, code: "PROJECT_ARCHIVED" });

    const archivedWorkspaceResource = await createResource({
      workspaceId: WS_ARCHIVED,
      ownerId: USER_OWNER,
      ownerName: "Workspace Owner",
      label: "archived-workspace-resource"
    });
    const archivedWorkspaceTask = await createTask(
      WS_ARCHIVED,
      "Archived Workspace Task",
      USER_OWNER
    );
    await expect(
      createLibraryTaskReference(
        {
          userId: USER_OWNER,
          workspaceId: WS_ARCHIVED,
          resourceId: archivedWorkspaceResource.resourceId,
          targetId: archivedWorkspaceTask.id
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 403, code: "WORKSPACE_READ_ONLY" });
  });

  it("does not delete either endpoint when a reference is removed", async () => {
    const before = {
      resource: await prisma.libraryResource.count({ where: { id: resourceA.resourceId } }),
      task: await prisma.researchTask.count({ where: { id: taskA.id } }),
      project: await prisma.project.count({ where: { id: projectA.id } })
    };
    await removeLibraryTaskReference(
      { userId: USER_A, workspaceId: WS1, resourceId: resourceA.resourceId, targetId: taskA.id },
      prisma
    );
    const after = {
      resource: await prisma.libraryResource.count({ where: { id: resourceA.resourceId } }),
      task: await prisma.researchTask.count({ where: { id: taskA.id } }),
      project: await prisma.project.count({ where: { id: projectA.id } })
    };
    expect(after).toEqual(before);
  });

  it("handles concurrent creation and removal deterministically", async () => {
    const target = await createTask(WS1, "Concurrent Task", USER_OWNER);
    const results = await Promise.all([
      createLibraryTaskReference(
        { userId: USER_OWNER, workspaceId: WS1, resourceId: resourceA.resourceId, targetId: target.id },
        prisma
      ),
      createLibraryTaskReference(
        { userId: USER_OWNER, workspaceId: WS1, resourceId: resourceA.resourceId, targetId: target.id },
        prisma
      )
    ]);
    expect(results.filter((result) => result.created)).toHaveLength(1);
    expect(new Set(results.map((result) => result.reference.referenceId)).size).toBe(1);
    expect(
      await prisma.libraryResourceTask.count({
        where: { workspaceId: WS1, resourceId: resourceA.resourceId, taskId: target.id, removedAt: null }
      })
    ).toBe(1);

    const removals = await Promise.all([
      removeLibraryTaskReference(
        { userId: USER_OWNER, workspaceId: WS1, resourceId: resourceA.resourceId, targetId: target.id },
        prisma
      ),
      removeLibraryTaskReference(
        { userId: USER_OWNER, workspaceId: WS1, resourceId: resourceA.resourceId, targetId: target.id },
        prisma
      )
    ]);
    expect(removals.filter((result) => result.removed)).toHaveLength(1);
  });

  it("returns only access-filtered resources in Task/Project overview lists", async () => {    const privateRef = await prisma.libraryResourceProject.create({
      data: {
        workspaceId: WS1,
        resourceId: privateResource.resourceId,
        projectId: projectA.id,
        createdByNameSnapshot: "legacy",
        removedAt: null
      }
    });
    const groupsForMemberB = await listWorkspaceProjectReferences(
      { workspaceId: WS1, viewerId: USER_B },
      prisma
    );
    expect(
      groupsForMemberB.flatMap((group) => group.resources.map((resource) => resource.resourceId))
    ).not.toContain(privateResource.resourceId);

    const groupsForOwnerA = await listWorkspaceProjectReferences(
      { workspaceId: WS1, viewerId: USER_A },
      prisma
    );
    // PRIVATE is still outside the enabled WORKSPACE release gate even for its
    // owner, so the overview never leaks it.
    expect(
      groupsForOwnerA.flatMap((group) => group.resources.map((resource) => resource.resourceId))
    ).not.toContain(privateResource.resourceId);

    await prisma.libraryResourceProject.delete({ where: { id: privateRef.id } });
  });

  it("lets Workspace deletion cascade tenant-owned references without deleting users", async () => {
    const workspace = await prisma.workspace.create({
      data: { name: `L1a08 Delete Workspace ${run}` }
    });
    await prisma.workspaceMembership.create({
      data: { workspaceId: workspace.id, userId: USER_A, role: "member" }
    });
    const resource = await createResource({
      workspaceId: workspace.id,
      ownerId: USER_A,
      ownerName: "Member A",
      label: "delete-workspace-resource"
    });
    const task = await createTask(workspace.id, "Delete Workspace Task", USER_A);
    await prisma.libraryResourceTask.create({
      data: {
        workspaceId: workspace.id,
        resourceId: resource.resourceId,
        taskId: task.id,
        createdById: USER_A,
        createdByNameSnapshot: "Member A"
      }
    });

    await prisma.workspace.delete({ where: { id: workspace.id } });
    expect(await prisma.libraryResource.count({ where: { workspaceId: workspace.id } })).toBe(0);
    expect(await prisma.researchTask.count({ where: { workspaceId: workspace.id } })).toBe(0);
    expect(await prisma.libraryResourceTask.count({ where: { workspaceId: workspace.id } })).toBe(0);
    expect(await prisma.user.count({ where: { id: USER_A } })).toBe(1);
  });
});
