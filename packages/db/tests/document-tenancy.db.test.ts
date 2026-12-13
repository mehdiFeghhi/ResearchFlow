import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { truncateDisposableFixture } from "../../../test-support/truncate-fixtures";

/**
 * T3-1/D-22 database-invariant tests.
 *
 * These tests need a real, disposable PostgreSQL database with the full
 * migration history applied. They are skipped unless T3_1_TEST_DATABASE_URL is
 * set, so the normal unit-test job (which has no database) stays green.
 *
 *   dropdb --if-exists paper_viewer_t3_1_test
 *   createdb paper_viewer_t3_1_test
 *   DATABASE_URL=… DIRECT_URL=… pnpm --filter @paper-viewer/db exec prisma migrate deploy --schema prisma/schema.prisma
 *   T3_1_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/db test:document-tenancy-db
 */
const databaseUrl = process.env.T3_1_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|t3_1/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive document-tenancy tests against "${databaseName}": the database name must contain "test" or "t3_1".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("T3_1_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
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
}

async function seedWorkspaceWithPaper(): Promise<SeededWorkspace> {
  sequence += 1;
  const user = await prisma.user.create({
    data: { email: `t31-user-${sequence}@example.com`, passwordHash: "test" }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `T3-1 Workspace ${sequence}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  const paper = await prisma.paper.create({
    data: {
      title: `T3-1 Paper ${sequence}`,
      authors: [],
      source: "test",
      sourceId: `t31-source-${sequence}`
    }
  });
  await prisma.workspacePaper.create({
    data: { workspaceId: workspace.id, paperId: paper.id }
  });
  const paperFile = await prisma.paperFile.create({
    data: {
      paperId: paper.id,
      ownerWorkspaceId: workspace.id,
      objectKey: `workspaces/${workspace.id}/papers/${paper.id}/files/${sequence}.pdf`,
      fileName: `paper-${sequence}.pdf`,
      contentType: "application/pdf",
      byteLength: 128,
      sha256: `sha256-${sequence}`
    }
  });
  return {
    userId: user.id,
    workspaceId: workspace.id,
    paperId: paper.id,
    paperFileId: paperFile.id
  };
}

async function createDocument(workspaceId: string, paperId: string): Promise<{ id: string }> {
  return prisma.document.create({ data: { workspaceId, paperId } });
}

async function createVersion(input: {
  workspaceId: string;
  documentId: string;
  paperId: string;
  paperFileId: string;
  version?: number;
}): Promise<{ id: string }> {
  return prisma.documentVersion.create({
    data: {
      workspaceId: input.workspaceId,
      documentId: input.documentId,
      paperId: input.paperId,
      paperFileId: input.paperFileId,
      version: input.version ?? 1,
      sha256: `version-${input.version ?? 1}-${sequence}`
    }
  });
}

async function seedSecondPaperInWorkspace(
  workspaceId: string
): Promise<{ paperId: string; paperFileId: string }> {
  sequence += 1;
  const paper = await prisma.paper.create({
    data: {
      title: `T3-1 Second Paper ${sequence}`,
      authors: [],
      source: "test",
      sourceId: `t31-second-source-${sequence}`
    }
  });
  await prisma.workspacePaper.create({
    data: { workspaceId, paperId: paper.id }
  });
  const paperFile = await prisma.paperFile.create({
    data: {
      paperId: paper.id,
      ownerWorkspaceId: workspaceId,
      objectKey: `workspaces/${workspaceId}/papers/${paper.id}/files/second-${sequence}.pdf`,
      fileName: `second-paper-${sequence}.pdf`,
      contentType: "application/pdf",
      byteLength: 128,
      sha256: `second-sha256-${sequence}`
    }
  });
  return { paperId: paper.id, paperFileId: paperFile.id };
}

describeDb("T3-1 Workspace-owned document tenancy invariants", () => {
  beforeAll(() => {
    prisma = new PrismaClient({ datasourceUrl: databaseUrl! });
  });

  beforeEach(async () => {
    await truncateDisposableFixture(
      prisma,
      'TRUNCATE TABLE "DocumentVersion", "Document", "PaperFile", "WorkspacePaper", "Paper", "WorkspaceMembership", "Workspace", "User" RESTART IDENTITY CASCADE'
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("creates a Document and a DocumentVersion in the owning Workspace", async () => {
    const seeded = await seedWorkspaceWithPaper();
    const document = await createDocument(seeded.workspaceId, seeded.paperId);
    const version = await createVersion({
      workspaceId: seeded.workspaceId,
      documentId: document.id,
      paperId: seeded.paperId,
      paperFileId: seeded.paperFileId
    });

    const stored = await prisma.documentVersion.findFirst({
      where: { id: version.id, workspaceId: seeded.workspaceId },
      include: { document: true, paperFile: true }
    });
    expect(stored?.document.workspaceId).toBe(seeded.workspaceId);
    expect(stored?.document.paperId).toBe(seeded.paperId);
    expect(stored?.paperId).toBe(seeded.paperId);
    expect(stored?.paperFile.ownerWorkspaceId).toBe(seeded.workspaceId);
    expect(stored?.paperFile.paperId).toBe(seeded.paperId);
    expect(stored?.status).toBe("PENDING");
  });

  it("rejects a same-Workspace PaperFile that belongs to a different Paper", async () => {
    const seeded = await seedWorkspaceWithPaper();
    const otherPaper = await seedSecondPaperInWorkspace(seeded.workspaceId);
    const document = await createDocument(seeded.workspaceId, seeded.paperId);

    // The Document identifies Paper 1, but the cited file belongs to Paper 2.
    await expect(
      createVersion({
        workspaceId: seeded.workspaceId,
        documentId: document.id,
        paperId: seeded.paperId,
        paperFileId: otherPaper.paperFileId
      })
    ).rejects.toThrow();

    // Forging paperId to match the file does not help: the parent Document
    // still identifies Paper 1, and its composite FK rejects the row.
    await expect(
      createVersion({
        workspaceId: seeded.workspaceId,
        documentId: document.id,
        paperId: otherPaper.paperId,
        paperFileId: otherPaper.paperFileId
      })
    ).rejects.toThrow();

    expect(await prisma.documentVersion.count()).toBe(0);
  });

  it("rejects a Document whose Workspace does not own the Paper association", async () => {
    const first = await seedWorkspaceWithPaper();
    const second = await seedWorkspaceWithPaper();

    await expect(
      prisma.document.create({
        data: { workspaceId: first.workspaceId, paperId: second.paperId }
      })
    ).rejects.toThrow();
  });

  it("rejects a DocumentVersion that references another Workspace's PaperFile", async () => {
    const first = await seedWorkspaceWithPaper();
    const second = await seedWorkspaceWithPaper();
    const document = await createDocument(first.workspaceId, first.paperId);

    await expect(
      createVersion({
        workspaceId: first.workspaceId,
        documentId: document.id,
        paperId: first.paperId,
        paperFileId: second.paperFileId
      })
    ).rejects.toThrow();
  });

  it("rejects a DocumentVersion whose Workspace does not own the Document", async () => {
    const first = await seedWorkspaceWithPaper();
    const second = await seedWorkspaceWithPaper();
    const foreignDocument = await createDocument(second.workspaceId, second.paperId);

    await expect(
      createVersion({
        workspaceId: first.workspaceId,
        documentId: foreignDocument.id,
        paperId: first.paperId,
        paperFileId: first.paperFileId
      })
    ).rejects.toThrow();
  });

  it("rejects referencing a legacy PaperFile with a null ownerWorkspaceId", async () => {
    const seeded = await seedWorkspaceWithPaper();
    sequence += 1;
    const legacyFile = await prisma.paperFile.create({
      data: {
        paperId: seeded.paperId,
        ownerWorkspaceId: null,
        objectKey: `legacy/t31/${sequence}.pdf`,
        fileName: `legacy-${sequence}.pdf`,
        contentType: "application/pdf",
        byteLength: 64,
        sha256: `legacy-sha-${sequence}`
      }
    });
    const document = await createDocument(seeded.workspaceId, seeded.paperId);

    await expect(
      createVersion({
        workspaceId: seeded.workspaceId,
        documentId: document.id,
        paperId: seeded.paperId,
        paperFileId: legacyFile.id
      })
    ).rejects.toThrow();

    const storedLegacy = await prisma.paperFile.findUnique({ where: { id: legacyFile.id } });
    expect(storedLegacy?.ownerWorkspaceId).toBeNull();
    expect(storedLegacy?.paperId).toBe(seeded.paperId);
  });

  it("allows only one Document per Workspace and Paper", async () => {
    const seeded = await seedWorkspaceWithPaper();
    await createDocument(seeded.workspaceId, seeded.paperId);

    await expect(
      prisma.document.create({
        data: { workspaceId: seeded.workspaceId, paperId: seeded.paperId }
      })
    ).rejects.toThrow();
  });

  it("allows only one DocumentVersion per Document and version number", async () => {
    const seeded = await seedWorkspaceWithPaper();
    const document = await createDocument(seeded.workspaceId, seeded.paperId);
    await createVersion({
      workspaceId: seeded.workspaceId,
      documentId: document.id,
      paperId: seeded.paperId,
      paperFileId: seeded.paperFileId,
      version: 1
    });

    await expect(
      createVersion({
        workspaceId: seeded.workspaceId,
        documentId: document.id,
        paperId: seeded.paperId,
        paperFileId: seeded.paperFileId,
        version: 1
      })
    ).rejects.toThrow();
  });

  it("rejects non-positive version numbers at the database level", async () => {
    const seeded = await seedWorkspaceWithPaper();
    const document = await createDocument(seeded.workspaceId, seeded.paperId);

    await expect(
      createVersion({
        workspaceId: seeded.workspaceId,
        documentId: document.id,
        paperId: seeded.paperId,
        paperFileId: seeded.paperFileId,
        version: 0
      })
    ).rejects.toThrow();
  });

  it("restricts deleting a PaperFile that a DocumentVersion still references", async () => {
    const seeded = await seedWorkspaceWithPaper();
    const document = await createDocument(seeded.workspaceId, seeded.paperId);
    await createVersion({
      workspaceId: seeded.workspaceId,
      documentId: document.id,
      paperId: seeded.paperId,
      paperFileId: seeded.paperFileId
    });

    await expect(
      prisma.paperFile.delete({ where: { id: seeded.paperFileId } })
    ).rejects.toThrow();
  });

  it("cascades versions when their Document is deleted", async () => {
    const seeded = await seedWorkspaceWithPaper();
    const document = await createDocument(seeded.workspaceId, seeded.paperId);
    const version = await createVersion({
      workspaceId: seeded.workspaceId,
      documentId: document.id,
      paperId: seeded.paperId,
      paperFileId: seeded.paperFileId
    });

    await prisma.document.delete({ where: { id: document.id } });
    const remaining = await prisma.documentVersion.findUnique({ where: { id: version.id } });
    expect(remaining).toBeNull();
  });

  it("does not return a foreign Workspace's Document through a tenant-scoped read", async () => {
    const first = await seedWorkspaceWithPaper();
    const second = await seedWorkspaceWithPaper();
    const firstDocument = await createDocument(first.workspaceId, first.paperId);

    const leaked = await prisma.document.findFirst({
      where: { id: firstDocument.id, workspaceId: second.workspaceId }
    });
    expect(leaked).toBeNull();
  });
});
