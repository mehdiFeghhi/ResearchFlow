import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  createDeferredWorkspaceGuard,
  createTaskWorkspaceVerifier
} from "./background/workspace-guard";
import { createWorker } from "./background/worker";
import { canAccessPaperForUser, canMutatePaperForUser, canUsePaperForEmbedding } from "./paper-access";
import { listLibraryCatalog, resolveLibraryCatalogResource } from "./library-catalog";
import {
  getLibraryResourceManagementView,
  updateLibraryResourceDescription
} from "./library-resource-management";
import {
  createLibraryProjectReference,
  createLibraryTaskReference,
  listLibraryResourceReferences,
  listWorkspaceProjectReferences,
  removeLibraryTaskReference
} from "./library-references";
import { resolveLibraryResourceAccess } from "./library-access";

/**
 * L1a-09 independent security regression suite. PostgreSQL is the source of
 * truth: every fixture is real, every attack is executed against the actual
 * services, and the background validator/guard are instantiated against the
 * same disposable database.
 */
const databaseUrl = process.env.L1A09_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|l1a09/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive L1a-09 tests against "${databaseName}": the database name must contain "test" or "l1a09".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("L1A09_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const run = `l1a09-${Date.now()}`;
const WS1 = `${run}-ws-1`;
const WS2 = `${run}-ws-2`;
const WS_ARCHIVED = `${run}-ws-archived`;
const USER_OWNER = `${run}-owner`;
const USER_ADMIN = `${run}-admin`;
const USER_MEMBER = `${run}-member`;
const USER_REVOKED = `${run}-revoked`;
const USER_OUTSIDER = `${run}-outsider`;

let prisma: PrismaClient;
let verifyTaskWorkspace: ReturnType<typeof createTaskWorkspaceVerifier>;
let canRunDeferredWorkspaceWrite: ReturnType<typeof createDeferredWorkspaceGuard>;

interface Fixture {
  resourceId: string;
  paperId: string;
  title: string;
}

async function createResource(input: {
  workspaceId: string;
  ownerId: string;
  title: string;
  scope?: "WORKSPACE" | "PRIVATE" | "TASK_PARTICIPANTS";
  state?: "ACTIVE" | "ARCHIVED";
  importedById?: string;
}): Promise<Fixture> {
  const paper = await prisma.paper.create({
    data: {
      title: input.title,
      authors: ["L1a-09 Author"],
      source: "manual",
      sourceId: `${run}-${input.title}`
    }
  });
  await prisma.workspacePaper.create({
    data: {
      workspaceId: input.workspaceId,
      paperId: paper.id,
      importedById: input.importedById ?? input.ownerId,
      state: input.state === "ARCHIVED" ? "archived" : "visible"
    }
  });
  const resource = await prisma.libraryResource.create({
    data: {
      workspaceId: input.workspaceId,
      paperId: paper.id,
      category: "PAPER",
      title: paper.title,
      ownerId: input.ownerId,
      ownerNameSnapshot: "Owner",
      accessScope: input.scope ?? "WORKSPACE",
      state: input.state ?? "ACTIVE",
      archivedAt: input.state === "ARCHIVED" ? new Date() : null
    }
  });
  return { resourceId: resource.id, paperId: paper.id, title: paper.title };
}

function taskShape(createdById: string, paperId: string) {
  return {
    id: `task-${paperId}`,
    type: "embedding.generate",
    createdById,
    payload: { paperId }
  };
}

describeDb("L1a-09 Research Library security acceptance", () => {
  let workspaceResource: Fixture;
  let privateResource: Fixture;
  let taskScopedResource: Fixture;
  let revokedResource: Fixture;
  let archivedResource: Fixture;
  let narrowedResource: Fixture;
  let foreignResource: Fixture;
  let task: { id: string };
  let project: { id: string };

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
    verifyTaskWorkspace = createTaskWorkspaceVerifier(prisma);
    canRunDeferredWorkspaceWrite = createDeferredWorkspaceGuard(prisma);

    await prisma.user.createMany({
      data: [
        { id: USER_OWNER, email: `${USER_OWNER}@example.test`, name: "Owner", passwordHash: "test" },
        { id: USER_ADMIN, email: `${USER_ADMIN}@example.test`, name: "Admin", passwordHash: "test" },
        { id: USER_MEMBER, email: `${USER_MEMBER}@example.test`, name: "Member", passwordHash: "test" },
        { id: USER_REVOKED, email: `${USER_REVOKED}@example.test`, name: "Revoked", passwordHash: "test" },
        { id: USER_OUTSIDER, email: `${USER_OUTSIDER}@example.test`, name: "Outsider", passwordHash: "test" }
      ]
    });
    await prisma.workspace.createMany({
      data: [
        { id: WS1, name: "L1a09 Primary", status: "ACTIVE" },
        { id: WS2, name: "L1a09 Foreign", status: "ACTIVE" },
        { id: WS_ARCHIVED, name: "L1a09 Archived", status: "ARCHIVED" }
      ]
    });
    await prisma.workspaceMembership.createMany({
      data: [
        { workspaceId: WS1, userId: USER_OWNER, role: "owner" },
        { workspaceId: WS1, userId: USER_ADMIN, role: "admin" },
        { workspaceId: WS1, userId: USER_MEMBER, role: "member" },
        { workspaceId: WS1, userId: USER_REVOKED, role: "member" },
        { workspaceId: WS2, userId: USER_OUTSIDER, role: "owner" },
        { workspaceId: WS_ARCHIVED, userId: USER_OWNER, role: "owner" }
      ]
    });

    workspaceResource = await createResource({
      workspaceId: WS1,
      ownerId: USER_MEMBER,
      title: `Security Workspace Resource ${run}`
    });
    privateResource = await createResource({
      workspaceId: WS1,
      ownerId: USER_MEMBER,
      title: `Security Private Resource ${run}`,
      scope: "PRIVATE"
    });
    taskScopedResource = await createResource({
      workspaceId: WS1,
      ownerId: USER_MEMBER,
      title: `Security Task Resource ${run}`,
      scope: "TASK_PARTICIPANTS"
    });
    revokedResource = await createResource({
      workspaceId: WS1,
      ownerId: USER_REVOKED,
      title: `Security Revoked Resource ${run}`,
      importedById: USER_REVOKED
    });
    archivedResource = await createResource({
      workspaceId: WS1,
      ownerId: USER_MEMBER,
      title: `Security Archived Resource ${run}`,
      state: "ARCHIVED"
    });
    narrowedResource = await createResource({
      workspaceId: WS1,
      ownerId: USER_MEMBER,
      title: `Security Narrowed Resource ${run}`
    });
    foreignResource = await createResource({
      workspaceId: WS2,
      ownerId: USER_OUTSIDER,
      title: `Security Foreign Resource ${run}`
    });

    task = await prisma.researchTask.create({
      data: {
        workspaceId: WS1,
        title: `Security Task ${run}`,
        createdById: USER_MEMBER,
        createdByNameSnapshot: "Member"
      },
      select: { id: true }
    });
    project = await prisma.project.create({
      data: { workspaceId: WS1, name: `Security Project ${run}`, createdById: USER_OWNER },
      select: { id: true }
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.workspace.deleteMany({ where: { id: { in: [WS1, WS2, WS_ARCHIVED] } } });
    await prisma.paper.deleteMany({ where: { sourceId: { startsWith: run } } });
    await prisma.user.deleteMany({
      where: { id: { in: [USER_OWNER, USER_ADMIN, USER_MEMBER, USER_REVOKED, USER_OUTSIDER] } }
    });
    await prisma.$disconnect();
  });

  it("S01/S02/S03 — membership revocation revokes every synchronous read path immediately", async () => {
    // Baseline: the member can read the resource.
    let access = await resolveLibraryResourceAccess(
      { userId: USER_REVOKED, workspaceId: WS1, resourceId: revokedResource.resourceId },
      prisma
    );
    expect(access.ok).toBe(true);

    await prisma.workspaceMembership.update({
      where: { workspaceId_userId: { workspaceId: WS1, userId: USER_REVOKED } },
      data: { status: "DISABLED" }
    });

    access = await resolveLibraryResourceAccess(
      { userId: USER_REVOKED, workspaceId: WS1, resourceId: revokedResource.resourceId },
      prisma
    );
    expect(access).toMatchObject({ ok: false, status: 404 });

    await expect(
      getLibraryResourceManagementView(
        { userId: USER_REVOKED, workspaceId: WS1, resourceId: revokedResource.resourceId },
        prisma
      )
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      listLibraryResourceReferences(
        { userId: USER_REVOKED, workspaceId: WS1, resourceId: revokedResource.resourceId },
        prisma
      )
    ).rejects.toMatchObject({ status: 404 });
    expect(await canAccessPaperForUser(USER_REVOKED, WS1, revokedResource.paperId, prisma)).toBe(false);
    expect(await canUsePaperForEmbedding(USER_REVOKED, WS1, revokedResource.paperId, prisma)).toBe(false);
    expect(await canMutatePaperForUser(USER_REVOKED, WS1, revokedResource.paperId, prisma)).toBe(false);

    const catalog = await listLibraryCatalog({ userId: USER_REVOKED, workspaceId: WS1 }, prisma);
    expect(catalog).toMatchObject({ ok: false, reason: "WORKSPACE_INACCESSIBLE" });
  });

  it("S02/S09/S19 — cross-Workspace IDOR and direct database substitution are denied", async () => {
    const cross = await resolveLibraryResourceAccess(
      { userId: USER_OUTSIDER, workspaceId: WS1, resourceId: workspaceResource.resourceId },
      prisma
    );
    expect(cross).toMatchObject({ ok: false, status: 404 });

    const wrongContext = await resolveLibraryResourceAccess(
      { userId: USER_MEMBER, workspaceId: WS2, resourceId: foreignResource.resourceId },
      prisma
    );
    expect(wrongContext).toMatchObject({ ok: false, status: 404 });

    await expect(
      resolveLibraryCatalogResource(
        { userId: USER_OUTSIDER, workspaceId: WS1, resourceId: workspaceResource.resourceId },
        prisma
      )
    ).resolves.toMatchObject({ ok: false, status: 404 });

    const auditBefore = await prisma.auditEvent.count({ where: { workspaceId: WS1 } });
    await expect(
      createLibraryTaskReference(
        { userId: USER_OUTSIDER, workspaceId: WS1, resourceId: workspaceResource.resourceId, targetId: task.id },
        prisma
      )
    ).rejects.toMatchObject({ status: 404 });
    expect(await prisma.auditEvent.count({ where: { workspaceId: WS1 } })).toBe(auditBefore);

    await expect(
      listWorkspaceProjectReferences({ workspaceId: WS1, viewerId: USER_OUTSIDER }, prisma)
    ).rejects.toMatchObject({ status: 404 });

    await expect(
      prisma.libraryResourceTask.create({
        data: {
          workspaceId: WS1,
          resourceId: workspaceResource.resourceId,
          taskId: (
            await prisma.researchTask.create({
              data: {
                workspaceId: WS2,
                title: `Foreign Task ${run}`,
                createdByNameSnapshot: "Outsider"
              }
            })
          ).id,
          createdByNameSnapshot: "Cross tenant"
        }
      })
    ).rejects.toThrow();
  });

  it("S10/S11 — PRIVATE and TASK_PARTICIPANTS are not exposed to roles or owners", async () => {
    for (const resource of [privateResource, taskScopedResource]) {
      await expect(
        resolveLibraryResourceAccess(
          { userId: USER_ADMIN, workspaceId: WS1, resourceId: resource.resourceId },
          prisma
        )
      ).resolves.toMatchObject({ ok: false, status: 404 });
      await expect(
        getLibraryResourceManagementView(
          { userId: USER_ADMIN, workspaceId: WS1, resourceId: resource.resourceId },
          prisma
        )
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        listLibraryResourceReferences(
          { userId: USER_ADMIN, workspaceId: WS1, resourceId: resource.resourceId },
          prisma
        )
      ).rejects.toMatchObject({ status: 404 });
    }

    // PRIVATE is readable by its owner through the resolver, but the L1a-05
    // release gate keeps it out of the catalog even for that owner.
    const ownerPrivate = await resolveLibraryResourceAccess(
      { userId: USER_MEMBER, workspaceId: WS1, resourceId: privateResource.resourceId },
      prisma
    );
    expect(ownerPrivate.ok).toBe(true);
    const catalog = await listLibraryCatalog(
      { userId: USER_MEMBER, workspaceId: WS1, query: privateResource.title },
      prisma
    );
    expect(catalog.ok).toBe(true);
    if (catalog.ok) {
      expect(catalog.total).toBe(0);
      expect(catalog.rows).toHaveLength(0);
    }
  });

  it("S05/S06/S07/S08 — references do not grant access to either endpoint", async () => {
    await createLibraryTaskReference(
      { userId: USER_MEMBER, workspaceId: WS1, resourceId: workspaceResource.resourceId, targetId: task.id },
      prisma
    );
    await createLibraryProjectReference(
      { userId: USER_MEMBER, workspaceId: WS1, resourceId: workspaceResource.resourceId, targetId: project.id },
      prisma
    );

    // The reference does not make the resource readable to a non-member.
    expect(
      await resolveLibraryResourceAccess(
        { userId: USER_OUTSIDER, workspaceId: WS1, resourceId: workspaceResource.resourceId },
        prisma
      )
    ).toMatchObject({ ok: false, status: 404 });

    // Adding a reference did not change the resource's scope.
    const resource = await prisma.libraryResource.findUniqueOrThrow({
      where: { id: workspaceResource.resourceId }
    });
    expect(resource.accessScope).toBe("WORKSPACE");

    // A legacy PRIVATE reference is retained in the database but filtered from
    // the Project overview for every viewer (PRIVATE is outside the release).
    const legacy = await prisma.libraryResourceProject.create({
      data: {
        workspaceId: WS1,
        resourceId: privateResource.resourceId,
        projectId: project.id,
        createdByNameSnapshot: "legacy"
      }
    });
    const groups = await listWorkspaceProjectReferences(
      { workspaceId: WS1, viewerId: USER_MEMBER },
      prisma
    );
    expect(
      groups.flatMap((group) => group.resources.map((entry) => entry.resourceId))
    ).not.toContain(privateResource.resourceId);
    await prisma.libraryResourceProject.delete({ where: { id: legacy.id } });
  });

  it("S12/S13 — archived resources are read-only across management, references and save/derivation paths", async () => {
    const access = await resolveLibraryResourceAccess(
      { userId: USER_MEMBER, workspaceId: WS1, resourceId: archivedResource.resourceId },
      prisma
    );
    expect(access.ok).toBe(true);
    if (access.ok) {
      expect(access.permissions.editDescription).toBe(false);
      expect(access.permissions.restore).toBe(true);
    }

    await expect(
      updateLibraryResourceDescription(
        {
          userId: USER_MEMBER,
          workspaceId: WS1,
          resourceId: archivedResource.resourceId,
          description: "should not apply"
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      createLibraryProjectReference(
        {
          userId: USER_MEMBER,
          workspaceId: WS1,
          resourceId: archivedResource.resourceId,
          targetId: project.id
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 409, code: "RESOURCE_ARCHIVED" });
    await expect(
      removeLibraryTaskReference(
        {
          userId: USER_MEMBER,
          workspaceId: WS1,
          resourceId: archivedResource.resourceId,
          targetId: task.id
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 409, code: "RESOURCE_ARCHIVED" });

    expect(await canAccessPaperForUser(USER_MEMBER, WS1, archivedResource.paperId, prisma)).toBe(true);
    expect(await canUsePaperForEmbedding(USER_MEMBER, WS1, archivedResource.paperId, prisma)).toBe(false);
    expect(await canMutatePaperForUser(USER_MEMBER, WS1, archivedResource.paperId, prisma)).toBe(false);
  });

  it("S15 — background execution re-authorizes membership, scope and archived state", async () => {
    // Active baseline.
    await expect(
      verifyTaskWorkspace({
        workspaceId: WS1,
        task: taskShape(USER_MEMBER, workspaceResource.paperId)
      })
    ).resolves.toEqual({ ok: true });
    await expect(
      canRunDeferredWorkspaceWrite(WS1, workspaceResource.paperId, USER_MEMBER)
    ).resolves.toBe(true);

    // Membership revocation after enqueue/request.
    await prisma.workspaceMembership.update({
      where: { workspaceId_userId: { workspaceId: WS1, userId: USER_MEMBER } },
      data: { status: "DISABLED" }
    });
    await expect(
      verifyTaskWorkspace({
        workspaceId: WS1,
        task: taskShape(USER_MEMBER, workspaceResource.paperId)
      })
    ).resolves.toMatchObject({ ok: false, reason: "creator membership no longer active" });
    await expect(
      canRunDeferredWorkspaceWrite(WS1, workspaceResource.paperId, USER_MEMBER)
    ).resolves.toBe(false);

    // Run the actual worker against the real database. The handler must never
    // execute after the creator's membership is revoked.
    const queued = await prisma.backgroundTask.create({
      data: {
        workspaceId: WS1,
        createdById: USER_MEMBER,
        type: "embedding.generate",
        payload: { paperId: workspaceResource.paperId },
        runAfter: new Date(0)
      }
    });
    const handler = vi.fn(async () => ({ ok: true }));
    const worker = createWorker({
      db: prisma,
      validateWorkspace: verifyTaskWorkspace,
      handlers: { "embedding.generate": handler },
      config: {
        concurrency: 1,
        pollIntervalMs: 10_000,
        staleAfterMs: 60_000,
        heartbeatMs: 30_000,
        shutdownGraceMs: 1_000,
        maxAttempts: 3
      },
      workerId: "l1a09-security-worker",
      logger: () => {}
    });
    await worker.runOnce();
    expect(handler).not.toHaveBeenCalled();
    expect(
      (await prisma.backgroundTask.findUniqueOrThrow({ where: { id: queued.id } })).status
    ).toBe("FAILED");

    await prisma.workspaceMembership.update({
      where: { workspaceId_userId: { workspaceId: WS1, userId: USER_MEMBER } },
      data: { status: "ACTIVE" }
    });

    // Scope narrowing after enqueue/request (direct DB is the adversarial path;
    // the L1a-06 API itself rejects PRIVATE while the release gate is closed).
    await prisma.libraryResource.update({
      where: { id: narrowedResource.resourceId },
      data: { accessScope: "PRIVATE" }
    });
    await expect(
      verifyTaskWorkspace({
        workspaceId: WS1,
        task: taskShape(USER_MEMBER, narrowedResource.paperId)
      })
    ).resolves.toMatchObject({ ok: false, reason: "resource no longer readable under the current scope" });
    await expect(
      canRunDeferredWorkspaceWrite(WS1, narrowedResource.paperId, USER_MEMBER)
    ).resolves.toBe(false);
    await prisma.libraryResource.update({
      where: { id: narrowedResource.resourceId },
      data: { accessScope: "WORKSPACE" }
    });

    // Archived resource after enqueue/request.
    await expect(
      verifyTaskWorkspace({
        workspaceId: WS1,
        task: taskShape(USER_MEMBER, archivedResource.paperId)
      })
    ).resolves.toMatchObject({ ok: false, reason: "resource archived in workspace" });
    await expect(
      canRunDeferredWorkspaceWrite(WS1, archivedResource.paperId, USER_MEMBER)
    ).resolves.toBe(false);

    // Archived Workspace.
    await expect(
      verifyTaskWorkspace({
        workspaceId: WS_ARCHIVED,
        task: taskShape(USER_OWNER, archivedResource.paperId)
      })
    ).resolves.toMatchObject({ ok: false, reason: "workspace archived" });

    // Cross-workspace payload substitution.
    await expect(
      verifyTaskWorkspace({
        workspaceId: WS1,
        task: taskShape(USER_OUTSIDER, foreignResource.paperId)
      })
    ).resolves.toEqual({ ok: false, reason: "creator membership no longer active" });
  });

  it("S16/S17 — catalog rows, filters, counts and facets exclude inaccessible resources", async () => {
    const catalog = await listLibraryCatalog(
      { userId: USER_MEMBER, workspaceId: WS1, shelf: "ALL" },
      prisma
    );
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) return;
    const serialized = JSON.stringify(catalog);
    expect(serialized).not.toContain(privateResource.title);
    expect(serialized).not.toContain(taskScopedResource.title);
    expect(serialized).not.toContain(foreignResource.title);
    // The archived WORKSPACE resource is intentionally present on the ALL shelf.
    expect(catalog.rows.map((row) => row.resourceId)).toContain(archivedResource.resourceId);
    expect(catalog.rows.map((row) => row.resourceId)).not.toContain(privateResource.resourceId);
    expect(catalog.rows.map((row) => row.resourceId)).not.toContain(foreignResource.resourceId);
  });

  it("S14/S18/S19 — duplicate active references and cross-tenant inserts are rejected by PostgreSQL", async () => {
    await createLibraryTaskReference(
      { userId: USER_MEMBER, workspaceId: WS1, resourceId: workspaceResource.resourceId, targetId: task.id },
      prisma
    );
    await expect(
      prisma.libraryResourceTask.create({
        data: {
          workspaceId: WS1,
          resourceId: workspaceResource.resourceId,
          taskId: task.id,
          createdByNameSnapshot: "duplicate"
        }
      })
    ).rejects.toThrow();

    // Reference removal is soft and leaves endpoints intact.
    await removeLibraryTaskReference(
      { userId: USER_MEMBER, workspaceId: WS1, resourceId: workspaceResource.resourceId, targetId: task.id },
      prisma
    );
    expect(
      await prisma.libraryResourceTask.count({
        where: { workspaceId: WS1, resourceId: workspaceResource.resourceId, taskId: task.id }
      })
    ).toBeGreaterThanOrEqual(1);
    expect(await prisma.libraryResource.count({ where: { id: workspaceResource.resourceId } })).toBe(1);
    expect(await prisma.researchTask.count({ where: { id: task.id } })).toBe(1);
  });
});
