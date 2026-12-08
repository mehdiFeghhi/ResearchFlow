import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  createExtractedPage,
  createExtractionBlock,
  createExtractionRun,
  startExtractionRun,
  succeedExtractionRun
} from "../src/extraction";
import { buildChunkSetFromExtractionRun } from "../src/chunking";
import {
  EmbeddingPlanningError,
  beginEmbeddingDelivery,
  failEmbeddingGeneration,
  finalizeEmbeddingGeneration,
  listPendingEmbeddings,
  markEmbeddingsEmbedded,
  markEmbeddingsUpserted,
  planEmbeddingGeneration,
  refreshEmbeddingGenerationCounts
} from "../src/embeddings";

/**
 * T3-5/D-38 — database-invariant tests for canonical embedding metadata.
 *
 * Requires a disposable PostgreSQL database with the full migration history.
 * Skipped unless T3_5_TEST_DATABASE_URL is set.
 */
const databaseUrl = process.env.T3_5_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|t3_5/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive T3-5 tests against "${databaseName}": the database name must contain "test" or "t3_5".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("T3_5_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) {
  assertDisposableDatabase(databaseUrl);
}

const describeDb = databaseUrl ? describe : describe.skip;

let prisma: PrismaClient;
let sequence = 0;
const RUN = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

type Seeded = {
  userId: string;
  workspaceId: string;
  paperId: string;
  documentId: string;
  documentVersionId: string;
  chunkSetId: string;
  chunkCount: number;
};

const COMPAT = {
  provider: "openai-compatible",
  model: "test-model",
  modelRevision: "rev-1",
  dimensions: 8,
  distanceMetric: "Cosine",
  normalization: "l2",
  representationType: "chunk"
} as const;

async function seedDocumentWithChunks(options: {
  workspaceId?: string;
  userId?: string;
  pages?: string[];
} = {}): Promise<Seeded> {
  sequence += 1;
  let userId = options.userId;
  if (!userId) {
    const user = await prisma.user.create({
      data: { email: `t35-user-${RUN}-${sequence}@example.com`, passwordHash: "test" }
    });
    userId = user.id;
  }
  let workspaceId = options.workspaceId;
  if (!workspaceId) {
    const workspace = await prisma.workspace.create({
      data: { name: `T3-5 Workspace ${sequence}`, createdById: userId }
    });
    workspaceId = workspace.id;
    await prisma.workspaceMembership.create({
      data: { workspaceId, userId, role: "owner" }
    });
  }

  const paper = await prisma.paper.create({
    data: {
      title: `T3-5 Paper ${sequence}`,
      authors: [],
      source: "test",
      sourceId: `t35-paper-${RUN}-${sequence}`
    }
  });
  await prisma.workspacePaper.create({
    data: { workspaceId, paperId: paper.id }
  });
  const paperFile = await prisma.paperFile.create({
    data: {
      paperId: paper.id,
      ownerWorkspaceId: workspaceId,
      objectKey: `workspaces/${workspaceId}/papers/${paper.id}/files/${RUN}-${sequence}.pdf`,
      fileName: `paper-${sequence}.pdf`,
      contentType: "application/pdf",
      byteLength: 64,
      sha256: `t35-sha256-${RUN}-${sequence}`
    }
  });
  const document = await prisma.document.create({
    data: { workspaceId, paperId: paper.id }
  });
  const version = await prisma.documentVersion.create({
    data: {
      workspaceId,
      documentId: document.id,
      paperId: paper.id,
      paperFileId: paperFile.id,
      version: 1,
      sha256: `t35-sha256-${RUN}-${sequence}`
    }
  });

  const run = await createExtractionRun(prisma, {
    workspaceId,
    documentVersionId: version.id,
    engine: "unpdf",
    engineVersion: "1.6.2"
  });
  await startExtractionRun(prisma, { workspaceId, extractionRunId: run.id });
  let ord = 0;
  for (const [index, text] of (options.pages ?? ["alpha page text", "beta page text"]).entries()) {
    const page = await createExtractedPage(prisma, {
      workspaceId,
      extractionRunId: run.id,
      pageNumber: index + 1,
      widthPt: 612,
      heightPt: 792,
      text,
      textSha256: `t35-page-${RUN}-${sequence}-${index}`
    });
    await createExtractionBlock(prisma, {
      workspaceId,
      extractionRunId: run.id,
      pageId: page.id,
      ord: ord++,
      kind: "PARAGRAPH",
      text,
      charStart: 0,
      charEnd: Array.from(text).length
    });
  }
  await succeedExtractionRun(prisma, { workspaceId, extractionRunId: run.id });

  const built = await buildChunkSetFromExtractionRun(prisma, {
    workspaceId,
    documentVersionId: version.id,
    extractionRunId: run.id,
    activate: false
  });

  return {
    userId,
    workspaceId,
    paperId: paper.id,
    documentId: document.id,
    documentVersionId: version.id,
    chunkSetId: built.chunkSet.id,
    chunkCount: built.chunkCount
  };
}

async function planFor(seeded: Seeded, overrides: { modelRevision?: string } = {}) {
  return planEmbeddingGeneration(prisma, {
    workspaceId: seeded.workspaceId,
    documentVersionId: seeded.documentVersionId,
    chunkSetId: seeded.chunkSetId,
    createdById: seeded.userId,
    compatibility: { ...COMPAT, ...overrides }
  });
}

async function synchronizeAll(seeded: Seeded, generationId: string): Promise<void> {
  const rows = await listPendingEmbeddings(prisma, {
    workspaceId: seeded.workspaceId,
    generationId,
    take: 500
  });
  const ids = rows.map((row) => row.id);
  const now = new Date();
  await markEmbeddingsEmbedded(prisma, { workspaceId: seeded.workspaceId, ids, now });
  await markEmbeddingsUpserted(prisma, { workspaceId: seeded.workspaceId, ids, now });
  await refreshEmbeddingGenerationCounts(prisma, {
    workspaceId: seeded.workspaceId,
    generationId
  });
  await finalizeEmbeddingGeneration(prisma, {
    workspaceId: seeded.workspaceId,
    generationId,
    now
  });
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

describeDb("planEmbeddingGeneration", () => {
  it("creates one generation, one outbox row per chunk and one delivery task", async () => {
    const seeded = await seedDocumentWithChunks();
    const planned = await planFor(seeded);

    expect(planned.created).toBe(true);
    expect(planned.generation.status).toBe("PENDING");
    expect(planned.generation.expectedChunkCount).toBe(seeded.chunkCount);
    expect(planned.generation.collectionName).toMatch(/^rf_chunks_[0-9a-f]{16}$/);

    const rows = await prisma.embedding.findMany({
      where: { workspaceId: seeded.workspaceId, embeddingGenerationId: planned.generation.id }
    });
    expect(rows).toHaveLength(seeded.chunkCount);
    for (const row of rows) {
      expect(row.syncStatus).toBe("PENDING");
      expect(row.qdrantPointId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
      );
      expect(row.inputFingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);
    }

    const task = await prisma.backgroundTask.findUniqueOrThrow({
      where: {
        workspaceId_idempotencyKey: {
          workspaceId: seeded.workspaceId,
          idempotencyKey: `t3-5:embed:${planned.generation.id}`
        }
      }
    });
    expect(task.type).toBe("embedding.index");
    expect(task.status).toBe("PENDING");
    expect(task.payload).toMatchObject({ embeddingGenerationId: planned.generation.id });
  });

  it("is idempotent for the same chunk set and fingerprint", async () => {
    const seeded = await seedDocumentWithChunks();
    const first = await planFor(seeded);
    const second = await planFor(seeded);

    expect(second.created).toBe(false);
    expect(second.generation.id).toBe(first.generation.id);
    expect(second.taskId).toBe(first.taskId);

    const count = await prisma.embedding.count({
      where: { workspaceId: seeded.workspaceId, embeddingGenerationId: first.generation.id }
    });
    expect(count).toBe(seeded.chunkCount);
  });

  it("creates a distinct generation when the compatibility fingerprint changes", async () => {
    const seeded = await seedDocumentWithChunks();
    const first = await planFor(seeded);
    const second = await planFor(seeded, { modelRevision: "rev-2" });

    expect(second.generation.id).not.toBe(first.generation.id);
    expect(second.generation.configFingerprint).not.toBe(first.generation.configFingerprint);
  });

  it("rejects a chunk set that belongs to another Workspace", async () => {
    const a = await seedDocumentWithChunks();
    const b = await seedDocumentWithChunks();
    await expect(
      planEmbeddingGeneration(prisma, {
        workspaceId: b.workspaceId,
        documentVersionId: b.documentVersionId,
        chunkSetId: a.chunkSetId,
        createdById: b.userId,
        compatibility: COMPAT
      })
    ).rejects.toBeInstanceOf(EmbeddingPlanningError);
  });
});

describeDb("embedding invariants", () => {
  it("rejects an embedding row whose chunk belongs to a different chunk set", async () => {
    const seeded = await seedDocumentWithChunks();
    const other = await seedDocumentWithChunks();
    const planned = await planFor(seeded);
    const foreignChunk = await prisma.documentChunk.findFirstOrThrow({
      where: { workspaceId: other.workspaceId, chunkSetId: other.chunkSetId },
      select: { id: true }
    });

    await expect(
      prisma.embedding.create({
        data: {
          workspaceId: seeded.workspaceId,
          embeddingGenerationId: planned.generation.id,
          documentId: seeded.documentId,
          documentVersionId: seeded.documentVersionId,
          extractionRunId: planned.generation.extractionRunId,
          chunkSetId: seeded.chunkSetId,
          documentChunkId: foreignChunk.id,
          representationType: "chunk",
          inputFingerprint: `sha256:${"a".repeat(64)}`,
          provider: COMPAT.provider,
          model: COMPAT.model,
          modelRevision: COMPAT.modelRevision,
          dimensions: COMPAT.dimensions,
          distanceMetric: COMPAT.distanceMetric,
          normalization: COMPAT.normalization,
          configFingerprint: planned.generation.configFingerprint,
          collectionName: planned.generation.collectionName,
          qdrantPointId: "11111111-1111-5111-8111-111111111111"
        }
      })
    ).rejects.toThrow();
  });

  it("makes generation compatibility immutable", async () => {
    const seeded = await seedDocumentWithChunks();
    const planned = await planFor(seeded);
    await expect(
      prisma.embeddingGeneration.update({
        where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: planned.generation.id } },
        data: { configFingerprint: `sha256:${"0".repeat(32)}` }
      })
    ).rejects.toThrow(/immutable/i);
  });
});

describeDb("generation lifecycle", () => {
  it("does not become READY until every row is synchronized", async () => {
    const seeded = await seedDocumentWithChunks();
    const planned = await planFor(seeded);
    expect(await beginEmbeddingDelivery(prisma, { workspaceId: seeded.workspaceId, generationId: planned.generation.id })).toBe(true);

    const rows = await listPendingEmbeddings(prisma, {
      workspaceId: seeded.workspaceId,
      generationId: planned.generation.id,
      take: 1
    });
    await markEmbeddingsEmbedded(prisma, {
      workspaceId: seeded.workspaceId,
      ids: [rows[0]!.id],
      now: new Date()
    });
    await markEmbeddingsUpserted(prisma, {
      workspaceId: seeded.workspaceId,
      ids: [rows[0]!.id],
      now: new Date()
    });
    await refreshEmbeddingGenerationCounts(prisma, {
      workspaceId: seeded.workspaceId,
      generationId: planned.generation.id
    });

    await expect(
      finalizeEmbeddingGeneration(prisma, {
        workspaceId: seeded.workspaceId,
        generationId: planned.generation.id
      })
    ).rejects.toBeInstanceOf(EmbeddingPlanningError);
  });

  it("becomes READY when complete and supersedes the previous READY generation", async () => {
    const seeded = await seedDocumentWithChunks();
    const first = await planFor(seeded);
    await synchronizeAll(seeded, first.generation.id);
    const firstReady = await prisma.embeddingGeneration.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: first.generation.id } }
    });
    expect(firstReady.status).toBe("READY");
    expect(firstReady.syncedChunkCount).toBe(firstReady.expectedChunkCount);

    const second = await planFor(seeded, { modelRevision: "rev-2" });
    await synchronizeAll(seeded, second.generation.id);

    const generations = await prisma.embeddingGeneration.findMany({
      where: { workspaceId: seeded.workspaceId, documentVersionId: seeded.documentVersionId }
    });
    const byId = new Map(generations.map((generation) => [generation.id, generation]));
    expect(byId.get(second.generation.id)!.status).toBe("READY");
    expect(byId.get(first.generation.id)!.status).toBe("SUPERSEDED");
    expect(byId.get(first.generation.id)!.supersededAt).not.toBeNull();
  });

  it("keeps the previous READY generation when a replacement fails", async () => {
    const seeded = await seedDocumentWithChunks();
    const first = await planFor(seeded);
    await synchronizeAll(seeded, first.generation.id);

    const second = await planFor(seeded, { modelRevision: "rev-2" });
    await beginEmbeddingDelivery(prisma, {
      workspaceId: seeded.workspaceId,
      generationId: second.generation.id
    });
    await failEmbeddingGeneration(prisma, {
      workspaceId: seeded.workspaceId,
      generationId: second.generation.id,
      error: new Error("ordinal outage")
    });

    const previous = await prisma.embeddingGeneration.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: first.generation.id } }
    });
    const failed = await prisma.embeddingGeneration.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: seeded.workspaceId, id: second.generation.id } }
    });
    expect(previous.status).toBe("READY");
    expect(failed.status).toBe("FAILED");
    expect(failed.error).toContain("outage");
  });
});
