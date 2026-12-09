import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  activateExtractionRun,
  createExtractedPage,
  createExtractionBlock,
  createExtractionRun,
  markDocumentVersionFailed,
  markDocumentVersionNoExtractableText,
  markDocumentVersionProcessing,
  startExtractionRun,
  succeedExtractionRun
} from "../src/extraction";
import {
  buildChunkSetFromExtractionRun,
  createChunkSet
} from "../src/chunking";
import {
  GenerationNotFoundError,
  GenerationStateError,
  activateGeneration
} from "../src/generation";

/**
 * T3-4a database-invariant tests for combined generation activation and the
 * worker-facing version status helpers.
 *
 * Requires a real, disposable PostgreSQL database with the full migration
 * history. Skipped unless T3_4A_TEST_DATABASE_URL is set.
 */
const databaseUrl = process.env.T3_4A_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|t3_4a/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive T3-4a tests against "${databaseName}": the database name must contain "test" or "t3_4a".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("T3_4A_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) {
  assertDisposableDatabase(databaseUrl);
}

const describeDb = databaseUrl ? describe : describe.skip;

let prisma: PrismaClient;
let sequence = 0;

type Seeded = {
  userId: string;
  workspaceId: string;
  paperId: string;
  paperFileId: string;
  documentId: string;
  documentVersionId: string;
};

async function seedDocument(): Promise<Seeded> {
  sequence += 1;
  const user = await prisma.user.create({
    data: { email: `t34a-user-${sequence}@example.com`, passwordHash: "test" }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `T3-4a Workspace ${sequence}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  const paper = await prisma.paper.create({
    data: {
      title: `T3-4a Paper ${sequence}`,
      authors: [],
      source: "test",
      sourceId: `t34a-source-${sequence}`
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
      sha256: `t34a-sha256-${sequence}`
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
      sha256: `t34a-sha256-${sequence}`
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
  seeded: Seeded,
  pageTexts: string[] = ["page one text", "page two text"]
): Promise<{ runId: string; pageIds: string[] }> {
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

  const pageIds: string[] = [];
  let ord = 0;
  for (const [index, text] of pageTexts.entries()) {
    const page = await createExtractedPage(prisma, {
      workspaceId: seeded.workspaceId,
      extractionRunId: run.id,
      pageNumber: index + 1,
      widthPt: 612,
      heightPt: 792,
      text,
      textSha256: `t34a-page-${sequence}-${index + 1}`
    });
    pageIds.push(page.id);
    await createExtractionBlock(prisma, {
      workspaceId: seeded.workspaceId,
      extractionRunId: run.id,
      pageId: page.id,
      ord: ord++,
      kind: "PARAGRAPH",
      text,
      charStart: 0,
      charEnd: Array.from(text).length,
      bbox: { x: 72, y: 72, w: 468, h: 12 }
    });
  }

  await succeedExtractionRun(prisma, {
    workspaceId: seeded.workspaceId,
    extractionRunId: run.id
  });
  return { runId: run.id, pageIds };
}

async function seedReadyChunkSet(
  seeded: Seeded,
  extractionRunId: string
): Promise<{ chunkSetId: string; chunkCount: number }> {
  const built = await buildChunkSetFromExtractionRun(prisma, {
    workspaceId: seeded.workspaceId,
    documentVersionId: seeded.documentVersionId,
    extractionRunId,
    activate: false
  });
  return { chunkSetId: built.chunkSet.id, chunkCount: built.chunkCount };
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

describeDb("activateGeneration", () => {
  it("flips both pointers, status, page count and extractor in one generation", async () => {
    const seeded = await seedDocument();
    const { runId } = await seedSucceededRun(seeded);
    const { chunkSetId, chunkCount } = await seedReadyChunkSet(seeded, runId);

    const result = await activateGeneration(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: runId,
      chunkSetId
    });

    expect(result.pageCount).toBe(2);
    expect(result.chunkCount).toBe(chunkCount);
    expect(result.extractor).toBe("unpdf@1.6.2");
    expect(result.previousActiveExtractionRunId).toBeNull();
    expect(result.previousActiveChunkSetId).toBeNull();

    const version = await prisma.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(version.status).toBe("READY");
    expect(version.activeExtractionRunId).toBe(runId);
    expect(version.activeChunkSetId).toBe(chunkSetId);
    expect(version.pageCount).toBe(2);
    expect(version.extractor).toBe("unpdf@1.6.2");
  });

  it("rejects a run that is not SUCCEEDED", async () => {
    const seeded = await seedDocument();
    const { runId } = await seedSucceededRun(seeded);
    const { chunkSetId } = await seedReadyChunkSet(seeded, runId);
    const queued = await createExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId
    });

    await expect(
      activateGeneration(prisma, {
        workspaceId: seeded.workspaceId,
        documentVersionId: seeded.documentVersionId,
        extractionRunId: queued.id,
        chunkSetId
      })
    ).rejects.toBeInstanceOf(GenerationStateError);
  });

  it("rejects a chunk set that is not READY", async () => {
    const seeded = await seedDocument();
    const { runId } = await seedSucceededRun(seeded);
    const building = await createChunkSet(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: runId
    });

    await expect(
      activateGeneration(prisma, {
        workspaceId: seeded.workspaceId,
        documentVersionId: seeded.documentVersionId,
        extractionRunId: runId,
        chunkSetId: building.id
      })
    ).rejects.toBeInstanceOf(GenerationStateError);
  });

  it("rejects a chunk set built from a different run", async () => {
    const seeded = await seedDocument();
    const first = await seedSucceededRun(seeded, ["first generation text"]);
    const second = await seedSucceededRun(seeded, ["second generation text with more words"]);
    const { chunkSetId } = await seedReadyChunkSet(seeded, second.runId);

    await expect(
      activateGeneration(prisma, {
        workspaceId: seeded.workspaceId,
        documentVersionId: seeded.documentVersionId,
        extractionRunId: first.runId,
        chunkSetId
      })
    ).rejects.toBeInstanceOf(GenerationStateError);
  });

  it("rejects a foreign Workspace", async () => {
    const seeded = await seedDocument();
    const other = await seedDocument();
    const { runId } = await seedSucceededRun(seeded);
    const { chunkSetId } = await seedReadyChunkSet(seeded, runId);

    await expect(
      activateGeneration(prisma, {
        workspaceId: other.workspaceId,
        documentVersionId: seeded.documentVersionId,
        extractionRunId: runId,
        chunkSetId
      })
    ).rejects.toBeInstanceOf(GenerationNotFoundError);
  });

  it("keeps the previous generation untouched when a new activation fails", async () => {
    const seeded = await seedDocument();
    const first = await seedSucceededRun(seeded, ["first generation text"]);
    const firstSet = await seedReadyChunkSet(seeded, first.runId);
    await activateGeneration(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: first.runId,
      chunkSetId: firstSet.chunkSetId
    });

    const second = await seedSucceededRun(seeded, ["second generation text with more words"]);
    const secondSet = await seedReadyChunkSet(seeded, second.runId);
    const queued = await createExtractionRun(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId
    });

    await expect(
      activateGeneration(prisma, {
        workspaceId: seeded.workspaceId,
        documentVersionId: seeded.documentVersionId,
        extractionRunId: queued.id,
        chunkSetId: secondSet.chunkSetId
      })
    ).rejects.toBeInstanceOf(GenerationStateError);

    const version = await prisma.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(version.activeExtractionRunId).toBe(first.runId);
    expect(version.activeChunkSetId).toBe(firstSet.chunkSetId);

    await activateGeneration(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: second.runId,
      chunkSetId: secondSet.chunkSetId
    });

    const flipped = await prisma.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(flipped.activeExtractionRunId).toBe(second.runId);
    expect(flipped.activeChunkSetId).toBe(secondSet.chunkSetId);

    const oldSet = await prisma.chunkSet.findUniqueOrThrow({ where: { id: firstSet.chunkSetId } });
    expect(oldSet.status).toBe("READY");
    expect(await prisma.documentChunk.count({ where: { chunkSetId: firstSet.chunkSetId } })).toBe(
      firstSet.chunkCount
    );
  });

  it("never downgrades a current READY version while flipping generations", async () => {
    const seeded = await seedDocument();
    const first = await seedSucceededRun(seeded, ["first generation text"]);
    const firstSet = await seedReadyChunkSet(seeded, first.runId);
    await activateGeneration(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: first.runId,
      chunkSetId: firstSet.chunkSetId
    });
    await prisma.document.update({
      where: { id: seeded.documentId },
      data: { currentVersionId: seeded.documentVersionId }
    });

    const second = await seedSucceededRun(seeded, ["second generation text with more words"]);
    const secondSet = await seedReadyChunkSet(seeded, second.runId);
    await activateGeneration(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: second.runId,
      chunkSetId: secondSet.chunkSetId
    });

    const version = await prisma.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(version.status).toBe("READY");
    expect(version.activeExtractionRunId).toBe(second.runId);
    expect(version.activeChunkSetId).toBe(secondSet.chunkSetId);
  });

  it("serializes concurrent activations to one complete pair", async () => {
    const seeded = await seedDocument();
    const first = await seedSucceededRun(seeded, ["first concurrent generation"]);
    const second = await seedSucceededRun(seeded, ["second concurrent generation with words"]);
    const firstSet = await seedReadyChunkSet(seeded, first.runId);
    const secondSet = await seedReadyChunkSet(seeded, second.runId);

    await Promise.all([
      activateGeneration(prisma, {
        workspaceId: seeded.workspaceId,
        documentVersionId: seeded.documentVersionId,
        extractionRunId: first.runId,
        chunkSetId: firstSet.chunkSetId
      }),
      activateGeneration(prisma, {
        workspaceId: seeded.workspaceId,
        documentVersionId: seeded.documentVersionId,
        extractionRunId: second.runId,
        chunkSetId: secondSet.chunkSetId
      })
    ]);

    const version = await prisma.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    const pairs = [
      [first.runId, firstSet.chunkSetId],
      [second.runId, secondSet.chunkSetId]
    ];
    expect(pairs).toContainEqual([version.activeExtractionRunId, version.activeChunkSetId]);
    expect(version.status).toBe("READY");
  });
});

describeDb("DocumentVersion status helpers", () => {
  it("moves PENDING to PROCESSING and then to FAILED", async () => {
    const seeded = await seedDocument();
    const processing = await markDocumentVersionProcessing(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId
    });
    expect(processing.status).toBe("PROCESSING");

    const failed = await markDocumentVersionFailed(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId
    });
    expect(failed.status).toBe("FAILED");

    const retried = await markDocumentVersionProcessing(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId
    });
    expect(retried.status).toBe("PROCESSING");
  });

  it("moves PENDING to NO_EXTRACTABLE_TEXT and allows a later retry", async () => {
    const seeded = await seedDocument();
    const noText = await markDocumentVersionNoExtractableText(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId
    });
    expect(noText.status).toBe("NO_EXTRACTABLE_TEXT");

    const retried = await markDocumentVersionProcessing(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId
    });
    expect(retried.status).toBe("PROCESSING");
  });

  it("never downgrades a READY version (current-version invariant)", async () => {
    const seeded = await seedDocument();
    const run = await seedSucceededRun(seeded, ["ready text"]);
    const set = await seedReadyChunkSet(seeded, run.runId);
    await activateGeneration(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.runId,
      chunkSetId: set.chunkSetId
    });

    const processing = await markDocumentVersionProcessing(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId
    });
    const failed = await markDocumentVersionFailed(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId
    });
    const noText = await markDocumentVersionNoExtractableText(prisma, {
      workspaceId: seeded.workspaceId,
      documentVersionId: seeded.documentVersionId
    });
    expect(processing.status).toBe("READY");
    expect(failed.status).toBe("READY");
    expect(noText.status).toBe("READY");
  });
});
