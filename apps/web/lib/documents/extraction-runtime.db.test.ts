import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { truncateDisposableFixture } from "../../../../test-support/truncate-fixtures";
import { setLogSinkForTests } from "@/lib/logging/sink";
import type { LogRecord } from "@/lib/logging/types";
import { extractionRuntime } from "./extraction-runtime";

/**
 * T3-2 remediation — proves the runtime lifecycle boundary emits the canonical
 * events through the real repository and a real PostgreSQL database. No worker
 * or route is introduced by T3-2; T3-4 will call this boundary.
 */
const databaseUrl = process.env.T3_2_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|t3_2/i.test(databaseName)) {
    throw new Error(`Refusing to run extraction runtime tests against "${databaseName}"`);
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("T3_2_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}
if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const originalEnv = { ...process.env };
let prisma: PrismaClient;
let records: LogRecord[] = [];
let sequence = 0;

async function seed(): Promise<{
  workspaceId: string;
  documentId: string;
  documentVersionId: string;
}> {
  sequence += 1;
  const user = await prisma.user.create({
    data: { email: `runtime-user-${sequence}@example.com`, passwordHash: "test" }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `Runtime Workspace ${sequence}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  const paper = await prisma.paper.create({
    data: {
      title: `Runtime Paper ${sequence}`,
      authors: [],
      source: "test",
      sourceId: `runtime-source-${sequence}`
    }
  });
  await prisma.workspacePaper.create({
    data: { workspaceId: workspace.id, paperId: paper.id }
  });
  const file = await prisma.paperFile.create({
    data: {
      paperId: paper.id,
      ownerWorkspaceId: workspace.id,
      objectKey: `workspaces/${workspace.id}/papers/${paper.id}/files/runtime-${sequence}.pdf`,
      fileName: `runtime-${sequence}.pdf`,
      contentType: "application/pdf",
      byteLength: 128,
      sha256: `runtime-sha-${sequence}`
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
      sha256: `runtime-version-${sequence}`
    }
  });
  return { workspaceId: workspace.id, documentId: document.id, documentVersionId: version.id };
}

describeDb("T3-2 extraction runtime observability", () => {
  beforeAll(() => {
    prisma = new PrismaClient({ datasourceUrl: databaseUrl! });
    setLogSinkForTests((record) => records.push(record));
    Object.assign(process.env, { NODE_ENV: "test" });
    process.env.LOG_LEVEL = "DEBUG";
  });

  beforeEach(async () => {
    records = [];
    await truncateDisposableFixture(
      prisma,
      'TRUNCATE TABLE "ExtractionBlock", "ExtractedPage", "ExtractionRun", "DocumentVersion", "Document", "PaperFile", "WorkspacePaper", "Paper", "BackgroundTask", "WorkspaceMembership", "Workspace", "User" RESTART IDENTITY CASCADE'
    );
  });

  afterAll(async () => {
    setLogSinkForTests(undefined);
    process.env = { ...originalEnv };
    await prisma.$disconnect();
  });

  it("emits CREATED, STARTED, COMPLETED, ACTIVATED and DOCUMENT_VERSION_ACTIVATED", async () => {
    const seeded = await seed();
    const run = await extractionRuntime.createExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      engine: "unpdf",
      engineVersion: "1.6.2"
    });
    await extractionRuntime.startExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      extractionRunId: run.id
    });
    await extractionRuntime.createExtractedPage(prisma, {
      workspaceId: seeded.workspaceId,
      extractionRunId: run.id,
      pageNumber: 1,
      widthPt: 612,
      heightPt: 792,
      text: "runtime page text must not be logged",
      textSha256: "runtime-page"
    });
    await extractionRuntime.succeedExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      extractionRunId: run.id
    });
    await extractionRuntime.activateExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.id
    });
    await prisma.documentVersion.update({
      where: { id: seeded.documentVersionId },
      data: { status: "READY" }
    });
    await extractionRuntime.activateDocumentVersion(prisma, {
      workspaceId: seeded.workspaceId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });

    const events = records.map((record) => record.event);
    expect(events).toEqual(
      expect.arrayContaining([
        "EXTRACTION_RUN_CREATED",
        "EXTRACTION_STARTED",
        "EXTRACTION_COMPLETED",
        "EXTRACTION_ACTIVATED",
        "DOCUMENT_VERSION_ACTIVATED"
      ])
    );
    const created = records.find((record) => record.event === "EXTRACTION_RUN_CREATED");
    expect(created).toMatchObject({
      category: "DOCUMENT_EXTRACTION",
      subsystem: "EXTRACTION",
      workspaceId: seeded.workspaceId,
      resourceType: "ExtractionRun",
      resourceId: run.id
    });
    expect(created?.metadata).toMatchObject({
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.id
    });
    expect(JSON.stringify(records)).not.toContain("runtime page text must not be logged");
  });
});
