import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { deletePaperFileMetadata } from "./paper-file-deletion";

/**
 * Real-PostgreSQL tests for metadata-first PaperFile deletion.
 *
 * Set PAPER_FILE_DELETION_TEST_DATABASE_URL to a disposable PostgreSQL database
 * whose name contains "test". The suite is skipped otherwise. It verifies the
 * restrictive DocumentVersion FK and the transaction boundary; it does not
 * exercise a live S3/MinIO/Blob provider.
 */
const databaseUrl = process.env.PAPER_FILE_DELETION_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test/i.test(databaseName)) {
    throw new Error(
      `Refusing to run PaperFile deletion tests against "${databaseName}": the database name must contain "test".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("PAPER_FILE_DELETION_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const run = `paper-file-deletion-${Date.now()}`;
const USER_ID = `${run}-user`;
const WORKSPACE_ID = `${run}-ws`;

let prisma: PrismaClient;

async function createFixture(label: string) {
  const paper = await prisma.paper.create({
    data: {
      title: `PaperFile deletion ${label} ${run}`,
      authors: ["Deletion Tester"],
      source: "manual",
      sourceId: `${run}-${label}`
    }
  });
  await prisma.workspacePaper.create({
    data: {
      workspaceId: WORKSPACE_ID,
      paperId: paper.id,
      importedById: USER_ID
    }
  });
  return { paperId: paper.id };
}

async function createFile(
  fixture: { paperId: string },
  label: string,
  objectKey = `workspaces/${WORKSPACE_ID}/papers/${fixture.paperId}/files/${run}-${label}.pdf`
) {
  return prisma.paperFile.create({
    data: {
      paperId: fixture.paperId,
      ownerWorkspaceId: WORKSPACE_ID,
      objectKey,
      fileName: `${label}.pdf`,
      contentType: "application/pdf",
      byteLength: 128,
      sha256: `${run}-${label}`,
      status: "ready"
    }
  });
}

describeDb("PaperFile metadata-first deletion (PostgreSQL)", () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
    await prisma.user.create({
      data: {
        id: USER_ID,
        email: `${run}@example.test`,
        name: "Deletion Tester",
        passwordHash: "not-used"
      }
    });
    await prisma.workspace.create({
      data: { id: WORKSPACE_ID, name: `Deletion ${run}`, createdById: USER_ID }
    });
    await prisma.workspaceMembership.create({
      data: { workspaceId: WORKSPACE_ID, userId: USER_ID, role: "owner" }
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.documentVersion.deleteMany({ where: { workspaceId: WORKSPACE_ID } });
    await prisma.document.deleteMany({ where: { workspaceId: WORKSPACE_ID } });
    await prisma.paperFileExtract.deleteMany({ where: { ownerWorkspaceId: WORKSPACE_ID } });
    await prisma.paperFile.deleteMany({ where: { ownerWorkspaceId: WORKSPACE_ID } });
    await prisma.workspacePaper.deleteMany({ where: { workspaceId: WORKSPACE_ID } });
    await prisma.workspace.deleteMany({ where: { id: WORKSPACE_ID } });
    await prisma.paper.deleteMany({ where: { sourceId: { startsWith: run } } });
    await prisma.user.deleteMany({ where: { id: USER_ID } });
    await prisma.$disconnect();
  });

  it("keeps metadata, extraction cache and the object reference when DocumentVersion restricts deletion", async () => {
    const fixture = await createFixture("referenced");
    const file = await createFile(fixture, "referenced");
    const document = await prisma.document.create({
      data: { workspaceId: WORKSPACE_ID, paperId: fixture.paperId }
    });
    await prisma.documentVersion.create({
      data: {
        workspaceId: WORKSPACE_ID,
        documentId: document.id,
        paperId: fixture.paperId,
        version: 1,
        paperFileId: file.id,
        sha256: file.sha256
      }
    });
    await prisma.paperFileExtract.create({
      data: {
        paperId: fixture.paperId,
        ownerWorkspaceId: WORKSPACE_ID,
        textContent: "retained extraction"
      }
    });

    const result = await deletePaperFileMetadata(
      {
        fileId: file.id,
        workspaceId: WORKSPACE_ID,
        paperId: fixture.paperId,
        objectKey: file.objectKey
      },
      prisma
    );

    expect(result).toEqual({ kind: "in_use" });
    expect(await prisma.paperFile.count({ where: { id: file.id } })).toBe(1);
    expect(await prisma.documentVersion.count({ where: { paperFileId: file.id } })).toBe(1);
    expect(
      await prisma.paperFileExtract.count({
        where: { ownerWorkspaceId: WORKSPACE_ID, paperId: fixture.paperId }
      })
    ).toBe(1);
    const retained = await prisma.paperFile.findUniqueOrThrow({ where: { id: file.id } });
    expect(retained.objectKey).toBe(file.objectKey);
  });

  it("commits metadata removal before physical deletion and exposes the retained key", async () => {
    const fixture = await createFixture("unreferenced");
    const file = await createFile(fixture, "unreferenced");
    await prisma.paperFileExtract.create({
      data: {
        paperId: fixture.paperId,
        ownerWorkspaceId: WORKSPACE_ID,
        textContent: "stale extraction"
      }
    });

    const result = await deletePaperFileMetadata(
      {
        fileId: file.id,
        workspaceId: WORKSPACE_ID,
        paperId: fixture.paperId,
        objectKey: file.objectKey
      },
      prisma
    );

    expect(result).toEqual({
      kind: "deleted",
      retainedObjectKey: file.objectKey,
      workspaceId: WORKSPACE_ID,
      paperId: fixture.paperId
    });
    expect(await prisma.paperFile.count({ where: { id: file.id } })).toBe(0);
    expect(
      await prisma.paperFileExtract.count({
        where: { ownerWorkspaceId: WORKSPACE_ID, paperId: fixture.paperId }
      })
    ).toBe(0);
  });

  it("does not remove a successful replacement's metadata", async () => {
    const fixture = await createFixture("replacement");
    const previous = await createFile(fixture, "previous");
    const replacement = await createFile(fixture, "replacement");

    const result = await deletePaperFileMetadata(
      {
        fileId: previous.id,
        workspaceId: WORKSPACE_ID,
        paperId: fixture.paperId,
        objectKey: previous.objectKey
      },
      prisma
    );

    expect(result.kind).toBe("deleted");
    expect(await prisma.paperFile.count({ where: { id: previous.id } })).toBe(0);
    const retainedReplacement = await prisma.paperFile.findUniqueOrThrow({
      where: { id: replacement.id }
    });
    expect(retainedReplacement.objectKey).toBe(replacement.objectKey);
  });

  it("cannot remove a file through another Workspace id", async () => {
    const fixture = await createFixture("isolation");
    const file = await createFile(fixture, "isolation");

    const result = await deletePaperFileMetadata(
      {
        fileId: file.id,
        workspaceId: `${WORKSPACE_ID}-other`,
        paperId: fixture.paperId,
        objectKey: file.objectKey
      },
      prisma
    );

    expect(result).toEqual({ kind: "not_found" });
    expect(await prisma.paperFile.count({ where: { id: file.id } })).toBe(1);
  });
});
