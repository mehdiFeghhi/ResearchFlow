import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  createExtractedPage,
  createExtractionRun,
  setExtractionRunEngine,
  startExtractionRun
} from "../src/extraction";

/**
 * T3-4a OCR extension — additive schema and page provenance invariants.
 *
 * Requires a disposable PostgreSQL database with the full migration history.
 * Skipped unless T3_4A_TEST_DATABASE_URL is set.
 */
const databaseUrl = process.env.T3_4A_TEST_DATABASE_URL;

function assertDisposable(url: string): void {
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!/test|t3_4a/i.test(name)) throw new Error(`Refusing to use non-disposable database "${name}"`);
  if (process.env.DATABASE_URL === url) {
    throw new Error("T3_4A_TEST_DATABASE_URL must not equal DATABASE_URL");
  }
}

if (databaseUrl) assertDisposable(databaseUrl);
const describeDb = databaseUrl ? describe : describe.skip;

let prisma: PrismaClient;
let sequence = 0;

async function seedVersion(engine?: string) {
  sequence += 1;
  const user = await prisma.user.create({
    data: { email: `ocr-provenance-${sequence}-${Date.now()}@example.com`, passwordHash: "x" }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `OCR Provenance ${sequence}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  const paper = await prisma.paper.create({
    data: {
      title: `OCR Provenance Paper ${sequence}`,
      authors: [],
      source: "test",
      sourceId: `ocr-provenance-${sequence}-${Date.now()}`
    }
  });
  await prisma.workspacePaper.create({ data: { workspaceId: workspace.id, paperId: paper.id } });
  const file = await prisma.paperFile.create({
    data: {
      paperId: paper.id,
      ownerWorkspaceId: workspace.id,
      objectKey: `workspaces/${workspace.id}/papers/${paper.id}/files/ocr-${sequence}.pdf`,
      fileName: "ocr.pdf",
      contentType: "application/pdf",
      byteLength: 10,
      sha256: `ocr-sha-${sequence}`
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
      sha256: `ocr-sha-${sequence}`
    }
  });
  const run = await createExtractionRun(prisma, {
    workspaceId: workspace.id,
    documentVersionId: version.id,
    ...(engine ? { engine } : {})
  });
  await startExtractionRun(prisma, { workspaceId: workspace.id, extractionRunId: run.id });
  return { workspaceId: workspace.id, runId: run.id };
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

describeDb("OCR provenance schema", () => {
  it("has page text source and OCR metadata columns", async () => {
    const rows = await prisma.$queryRaw<Array<{ column_name: string }>>`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_name = 'ExtractedPage'
        AND column_name IN ('textSource', 'ocrConfidence', 'ocrProvider', 'ocrProviderVersion', 'ocrError', 'ocrModel', 'ocrModelVersion')
      ORDER BY column_name
    `;
    expect(rows.map((row) => row.column_name)).toEqual([
      "ocrConfidence",
      "ocrError",
      "ocrModel",
      "ocrModelVersion",
      "ocrProvider",
      "ocrProviderVersion",
      "textSource"
    ]);
  });

  it("publishes the page text source and no-text version enum values", async () => {
    const pageSources = await prisma.$queryRaw<Array<{ label: string }>>`
      SELECT unnest(enum_range(NULL::"PageTextSource"))::text AS label
    `;
    expect(pageSources.map((row) => row.label).sort()).toEqual([
      "DIRECT_TEXT",
      "NO_TEXT",
      "OCR",
      "OCR_FAILED"
    ]);

    const versionStatuses = await prisma.$queryRaw<Array<{ label: string }>>`
      SELECT unnest(enum_range(NULL::"DocumentVersionStatus"))::text AS label
    `;
    expect(versionStatuses.map((row) => row.label)).toContain("NO_EXTRACTABLE_TEXT");
  });

  it("persists OCR provenance and defaults legacy pages to DIRECT_TEXT", async () => {
    const seeded = await seedVersion();
    const legacy = await createExtractedPage(prisma, {
      workspaceId: seeded.workspaceId,
      extractionRunId: seeded.runId,
      pageNumber: 1,
      widthPt: 612,
      heightPt: 792,
      text: "legacy direct",
      textSha256: "legacy-sha"
    });
    expect(legacy.textSource).toBe("DIRECT_TEXT");
    expect(legacy.ocrConfidence).toBeNull();

    const ocr = await createExtractedPage(prisma, {
      workspaceId: seeded.workspaceId,
      extractionRunId: seeded.runId,
      pageNumber: 2,
      widthPt: 612,
      heightPt: 792,
      text: "ocr text",
      textSha256: "ocr-sha",
      textSource: "OCR",
      ocrConfidence: 0.87,
      ocrProvider: "vllm",
      ocrProviderVersion: "0.11.0",
      ocrModel: "granite-docling-258M",
      ocrModelVersion: "untied",
      ocrError: null
    });
    expect(ocr).toMatchObject({
      textSource: "OCR",
      ocrConfidence: 0.87,
      ocrProvider: "vllm",
      ocrProviderVersion: "0.11.0",
      ocrModel: "granite-docling-258M",
      ocrModelVersion: "untied",
      ocrError: null
    });
  });

  it("records heading level and rejects an out-of-range value", async () => {
    const seeded = await seedVersion();
    const page = await createExtractedPage(prisma, {
      workspaceId: seeded.workspaceId,
      extractionRunId: seeded.runId,
      pageNumber: 1,
      widthPt: 612,
      heightPt: 792,
      text: "Heading",
      textSha256: "heading",
      textSource: "DIRECT_TEXT"
    });
    const block = await prisma.extractionBlock.create({
      data: {
        workspaceId: seeded.workspaceId,
        extractionRunId: seeded.runId,
        pageId: page.id,
        ord: 0,
        kind: "HEADING",
        text: "Heading",
        headingLevel: 2
      }
    });
    expect(block.headingLevel).toBe(2);
    await expect(
      prisma.extractionBlock.create({
        data: {
          workspaceId: seeded.workspaceId,
          extractionRunId: seeded.runId,
          pageId: page.id,
          ord: 1,
          kind: "HEADING",
          text: "Bad heading",
          headingLevel: 7
        }
      })
    ).rejects.toThrow();
  });

  it("writes the Docling parser version once while RUNNING and never after", async () => {
    const seeded = await seedVersion("docling");
    await setExtractionRunEngine(prisma, {
      workspaceId: seeded.workspaceId,
      extractionRunId: seeded.runId,
      engine: "docling",
      engineVersion: "2.157.0"
    });
    const run = await prisma.extractionRun.findUniqueOrThrow({ where: { id: seeded.runId } });
    expect(run.engine).toBe("docling");
    expect(run.engineVersion).toBe("2.157.0");

    await expect(
      setExtractionRunEngine(prisma, {
        workspaceId: seeded.workspaceId,
        extractionRunId: seeded.runId,
        engine: "docling",
        engineVersion: "9.9.9"
      })
    ).rejects.toThrow(/immutable/i);
  });

  it("rejects an out-of-range OCR confidence at the database layer", async () => {
    const seeded = await seedVersion();
    await expect(
      createExtractedPage(prisma, {
        workspaceId: seeded.workspaceId,
        extractionRunId: seeded.runId,
        pageNumber: 1,
        widthPt: 612,
        heightPt: 792,
        text: "ocr",
        textSha256: "ocr",
        textSource: "OCR",
        ocrConfidence: 1.5
      })
    ).rejects.toThrow();
  });
});
