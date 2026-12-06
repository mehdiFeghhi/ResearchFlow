import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  activateExtractionRun,
  createExtractedPage,
  createExtractionBlock,
  createExtractionRun,
  startExtractionRun,
  succeedExtractionRun
} from "@paper-viewer/db/extraction";
import { setLogSinkForTests } from "@/lib/logging/sink";
import type { LogRecord } from "@/lib/logging/types";
import { chunkingRuntime } from "./chunking-runtime";

/**
 * T3-3 — proves the runtime lifecycle boundary emits the canonical chunk
 * events through the real repository and a real PostgreSQL database. No
 * worker or route is introduced by T3-3; T3-4 will call this boundary.
 */
const databaseUrl = process.env.T3_3_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|t3_3/i.test(databaseName)) {
    throw new Error(`Refusing to run chunk runtime tests against "${databaseName}"`);
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("T3_3_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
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
    data: { email: `runtime-chunk-user-${sequence}@example.com`, passwordHash: "test" }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `Runtime Chunk Workspace ${sequence}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  const paper = await prisma.paper.create({
    data: {
      title: `Runtime Chunk Paper ${sequence}`,
      authors: [],
      source: "test",
      sourceId: `runtime-chunk-source-${sequence}`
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
      sha256: `runtime-chunk-file-${sequence}`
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
      sha256: `runtime-chunk-version-${sequence}`
    }
  });
  return { workspaceId: workspace.id, documentId: document.id, documentVersionId: version.id };
}

beforeAll(async () => {
  if (!databaseUrl) return;
  prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  await prisma.$connect();
});

afterAll(async () => {
  if (!databaseUrl) return;
  await prisma.$disconnect();
});

beforeEach(() => {
  records = [];
  setLogSinkForTests((record) => records.push(record));
  Object.assign(process.env, { NODE_ENV: "test" });
  process.env.LOG_LEVEL = "DEBUG";
});

afterEach(() => {
  setLogSinkForTests(undefined);
  process.env = { ...originalEnv };
});

describeDb("T3-3 chunking runtime logging (PostgreSQL)", () => {
  it("emits canonical chunk events without logging chunk text", async () => {
    const seeded = await seed();
    const run = await createExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      engine: "unpdf",
      engineVersion: "1.6.2"
    });
    await startExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      extractionRunId: run.id
    });
    const page = await createExtractedPage(prisma, {
      workspaceId: seeded.workspaceId,
      extractionRunId: run.id,
      pageNumber: 1,
      widthPt: 612,
      heightPt: 792,
      text: "runtime chunk text must not be logged",
      textSha256: `runtime-chunk-page-${sequence}`
    });
    await createExtractionBlock(prisma, {
      workspaceId: seeded.workspaceId,
      extractionRunId: run.id,
      pageId: page.id,
      ord: 0,
      kind: "PARAGRAPH",
      text: "runtime chunk text must not be logged",
      sectionPath: null,
      charStart: 0,
      charEnd: 36,
      bbox: null
    });
    await succeedExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      extractionRunId: run.id
    });
    await prisma.documentVersion.update({
      where: {
        workspaceId_id: {
          workspaceId: seeded.workspaceId,
          id: seeded.documentVersionId
        }
      },
      data: { status: "READY" }
    });
    await activateExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.id
    });

    const built = await chunkingRuntime.buildChunkSetFromExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.id,
      activate: true
    });

    expect(built.chunkSet.status).toBe("READY");
    expect(built.activated).toBe(true);

    const events = records.map((record) => record.event);
    expect(events).toEqual(
      expect.arrayContaining(["CHUNK_SET_CREATED", "CHUNK_SET_READY", "CHUNK_SET_ACTIVATED"])
    );
    const ready = records.find((record) => record.event === "CHUNK_SET_READY");
    expect(ready).toMatchObject({
      category: "DOCUMENT_EXTRACTION",
      subsystem: "EXTRACTION",
      service: "researchflow-worker",
      workspaceId: seeded.workspaceId,
      resourceType: "ChunkSet",
      resourceId: built.chunkSet.id,
      metadata: {
        documentId: seeded.documentId,
        documentVersionId: seeded.documentVersionId,
        chunkSetId: built.chunkSet.id,
        extractionRunId: run.id,
        status: "READY"
      }
    });
    expect(JSON.stringify(records)).not.toContain("runtime chunk text must not be logged");
  });
});
