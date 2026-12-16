import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { truncateDisposableFixture } from "../../../test-support/truncate-fixtures";
import { psqlConnectionUrl } from "../../../test-support/database-url";
import {
  createExtractedPage,
  createExtractionRun,
  failExtractionRun,
  startExtractionRun,
  succeedExtractionRun
} from "../src/extraction";

/**
 * T3-2 final provenance remediation — real PostgreSQL tests for startedAt.
 *
 * These tests require an isolated disposable database with the full migration
 * history (including 20261205140000_t3_2_started_at_integrity). They are
 * skipped unless T3_2_TEST_DATABASE_URL is set.
 */
const databaseUrl = process.env.T3_2_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|t3_2/i.test(databaseName)) {
    throw new Error(`Refusing to run destructive startedAt tests against "${databaseName}"`);
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("T3_2_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}
if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const here = dirname(fileURLToPath(import.meta.url));
const migrationPath = resolve(
  here,
  "../prisma/migrations/20261205140000_t3_2_started_at_integrity/migration.sql"
);

let prisma: PrismaClient;
let sequence = 0;

interface Seeded {
  workspaceId: string;
  documentVersionId: string;
}

async function seed(): Promise<Seeded> {
  sequence += 1;
  const user = await prisma.user.create({
    data: { email: `started-at-${sequence}@example.com`, passwordHash: "test" }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `StartedAt Workspace ${sequence}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  const paper = await prisma.paper.create({
    data: {
      title: `StartedAt Paper ${sequence}`,
      authors: [],
      source: "test",
      sourceId: `started-at-source-${sequence}`
    }
  });
  await prisma.workspacePaper.create({
    data: { workspaceId: workspace.id, paperId: paper.id }
  });
  const file = await prisma.paperFile.create({
    data: {
      paperId: paper.id,
      ownerWorkspaceId: workspace.id,
      objectKey: `workspaces/${workspace.id}/papers/${paper.id}/files/started-${sequence}.pdf`,
      fileName: `started-${sequence}.pdf`,
      contentType: "application/pdf",
      byteLength: 128,
      sha256: `started-at-sha-${sequence}`
    }
  });
  const document = await prisma.document.create({
    data: { workspaceId: workspace.id, paperId: paper.id }
  });
  const version = await prisma.documentVersion.create({
    data: {
      workspaceId: workspace.id,
      documentId: document.id,
      paperId: paper.id,
      paperFileId: file.id,
      version: 1,
      sha256: `started-at-version-${sequence}`
    }
  });
  return { workspaceId: workspace.id, documentVersionId: version.id };
}

async function createRun(seeded: Seeded) {
  return createExtractionRun(prisma, {
    workspaceId: seeded.workspaceId,
    documentVersionId: seeded.documentVersionId
  });
}

async function createRunningRun(seeded: Seeded) {
  const run = await createRun(seeded);
  return startExtractionRun(prisma, {
    workspaceId: seeded.workspaceId,
    extractionRunId: run.id
  });
}

async function addPage(seeded: Seeded, runId: string, pageNumber = 1) {
  return createExtractedPage(prisma, {
    workspaceId: seeded.workspaceId,
    extractionRunId: runId,
    pageNumber,
    widthPt: 612,
    heightPt: 792,
    text: `page-${pageNumber}`,
    textSha256: `hash-${pageNumber}-${sequence}`
  });
}

async function createSuccessfulRun(seeded: Seeded) {
  const run = await createRunningRun(seeded);
  await addPage(seeded, run.id);
  await succeedExtractionRun(prisma, {
    workspaceId: seeded.workspaceId,
    extractionRunId: run.id
  });
  return run;
}

async function createFailedRun(seeded: Seeded) {
  const run = await createRunningRun(seeded);
  await addPage(seeded, run.id);
  await failExtractionRun(prisma, {
    workspaceId: seeded.workspaceId,
    extractionRunId: run.id,
    error: "failure"
  });
  return run;
}

describeDb("T3-2 startedAt write-once integrity", () => {
  beforeAll(() => {
    prisma = new PrismaClient({ datasourceUrl: databaseUrl! });
  });

  beforeEach(async () => {
    await truncateDisposableFixture(
      prisma,
      'TRUNCATE TABLE "ExtractionBlock", "ExtractedPage", "ExtractionRun", "DocumentVersion", "Document", "PaperFile", "WorkspacePaper", "Paper", "BackgroundTask", "WorkspaceMembership", "Workspace", "User" RESTART IDENTITY CASCADE'
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("initializes startedAt exactly once on QUEUED -> RUNNING", async () => {
    const seeded = await seed();
    const queued = await createRun(seeded);
    expect(queued.status).toBe("QUEUED");
    expect(queued.startedAt).toBeNull();

    const running = await startExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      extractionRunId: queued.id
    });
    expect(running.status).toBe("RUNNING");
    expect(running.startedAt).toBeInstanceOf(Date);
    expect(running.finishedAt).toBeNull();
  });

  it("preserves startedAt on RUNNING -> SUCCEEDED", async () => {
    const seeded = await seed();
    const run = await createRunningRun(seeded);
    await addPage(seeded, run.id);
    const before = await prisma.extractionRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(before.startedAt).not.toBeNull();

    const succeeded = await succeedExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      extractionRunId: run.id
    });
    expect(succeeded.status).toBe("SUCCEEDED");
    expect(succeeded.startedAt?.getTime()).toBe(before.startedAt?.getTime());
    expect(succeeded.finishedAt).not.toBeNull();
  });

  it("rejects forging startedAt during RUNNING -> SUCCEEDED", async () => {
    const seeded = await seed();
    const run = await createRunningRun(seeded);
    await addPage(seeded, run.id);
    const before = await prisma.extractionRun.findUniqueOrThrow({ where: { id: run.id } });

    await expect(
      prisma.extractionRun.update({
        where: { id: run.id },
        data: {
          status: "SUCCEEDED",
          startedAt: new Date("2000-01-01T00:00:00.000Z"),
          finishedAt: new Date()
        }
      })
    ).rejects.toThrow(/startedAt.*write-once|write-once.*startedAt/i);

    const after = await prisma.extractionRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(after.status).toBe("RUNNING");
    expect(after.startedAt?.getTime()).toBe(before.startedAt?.getTime());
  });

  it("rejects clearing startedAt during RUNNING -> SUCCEEDED", async () => {
    const seeded = await seed();
    const run = await createRunningRun(seeded);
    await addPage(seeded, run.id);

    await expect(
      prisma.$executeRawUnsafe(
        'UPDATE "ExtractionRun" SET "status"=\'SUCCEEDED\', "startedAt"=NULL, "finishedAt"=now() WHERE "id"=$1',
        run.id
      )
    ).rejects.toThrow(/startedAt.*write-once|write-once.*startedAt/i);

    const after = await prisma.extractionRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(after.status).toBe("RUNNING");
    expect(after.startedAt).not.toBeNull();
  });

  it("preserves startedAt on RUNNING -> FAILED", async () => {
    const seeded = await seed();
    const run = await createRunningRun(seeded);
    await addPage(seeded, run.id);
    const before = await prisma.extractionRun.findUniqueOrThrow({ where: { id: run.id } });

    const failed = await failExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      extractionRunId: run.id,
      error: "failure"
    });
    expect(failed.status).toBe("FAILED");
    expect(failed.startedAt?.getTime()).toBe(before.startedAt?.getTime());
    expect(failed.finishedAt).not.toBeNull();
  });

  it("rejects clearing startedAt during RUNNING -> FAILED", async () => {
    const seeded = await seed();
    const run = await createRunningRun(seeded);
    await addPage(seeded, run.id);

    await expect(
      prisma.$executeRawUnsafe(
        'UPDATE "ExtractionRun" SET "status"=\'FAILED\', "startedAt"=NULL, "finishedAt"=now(), "error"=\'x\' WHERE "id"=$1',
        run.id
      )
    ).rejects.toThrow(/startedAt.*write-once|write-once.*startedAt/i);

    const after = await prisma.extractionRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(after.status).toBe("RUNNING");
    expect(after.startedAt).not.toBeNull();
  });

  it("rejects forging startedAt during RUNNING -> FAILED", async () => {
    const seeded = await seed();
    const run = await createRunningRun(seeded);
    await addPage(seeded, run.id);
    const before = await prisma.extractionRun.findUniqueOrThrow({ where: { id: run.id } });

    await expect(
      prisma.extractionRun.update({
        where: { id: run.id },
        data: {
          status: "FAILED",
          startedAt: new Date("2000-01-01T00:00:00.000Z"),
          finishedAt: new Date(),
          error: "forged"
        }
      })
    ).rejects.toThrow(/startedAt.*write-once|write-once.*startedAt/i);

    const after = await prisma.extractionRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(after.status).toBe("RUNNING");
    expect(after.startedAt?.getTime()).toBe(before.startedAt?.getTime());
  });

  it("allows a pre-execution QUEUED -> FAILED with startedAt NULL", async () => {
    const seeded = await seed();
    const run = await createRun(seeded);

    const failed = await failExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      extractionRunId: run.id,
      error: "pre-execution failure"
    });
    expect(failed.status).toBe("FAILED");
    expect(failed.startedAt).toBeNull();
    expect(failed.finishedAt).not.toBeNull();
  });

  it("rejects assigning startedAt on QUEUED -> FAILED", async () => {
    const seeded = await seed();
    const run = await createRun(seeded);

    await expect(
      prisma.extractionRun.update({
        where: { id: run.id },
        data: {
          status: "FAILED",
          startedAt: new Date(),
          finishedAt: new Date(),
          error: "invalid"
        }
      })
    ).rejects.toThrow(/pre-execution failure.*startedAt NULL/i);
  });

  it("keeps startedAt immutable on terminal SUCCEEDED and FAILED runs", async () => {
    const seeded = await seed();
    const successful = await createSuccessfulRun(seeded);
    const failed = await createFailedRun(seeded);

    await expect(
      prisma.extractionRun.update({
        where: { id: successful.id },
        data: { startedAt: new Date("2000-01-01T00:00:00.000Z") }
      })
    ).rejects.toThrow(/terminal state is immutable/i);

    await expect(
      prisma.extractionRun.update({
        where: { id: failed.id },
        data: { startedAt: null }
      })
    ).rejects.toThrow(/terminal state is immutable/i);

    expect(
      (await prisma.extractionRun.findUniqueOrThrow({ where: { id: successful.id } })).startedAt
    ).not.toBeNull();
    expect(
      (await prisma.extractionRun.findUniqueOrThrow({ where: { id: failed.id } })).startedAt
    ).not.toBeNull();
  });

  it("aborts migration preflight on a pre-existing SUCCEEDED run with NULL startedAt", async () => {
    const seeded = await seed();
    const run = await createRunningRun(seeded);
    await addPage(seeded, run.id);

    // Simulate a historical row created before the corrected guard existed.
    await prisma.$executeRawUnsafe(
      'ALTER TABLE "ExtractionRun" DISABLE TRIGGER "ExtractionRun_transition_guard"'
    );
    try {
      await prisma.$executeRawUnsafe(
        'UPDATE "ExtractionRun" SET "status"=\'SUCCEEDED\', "startedAt"=NULL, "finishedAt"=now() WHERE "id"=$1',
        run.id
      );
    } finally {
      await prisma.$executeRawUnsafe(
        'ALTER TABLE "ExtractionRun" ENABLE TRIGGER "ExtractionRun_transition_guard"'
      );
    }

    let stderr = "";
    try {
      execFileSync(
        "psql",
        ["-v", "ON_ERROR_STOP=1", "-d", psqlConnectionUrl(databaseUrl!), "-f", migrationPath],
        { stdio: "pipe" }
      );
      throw new Error("Expected migration preflight to abort");
    } catch (error) {
      const value = error as { stderr?: Buffer | string; message?: string };
      stderr = value.stderr ? value.stderr.toString() : value.message ?? "";
    }

    expect(stderr).toMatch(/SUCCEEDED ExtractionRun has no startedAt/i);

    const stored = await prisma.extractionRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(stored.status).toBe("SUCCEEDED");
    expect(stored.startedAt).toBeNull();
    expect(stored.finishedAt).not.toBeNull();
  });
});
