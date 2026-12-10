import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import type { BlockKind } from "@prisma/client";
import type { ChunkDraft } from "@paper-viewer/core/chunking";
import {
  activateExtractionRun,
  createExtractedPage,
  createExtractionBlock,
  createExtractionRun,
  failExtractionRun,
  startExtractionRun,
  succeedExtractionRun
} from "../src/extraction";
import {
  ChunkSetIncompleteError,
  ChunkSetNotFoundError,
  ChunkSetStateError,
  ChunkExtractionStateError,
  activateChunkSet,
  buildChunkSetFromExtractionRun,
  createChunkSet,
  failChunkSet,
  getActiveChunkSet,
  getChunkSetWithChunks,
  insertDocumentChunks,
  listDocumentChunks,
  listChunkSets,
  markChunkSetReady
} from "../src/chunking";
import { sanitizeExtractionError } from "@paper-viewer/core/extraction-lifecycle";

/**
 * T3-3 database-invariant tests.
 *
 * These require a real, disposable PostgreSQL database with the full migration
 * history applied (including 20261206120000_t3_3_chunk_persistence). They are
 * skipped unless T3_3_TEST_DATABASE_URL is set.
 */
const databaseUrl = process.env.T3_3_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|t3_3/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive chunk tests against "${databaseName}": the database name must contain "test" or "t3_3".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("T3_3_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) {
  assertDisposableDatabase(databaseUrl);
}

const describeDb = databaseUrl ? describe : describe.skip;

let prisma: PrismaClient;
let sequence = 0;

interface SeededDocument {
  userId: string;
  workspaceId: string;
  paperId: string;
  paperFileId: string;
  documentId: string;
  documentVersionId: string;
}

interface BlockSpec {
  pageNumber?: number;
  kind: BlockKind;
  text: string;
  sectionPath?: string | null;
  charStart?: number | null;
  charEnd?: number | null;
  bbox?: { x: number; y: number; w: number; h: number } | null;
}

interface SeededRun {
  extractionRunId: string;
  pageIds: string[];
  blocks: BlockSpec[];
}

async function seedDocument(): Promise<SeededDocument> {
  sequence += 1;
  const user = await prisma.user.create({
    data: { email: `t33-user-${sequence}@example.com`, passwordHash: "test" }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `T3-3 Workspace ${sequence}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  const paper = await prisma.paper.create({
    data: {
      title: `T3-3 Paper ${sequence}`,
      authors: [],
      source: "test",
      sourceId: `t33-source-${sequence}`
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
      sha256: `t33-sha256-${sequence}`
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
      paperFileId: paperFile.id,
      version: 1,
      sha256: `t33-version-sha-${sequence}`
    }
  });
  return {
    userId: user.id,
    workspaceId: workspace.id,
    paperId: paper.id,
    paperFileId: paperFile.id,
    documentId: document.id,
    documentVersionId: version.id
  };
}

async function seedSucceededRun(
  seeded: SeededDocument,
  blocks: BlockSpec[],
  options: {
    activate?: boolean;
    status?: "PENDING" | "READY";
    documentVersionId?: string;
    pageTexts?: Record<number, string>;
  } = {}
): Promise<SeededRun> {
  const documentVersionId = options.documentVersionId ?? seeded.documentVersionId;
  const run = await createExtractionRun(prisma, {
    workspaceId: seeded.workspaceId,
    documentVersionId,
    engine: "unpdf",
    engineVersion: "1.6.2"
  });
  await startExtractionRun(prisma, {
    workspaceId: seeded.workspaceId,
    extractionRunId: run.id
  });

  const pageIds: string[] = [];
  const pages = new Map<number, BlockSpec[]>();
  for (const block of blocks) {
    const pageNumber = block.pageNumber ?? 1;
    const pageBlocks = pages.get(pageNumber) ?? [];
    pageBlocks.push(block);
    pages.set(pageNumber, pageBlocks);
  }

  for (const [pageNumber, pageBlocks] of [...pages.entries()].sort((a, b) => a[0] - b[0])) {
    const pageText =
      options.pageTexts?.[pageNumber] ?? pageBlocks.map((block) => block.text).join("\n");
    const page = await createExtractedPage(prisma, {
      workspaceId: seeded.workspaceId,
      extractionRunId: run.id,
      pageNumber,
      widthPt: 612,
      heightPt: 792,
      text: pageText,
      textSha256: `t33-page-${sequence}-${pageNumber}`
    });
    pageIds.push(page.id);
  }

  let ord = 0;
  for (const block of blocks) {
    const pageNumber = block.pageNumber ?? 1;
    const pageIndex = [...pages.keys()].sort((a, b) => a - b).indexOf(pageNumber);
    const pageId = pageIds[pageIndex];
    if (!pageId) throw new Error("page not created");
    await createExtractionBlock(prisma, {
      workspaceId: seeded.workspaceId,
      extractionRunId: run.id,
      pageId,
      ord,
      kind: block.kind,
      text: block.text,
      sectionPath: block.sectionPath ?? null,
      charStart: block.charStart ?? null,
      charEnd: block.charEnd ?? null,
      bbox: block.bbox ?? null
    });
    ord += 1;
  }

  await succeedExtractionRun(prisma, {
    workspaceId: seeded.workspaceId,
    extractionRunId: run.id
  });

  if ((options.status ?? "READY") === "READY") {
    await prisma.documentVersion.update({
      where: {
        workspaceId_id: {
          workspaceId: seeded.workspaceId,
          id: documentVersionId
        }
      },
      data: { status: "READY" }
    });
  }

  if (options.activate ?? true) {
    await activateExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId,
      extractionRunId: run.id
    });
  }

  return { extractionRunId: run.id, pageIds, blocks };
}

function defaultBlocks(): BlockSpec[] {
  return [
    {
      kind: "HEADING",
      text: "1 Introduction",
      sectionPath: "1 Introduction",
      charStart: 0,
      charEnd: 14,
      bbox: { x: 72, y: 72, w: 400, h: 20 }
    },
    {
      kind: "PARAGRAPH",
      text: "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu",
      sectionPath: "1 Introduction",
      charStart: 15,
      charEnd: 85,
      bbox: { x: 72, y: 100, w: 400, h: 80 }
    },
    {
      kind: "TABLE",
      text: "Name | Value\nA | 1\nB | 2",
      sectionPath: "1 Introduction",
      charStart: 86,
      charEnd: 116,
      bbox: { x: 72, y: 200, w: 400, h: 60 }
    }
  ];
}

function simpleChunk(overrides: Partial<ChunkDraft> = {}): ChunkDraft {
  return {
    text: "alpha beta gamma",
    pageId: "",
    pageNumber: 1,
    endPage: 1,
    blockKind: "PARAGRAPH",
    sectionPath: null,
    bbox: null,
    charStart: 0,
    charEnd: 16,
    tokenCount: 3,
    ord: 0,
    chunkKey: `t33-key-${sequence}`,
    ...overrides
  };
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

describeDb("T3-3 chunk persistence (PostgreSQL)", () => {
  it("builds a READY generation, persists deterministic chunks and reuses identical builds", async () => {
    const seeded = await seedDocument();
    const run = await seedSucceededRun(seeded, defaultBlocks());

    const first = await buildChunkSetFromExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.extractionRunId
    });

    expect(first.chunkSet.status).toBe("READY");
    expect(first.chunkCount).toBeGreaterThan(0);
    expect(first.reused).toBe(false);
    expect(first.activated).toBe(false);

    const chunks = await listDocumentChunks(prisma, {
      workspaceId: seeded.workspaceId,
      chunkSetId: first.chunkSet.id
    });
    expect(chunks).toHaveLength(first.chunkCount);
    expect(chunks.map((chunk) => chunk.ord)).toEqual(chunks.map((_, index) => index));
    for (const chunk of chunks) {
      expect(chunk.workspaceId).toBe(seeded.workspaceId);
      expect(chunk.documentVersionId).toBe(seeded.documentVersionId);
      expect(chunk.extractionRunId).toBe(run.extractionRunId);
      expect(chunk.pageNumber).toBe(1);
      expect(chunk.endPage).toBe(1);
      expect(chunk.chunkKey).toMatch(/^[a-f0-9]{64}$/);
      expect(chunk.tokenCount).toBeGreaterThan(0);
    }

    const second = await buildChunkSetFromExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.extractionRunId
    });
    expect(second.reused).toBe(true);
    expect(second.chunkSet.id).toBe(first.chunkSet.id);
    expect(second.chunkCount).toBe(first.chunkCount);
    expect(
      await prisma.chunkSet.count({
        where: {
          workspaceId: seeded.workspaceId,
          documentVersionId: seeded.documentVersionId,
          extractionRunId: run.extractionRunId,
          status: "READY"
        }
      })
    ).toBe(1);

    const differentConfig = await buildChunkSetFromExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.extractionRunId,
      options: { targetTokens: 4, overlapTokens: 1 }
    });
    expect(differentConfig.reused).toBe(false);
    expect(differentConfig.chunkSet.id).not.toBe(first.chunkSet.id);
    expect(differentConfig.chunkCount).toBeGreaterThan(first.chunkCount);
  });

  it("persists every table row when a heading precedes a table at the target boundary", async () => {
    const seeded = await seedDocument();
    const run = await seedSucceededRun(seeded, [
      {
        kind: "HEADING",
        text: "H",
        sectionPath: "S",
        charStart: 0,
        charEnd: 1
      },
      {
        kind: "TABLE",
        text: "T1\nT2\nT3",
        sectionPath: "S",
        charStart: 2,
        charEnd: 10
      }
    ]);

    const built = await buildChunkSetFromExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.extractionRunId,
      options: { targetTokens: 3, overlapTokens: 0 }
    });
    const chunks = await listDocumentChunks(prisma, {
      workspaceId: seeded.workspaceId,
      chunkSetId: built.chunkSet.id
    });
    const allText = chunks.map((chunk) => chunk.text).join("\n");

    expect(allText).toContain("T1");
    expect(allText).toContain("T2");
    expect(allText).toContain("T3");
    for (const chunk of chunks) {
      const lines = chunk.text.split("\n");
      if (lines.some((line) => ["T1", "T2", "T3"].includes(line))) {
        expect(lines).toEqual(expect.arrayContaining(["T1", "T2", "T3"]));
      }
    }
  });

  it("persists nullable and exact multi-block source offsets", async () => {
    const nonContiguous = await seedDocument();
    const nonContiguousRun = await seedSucceededRun(
      nonContiguous,
      [
        { kind: "PARAGRAPH", text: "alpha", charStart: 0, charEnd: 5 },
        { kind: "PARAGRAPH", text: "beta", charStart: 10, charEnd: 14 }
      ],
      { pageTexts: { 1: "alpha     beta" } }
    );
    const nonContiguousBuild = await buildChunkSetFromExtractionRun(prisma, {
      workspaceId: nonContiguous.workspaceId,
      documentVersionId: nonContiguous.documentVersionId,
      extractionRunId: nonContiguousRun.extractionRunId
    });
    const [nonContiguousChunk] = await listDocumentChunks(prisma, {
      workspaceId: nonContiguous.workspaceId,
      chunkSetId: nonContiguousBuild.chunkSet.id
    });
    expect(nonContiguousChunk).toMatchObject({
      text: "alpha\nbeta",
      charStart: null,
      charEnd: null
    });

    const contiguous = await seedDocument();
    const contiguousRun = await seedSucceededRun(
      contiguous,
      [
        { kind: "PARAGRAPH", text: "alpha", charStart: 0, charEnd: 5 },
        { kind: "PARAGRAPH", text: "beta", charStart: 6, charEnd: 10 }
      ],
      { pageTexts: { 1: "alpha\nbeta" } }
    );
    const contiguousBuild = await buildChunkSetFromExtractionRun(prisma, {
      workspaceId: contiguous.workspaceId,
      documentVersionId: contiguous.documentVersionId,
      extractionRunId: contiguousRun.extractionRunId
    });
    const [contiguousChunk] = await listDocumentChunks(prisma, {
      workspaceId: contiguous.workspaceId,
      chunkSetId: contiguousBuild.chunkSet.id
    });
    expect(contiguousChunk).toMatchObject({
      text: "alpha\nbeta",
      charStart: 0,
      charEnd: 10
    });
    const sourceChars = Array.from("alpha\nbeta");
    expect(
      sourceChars
        .slice(contiguousChunk!.charStart!, contiguousChunk!.charEnd!)
        .join("")
    ).toBe(contiguousChunk!.text);
  });

  it("refuses to chunk a run that is not SUCCEEDED", async () => {
    const seeded = await seedDocument();
    const queued = await createExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId
    });
    await expect(
      createChunkSet(prisma, {
        workspaceId: seeded.workspaceId,
        documentVersionId: seeded.documentVersionId,
        extractionRunId: queued.id
      })
    ).rejects.toBeInstanceOf(ChunkExtractionStateError);

    const failed = await createExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId
    });
    await startExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      extractionRunId: failed.id
    });
    await failExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      extractionRunId: failed.id,
      error: "extractor crashed"
    });
    await expect(
      createChunkSet(prisma, {
        workspaceId: seeded.workspaceId,
        documentVersionId: seeded.documentVersionId,
        extractionRunId: failed.id
      })
    ).rejects.toBeInstanceOf(ChunkExtractionStateError);
  });

  it("requires chunks before READY and freezes READY/FAILED generations", async () => {
    const seeded = await seedDocument();
    const run = await seedSucceededRun(seeded, defaultBlocks());

    const empty = await createChunkSet(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.extractionRunId
    });
    await expect(
      markChunkSetReady(prisma, { workspaceId: seeded.workspaceId, chunkSetId: empty.id })
    ).rejects.toBeInstanceOf(ChunkSetIncompleteError);

    const failed = await failChunkSet(prisma, {
      workspaceId: seeded.workspaceId,
      chunkSetId: empty.id,
      error: "Bearer abc123 token=verysecret sk-abcdefghijk"
    });
    expect(failed.status).toBe("FAILED");
    expect(failed.error).toBe(sanitizeExtractionError("Bearer abc123 token=verysecret sk-abcdefghijk"));
    expect(failed.error).toContain("[REDACTED]");

    await expect(
      prisma.chunkSet.update({
        where: { id: failed.id },
        data: { status: "READY" }
      })
    ).rejects.toThrow(/terminal state is immutable/);

    const built = await buildChunkSetFromExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.extractionRunId
    });
    const [firstChunk] = await listDocumentChunks(prisma, {
      workspaceId: seeded.workspaceId,
      chunkSetId: built.chunkSet.id
    });
    expect(firstChunk).toBeDefined();

    await expect(
      prisma.$executeRaw`UPDATE "DocumentChunk" SET "text" = 'mutated' WHERE "id" = ${firstChunk!.id}`
    ).rejects.toThrow(/immutable/);
    await expect(
      prisma.$executeRaw`DELETE FROM "DocumentChunk" WHERE "id" = ${firstChunk!.id}`
    ).rejects.toThrow(/only be inserted or deleted while its ChunkSet is BUILDING/);
    await expect(
      prisma.documentChunk.create({
        data: {
          workspaceId: seeded.workspaceId,
          chunkSetId: built.chunkSet.id,
          documentVersionId: seeded.documentVersionId,
          extractionRunId: run.extractionRunId,
          pageId: run.pageIds[0]!,
          ord: 999,
          text: "late insert",
          blockKind: "PARAGRAPH",
          pageNumber: 1,
          endPage: 1,
          sectionPath: null,
          charStart: 0,
          charEnd: 3,
          tokenCount: 1,
          chunkKey: `late-${sequence}`
        }
      })
    ).rejects.toThrow(/only be inserted or deleted while its ChunkSet is BUILDING/);
    await expect(
      prisma.chunkSet.delete({ where: { id: built.chunkSet.id } })
    ).rejects.toThrow(/cannot be deleted directly/);
  });

  it("pins pageNumber and endPage to the referenced page row", async () => {
    const seeded = await seedDocument();
    const run = await seedSucceededRun(seeded, defaultBlocks());
    const pageId = run.pageIds[0]!;

    const wrongPageNumberSet = await createChunkSet(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.extractionRunId
    });
    await expect(
      insertDocumentChunks(prisma, {
        workspaceId: seeded.workspaceId,
        chunkSetId: wrongPageNumberSet.id,
        chunks: [
          simpleChunk({
            pageId,
            pageNumber: 99,
            endPage: 99,
            chunkKey: `wrong-page-number-${sequence}`
          })
        ]
      })
    ).rejects.toThrow();

    const wrongEndPageSet = await createChunkSet(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.extractionRunId
    });
    await expect(
      insertDocumentChunks(prisma, {
        workspaceId: seeded.workspaceId,
        chunkSetId: wrongEndPageSet.id,
        chunks: [
          simpleChunk({
            pageId,
            pageNumber: 1,
            endPage: 2,
            chunkKey: `wrong-end-page-${sequence}`
          })
        ]
      })
    ).rejects.toThrow();

    // The valid page row still accepts a consistent chunk.
    const validSet = await createChunkSet(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.extractionRunId
    });
    await expect(
      insertDocumentChunks(prisma, {
        workspaceId: seeded.workspaceId,
        chunkSetId: validSet.id,
        chunks: [
          simpleChunk({
            pageId,
            pageNumber: 1,
            endPage: 1,
            chunkKey: `valid-page-${sequence}`
          })
        ]
      })
    ).resolves.toBe(1);
  });

  it("freezes terminal ChunkSet.updatedAt", async () => {
    const seeded = await seedDocument();
    const run = await seedSucceededRun(seeded, defaultBlocks());
    const built = await buildChunkSetFromExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.extractionRunId
    });
    expect(built.chunkSet.status).toBe("READY");

    await expect(
      prisma.$executeRaw`
        UPDATE "ChunkSet"
        SET "updatedAt" = TIMESTAMP '1970-01-01 00:00:00'
        WHERE "id" = ${built.chunkSet.id}
      `
    ).rejects.toThrow(/terminal state is immutable/);

    const reloaded = await prisma.chunkSet.findUnique({
      where: { id: built.chunkSet.id }
    });
    expect(reloaded?.updatedAt.getUTCFullYear()).toBeGreaterThan(2000);
  });

  it("activates only a READY set built from the version's active extraction run", async () => {
    const seeded = await seedDocument();
    const run = await seedSucceededRun(seeded, defaultBlocks());

    const first = await buildChunkSetFromExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.extractionRunId
    });
    const activation1 = await activateChunkSet(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      chunkSetId: first.chunkSet.id
    });
    expect(activation1.previousActiveChunkSetId).toBeNull();
    expect(activation1.activeChunkSetId).toBe(first.chunkSet.id);
    expect(
      await getActiveChunkSet(prisma, {
        workspaceId: seeded.workspaceId,
        documentVersionId: seeded.documentVersionId
      })
    ).toMatchObject({ id: first.chunkSet.id, status: "READY" });

    const second = await buildChunkSetFromExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.extractionRunId,
      options: { targetTokens: 4, overlapTokens: 1 }
    });
    const activation2 = await activateChunkSet(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      chunkSetId: second.chunkSet.id
    });
    expect(activation2.previousActiveChunkSetId).toBe(first.chunkSet.id);
    expect(activation2.activeChunkSetId).toBe(second.chunkSet.id);

    const building = await createChunkSet(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.extractionRunId
    });
    await expect(
      activateChunkSet(prisma, {
        workspaceId: seeded.workspaceId,
        documentVersionId: seeded.documentVersionId,
        chunkSetId: building.id
      })
    ).rejects.toBeInstanceOf(ChunkSetStateError);

    const otherVersion = await prisma.documentVersion.create({
      data: {
        workspaceId: seeded.workspaceId,
        documentId: seeded.documentId,
        paperId: seeded.paperId,
        paperFileId: seeded.paperFileId,
        version: 2,
        sha256: `t33-version-2-${sequence}`
      }
    });
    await expect(
      activateChunkSet(prisma, {
        workspaceId: seeded.workspaceId,
        documentVersionId: otherVersion.id,
        chunkSetId: first.chunkSet.id
      })
    ).rejects.toBeInstanceOf(ChunkSetNotFoundError);

    // A set built from a non-active run can never become active.
    const runB = await seedSucceededRun(seeded, defaultBlocks(), {
      activate: false,
      status: "READY",
      documentVersionId: otherVersion.id
    });
    await activateExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: otherVersion.id,
      extractionRunId: runB.extractionRunId
    });
    const setFromRunB = await buildChunkSetFromExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: otherVersion.id,
      extractionRunId: runB.extractionRunId
    });
    // Change the active run away from runB; the already-built set is now stale.
    const runC = await seedSucceededRun(seeded, defaultBlocks(), {
      activate: false,
      status: "READY",
      documentVersionId: otherVersion.id
    });
    await activateExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: otherVersion.id,
      extractionRunId: runC.extractionRunId
    });
    await expect(
      activateChunkSet(prisma, {
        workspaceId: seeded.workspaceId,
        documentVersionId: otherVersion.id,
        chunkSetId: setFromRunB.chunkSet.id
      })
    ).rejects.toBeInstanceOf(ChunkSetStateError);
  });

  it("rejects moving the active extraction run away from the active chunk set", async () => {
    const seeded = await seedDocument();
    const runA = await seedSucceededRun(seeded, defaultBlocks());
    const built = await buildChunkSetFromExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: runA.extractionRunId
    });
    await activateChunkSet(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      chunkSetId: built.chunkSet.id
    });

    const runB = await seedSucceededRun(seeded, defaultBlocks(), {
      activate: false,
      status: "READY"
    });
    await expect(
      activateExtractionRun(prisma, {
        workspaceId: seeded.workspaceId,
        documentVersionId: seeded.documentVersionId,
        extractionRunId: runB.extractionRunId
      })
    ).rejects.toThrow(/activeChunkSetId must be built from the active ExtractionRun/);

    const version = await prisma.documentVersion.findUnique({
      where: { id: seeded.documentVersionId }
    });
    expect(version?.activeExtractionRunId).toBe(runA.extractionRunId);
    expect(version?.activeChunkSetId).toBe(built.chunkSet.id);
  });

  it("isolates Workspace reads and rejects cross-Workspace writes", async () => {
    const seededA = await seedDocument();
    const runA = await seedSucceededRun(seededA, defaultBlocks());
    const builtA = await buildChunkSetFromExtractionRun(prisma, {
      workspaceId: seededA.workspaceId,
      documentVersionId: seededA.documentVersionId,
      extractionRunId: runA.extractionRunId
    });

    const seededB = await seedDocument();
    const runB = await seedSucceededRun(seededB, defaultBlocks());
    const builtB = await buildChunkSetFromExtractionRun(prisma, {
      workspaceId: seededB.workspaceId,
      documentVersionId: seededB.documentVersionId,
      extractionRunId: runB.extractionRunId
    });

    expect(
      await getChunkSetWithChunks(prisma, {
        workspaceId: seededA.workspaceId,
        chunkSetId: builtB.chunkSet.id
      })
    ).toBeNull();
    expect(
      await listDocumentChunks(prisma, {
        workspaceId: seededA.workspaceId,
        chunkSetId: builtB.chunkSet.id
      })
    ).toEqual([]);
    expect(
      await getActiveChunkSet(prisma, {
        workspaceId: seededA.workspaceId,
        documentVersionId: seededB.documentVersionId
      })
    ).toBeNull();
    expect(
      await listChunkSets(prisma, {
        workspaceId: seededA.workspaceId,
        documentVersionId: seededB.documentVersionId
      })
    ).toEqual([]);

    await expect(
      createChunkSet(prisma, {
        workspaceId: seededA.workspaceId,
        documentVersionId: seededB.documentVersionId,
        extractionRunId: runB.extractionRunId
      })
    ).rejects.toBeInstanceOf(ChunkSetNotFoundError);

    await expect(
      prisma.chunkSet.create({
        data: {
          workspaceId: seededA.workspaceId,
          documentVersionId: seededB.documentVersionId,
          extractionRunId: runB.extractionRunId,
          chunkerVersion: "cross",
          configHash: "cross"
        }
      })
    ).rejects.toThrow();

    const [chunkB] = await listDocumentChunks(prisma, {
      workspaceId: seededB.workspaceId,
      chunkSetId: builtB.chunkSet.id
    });
    await expect(
      prisma.documentChunk.create({
        data: {
          workspaceId: seededA.workspaceId,
          chunkSetId: builtB.chunkSet.id,
          documentVersionId: seededB.documentVersionId,
          extractionRunId: runB.extractionRunId,
          pageId: runB.pageIds[0]!,
          ord: 9999,
          text: "cross tenant",
          blockKind: "PARAGRAPH",
          pageNumber: 1,
          endPage: 1,
          sectionPath: null,
          charStart: 0,
          charEnd: 3,
          tokenCount: 1,
          chunkKey: `cross-${sequence}`
        }
      })
    ).rejects.toThrow();
    expect(chunkB?.workspaceId).toBe(seededB.workspaceId);
    expect(builtA.chunkSet.workspaceId).toBe(seededA.workspaceId);
  });

  it("derives the GIN-indexed search vector from chunk text", async () => {
    const seeded = await seedDocument();
    const run = await seedSucceededRun(seeded, [
      {
        kind: "PARAGRAPH",
        text: "alpha beta gamma",
        charStart: 0,
        charEnd: 16
      }
    ]);
    const built = await buildChunkSetFromExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.extractionRunId
    });
    const [chunk] = await listDocumentChunks(prisma, {
      workspaceId: seeded.workspaceId,
      chunkSetId: built.chunkSet.id
    });
    expect(chunk).toBeDefined();

    const rows = await prisma.$queryRaw<Array<{ matches: boolean; notNull: boolean }>>`
      SELECT ("searchVector" @@ to_tsquery('simple', 'alpha')) AS matches,
             ("searchVector" IS NOT NULL) AS "notNull"
      FROM "DocumentChunk"
      WHERE "id" = ${chunk!.id}
    `;
    expect(rows[0]).toMatchObject({ matches: true, notNull: true });

    const lexical = await prisma.documentChunk.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: chunk!.id } },
      select: { searchText: true, searchNormalizationVersion: true }
    });
    expect(lexical).toEqual({
      searchText: "alpha beta gamma",
      searchNormalizationVersion: "m2-v1"
    });
  });

  it("serializes identical concurrent builds into one READY generation", async () => {
    const seeded = await seedDocument();
    const run = await seedSucceededRun(seeded, defaultBlocks());

    const [left, right] = await Promise.all([
      buildChunkSetFromExtractionRun(prisma, {
        workspaceId: seeded.workspaceId,
        documentVersionId: seeded.documentVersionId,
        extractionRunId: run.extractionRunId
      }),
      buildChunkSetFromExtractionRun(prisma, {
        workspaceId: seeded.workspaceId,
        documentVersionId: seeded.documentVersionId,
        extractionRunId: run.extractionRunId
      })
    ]);

    expect(left.chunkSet.id).toBe(right.chunkSet.id);
    expect([left.reused, right.reused].sort()).toEqual([false, true]);
    expect(
      await prisma.chunkSet.count({
        where: {
          workspaceId: seeded.workspaceId,
          documentVersionId: seeded.documentVersionId,
          extractionRunId: run.extractionRunId,
          status: "READY"
        }
      })
    ).toBe(1);
    expect(
      await prisma.documentChunk.count({
        where: {
          workspaceId: seeded.workspaceId,
          chunkSetId: left.chunkSet.id
        }
      })
    ).toBe(left.chunkCount);
  });

  it("serializes concurrent activations to one consistent READY pointer", async () => {
    const seeded = await seedDocument();
    const run = await seedSucceededRun(seeded, defaultBlocks());

    const first = await buildChunkSetFromExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.extractionRunId
    });
    const second = await buildChunkSetFromExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.extractionRunId,
      options: { targetTokens: 4, overlapTokens: 1 }
    });

    const results = await Promise.allSettled([
      activateChunkSet(prisma, {
        workspaceId: seeded.workspaceId,
        documentVersionId: seeded.documentVersionId,
        chunkSetId: first.chunkSet.id
      }),
      activateChunkSet(prisma, {
        workspaceId: seeded.workspaceId,
        documentVersionId: seeded.documentVersionId,
        chunkSetId: second.chunkSet.id
      })
    ]);
    expect(results.every((result) => result.status === "fulfilled")).toBe(true);

    const active = await getActiveChunkSet(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId
    });
    expect([first.chunkSet.id, second.chunkSet.id]).toContain(active?.id);
    expect(active?.status).toBe("READY");
    expect(
      await prisma.chunkSet.count({
        where: {
          workspaceId: seeded.workspaceId,
          documentVersionId: seeded.documentVersionId,
          status: "READY"
        }
      })
    ).toBe(2);
  });

  it("rolls back partial chunk writes and leaves the set BUILDING", async () => {
    const seeded = await seedDocument();
    const run = await seedSucceededRun(seeded, defaultBlocks());
    const chunkSet = await createChunkSet(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.extractionRunId
    });

    const draft = simpleChunk({ pageId: run.pageIds[0]!, chunkKey: `rollback-${sequence}` });
    await expect(
      prisma.$transaction(async (tx) => {
        await insertDocumentChunks(tx, {
          workspaceId: seeded.workspaceId,
          chunkSetId: chunkSet.id,
          chunks: [draft]
        });
        throw new Error("forced rollback");
      })
    ).rejects.toThrow("forced rollback");

    expect(
      await prisma.documentChunk.count({
        where: { workspaceId: seeded.workspaceId, chunkSetId: chunkSet.id }
      })
    ).toBe(0);
    const reloaded = await prisma.chunkSet.findUnique({ where: { id: chunkSet.id } });
    expect(reloaded?.status).toBe("BUILDING");
  });

  it("allows an explicit rebuilding set to be deleted while BUILDING", async () => {
    const seeded = await seedDocument();
    const run = await seedSucceededRun(seeded, defaultBlocks());
    const chunkSet = await createChunkSet(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.extractionRunId
    });
    await prisma.chunkSet.delete({ where: { id: chunkSet.id } });
    expect(await prisma.chunkSet.findUnique({ where: { id: chunkSet.id } })).toBeNull();
  });
});
