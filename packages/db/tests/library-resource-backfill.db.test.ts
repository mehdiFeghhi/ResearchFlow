import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { truncateDisposableFixture } from "../../../test-support/truncate-fixtures";
import {
  ensureLibraryResourceForWorkspacePaper,
  runLibraryResourceBackfill,
  syncLibraryResourceState
} from "../src/library-resources";

/**
 * L1a-02 backfill/synchronization tests. They need a disposable PostgreSQL
 * database with the full migration history applied.
 *
 *   dropdb --if-exists paper_viewer_l1a02_test
 *   createdb paper_viewer_l1a02_test
 *   DATABASE_URL=… DIRECT_URL=… pnpm --filter @paper-viewer/db exec prisma migrate deploy --schema prisma/schema.prisma
 *   L1A02_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/db test:library-resource-backfill-db
 */
const databaseUrl = process.env.L1A02_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|l1a02/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive L1a-02 tests against "${databaseName}": the database name must contain "test" or "l1a02".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("L1A02_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) {
  assertDisposableDatabase(databaseUrl);
}

const describeDb = databaseUrl ? describe : describe.skip;

let prisma: PrismaClient;
let sequence = 0;

interface WorkspaceSeed {
  userId: string;
  workspaceId: string;
  userName: string;
}

interface PaperSeed {
  paperId: string;
  paperFileId: string;
  paperTitle: string;
  paperAbstract: string;
}

async function seedWorkspaceOnly(label: string): Promise<WorkspaceSeed> {
  sequence += 1;
  const userName = `L1a02 User ${sequence}`;
  const user = await prisma.user.create({
    data: {
      email: `l1a02-${sequence}@example.com`,
      passwordHash: "test",
      name: userName
    }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `L1a02 ${label} ${sequence}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  return { userId: user.id, workspaceId: workspace.id, userName };
}

async function seedPaper(
  workspaceId: string,
  label: string,
  options: {
    paperTitle?: string;
    paperAbstract?: string;
    state?: "visible" | "archived";
    importedById?: string | null;
  } = {}
): Promise<PaperSeed> {
  sequence += 1;
  const title = options.paperTitle ?? `L1a02 Paper ${label} ${sequence}`;
  const abstract = options.paperAbstract ?? `Abstract for ${label} ${sequence}`;
  const paper = await prisma.paper.create({
    data: {
      title,
      abstract,
      authors: [],
      source: "test",
      sourceId: `l1a02-${label}-${sequence}`
    }
  });
  await prisma.workspacePaper.create({
    data: {
      workspaceId,
      paperId: paper.id,
      state: options.state ?? "visible",
      ...(options.importedById !== undefined
        ? { importedById: options.importedById }
        : {})
    }
  });
  const paperFile = await prisma.paperFile.create({
    data: {
      paperId: paper.id,
      ownerWorkspaceId: workspaceId,
      objectKey: `workspaces/${workspaceId}/papers/${paper.id}/l1a02-${sequence}.pdf`,
      fileName: `l1a02-${sequence}.pdf`,
      contentType: "application/pdf",
      byteLength: 128,
      sha256: `l1a02-sha-${sequence}`
    }
  });
  return {
    paperId: paper.id,
    paperFileId: paperFile.id,
    paperTitle: title,
    paperAbstract: abstract
  };
}

async function seedWorkspace(
  label: string,
  options: {
    paperTitle?: string;
    paperAbstract?: string;
    state?: "visible" | "archived";
    importedById?: string | null;
  } = {}
): Promise<WorkspaceSeed & PaperSeed> {
  const workspace = await seedWorkspaceOnly(label);
  const paper = await seedPaper(workspace.workspaceId, label, {
    ...options,
    importedById:
      options.importedById === undefined ? workspace.userId : options.importedById
  });
  return { ...workspace, ...paper };
}

describeDb("L1a-02 LibraryResource backfill and synchronization", () => {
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

  it("backfills active and archived WorkspacePapers with approved metadata/owner/state mapping", async () => {
    const workspace = await seedWorkspaceOnly("active");
    const active = await seedPaper(workspace.workspaceId, "active", {
      importedById: workspace.userId
    });
    const archived = await seedPaper(workspace.workspaceId, "archived", {
      importedById: workspace.userId,
      state: "archived"
    });

    const project = await prisma.project.create({
      data: { workspaceId: workspace.workspaceId, name: "Preserved filing", createdById: workspace.userId }
    });
    await prisma.workspacePaper.update({
      where: { workspaceId_paperId: { workspaceId: workspace.workspaceId, paperId: active.paperId } },
      data: { projectId: project.id }
    });
    const document = await prisma.document.create({
      data: { workspaceId: workspace.workspaceId, paperId: active.paperId }
    });
    const version = await prisma.documentVersion.create({
      data: {
        workspaceId: workspace.workspaceId,
        documentId: document.id,
        paperId: active.paperId,
        paperFileId: active.paperFileId,
        version: 1,
        sha256: "l1a02-preserved-version"
      }
    });

    const inactiveUser = await prisma.user.create({
      data: {
        email: `l1a02-inactive-${++sequence}@example.com`,
        passwordHash: "test",
        name: "Inactive Importer"
      }
    });
    await prisma.workspaceMembership.create({
      data: {
        workspaceId: workspace.workspaceId,
        userId: inactiveUser.id,
        role: "member",
        status: "DISABLED"
      }
    });
    const inactivePaper = await seedPaper(workspace.workspaceId, "inactive", {
      importedById: inactiveUser.id
    });

    const deletedUser = await prisma.user.create({
      data: {
        email: `l1a02-deleted-${++sequence}@example.com`,
        passwordHash: "test",
        name: "Deleted Importer"
      }
    });
    const deletedPaper = await seedPaper(workspace.workspaceId, "deleted", {
      importedById: deletedUser.id
    });
    await prisma.user.delete({ where: { id: deletedUser.id } });

    const nullPaper = await seedPaper(workspace.workspaceId, "null-import", {
      importedById: null
    });

    const report = await runLibraryResourceBackfill(prisma, {
      apply: true,
      workspaceId: workspace.workspaceId
    });
    expect(report.ok).toBe(true);
    expect(report.applied).toBe(true);
    expect(report.workspacePapers).toBe(5);
    expect(report.resourcesBefore).toBe(0);
    expect(report.resourcesAfter).toBe(5);
    expect(report.created).toBe(5);
    expect(report.missingAfter).toBe(0);
    expect(report.stateMismatchesAfter).toBe(0);

    const resources = await prisma.libraryResource.findMany({
      where: { workspaceId: workspace.workspaceId }
    });
    expect(resources).toHaveLength(5);

    const byPaper = new Map(resources.map((resource) => [resource.paperId, resource]));
    const activeResource = byPaper.get(active.paperId)!;
    expect(activeResource.category).toBe("PAPER");
    expect(activeResource.accessScope).toBe("WORKSPACE");
    expect(activeResource.state).toBe("ACTIVE");
    expect(activeResource.title).toBe(active.paperTitle);
    expect(activeResource.description).toBe(active.paperAbstract);
    expect(activeResource.ownerId).toBe(workspace.userId);
    expect(activeResource.ownerNameSnapshot).toBe(workspace.userName);

    const archivedResource = byPaper.get(archived.paperId)!;
    expect(archivedResource.state).toBe("ARCHIVED");
    expect(archivedResource.archivedAt).toBeNull();
    expect(archivedResource.ownerId).toBe(workspace.userId);

    const inactiveResource = byPaper.get(inactivePaper.paperId)!;
    expect(inactiveResource.ownerId).toBeNull();
    expect(inactiveResource.ownerNameSnapshot).toBe("Inactive Importer");

    const deletedResource = byPaper.get(deletedPaper.paperId)!;
    expect(deletedResource.ownerId).toBeNull();
    expect(deletedResource.ownerNameSnapshot).toBe("Unassigned");

    const nullResource = byPaper.get(nullPaper.paperId)!;
    expect(nullResource.ownerId).toBeNull();
    expect(nullResource.ownerNameSnapshot).toBe("Unassigned");

    // No content was moved or duplicated.
    const filed = await prisma.workspacePaper.findUnique({
      where: {
        workspaceId_paperId: {
          workspaceId: workspace.workspaceId,
          paperId: active.paperId
        }
      }
    });
    expect(filed?.projectId).toBe(project.id);
    expect(
      await prisma.paperFile.findUnique({ where: { id: active.paperFileId } })
    ).not.toBeNull();
    expect(
      await prisma.documentVersion.findUnique({ where: { id: version.id } })
    ).not.toBeNull();
  });

  it("is idempotent and preserves existing metadata/owner on rerun", async () => {
    const seed = await seedWorkspace("idempotent");
    const first = await runLibraryResourceBackfill(prisma, {
      apply: true,
      workspaceId: seed.workspaceId
    });
    expect(first.created).toBe(1);

    const created = await prisma.libraryResource.findUnique({
      where: { workspaceId_paperId: { workspaceId: seed.workspaceId, paperId: seed.paperId } }
    });
    await prisma.libraryResource.update({
      where: { id: created!.id },
      data: {
        title: "Curated title",
        description: "Curated description",
        accessScope: "PRIVATE"
      }
    });

    const second = await runLibraryResourceBackfill(prisma, {
      apply: true,
      workspaceId: seed.workspaceId
    });
    expect(second.created).toBe(0);
    expect(second.resourcesAfter).toBe(1);
    expect(second.missingAfter).toBe(0);

    const stored = await prisma.libraryResource.findUnique({
      where: { id: created!.id }
    });
    expect(stored?.title).toBe("Curated title");
    expect(stored?.description).toBe("Curated description");
    expect(stored?.accessScope).toBe("PRIVATE");
    expect(stored?.ownerId).toBe(seed.userId);
    expect(
      await prisma.libraryResource.count({
        where: { workspaceId: seed.workspaceId, paperId: seed.paperId }
      })
    ).toBe(1);
  });

  it("supports a dry run without writes and reports missing rows", async () => {
    const seed = await seedWorkspace("dry-run");
    const report = await runLibraryResourceBackfill(prisma, {
      apply: false,
      workspaceId: seed.workspaceId
    });
    expect(report.applied).toBe(false);
    expect(report.missingBefore).toBe(1);
    expect(report.resourcesAfter).toBe(0);
    expect(
      await prisma.libraryResource.count({
        where: { workspaceId: seed.workspaceId }
      })
    ).toBe(0);
  });

  it("refuses to fabricate metadata for a blank Paper title and writes nothing", async () => {
    const seed = await seedWorkspace("blank-title", { paperTitle: "" });
    const report = await runLibraryResourceBackfill(prisma, {
      apply: true,
      workspaceId: seed.workspaceId
    });
    expect(report.ok).toBe(false);
    expect(report.applied).toBe(false);
    expect(report.conflicts).toHaveLength(1);
    expect(report.conflicts[0]?.reason).toBe("PAPER_TITLE_MISSING");
    expect(
      await prisma.libraryResource.count({
        where: { workspaceId: seed.workspaceId }
      })
    ).toBe(0);
  });

  it("repairs a state mismatch without rewriting metadata or ownership", async () => {
    const seed = await seedWorkspace("state-repair", { state: "archived" });
    const resource = await prisma.libraryResource.create({
      data: {
        workspaceId: seed.workspaceId,
        paperId: seed.paperId,
        category: "PAPER",
        title: "Existing title",
        description: "Existing description",
        ownerId: seed.userId,
        ownerNameSnapshot: "Existing owner",
        accessScope: "WORKSPACE",
        state: "ACTIVE"
      }
    });

    const report = await runLibraryResourceBackfill(prisma, {
      apply: true,
      workspaceId: seed.workspaceId
    });
    expect(report.stateMismatchesBefore).toBe(1);
    expect(report.stateMismatchesAfter).toBe(0);

    const stored = await prisma.libraryResource.findUnique({ where: { id: resource.id } });
    expect(stored?.state).toBe("ARCHIVED");
    expect(stored?.archivedAt).toBeNull();
    expect(stored?.title).toBe("Existing title");
    expect(stored?.ownerId).toBe(seed.userId);
  });

  it("creates one resource transactionally and is safe under repeated/concurrent calls", async () => {
    const seed = await seedWorkspace("concurrent");
    const first = await prisma.$transaction((tx) =>
      ensureLibraryResourceForWorkspacePaper(tx, {
        workspaceId: seed.workspaceId,
        paperId: seed.paperId,
        syncState: true
      })
    );
    expect(first.resource.category).toBe("PAPER");

    const results = await Promise.allSettled([
      prisma.$transaction((tx) =>
        ensureLibraryResourceForWorkspacePaper(tx, {
          workspaceId: seed.workspaceId,
          paperId: seed.paperId,
          syncState: true
        })
      ),
      prisma.$transaction((tx) =>
        ensureLibraryResourceForWorkspacePaper(tx, {
          workspaceId: seed.workspaceId,
          paperId: seed.paperId,
          syncState: true
        })
      )
    ]);
    // At most one concurrent upsert can be the writer; the unique constraint
    // remains the final guard. A retry would also observe the existing row.
    expect(results.every((result) => result.status === "fulfilled")).toBe(true);
    expect(
      await prisma.libraryResource.count({
        where: { workspaceId: seed.workspaceId, paperId: seed.paperId }
      })
    ).toBe(1);
  });

  it("synchronizes archive/restore state while preserving access scope, owner, project filing and document rows", async () => {
    const seed = await seedWorkspace("archive-restore");
    await prisma.$transaction((tx) =>
      ensureLibraryResourceForWorkspacePaper(tx, {
        workspaceId: seed.workspaceId,
        paperId: seed.paperId
      })
    );
    const resource = await prisma.libraryResource.findUnique({
      where: { workspaceId_paperId: { workspaceId: seed.workspaceId, paperId: seed.paperId } }
    });
    await prisma.libraryResource.update({
      where: { id: resource!.id },
      data: { accessScope: "PRIVATE" }
    });
    const project = await prisma.project.create({
      data: { workspaceId: seed.workspaceId, name: "Filed project", createdById: seed.userId }
    });
    await prisma.workspacePaper.update({
      where: { workspaceId_paperId: { workspaceId: seed.workspaceId, paperId: seed.paperId } },
      data: { projectId: project.id }
    });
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
        sha256: "l1a02-version-sha"
      }
    });

    const archivedAt = new Date("2026-12-01T12:00:00.000Z");
    await prisma.$transaction(async (tx) => {
      await tx.workspacePaper.update({
        where: { workspaceId_paperId: { workspaceId: seed.workspaceId, paperId: seed.paperId } },
        data: { state: "archived" }
      });
      await syncLibraryResourceState(tx, {
        workspaceId: seed.workspaceId,
        paperId: seed.paperId,
        state: "archived",
        archivedAt
      });
    });

    const archived = await prisma.libraryResource.findUnique({ where: { id: resource!.id } });
    expect(archived?.state).toBe("ARCHIVED");
    expect(archived?.archivedAt?.toISOString()).toBe(archivedAt.toISOString());
    expect(archived?.accessScope).toBe("PRIVATE");
    expect(archived?.ownerId).toBe(seed.userId);

    await prisma.$transaction(async (tx) => {
      await tx.workspacePaper.update({
        where: { workspaceId_paperId: { workspaceId: seed.workspaceId, paperId: seed.paperId } },
        data: { state: "visible" }
      });
      await syncLibraryResourceState(tx, {
        workspaceId: seed.workspaceId,
        paperId: seed.paperId,
        state: "visible",
        archivedAt: null
      });
    });

    const restored = await prisma.libraryResource.findUnique({ where: { id: resource!.id } });
    expect(restored?.state).toBe("ACTIVE");
    expect(restored?.archivedAt).toBeNull();
    expect(restored?.accessScope).toBe("PRIVATE");
    expect(restored?.ownerId).toBe(seed.userId);
    expect(
      await prisma.workspacePaper.findUnique({
        where: { workspaceId_paperId: { workspaceId: seed.workspaceId, paperId: seed.paperId } }
      })
    ).toMatchObject({ projectId: project.id, state: "visible" });
    expect(await prisma.paperFile.findUnique({ where: { id: seed.paperFileId } })).not.toBeNull();
    expect(await prisma.documentVersion.findUnique({ where: { id: version.id } })).not.toBeNull();
  });

  it("does not transfer ownership when WorkspacePaper.importedById changes", async () => {
    const seed = await seedWorkspace("no-transfer");
    await prisma.$transaction((tx) =>
      ensureLibraryResourceForWorkspacePaper(tx, {
        workspaceId: seed.workspaceId,
        paperId: seed.paperId
      })
    );
    const other = await prisma.user.create({
      data: { email: `l1a02-other-${++sequence}@example.com`, passwordHash: "test", name: "Other" }
    });
    await prisma.workspaceMembership.create({
      data: { workspaceId: seed.workspaceId, userId: other.id, role: "member" }
    });
    await prisma.workspacePaper.update({
      where: { workspaceId_paperId: { workspaceId: seed.workspaceId, paperId: seed.paperId } },
      data: { importedById: other.id }
    });

    await prisma.$transaction((tx) =>
      syncLibraryResourceState(tx, {
        workspaceId: seed.workspaceId,
        paperId: seed.paperId,
        state: "visible",
        archivedAt: null
      })
    );

    const stored = await prisma.libraryResource.findUnique({
      where: { workspaceId_paperId: { workspaceId: seed.workspaceId, paperId: seed.paperId } }
    });
    expect(stored?.ownerId).toBe(seed.userId);
    expect(stored?.ownerNameSnapshot).toBe(seed.userName);
  });

  it("rolls back the WorkspacePaper state transition when resource synchronization fails", async () => {
    const seed = await seedWorkspace("rollback", { paperTitle: "" });
    // The seed creates the WorkspacePaper before the blank title is rejected.
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.workspacePaper.update({
          where: { workspaceId_paperId: { workspaceId: seed.workspaceId, paperId: seed.paperId } },
          data: { state: "archived" }
        });
        await syncLibraryResourceState(tx, {
          workspaceId: seed.workspaceId,
          paperId: seed.paperId,
          state: "archived",
          archivedAt: new Date()
        });
      })
    ).rejects.toThrow();

    const stored = await prisma.workspacePaper.findUnique({
      where: { workspaceId_paperId: { workspaceId: seed.workspaceId, paperId: seed.paperId } }
    });
    expect(stored?.state).toBe("visible");
    expect(
      await prisma.libraryResource.count({
        where: { workspaceId: seed.workspaceId, paperId: seed.paperId }
      })
    ).toBe(0);
  });
});
