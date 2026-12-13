import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Prisma, PrismaClient } from "@prisma/client";
import { truncateDisposableFixture } from "../../../test-support/truncate-fixtures";

/**
 * L1a-01 database invariants for the Library catalog/reference schema.
 *
 * These tests need a real, disposable PostgreSQL database with the full
 * migration history applied. They are skipped unless L1A01_TEST_DATABASE_URL is
 * set, so the normal unit-test job (which has no database) stays green.
 *
 *   dropdb --if-exists paper_viewer_l1a01_test
 *   createdb paper_viewer_l1a01_test
 *   DATABASE_URL=… DIRECT_URL=… pnpm --filter @paper-viewer/db exec prisma migrate deploy --schema prisma/schema.prisma
 *   L1A01_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/db test:library-resource-db
 */
const databaseUrl = process.env.L1A01_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|l1a01/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive L1a-01 tests against "${databaseName}": the database name must contain "test" or "l1a01".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("L1A01_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) {
  assertDisposableDatabase(databaseUrl);
}

const describeDb = databaseUrl ? describe : describe.skip;

let prisma: PrismaClient;
let sequence = 0;

interface SeededWorkspace {
  userId: string;
  workspaceId: string;
  paperId: string;
  paperFileId: string;
  paperTitle: string;
}

type ResourceOverrides = Partial<Prisma.LibraryResourceUncheckedCreateInput>;
type TaskRefOverrides = Partial<Prisma.LibraryResourceTaskUncheckedCreateInput>;
type ProjectRefOverrides = Partial<Prisma.LibraryResourceProjectUncheckedCreateInput>;

async function seedWorkspaceWithPaper(label = "seed"): Promise<SeededWorkspace> {
  sequence += 1;
  const user = await prisma.user.create({
    data: {
      email: `l1a01-${sequence}@example.com`,
      passwordHash: "test",
      name: `L1a01 User ${sequence}`
    }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `L1a01 ${label} ${sequence}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  const paper = await prisma.paper.create({
    data: {
      title: `L1a01 Paper ${label} ${sequence}`,
      authors: [],
      source: "test",
      sourceId: `l1a01-${label}-${sequence}`
    }
  });
  await prisma.workspacePaper.create({
    data: { workspaceId: workspace.id, paperId: paper.id, importedById: user.id }
  });
  const paperFile = await prisma.paperFile.create({
    data: {
      paperId: paper.id,
      ownerWorkspaceId: workspace.id,
      objectKey: `workspaces/${workspace.id}/papers/${paper.id}/files/l1a01-${sequence}.pdf`,
      fileName: `l1a01-${sequence}.pdf`,
      contentType: "application/pdf",
      byteLength: 128,
      sha256: `l1a01-sha-${sequence}`
    }
  });
  return {
    userId: user.id,
    workspaceId: workspace.id,
    paperId: paper.id,
    paperFileId: paperFile.id,
    paperTitle: paper.title
  };
}

async function createResource(
  seed: SeededWorkspace,
  overrides: ResourceOverrides = {}
) {
  return prisma.libraryResource.create({
    data: {
      workspaceId: seed.workspaceId,
      paperId: seed.paperId,
      category: "PAPER",
      title: seed.paperTitle,
      ownerId: seed.userId,
      ownerNameSnapshot: "Owner snapshot",
      ...overrides
    }
  });
}

async function createTask(seed: SeededWorkspace, title = "Task") {
  return prisma.researchTask.create({
    data: {
      workspaceId: seed.workspaceId,
      title,
      createdById: seed.userId,
      createdByNameSnapshot: "Creator snapshot"
    }
  });
}

async function createProject(seed: SeededWorkspace, name = "Project") {
  return prisma.project.create({
    data: { workspaceId: seed.workspaceId, name, createdById: seed.userId }
  });
}

function taskRef(
  seed: SeededWorkspace,
  resourceId: string,
  taskId: string,
  overrides: TaskRefOverrides = {}
) {
  return prisma.libraryResourceTask.create({
    data: {
      workspaceId: seed.workspaceId,
      resourceId,
      taskId,
      createdById: seed.userId,
      createdByNameSnapshot: "Creator snapshot",
      ...overrides
    }
  });
}

function projectRef(
  seed: SeededWorkspace,
  resourceId: string,
  projectId: string,
  overrides: ProjectRefOverrides = {}
) {
  return prisma.libraryResourceProject.create({
    data: {
      workspaceId: seed.workspaceId,
      resourceId,
      projectId,
      createdById: seed.userId,
      createdByNameSnapshot: "Creator snapshot",
      ...overrides
    }
  });
}

describeDb("L1a-01 LibraryResource catalog and reference invariants", () => {
  beforeAll(() => {
    prisma = new PrismaClient({ datasourceUrl: databaseUrl! });
  });

  beforeEach(async () => {
    await truncateDisposableFixture(
      prisma,
      'TRUNCATE TABLE "LibraryResourceTask", "LibraryResourceProject", "LibraryResource", "TaskAssignment", "TaskDependency", "TaskDeliverable", "ResearchTask", "Project", "DocumentVersion", "Document", "PaperFile", "WorkspacePaper", "Paper", "WorkspaceMembership", "Workspace", "User" RESTART IDENTITY CASCADE'
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("creates a PAPER resource scoped to its Workspace while global Paper metadata remains readable", async () => {
    const first = await seedWorkspaceWithPaper("first");
    const second = await seedWorkspaceWithPaper("second");
    const resource = await createResource(first);

    const own = await prisma.libraryResource.findFirst({
      where: { id: resource.id, workspaceId: first.workspaceId },
      include: { workspacePaper: { include: { paper: true } } }
    });
    expect(own).not.toBeNull();
    expect(own?.category).toBe("PAPER");
    expect(own?.accessScope).toBe("WORKSPACE");
    expect(own?.state).toBe("ACTIVE");
    expect(own?.workspacePaper.workspaceId).toBe(first.workspaceId);
    expect(own?.workspacePaper.paper.id).toBe(first.paperId);

    // Another tenant cannot see the catalog row through a Workspace-scoped query.
    const foreign = await prisma.libraryResource.findFirst({
      where: { id: resource.id, workspaceId: second.workspaceId }
    });
    expect(foreign).toBeNull();

    // The global bibliographic identity is independently readable; Library
    // visibility is the Workspace-owned wrapper, not the Paper row.
    const globalPaper = await prisma.paper.findUnique({ where: { id: first.paperId } });
    expect(globalPaper?.title).toBe(first.paperTitle);
  });

  it("does not expose a PRIVATE resource or its private bytes through another Workspace's scoped queries", async () => {
    const ownerWorkspace = await seedWorkspaceWithPaper("private-owner");
    const otherWorkspace = await seedWorkspaceWithPaper("private-other");
    const resource = await createResource(ownerWorkspace, {
      accessScope: "PRIVATE",
      ownerId: ownerWorkspace.userId
    });

    const foreignResource = await prisma.libraryResource.findFirst({
      where: { workspaceId: otherWorkspace.workspaceId, paperId: ownerWorkspace.paperId }
    });
    const foreignWorkspacePaper = await prisma.workspacePaper.findFirst({
      where: { workspaceId: otherWorkspace.workspaceId, paperId: ownerWorkspace.paperId }
    });
    const foreignPaperFile = await prisma.paperFile.findFirst({
      where: { ownerWorkspaceId: otherWorkspace.workspaceId, paperId: ownerWorkspace.paperId }
    });

    expect(foreignResource).toBeNull();
    expect(foreignWorkspacePaper).toBeNull();
    expect(foreignPaperFile).toBeNull();

    // The global Paper row can still be read. This is the exact boundary: the
    // resolver/API (L1a-04) must never translate that global metadata read into
    // LibraryResource, PaperFile, annotation, comment, reading-state or chat
    // access. Prisma itself is not an authorization layer; unscoped reads are
    // not a supported product path.
    const globalPaper = await prisma.paper.findUnique({ where: { id: ownerWorkspace.paperId } });
    expect(globalPaper?.title).toBe(ownerWorkspace.paperTitle);

    const ownerView = await prisma.libraryResource.findFirst({
      where: { id: resource.id, workspaceId: ownerWorkspace.workspaceId }
    });
    expect(ownerView?.accessScope).toBe("PRIVATE");
  });

  it("enforces one LibraryResource per Workspace and Paper", async () => {
    const seed = await seedWorkspaceWithPaper();
    await createResource(seed);

    await expect(createResource(seed)).rejects.toThrow();
    expect(
      await prisma.libraryResource.count({
        where: { workspaceId: seed.workspaceId, paperId: seed.paperId }
      })
    ).toBe(1);
  });

  it("rejects a resource for a Paper the Workspace does not own", async () => {
    const first = await seedWorkspaceWithPaper("first");
    const second = await seedWorkspaceWithPaper("second");

    await expect(
      createResource(first, { workspaceId: first.workspaceId, paperId: second.paperId })
    ).rejects.toThrow();

    await expect(
      createResource(second, { workspaceId: second.workspaceId, paperId: first.paperId })
    ).rejects.toThrow();

    expect(await prisma.libraryResource.count()).toBe(0);
  });

  it("rejects cross-Workspace and cross-Paper identity at the composite FK boundary", async () => {
    const first = await seedWorkspaceWithPaper("first");
    const second = await seedWorkspaceWithPaper("second");

    // Same Workspace id, but the Paper belongs to the other Workspace.
    await expect(
      prisma.libraryResource.create({
        data: {
          workspaceId: first.workspaceId,
          paperId: second.paperId,
          category: "PAPER",
          title: "forged",
          ownerNameSnapshot: "forged"
        }
      })
    ).rejects.toThrow();

    // A global Paper with no WorkspacePaper in the target Workspace cannot be
    // wrapped.
    sequence += 1;
    const globalOnly = await prisma.paper.create({
      data: {
        title: `Global only ${sequence}`,
        authors: [],
        source: "test",
        sourceId: `l1a01-global-only-${sequence}`
      }
    });
    await expect(
      prisma.libraryResource.create({
        data: {
          workspaceId: first.workspaceId,
          paperId: globalOnly.id,
          category: "PAPER",
          title: globalOnly.title,
          ownerNameSnapshot: "forged"
        }
      })
    ).rejects.toThrow();

    expect(await prisma.libraryResource.count()).toBe(0);
  });

  it("rejects non-PAPER categories and active archive timestamps while allowing historical archived rows without a timestamp", async () => {
    const seed = await seedWorkspaceWithPaper();

    await expect(createResource(seed, { category: "BOOK" })).rejects.toThrow();
    await expect(createResource(seed, { category: "DATASET" })).rejects.toThrow();
    await expect(
      createResource(seed, { state: "ACTIVE", archivedAt: new Date() })
    ).rejects.toThrow();

    // L1a-02: archived WorkspacePaper rows have no authoritative archivedAt, so
    // the catalog must be able to represent ARCHIVED with a null timestamp.
    const archivedSeed = await seedWorkspaceWithPaper("archived-no-timestamp");
    const archivedWithoutTimestamp = await createResource(archivedSeed, {
      state: "ARCHIVED"
    });
    expect(archivedWithoutTimestamp.state).toBe("ARCHIVED");
    expect(archivedWithoutTimestamp.archivedAt).toBeNull();

    const timestampedSeed = await seedWorkspaceWithPaper("archived-timestamped");
    const archivedAt = new Date("2026-12-01T12:00:00.000Z");
    const archived = await createResource(timestampedSeed, {
      state: "ARCHIVED",
      archivedAt
    });
    expect(archived.state).toBe("ARCHIVED");
    expect(archived.archivedAt?.toISOString()).toBe(archivedAt.toISOString());
  });

  it("permits one active Task reference and preserves soft-removal history", async () => {
    const seed = await seedWorkspaceWithPaper();
    const resource = await createResource(seed);
    const task = await createTask(seed);

    const first = await taskRef(seed, resource.id, task.id);
    await expect(taskRef(seed, resource.id, task.id)).rejects.toThrow();

    await prisma.libraryResourceTask.update({
      where: { id: first.id },
      data: {
        removedAt: new Date(),
        removedById: seed.userId,
        removedByNameSnapshot: "Remover snapshot"
      }
    });

    const second = await taskRef(seed, resource.id, task.id);
    expect(second.id).not.toBe(first.id);
    expect(
      await prisma.libraryResourceTask.count({
        where: { workspaceId: seed.workspaceId, resourceId: resource.id, taskId: task.id }
      })
    ).toBe(2);
    expect(
      await prisma.libraryResourceTask.count({
        where: {
          workspaceId: seed.workspaceId,
          resourceId: resource.id,
          taskId: task.id,
          removedAt: null
        }
      })
    ).toBe(1);

    // A removed row cannot be reopened or have its removal attribution
    // rewritten. Re-adding creates a new row instead.
    await expect(
      prisma.libraryResourceTask.update({
        where: { id: first.id },
        data: { removedAt: null }
      })
    ).rejects.toThrow();
    await expect(
      prisma.libraryResourceTask.update({
        where: { id: first.id },
        data: { removedByNameSnapshot: "rewritten" }
      })
    ).rejects.toThrow();

    // Identity fields are immutable even on an active row.
    await expect(
      prisma.libraryResourceTask.update({
        where: { id: second.id },
        data: { taskId: "another-task" }
      })
    ).rejects.toThrow();
  });

  it("permits one active Project reference and preserves history", async () => {
    const seed = await seedWorkspaceWithPaper();
    const resource = await createResource(seed);
    const project = await createProject(seed);

    const first = await projectRef(seed, resource.id, project.id);
    await expect(projectRef(seed, resource.id, project.id)).rejects.toThrow();

    await prisma.libraryResourceProject.update({
      where: { id: first.id },
      data: {
        removedAt: new Date(),
        removedById: seed.userId,
        removedByNameSnapshot: "Remover snapshot"
      }
    });
    await projectRef(seed, resource.id, project.id);

    expect(
      await prisma.libraryResourceProject.count({
        where: { workspaceId: seed.workspaceId, resourceId: resource.id, projectId: project.id }
      })
    ).toBe(2);
    expect(
      await prisma.libraryResourceProject.count({
        where: {
          workspaceId: seed.workspaceId,
          resourceId: resource.id,
          projectId: project.id,
          removedAt: null
        }
      })
    ).toBe(1);
  });

  it("rejects cross-Workspace Task and Project reference attempts", async () => {
    const first = await seedWorkspaceWithPaper("first");
    const second = await seedWorkspaceWithPaper("second");
    const resource = await createResource(first);
    const foreignTask = await createTask(second);
    const foreignProject = await createProject(second);

    await expect(taskRef(first, resource.id, foreignTask.id)).rejects.toThrow();
    await expect(projectRef(first, resource.id, foreignProject.id)).rejects.toThrow();

    // Forging the reference workspace to the foreign side also fails because
    // the resource composite FK must match.
    await expect(
      taskRef(second, resource.id, foreignTask.id, { workspaceId: second.workspaceId })
    ).rejects.toThrow();
    await expect(
      projectRef(second, resource.id, foreignProject.id, {
        workspaceId: second.workspaceId
      })
    ).rejects.toThrow();

    expect(await prisma.libraryResourceTask.count()).toBe(0);
    expect(await prisma.libraryResourceProject.count()).toBe(0);
  });

  it("preserves owner/reference attribution and document/file rows after User deletion (D-11)", async () => {
    const seed = await seedWorkspaceWithPaper();
    const resource = await createResource(seed);
    const task = await createTask(seed);
    const project = await createProject(seed);
    const removedTaskReference = await taskRef(seed, resource.id, task.id);
    await prisma.libraryResourceTask.update({
      where: { id: removedTaskReference.id },
      data: {
        removedAt: new Date(),
        removedById: seed.userId,
        removedByNameSnapshot: "Remover snapshot"
      }
    });
    const taskReference = await taskRef(seed, resource.id, task.id);
    const projectReference = await projectRef(seed, resource.id, project.id);

    const document = await prisma.document.create({
      data: { workspaceId: seed.workspaceId, paperId: seed.paperId }
    });
    const version = await prisma.documentVersion.create({
      data: {
        workspaceId: seed.workspaceId,
        documentId: document.id,
        paperId: seed.paperId,
        paperFileId: seed.paperFileId,
        version: 1,
        sha256: "l1a01-version-sha"
      }
    });

    await prisma.user.delete({ where: { id: seed.userId } });

    const storedResource = await prisma.libraryResource.findUnique({
      where: { id: resource.id },
      include: { workspacePaper: { include: { paper: true } } }
    });
    expect(storedResource).not.toBeNull();
    expect(storedResource?.ownerId).toBeNull();
    expect(storedResource?.ownerNameSnapshot).toBe("Owner snapshot");
    expect(storedResource?.workspacePaper.paper.id).toBe(seed.paperId);

    const storedTaskRef = await prisma.libraryResourceTask.findUnique({
      where: { id: taskReference.id }
    });
    expect(storedTaskRef).not.toBeNull();
    expect(storedTaskRef?.createdById).toBeNull();
    expect(storedTaskRef?.createdByNameSnapshot).toBe("Creator snapshot");
    expect(storedTaskRef?.removedAt).toBeNull();

    const storedRemovedTaskRef = await prisma.libraryResourceTask.findUnique({
      where: { id: removedTaskReference.id }
    });
    expect(storedRemovedTaskRef).not.toBeNull();
    expect(storedRemovedTaskRef?.createdById).toBeNull();
    expect(storedRemovedTaskRef?.removedById).toBeNull();
    expect(storedRemovedTaskRef?.removedAt).not.toBeNull();
    expect(storedRemovedTaskRef?.removedByNameSnapshot).toBe("Remover snapshot");

    const storedProjectRef = await prisma.libraryResourceProject.findUnique({
      where: { id: projectReference.id }
    });
    expect(storedProjectRef).not.toBeNull();
    expect(storedProjectRef?.createdById).toBeNull();
    expect(storedProjectRef?.createdByNameSnapshot).toBe("Creator snapshot");

    // The underlying WorkspacePaper, Paper, PaperFile and DocumentVersion are
    // not deleted or rewritten by owner departure.
    expect(
      await prisma.workspacePaper.findUnique({
        where: { workspaceId_paperId: { workspaceId: seed.workspaceId, paperId: seed.paperId } }
      })
    ).not.toBeNull();
    expect(await prisma.paper.findUnique({ where: { id: seed.paperId } })).not.toBeNull();
    expect(await prisma.paperFile.findUnique({ where: { id: seed.paperFileId } })).not.toBeNull();
    expect(await prisma.documentVersion.findUnique({ where: { id: version.id } })).not.toBeNull();
  });

  it("keeps existing WorkspacePaper project filing and Document semantics intact", async () => {
    const seed = await seedWorkspaceWithPaper();
    const project = await createProject(seed);

    const filed = await prisma.workspacePaper.update({
      where: { workspaceId_paperId: { workspaceId: seed.workspaceId, paperId: seed.paperId } },
      data: { projectId: project.id }
    });
    expect(filed.projectId).toBe(project.id);

    const document = await prisma.document.create({
      data: { workspaceId: seed.workspaceId, paperId: seed.paperId }
    });
    const version = await prisma.documentVersion.create({
      data: {
        workspaceId: seed.workspaceId,
        documentId: document.id,
        paperId: seed.paperId,
        paperFileId: seed.paperFileId,
        version: 1,
        sha256: "l1a01-preserved-version"
      }
    });

    expect(version.paperId).toBe(seed.paperId);
    expect(
      await prisma.document.findUnique({
        where: { workspaceId_paperId: { workspaceId: seed.workspaceId, paperId: seed.paperId } }
      })
    ).not.toBeNull();
  });
});
