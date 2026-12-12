import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, Prisma, type BlockKind } from "@prisma/client";
import { retrieveCanonicalV2 } from "./service";
import {
  listAuthorizedProjectPapers,
  listAuthorizedWorkspacePapers,
  resolveRetrievalEligibility
} from "./scope";
import {
  validateCanonicalDenseCandidates,
  type CanonicalDenseCandidate
} from "./canonical";
import {
  collectionNameForFingerprint,
  computeConfigFingerprint,
  uuidV5
} from "@paper-viewer/db/embedding-identity";
import { buildDensePayloadV2 } from "../qdrant/payload";
import { createQdrantClient } from "../qdrant/client";
import { normalizeLexicalText } from "@paper-viewer/core/lexical-normalization";
import { encodeRetrievalCursor } from "./cursor";

/**
 * T3-7 canonical retrieval — disposable-PostgreSQL integration coverage.
 *
 * Skipped unless `T3_7_TEST_DATABASE_URL` points at a disposable database with
 * the migration history applied. These tests never run against DATABASE_URL.
 */
const databaseUrl =
  process.env.T3_7_TEST_DATABASE_URL ?? process.env.T3_5_TEST_DATABASE_URL;
const qdrantUrl = (process.env.QDRANT_TEST_URL ?? "").trim();
const qdrantIt = qdrantUrl ? it : it.skip;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|t3_7|t3_5/i.test(databaseName)) {
    throw new Error(`Refusing to run destructive retrieval tests against "${databaseName}".`);
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("The T3-7 test database URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const run = `t3t7-${Date.now()}`;
const WS1 = `${run}-ws-1`;
const WS2 = `${run}-ws-2`;
const WS_ARCHIVED = `${run}-ws-archived`;
const WS_GEN = `${run}-ws-gen`;
const WS_COVERAGE = `${run}-ws-coverage`;
const U1 = `${run}-u-1`;
const U2 = `${run}-u-2`;
const U3 = `${run}-u-3`;
const PROJECT = `${run}-project`;

type ChunkDef = {
  key: string;
  ord: number;
  pageNumber: number;
  endPage?: number;
  blockKind: BlockKind;
  text: string;
  sectionPath?: string;
  bbox?: unknown;
};

let prisma: PrismaClient;
const chunkIds = new Map<string, string>();
const paperIds: Record<string, string> = {};
const paginationPaperIds: string[] = [];
let coverageGeneration: Awaited<ReturnType<typeof createReadyGeneration>>;
let inactiveDense: Awaited<ReturnType<typeof createReadyGeneration>>;
let inactiveChunkId: string;
let foreignDense: Awaited<ReturnType<typeof createReadyGeneration>>;

async function createPaper(input: {
  workspaceId: string;
  paperId: string;
  title: string;
  accessScope?: "WORKSPACE" | "PRIVATE" | "TASK_PARTICIPANTS";
  resourceState?: "ACTIVE" | "ARCHIVED";
  workspacePaperState?: "visible" | "archived";
  ownerId?: string | null;
  projectId?: string | null;
  createdAt?: Date;
}) {
  await prisma.paper.create({
    data: { id: input.paperId, title: input.title, authors: [], source: "manual" }
  });
  await prisma.workspacePaper.create({
    data: {
      workspaceId: input.workspaceId,
      paperId: input.paperId,
      state: input.workspacePaperState ?? "visible",
      ...(input.projectId ? { projectId: input.projectId } : {}),
      ...(input.ownerId ? { importedById: input.ownerId } : {}),
      ...(input.createdAt ? { createdAt: input.createdAt } : {})
    }
  });
  await prisma.libraryResource.create({
    data: {
      workspaceId: input.workspaceId,
      paperId: input.paperId,
      category: "PAPER",
      title: input.title,
      ownerId: input.ownerId ?? null,
      ownerNameSnapshot: input.ownerId ? "Owner" : "Unassigned",
      accessScope: input.accessScope ?? "WORKSPACE",
      state: input.resourceState ?? "ACTIVE"
    }
  });
}

function lexicalFields(text: string) {
  const normalized = normalizeLexicalText(text);
  return {
    searchText: normalized.text,
    searchNormalizationVersion: normalized.version
  };
}

async function createCanonicalDocument(input: {
  workspaceId: string;
  paperId: string;
  chunks: ChunkDef[];
  pageWidthPt?: number;
  pageHeightPt?: number;
  pageRotation?: number;
  pageTextSource?: "DIRECT_TEXT" | "OCR" | "NO_TEXT" | "OCR_FAILED";
}) {
  const paperFile = await prisma.paperFile.create({
    data: {
      paperId: input.paperId,
      ownerWorkspaceId: input.workspaceId,
      objectKey: `${input.workspaceId}/${input.paperId}/${run}.pdf`,
      fileName: "paper.pdf",
      contentType: "application/pdf",
      byteLength: 1_000,
      sha256: `sha-${input.paperId}`,
      pageCount: Math.max(...input.chunks.map((chunk) => chunk.pageNumber))
    }
  });
  const document = await prisma.document.create({
    data: { workspaceId: input.workspaceId, paperId: input.paperId }
  });
  const version = await prisma.documentVersion.create({
    data: {
      workspaceId: input.workspaceId,
      documentId: document.id,
      paperId: input.paperId,
      version: 1,
      paperFileId: paperFile.id,
      sha256: paperFile.sha256,
      pageCount: paperFile.pageCount,
      status: "READY",
      extractor: "test@1"
    }
  });
  const now = new Date();
  const extractionRun = await prisma.extractionRun.create({
    data: {
      workspaceId: input.workspaceId,
      documentVersionId: version.id,
      kind: "extract",
      status: "QUEUED",
      engine: "test",
      engineVersion: "1",
      configHash: "hash"
    }
  });
  await prisma.extractionRun.update({
    where: { workspaceId_id: { workspaceId: input.workspaceId, id: extractionRun.id } },
    data: { status: "RUNNING", startedAt: now }
  });

  const pageNumbers = [...new Set(input.chunks.map((chunk) => chunk.pageNumber))].sort((a, b) => a - b);
  const pageIdByNumber = new Map<number, string>();
  for (const pageNumber of pageNumbers) {
    const page = await prisma.extractedPage.create({
      data: {
        workspaceId: input.workspaceId,
        extractionRunId: extractionRun.id,
        pageNumber,
        widthPt: input.pageWidthPt ?? 600,
        heightPt: input.pageHeightPt ?? 800,
        rotation: input.pageRotation ?? 0,
        text: `page ${pageNumber}`,
        textSha256: `sha-page-${input.paperId}-${pageNumber}`,
        ...(input.pageTextSource ? { textSource: input.pageTextSource } : {})
      }
    });
    pageIdByNumber.set(pageNumber, page.id);
  }

  await prisma.extractionRun.update({
    where: { workspaceId_id: { workspaceId: input.workspaceId, id: extractionRun.id } },
    data: { status: "SUCCEEDED", finishedAt: now }
  });

  const chunkSet = await prisma.chunkSet.create({
    data: {
      workspaceId: input.workspaceId,
      documentVersionId: version.id,
      extractionRunId: extractionRun.id,
      chunkerVersion: "t3-3.1",
      configHash: "hash"
    }
  });

  const created = await prisma.documentChunk.createManyAndReturn({
    data: input.chunks.map((chunk) => ({
      workspaceId: input.workspaceId,
      chunkSetId: chunkSet.id,
      documentVersionId: version.id,
      extractionRunId: extractionRun.id,
      pageId: pageIdByNumber.get(chunk.pageNumber)!,
      ord: chunk.ord,
      text: chunk.text,
      ...lexicalFields(chunk.text),
      blockKind: chunk.blockKind,
      pageNumber: chunk.pageNumber,
      endPage: chunk.endPage ?? chunk.pageNumber,
      sectionPath: chunk.sectionPath ?? null,
      ...(chunk.bbox !== undefined ? { bbox: chunk.bbox as Prisma.InputJsonValue } : {}),
      charStart: 0,
      charEnd: chunk.text.length,
      tokenCount: chunk.text.split(/\s+/).length,
      chunkKey: `${input.paperId}-${chunk.ord}`
    }))
  });

  await prisma.chunkSet.update({
    where: { workspaceId_id: { workspaceId: input.workspaceId, id: chunkSet.id } },
    data: { status: "READY", finishedAt: now }
  });
  await prisma.documentVersion.update({
    where: { workspaceId_id: { workspaceId: input.workspaceId, id: version.id } },
    data: {
      activeExtractionRunId: extractionRun.id,
      activeChunkSetId: chunkSet.id
    }
  });
  await prisma.document.update({
    where: { workspaceId_id: { workspaceId: input.workspaceId, id: document.id } },
    data: { currentVersionId: version.id }
  });

  input.chunks.forEach((chunk, index) => {
    const createdChunk = created.find((row) => row.ord === chunk.ord);
    chunkIds.set(`${input.paperId}:${chunk.key}`, createdChunk!.id);
  });
}

/**
 * Create a newer, non-current version with a FAILED run and a BUILDING chunk
 * set. PostgreSQL lifecycle triggers intentionally make an ineligible version
 * impossible to activate; this helper only proves that retrieval never reads
 * a non-current version even when its chunks exist.
 */
async function createInactiveVersion(input: {
  workspaceId: string;
  paperId: string;
  chunks: ChunkDef[];
}) {
  const document = await prisma.document.findFirstOrThrow({
    where: { workspaceId: input.workspaceId, paperId: input.paperId }
  });
  const paperFile = await prisma.paperFile.create({
    data: {
      paperId: input.paperId,
      ownerWorkspaceId: input.workspaceId,
      objectKey: `${input.workspaceId}/${input.paperId}/${run}-inactive.pdf`,
      fileName: "paper-inactive.pdf",
      contentType: "application/pdf",
      byteLength: 1_000,
      sha256: `sha-inactive-${input.paperId}`,
      pageCount: 1
    }
  });
  const version = await prisma.documentVersion.create({
    data: {
      workspaceId: input.workspaceId,
      documentId: document.id,
      paperId: input.paperId,
      version: 2,
      paperFileId: paperFile.id,
      sha256: paperFile.sha256,
      pageCount: 1,
      status: "PENDING",
      extractor: "test@1"
    }
  });
  const now = new Date();
  const extractionRun = await prisma.extractionRun.create({
    data: {
      workspaceId: input.workspaceId,
      documentVersionId: version.id,
      kind: "extract",
      status: "QUEUED",
      engine: "test",
      engineVersion: "1",
      configHash: "hash"
    }
  });
  await prisma.extractionRun.update({
    where: { workspaceId_id: { workspaceId: input.workspaceId, id: extractionRun.id } },
    data: { status: "RUNNING", startedAt: now }
  });
  const page = await prisma.extractedPage.create({
    data: {
      workspaceId: input.workspaceId,
      extractionRunId: extractionRun.id,
      pageNumber: 1,
      widthPt: 600,
      heightPt: 800,
      text: "inactive page",
      textSha256: `sha-inactive-page-${input.paperId}`
    }
  });
  const chunkSet = await prisma.chunkSet.create({
    data: {
      workspaceId: input.workspaceId,
      documentVersionId: version.id,
      extractionRunId: extractionRun.id,
      chunkerVersion: "t3-3.1",
      configHash: "hash"
    }
  });
  const created = await prisma.documentChunk.createManyAndReturn({
    data: input.chunks.map((chunk) => ({
      workspaceId: input.workspaceId,
      chunkSetId: chunkSet.id,
      documentVersionId: version.id,
      extractionRunId: extractionRun.id,
      pageId: page.id,
      ord: chunk.ord,
      text: chunk.text,
      ...lexicalFields(chunk.text),
      blockKind: chunk.blockKind,
      pageNumber: 1,
      endPage: 1,
      sectionPath: chunk.sectionPath ?? null,
      charStart: 0,
      charEnd: chunk.text.length,
      tokenCount: chunk.text.split(/\s+/).length,
      chunkKey: `${input.paperId}-inactive-${chunk.ord}`
    }))
  });
  input.chunks.forEach((chunk) => {
    const createdChunk = created.find((row) => row.ord === chunk.ord);
    chunkIds.set(`${input.paperId}:${chunk.key}`, createdChunk!.id);
  });
  await prisma.extractionRun.update({
    where: { workspaceId_id: { workspaceId: input.workspaceId, id: extractionRun.id } },
    data: { status: "FAILED", finishedAt: now, error: "test failure" }
  });
}

const TEST_CONTRACT = {
  provider: "openai-compatible",
  model: "test-embed",
  modelRevision: "rev-1",
  dimensions: 4,
  distanceMetric: "Cosine",
  normalization: "l2",
  representationType: "chunk"
} as const;

let generationSequence = 0;

/**
 * Build one READY generation and its canonical Embedding rows for an existing
 * chunk set. Used by the direct canonical-validation tests, which must exercise
 * PostgreSQL rather than mocked eligibility.
 */
async function createReadyGeneration(input: {
  workspaceId: string;
  paperId?: string;
  documentVersionId?: string;
  chunkSetId?: string;
  fingerprint?: string;
  dimensions?: number;
  distanceMetric?: string;
  normalization?: string;
  collectionName?: string;
  embeddingSyncStatus?: "UPSERTED" | "PENDING";
}) {
  const version = input.documentVersionId
    ? await prisma.documentVersion.findFirstOrThrow({
        where: { workspaceId: input.workspaceId, id: input.documentVersionId }
      })
    : await prisma.documentVersion.findFirstOrThrow({
        where: { workspaceId: input.workspaceId, paperId: input.paperId!, status: "READY" }
      });
  const chunkSet = input.chunkSetId
    ? await prisma.chunkSet.findFirstOrThrow({
        where: { workspaceId: input.workspaceId, id: input.chunkSetId }
      })
    : await prisma.chunkSet.findFirstOrThrow({
        where: { workspaceId: input.workspaceId, documentVersionId: version.id }
      });
  const chunks = await prisma.documentChunk.findMany({
    where: { workspaceId: input.workspaceId, chunkSetId: chunkSet.id },
    select: { id: true }
  });

  const dimensions = input.dimensions ?? TEST_CONTRACT.dimensions;
  const distanceMetric = input.distanceMetric ?? TEST_CONTRACT.distanceMetric;
  const normalization = input.normalization ?? TEST_CONTRACT.normalization;
  const fingerprint =
    input.fingerprint ??
    computeConfigFingerprint({
      provider: TEST_CONTRACT.provider,
      model: TEST_CONTRACT.model,
      modelRevision: TEST_CONTRACT.modelRevision,
      dimensions,
      distanceMetric,
      normalization,
      representationType: TEST_CONTRACT.representationType
    });
  generationSequence += 1;
  const collectionName = input.collectionName ?? collectionNameForFingerprint(fingerprint);

  const generation = await prisma.embeddingGeneration.create({
    data: {
      workspaceId: input.workspaceId,
      documentId: version.documentId,
      documentVersionId: version.id,
      extractionRunId: chunkSet.extractionRunId,
      chunkSetId: chunkSet.id,
      provider: TEST_CONTRACT.provider,
      model: TEST_CONTRACT.model,
      modelRevision: TEST_CONTRACT.modelRevision,
      dimensions,
      distanceMetric,
      normalization,
      representationType: TEST_CONTRACT.representationType,
      configFingerprint: fingerprint,
      collectionName,
      status: "PENDING",
      expectedChunkCount: chunks.length
    }
  });
  await prisma.embeddingGeneration.update({
    where: { workspaceId_id: { workspaceId: input.workspaceId, id: generation.id } },
    data: { status: "EMBEDDING" }
  });
  await prisma.embeddingGeneration.update({
    where: { workspaceId_id: { workspaceId: input.workspaceId, id: generation.id } },
    data: {
      status: "READY",
      embeddedChunkCount: chunks.length,
      syncedChunkCount: chunks.length,
      qdrantSyncedAt: new Date()
    }
  });

  for (const chunk of chunks) {
    const embedding = await prisma.embedding.create({
      data: {
        workspaceId: input.workspaceId,
        embeddingGenerationId: generation.id,
        documentId: version.documentId,
        documentVersionId: version.id,
        extractionRunId: chunkSet.extractionRunId,
        chunkSetId: chunkSet.id,
        documentChunkId: chunk.id,
        representationType: TEST_CONTRACT.representationType,
        inputFingerprint: `sha256:${"a".repeat(64)}`,
        provider: TEST_CONTRACT.provider,
        model: TEST_CONTRACT.model,
        modelRevision: TEST_CONTRACT.modelRevision,
        dimensions,
        distanceMetric,
        normalization,
        configFingerprint: fingerprint,
        collectionName,
        qdrantPointId: uuidV5(`${generation.id}:${chunk.id}`),
        syncStatus: "PENDING"
      }
    });
    if ((input.embeddingSyncStatus ?? "UPSERTED") === "UPSERTED") {
      const now = new Date();
      await prisma.embedding.update({
        where: { workspaceId_id: { workspaceId: input.workspaceId, id: embedding.id } },
        data: { syncStatus: "UPSERTED", embeddedAt: now, syncedAt: now }
      });
    }
  }

  return {
    generationId: generation.id,
    chunkIds: chunks.map((chunk) => chunk.id),
    fingerprint,
    dimensions,
    distanceMetric,
    normalization,
    collectionName
  };
}

function baseRequest(overrides: Record<string, unknown>) {
  return {
    workspaceId: WS1,
    viewerId: U2,
    scope: "workspace" as const,
    scopeId: null,
    query: "graph",
    limit: 10,
    ...overrides
  };
}

describeDb("T3-7 canonical retrieval over PostgreSQL", () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
    await prisma.user.createMany({
      data: [
        { id: U1, email: `${U1}@example.test`, name: "Owner", passwordHash: "x" },
        { id: U2, email: `${U2}@example.test`, name: "Member", passwordHash: "x" },
        { id: U3, email: `${U3}@example.test`, name: "Outsider", passwordHash: "x" }
      ]
    });
    await prisma.workspace.createMany({
      data: [
        { id: WS1, name: "T3-7 workspace", status: "ACTIVE" },
        { id: WS2, name: "T3-7 foreign workspace", status: "ACTIVE" },
        { id: WS_ARCHIVED, name: "T3-7 archived workspace", status: "ARCHIVED" },
        { id: WS_GEN, name: "T3-7 generation workspace", status: "ACTIVE" },
        { id: WS_COVERAGE, name: "T3-7 coverage workspace", status: "ACTIVE" }
      ]
    });
    await prisma.workspaceMembership.createMany({
      data: [
        { workspaceId: WS1, userId: U1, role: "owner" },
        { workspaceId: WS1, userId: U2, role: "member" },
        { workspaceId: WS2, userId: U3, role: "owner" },
        { workspaceId: WS_ARCHIVED, userId: U1, role: "owner" },
        { workspaceId: WS_GEN, userId: U1, role: "owner" },
        { workspaceId: WS_COVERAGE, userId: U1, role: "owner" }
      ]
    });
    await prisma.embeddingConfig.create({
      data: {
        workspaceId: WS_COVERAGE,
        provider: TEST_CONTRACT.provider,
        baseUrl: "https://embedding.example.test/v1",
        model: TEST_CONTRACT.model,
        modelRevision: TEST_CONTRACT.modelRevision,
        dimensions: TEST_CONTRACT.dimensions,
        distanceMetric: TEST_CONTRACT.distanceMetric,
        normalization: TEST_CONTRACT.normalization,
        batchSize: 8,
        timeoutMs: 30_000,
        apiKeyEnvelope: "v1.test",
        apiKeyDestination: "https://embedding.example.test/v1"
      }
    });
    await prisma.project.create({
      data: { id: PROJECT, workspaceId: WS1, name: "Graph project" }
    });

    paperIds.main = `${run}-paper-main`;
    await createPaper({
      workspaceId: WS1,
      paperId: paperIds.main,
      title: "Graph Retrieval Paper",
      ownerId: U1,
      projectId: PROJECT
    });
    await createCanonicalDocument({
      workspaceId: WS1,
      paperId: paperIds.main,
      chunks: [
        {
          key: "intro",
          ord: 0,
          pageNumber: 1,
          blockKind: "PARAGRAPH",
          text: "Graph retrieval improves canonical search quality."
        },
        {
          key: "table",
          ord: 1,
          pageNumber: 2,
          blockKind: "TABLE",
          text: "Graph benchmark results table with retrieval metrics."
        },
        {
          key: "other",
          ord: 2,
          pageNumber: 3,
          blockKind: "PARAGRAPH",
          text: "Unrelated biology notes about cells."
        }
      ]
    });

    paperIds.multilingual = `${run}-paper-multilingual`;
    await createPaper({
      workspaceId: WS1,
      paperId: paperIds.multilingual,
      title: "Multilingual Retrieval Paper",
      ownerId: U1
    });
    await createCanonicalDocument({
      workspaceId: WS1,
      paperId: paperIds.multilingual,
      chunks: [
        {
          key: "en",
          ord: 0,
          pageNumber: 1,
          blockKind: "PARAGRAPH",
          text: "Machine learning improves retrieval quality."
        },
        {
          key: "fa",
          ord: 1,
          pageNumber: 1,
          blockKind: "PARAGRAPH",
          text: "یادگیری ماشین کیفیت بازیابی را بهبود می‌دهد."
        },
        {
          key: "ar",
          ord: 2,
          pageNumber: 1,
          blockKind: "PARAGRAPH",
          text: "تعلم الآلة يحسن جودة الاسترجاع."
        },
        {
          key: "zh",
          ord: 3,
          pageNumber: 1,
          blockKind: "PARAGRAPH",
          text: "机器学习提高检索质量。"
        },
        {
          key: "mixed",
          ord: 4,
          pageNumber: 1,
          blockKind: "PARAGRAPH",
          text: "Transformer مدل یادگیری ماشین برای بازیابی."
        }
      ]
    });

    paperIds.private = `${run}-paper-private`;
    await createPaper({
      workspaceId: WS1,
      paperId: paperIds.private,
      title: "Private Graph Paper",
      ownerId: U1,
      accessScope: "PRIVATE"
    });
    await createCanonicalDocument({
      workspaceId: WS1,
      paperId: paperIds.private,
      chunks: [
        {
          key: "secret",
          ord: 0,
          pageNumber: 1,
          blockKind: "PARAGRAPH",
          text: "Private graph secret retrieval evidence."
        }
      ]
    });

    paperIds.task = `${run}-paper-task`;
    await createPaper({
      workspaceId: WS1,
      paperId: paperIds.task,
      title: "Task Participants Graph Paper",
      ownerId: U1,
      accessScope: "TASK_PARTICIPANTS"
    });
    await createCanonicalDocument({
      workspaceId: WS1,
      paperId: paperIds.task,
      chunks: [
        {
          key: "task",
          ord: 0,
          pageNumber: 1,
          blockKind: "PARAGRAPH",
          text: "Graph task participant content must fail closed."
        }
      ]
    });

    paperIds.archived = `${run}-paper-archived`;
    await createPaper({
      workspaceId: WS1,
      paperId: paperIds.archived,
      title: "Archived Graph Paper",
      ownerId: U1,
      resourceState: "ARCHIVED",
      workspacePaperState: "archived"
    });
    await createCanonicalDocument({
      workspaceId: WS1,
      paperId: paperIds.archived,
      chunks: [
        {
          key: "archived",
          ord: 0,
          pageNumber: 1,
          blockKind: "PARAGRAPH",
          text: "Archived graph resource remains readable directly."
        }
      ]
    });

    paperIds.foreign = `${run}-paper-foreign`;
    await createPaper({
      workspaceId: WS2,
      paperId: paperIds.foreign,
      title: "Foreign Graph Paper",
      ownerId: U3
    });
    await createCanonicalDocument({
      workspaceId: WS2,
      paperId: paperIds.foreign,
      chunks: [
        {
          key: "foreign",
          ord: 0,
          pageNumber: 1,
          blockKind: "PARAGRAPH",
          text: "Foreign workspace graph content must never leak."
        }
      ]
    });

    paperIds.pending = `${run}-paper-pending`;
    await createPaper({
      workspaceId: WS1,
      paperId: paperIds.pending,
      title: "Pending Version Graph Paper",
      ownerId: U1
    });
    await createCanonicalDocument({
      workspaceId: WS1,
      paperId: paperIds.pending,
      chunks: [
        {
          key: "current",
          ord: 0,
          pageNumber: 1,
          blockKind: "PARAGRAPH",
          text: "Current graph version remains retrievable."
        }
      ]
    });
    await createInactiveVersion({
      workspaceId: WS1,
      paperId: paperIds.pending,
      chunks: [
        {
          key: "pending",
          ord: 0,
          pageNumber: 1,
          blockKind: "PARAGRAPH",
          text: "Pending graph version must not be retrievable."
        }
      ]
    });

    paperIds.archivedWorkspace = `${run}-paper-archived-ws`;
    await createPaper({
      workspaceId: WS_ARCHIVED,
      paperId: paperIds.archivedWorkspace,
      title: "Archived Workspace Graph Paper",
      ownerId: U1
    });
    await createCanonicalDocument({
      workspaceId: WS_ARCHIVED,
      paperId: paperIds.archivedWorkspace,
      chunks: [
        {
          key: "archived-ws",
          ord: 0,
          pageNumber: 1,
          blockKind: "PARAGRAPH",
          text: "Archived workspace graph reads remain available."
        }
      ]
    });

    paperIds.generation = `${run}-paper-generation`;
    await createPaper({
      workspaceId: WS_GEN,
      paperId: paperIds.generation,
      title: "Generation Eligibility Graph Paper",
      ownerId: U1
    });
    await createCanonicalDocument({
      workspaceId: WS_GEN,
      paperId: paperIds.generation,
      chunks: [
        {
          key: "generation",
          ord: 0,
          pageNumber: 1,
          blockKind: "PARAGRAPH",
          text: "Generation eligibility graph content."
        }
      ]
    });

    paperIds.coverageFull = `${run}-paper-coverage-full`;
    await createPaper({
      workspaceId: WS_COVERAGE,
      paperId: paperIds.coverageFull,
      title: "Coverage Full Paper",
      ownerId: U1
    });
    await createCanonicalDocument({
      workspaceId: WS_COVERAGE,
      paperId: paperIds.coverageFull,
      chunks: [
        {
          key: "full",
          ord: 0,
          pageNumber: 1,
          blockKind: "PARAGRAPH",
          text: "Coverage full graph alpha."
        }
      ]
    });

    paperIds.coverageMissing = `${run}-paper-coverage-missing`;
    await createPaper({
      workspaceId: WS_COVERAGE,
      paperId: paperIds.coverageMissing,
      title: "Coverage Missing Paper",
      ownerId: U1
    });
    await createCanonicalDocument({
      workspaceId: WS_COVERAGE,
      paperId: paperIds.coverageMissing,
      chunks: [
        {
          key: "missing",
          ord: 0,
          pageNumber: 1,
          blockKind: "PARAGRAPH",
          text: "Coverage missing graph beta."
        }
      ]
    });

    // More than the previous fixed 25-paper window. The unique marker is only
    // in the oldest row, so a silent truncation cannot return it.
    const paginationBase = new Date(Date.now() - 3_600_000);
    for (let index = 0; index < 30; index += 1) {
      const paperId = `${run}-pagination-${String(index).padStart(2, "0")}`;
      await createPaper({
        workspaceId: WS1,
        paperId,
        title: `Pagination Paper ${index}`,
        ownerId: U1,
        projectId: PROJECT,
        createdAt: new Date(paginationBase.getTime() + index * 1_000)
      });
      await createCanonicalDocument({
        workspaceId: WS1,
        paperId,
        chunks: [
          {
            key: "only",
            ord: 0,
            pageNumber: 1,
            blockKind: "PARAGRAPH",
            text:
              index === 0
                ? "Unique pagination marker zebraquux belongs to the oldest paper."
                : `Pagination filler content number ${index}.`
          }
        ]
      });
      paginationPaperIds.push(paperId);
    }

    coverageGeneration = await createReadyGeneration({
      workspaceId: WS_COVERAGE,
      paperId: paperIds.coverageFull!
    });

    const inactiveVersion = await prisma.documentVersion.findFirstOrThrow({
      where: { workspaceId: WS1, paperId: paperIds.pending!, version: 2 }
    });
    const inactiveChunkSet = await prisma.chunkSet.findFirstOrThrow({
      where: { workspaceId: WS1, documentVersionId: inactiveVersion.id }
    });
    const inactiveChunk = await prisma.documentChunk.findFirstOrThrow({
      where: { workspaceId: WS1, chunkSetId: inactiveChunkSet.id }
    });
    inactiveChunkId = inactiveChunk.id;
    inactiveDense = await createReadyGeneration({
      workspaceId: WS1,
      documentVersionId: inactiveVersion.id,
      chunkSetId: inactiveChunkSet.id,
      fingerprint: coverageGeneration.fingerprint,
      dimensions: coverageGeneration.dimensions,
      distanceMetric: coverageGeneration.distanceMetric,
      normalization: coverageGeneration.normalization,
      collectionName: coverageGeneration.collectionName
    });

    foreignDense = await createReadyGeneration({
      workspaceId: WS2,
      paperId: paperIds.foreign!,
      fingerprint: coverageGeneration.fingerprint,
      dimensions: coverageGeneration.dimensions,
      distanceMetric: coverageGeneration.distanceMetric,
      normalization: coverageGeneration.normalization,
      collectionName: coverageGeneration.collectionName
    });
  }, 120_000);

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("retrieves only current canonical chunks in the authorized Workspace", async () => {
    const result = await retrieveCanonicalV2(baseRequest({ query: "graph" }), prisma);
    const ids = result.items.map((item) => item.chunkId);
    expect(ids).toContain(chunkIds.get(`${paperIds.main}:intro`));
    expect(ids).toContain(chunkIds.get(`${paperIds.main}:table`));
    // PRIVATE, TASK_PARTICIPANTS, archived, foreign, pending, and failed-run
    // documents are all excluded from workspace scope.
    expect(ids).not.toContain(chunkIds.get(`${paperIds.private}:secret`));
    expect(ids).not.toContain(chunkIds.get(`${paperIds.task}:task`));
    expect(ids).not.toContain(chunkIds.get(`${paperIds.archived}:archived`));
    expect(ids).not.toContain(chunkIds.get(`${paperIds.foreign}:foreign`));
    expect(ids).not.toContain(chunkIds.get(`${paperIds.pending}:pending`));
    expect(ids).toContain(chunkIds.get(`${paperIds.pending}:current`));
    expect(result.retrieval.mode).toBe("lexical");
    expect(result.retrieval.degraded).toContainEqual({
      code: "embeddings-not-configured",
      retriever: "dense"
    });
  });

  it("answers a natural-language question through the bounded relaxed lexical fallback", async () => {
    // The strict `websearch_to_tsquery` conjunction includes the question's
    // function words, so it matches nothing; the M9-B.2 fallback removes them
    // and ORs the content terms, still under the same canonical predicates.
    const natural = await retrieveCanonicalV2(
      baseRequest({ query: "How does graph retrieval improve search quality?" }),
      prisma
    );
    expect(natural.items.map((item) => item.chunkId)).toContain(
      chunkIds.get(`${paperIds.main}:intro`)
    );
    expect(natural.retrieval.mode).toBe("lexical");

    // A keyword query still uses the strict conjunction first.
    const keyword = await retrieveCanonicalV2(
      baseRequest({ query: "graph retrieval" }),
      prisma
    );
    expect(keyword.items.map((item) => item.chunkId)).toContain(
      chunkIds.get(`${paperIds.main}:intro`)
    );

    // The fallback must not widen authorization: a PRIVATE paper stays
    // invisible to a non-owner even when the question names its content.
    const otherMember = await retrieveCanonicalV2(
      baseRequest({
        viewerId: U2,
        query: "How does the private graph secret retrieval work?"
      }),
      prisma
    );
    expect(otherMember.items.map((item) => item.chunkId)).not.toContain(
      chunkIds.get(`${paperIds.private}:secret`)
    );

    // Stopword-only and punctuation-only queries must not match the corpus.
    for (const query of ["the and of", "?!..."]) {
      const empty = await retrieveCanonicalV2(baseRequest({ query }), prisma);
      expect(empty.items).toEqual([]);
    }
  });

  it("enforces PRIVATE owner-only visibility with no OWNER/ADMIN override", async () => {
    const owner = await retrieveCanonicalV2(
      baseRequest({ viewerId: U1, query: "private secret" }),
      prisma
    );
    expect(owner.items.map((item) => item.chunkId)).toContain(
      chunkIds.get(`${paperIds.private}:secret`)
    );

    const otherMember = await retrieveCanonicalV2(
      baseRequest({ viewerId: U2, query: "private secret" }),
      prisma
    );
    expect(otherMember.items).toEqual([]);
  });

  it("returns uniform 404 for a direct foreign paper scope", async () => {
    await expect(
      retrieveCanonicalV2(
        baseRequest({ viewerId: U1, scope: "paper", scopeId: paperIds.foreign, query: "graph" }),
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "PAPER_NOT_FOUND" });
  });

  it("fails a direct PRIVATE paper scope closed for a non-owner", async () => {
    await expect(
      retrieveCanonicalV2(
        baseRequest({ viewerId: U2, scope: "paper", scopeId: paperIds.private, query: "graph" }),
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "PAPER_NOT_FOUND" });
  });

  it("applies project scope and keeps archive visibility rules separate from direct paper scope", async () => {
    const project = await retrieveCanonicalV2(
      baseRequest({ viewerId: U2, scope: "project", scopeId: PROJECT, query: "graph" }),
      prisma
    );
    expect(project.items.map((item) => item.chunkId)).toContain(
      chunkIds.get(`${paperIds.main}:intro`)
    );
    expect(project.items.map((item) => item.chunkId)).not.toContain(
      chunkIds.get(`${paperIds.private}:secret`)
    );

    const archivedDirect = await retrieveCanonicalV2(
      baseRequest({ viewerId: U1, scope: "paper", scopeId: paperIds.archived, query: "archived graph" }),
      prisma
    );
    expect(archivedDirect.items.map((item) => item.chunkId)).toContain(
      chunkIds.get(`${paperIds.archived}:archived`)
    );
  });

  it("retrieves English, Persian, Arabic, CJK and mixed-language content", async () => {
    const cases = [
      { query: "machine learning retrieval", key: "en" },
      { query: "یادگیری ماشین", key: "fa" },
      { query: "تعلم الآلة", key: "ar" },
      { query: "机器学习", key: "zh" },
      { query: "Transformer یادگیری", key: "mixed" }
    ] as const;

    const ranks: number[] = [];
    for (const entry of cases) {
      const result = await retrieveCanonicalV2(
        baseRequest({ query: entry.query, limit: 10 }),
        prisma
      );
      const expectedId = chunkIds.get(`${paperIds.multilingual}:${entry.key}`);
      expect(expectedId).toBeDefined();
      const rank = result.items.findIndex((item) => item.chunkId === expectedId) + 1;
      ranks.push(rank);
      expect(rank).toBeGreaterThan(0);
      expect(rank).toBeLessThanOrEqual(3);
    }

    const recallAt3 = ranks.filter((rank) => rank > 0 && rank <= 3).length / ranks.length;
    const precisionAt3 =
      ranks.reduce((sum, rank) => sum + (rank > 0 && rank <= 3 ? 1 / 3 : 0), 0) / ranks.length;
    const mrr = ranks.reduce((sum, rank) => sum + 1 / rank, 0) / ranks.length;
    const ndcgAt3 =
      ranks.reduce((sum, rank) => sum + (rank > 0 && rank <= 3 ? 1 / Math.log2(rank + 1) : 0), 0) /
      ranks.length;
    // Fixture-level lexical evidence only; not a production quality threshold.
    console.info(
      `M2/M3 multilingual lexical fixture: Recall@3=${recallAt3.toFixed(2)} ` +
        `Precision@3=${precisionAt3.toFixed(2)} MRR=${mrr.toFixed(2)} nDCG@3=${ndcgAt3.toFixed(2)}`
    );
    expect(recallAt3).toBe(1);
  });

  it("allows reads in an archived Workspace", async () => {
    const result = await retrieveCanonicalV2(
      baseRequest({ workspaceId: WS_ARCHIVED, viewerId: U1, query: "archived workspace graph" }),
      prisma
    );
    expect(result.items.map((item) => item.chunkId)).toContain(
      chunkIds.get(`${paperIds.archivedWorkspace}:archived-ws`)
    );
  });

  it("applies page-range and block-kind filters inside SQL and after dense validation", async () => {
    const tableOnly = await retrieveCanonicalV2(
      baseRequest({
        query: "graph",
        filters: { pageRange: { from: 2, to: 2 }, blockKinds: ["TABLE"] }
      }),
      prisma
    );
    expect(tableOnly.items.map((item) => item.chunkId)).toEqual([
      chunkIds.get(`${paperIds.main}:table`)
    ]);

    const paragraphOnly = await retrieveCanonicalV2(
      baseRequest({ query: "graph", filters: { blockKinds: ["PARAGRAPH"] } }),
      prisma
    );
    expect(paragraphOnly.items.every((item) => item.blockKind === "PARAGRAPH")).toBe(true);
  });

  it("cannot widen scope with a caller-supplied paper filter", async () => {
    const result = await retrieveCanonicalV2(
      baseRequest({ query: "graph", filters: { paperIds: [paperIds.foreign] } }),
      prisma
    );
    expect(result.items).toEqual([]);
    expect(result.retrieval.counts.authorizedPapers).toBe(0);
  });

  it("returns deterministic ordering for the same canonical state", async () => {
    const first = await retrieveCanonicalV2(baseRequest({ query: "graph" }), prisma);
    const second = await retrieveCanonicalV2(baseRequest({ query: "graph" }), prisma);
    expect(first.items.map((item) => item.chunkId)).toEqual(
      second.items.map((item) => item.chunkId)
    );
    expect(first.items.map((item) => item.rrfScore)).toEqual(
      second.items.map((item) => item.rrfScore)
    );
  });

  it("includes only a READY current generation and excludes superseded generations", async () => {
    const contract = {
      provider: "openai-compatible",
      model: "test-embed",
      modelRevision: "rev-1",
      dimensions: 4,
      distanceMetric: "Cosine",
      normalization: "l2",
      representationType: "chunk"
    } as const;
    const fingerprint = computeConfigFingerprint(contract);
    await prisma.embeddingConfig.create({
      data: {
        workspaceId: WS_GEN,
        provider: "openai-compatible",
        baseUrl: "https://embedding.example.test/v1",
        model: "test-embed",
        modelRevision: "rev-1",
        dimensions: 4,
        distanceMetric: "Cosine",
        normalization: "l2",
        batchSize: 8,
        timeoutMs: 30_000,
        apiKeyEnvelope: "v1.test",
        apiKeyDestination: "https://embedding.example.test/v1"
      }
    });

    const version = await prisma.documentVersion.findFirstOrThrow({
      where: { workspaceId: WS_GEN, paperId: paperIds.generation! }
    });
    const chunkSet = await prisma.chunkSet.findFirstOrThrow({
      where: { workspaceId: WS_GEN, documentVersionId: version.id }
    });
    const generation = await prisma.embeddingGeneration.create({
      data: {
        workspaceId: WS_GEN,
        documentId: version.documentId,
        documentVersionId: version.id,
        extractionRunId: chunkSet.extractionRunId,
        chunkSetId: chunkSet.id,
        provider: contract.provider,
        model: contract.model,
        modelRevision: contract.modelRevision,
        dimensions: contract.dimensions,
        distanceMetric: contract.distanceMetric,
        normalization: contract.normalization,
        representationType: "chunk",
        configFingerprint: fingerprint,
        collectionName: "rf_chunks_generation",
        status: "PENDING",
        expectedChunkCount: 1
      }
    });
    await prisma.embeddingGeneration.update({
      where: { workspaceId_id: { workspaceId: WS_GEN, id: generation.id } },
      data: { status: "EMBEDDING" }
    });
    await prisma.embeddingGeneration.update({
      where: { workspaceId_id: { workspaceId: WS_GEN, id: generation.id } },
      data: {
        status: "READY",
        embeddedChunkCount: 1,
        syncedChunkCount: 1,
        qdrantSyncedAt: new Date()
      }
    });

    const ready = await resolveRetrievalEligibility(
      {
        workspaceId: WS_GEN,
        viewerId: U1,
        scope: "workspace",
        scopeId: null
      },
      prisma
    );
    expect(ready.generations.map((item) => item.id)).toContain(generation.id);

    await prisma.embeddingGeneration.update({
      where: { workspaceId_id: { workspaceId: WS_GEN, id: generation.id } },
      data: { status: "SUPERSEDED", supersededAt: new Date() }
    });
    const superseded = await resolveRetrievalEligibility(
      {
        workspaceId: WS_GEN,
        viewerId: U1,
        scope: "workspace",
        scopeId: null
      },
      prisma
    );
    expect(superseded.generations).toEqual([]);
  });

  it("rejects an empty query and an oversized query without a database read", async () => {
    await expect(
      retrieveCanonicalV2(baseRequest({ query: "   " }), prisma)
    ).rejects.toMatchObject({ status: 400, code: "INVALID_QUERY" });
    await expect(
      retrieveCanonicalV2(baseRequest({ query: "x".repeat(2_001) }), prisma)
    ).rejects.toMatchObject({ status: 400, code: "QUERY_TOO_LONG" });
  });

  it("retrieves an older Workspace paper beyond the previous 25-paper window", async () => {
    const result = await retrieveCanonicalV2(baseRequest({ query: "zebraquux" }), prisma);
    expect(result.retrieval.counts.authorizedPapers).toBeGreaterThan(25);
    expect(result.retrieval.coverage.scope).toEqual({
      authorizedPapers: result.retrieval.counts.authorizedPapers,
      complete: true
    });
    expect(result.items.map((item) => item.paper.id)).toContain(paginationPaperIds[0]);
  });

  it("has equivalent older-paper coverage in Project scope", async () => {
    const result = await retrieveCanonicalV2(
      baseRequest({ scope: "project", scopeId: PROJECT, query: "zebraquux" }),
      prisma
    );
    expect(result.retrieval.counts.authorizedPapers).toBeGreaterThan(25);
    expect(result.retrieval.coverage.scope.complete).toBe(true);
    expect(result.items.map((item) => item.paper.id)).toContain(paginationPaperIds[0]);
  });

  it("lets caller paperIds target an older authorized paper without widening scope", async () => {
    const result = await retrieveCanonicalV2(
      baseRequest({
        query: "zebraquux",
        filters: { paperIds: [paginationPaperIds[0]!] }
      }),
      prisma
    );
    expect(result.retrieval.counts.authorizedPapers).toBe(1);
    expect(result.items.map((item) => item.paper.id)).toEqual([paginationPaperIds[0]]);
  });

  it("paginates scope keysets without duplicate or omitted records", async () => {
    const paged = await listAuthorizedWorkspacePapers(
      prisma,
      { workspaceId: WS1, viewerId: U2 },
      { pageSize: 4 }
    );
    const full = await listAuthorizedWorkspacePapers(prisma, {
      workspaceId: WS1,
      viewerId: U2
    });
    expect(paged.complete).toBe(true);
    expect(full.complete).toBe(true);
    expect(paged.papers.map((paper) => paper.id)).toEqual(full.papers.map((paper) => paper.id));
    expect(new Set(paged.papers.map((paper) => paper.id)).size).toBe(paged.papers.length);
    expect(paged.papers.length).toBeGreaterThan(25);

    const projectPaged = await listAuthorizedProjectPapers(
      prisma,
      { workspaceId: WS1, projectId: PROJECT, viewerId: U2 },
      { pageSize: 3 }
    );
    const projectFull = await listAuthorizedProjectPapers(prisma, {
      workspaceId: WS1,
      projectId: PROJECT,
      viewerId: U2
    });
    expect(projectPaged?.complete).toBe(true);
    expect(projectPaged?.papers.map((paper) => paper.id)).toEqual(
      projectFull?.papers.map((paper) => paper.id)
    );
    expect(projectPaged?.papers.length).toBeGreaterThan(25);
  });

  it("bounds a large authorized scope with an observable ceiling", async () => {
    const capped = await listAuthorizedWorkspacePapers(
      prisma,
      { workspaceId: WS1, viewerId: U2 },
      { pageSize: 4, maxPapers: 10 }
    );
    expect(capped.complete).toBe(false);
    expect(capped.papers).toHaveLength(10);
    expect(new Set(capped.papers.map((paper) => paper.id)).size).toBe(10);
  });

  it("paginates fused retrieval with a signed cursor across multiple pages", async () => {
    const paperId = `${run}-m4-pagination`;
    await createPaper({ workspaceId: WS1, paperId, title: "M4 Pagination", ownerId: U1 });
    await createCanonicalDocument({
      workspaceId: WS1,
      paperId,
      chunks: Array.from({ length: 7 }, (_, index) => ({
        key: `page-${index}`,
        ord: index,
        pageNumber: 1,
        blockKind: "PARAGRAPH" as const,
        text: "m4paginationtoken alpha"
      }))
    });

    const request = {
      workspaceId: WS1,
      viewerId: U1,
      scope: "paper" as const,
      scopeId: paperId,
      query: "m4paginationtoken",
      limit: 3
    };
    const first = await retrieveCanonicalV2(request, prisma);
    expect(first.items).toHaveLength(3);
    expect(first.pagination).toMatchObject({ limit: 3, hasMore: true });
    expect(first.pagination.nextCursor).toBeTruthy();

    const second = await retrieveCanonicalV2(
      { ...request, cursor: first.pagination.nextCursor! },
      prisma
    );
    const secondAgain = await retrieveCanonicalV2(
      { ...request, cursor: first.pagination.nextCursor! },
      prisma
    );
    expect(secondAgain.items.map((item) => item.chunkId)).toEqual(
      second.items.map((item) => item.chunkId)
    );
    const third = await retrieveCanonicalV2(
      { ...request, cursor: second.pagination.nextCursor! },
      prisma
    );
    expect(third.pagination.hasMore).toBe(false);
    expect(third.pagination.nextCursor).toBeNull();

    const pagedIds = [...first.items, ...second.items, ...third.items].map((item) => item.chunkId);
    expect(pagedIds).toHaveLength(7);
    expect(new Set(pagedIds).size).toBe(7);

    const onePage = await retrieveCanonicalV2({ ...request, limit: 50 }, prisma);
    expect(onePage.items.map((item) => item.chunkId)).toEqual(pagedIds);
  });

  it("revalidates authorization on every page after a concurrent access change", async () => {
    const paperId = `${run}-m4-cursor-authz`;
    await createPaper({
      workspaceId: WS1,
      paperId,
      title: "M4 Cursor Authz",
      ownerId: U2,
      accessScope: "WORKSPACE"
    });
    await createCanonicalDocument({
      workspaceId: WS1,
      paperId,
      chunks: Array.from({ length: 4 }, (_, index) => ({
        key: `authz-${index}`,
        ord: index,
        pageNumber: 1,
        blockKind: "PARAGRAPH" as const,
        text: "m4authztoken alpha"
      }))
    });
    const request = {
      workspaceId: WS1,
      viewerId: U1,
      scope: "workspace" as const,
      scopeId: null,
      query: "m4authztoken",
      limit: 2
    };
    const first = await retrieveCanonicalV2(request, prisma);
    expect(first.items).toHaveLength(2);
    const cursor = first.pagination.nextCursor!;
    expect(cursor).toBeTruthy();

    // The paper becomes PRIVATE to U2 while U1 holds a valid cursor.
    await prisma.libraryResource.updateMany({
      where: { workspaceId: WS1, paperId },
      data: { accessScope: "PRIVATE" }
    });

    const second = await retrieveCanonicalV2({ ...request, cursor }, prisma);
    expect(second.items).toEqual([]);
    expect(second.pagination).toMatchObject({ hasMore: false, nextCursor: null });
  });

  it("rejects a cursor reused across scope, query and filters", async () => {
    const paperId = `${run}-m4-cursor-scope`;
    await createPaper({ workspaceId: WS1, paperId, title: "M4 Cursor Scope", ownerId: U1 });
    await createCanonicalDocument({
      workspaceId: WS1,
      paperId,
      chunks: Array.from({ length: 4 }, (_, index) => ({
        key: `scope-${index}`,
        ord: index,
        pageNumber: 1,
        blockKind: "PARAGRAPH" as const,
        text: "m4scopetoken alpha"
      }))
    });
    const request = {
      workspaceId: WS1,
      viewerId: U1,
      scope: "paper" as const,
      scopeId: paperId,
      query: "m4scopetoken",
      limit: 2
    };
    const first = await retrieveCanonicalV2(request, prisma);
    const cursor = first.pagination.nextCursor!;
    expect(cursor).toBeTruthy();

    await expect(
      retrieveCanonicalV2(
        { ...request, scope: "workspace", scopeId: null, cursor },
        prisma
      )
    ).rejects.toMatchObject({ code: "INVALID_CURSOR", status: 400 });
    await expect(
      retrieveCanonicalV2({ ...request, query: "m4scopetoken other", cursor }, prisma)
    ).rejects.toMatchObject({ code: "INVALID_CURSOR", status: 400 });
    await expect(
      retrieveCanonicalV2(
        { ...request, filters: { pageRange: { from: 1, to: 1 } }, cursor },
        prisma
      )
    ).rejects.toMatchObject({ code: "INVALID_CURSOR", status: 400 });
    await expect(
      retrieveCanonicalV2({ ...request, viewerId: U2, cursor }, prisma)
    ).rejects.toMatchObject({ code: "INVALID_CURSOR", status: 400 });
  });

  it("returns an empty page for a cursor at the end of the fused list", async () => {
    const paperId = `${run}-m4-cursor-end`;
    await createPaper({ workspaceId: WS1, paperId, title: "M4 Cursor End", ownerId: U1 });
    await createCanonicalDocument({
      workspaceId: WS1,
      paperId,
      chunks: Array.from({ length: 3 }, (_, index) => ({
        key: `end-${index}`,
        ord: index,
        pageNumber: 1,
        blockKind: "PARAGRAPH" as const,
        text: "m4endtoken alpha"
      }))
    });
    const request = {
      workspaceId: WS1,
      viewerId: U1,
      scope: "paper" as const,
      scopeId: paperId,
      query: "m4endtoken",
      limit: 2
    };
    const first = await retrieveCanonicalV2(request, prisma);
    const second = await retrieveCanonicalV2(
      { ...request, cursor: first.pagination.nextCursor! },
      prisma
    );
    expect(second.items).toHaveLength(1);
    expect(second.pagination.hasMore).toBe(false);

    const last = second.items[0]!;
    const row = await prisma.documentChunk.findUniqueOrThrow({
      where: { id: last.chunkId },
      select: { ord: true }
    });
    const secret = "m4-db-cursor-secret";
    const endCursor = encodeRetrievalCursor(
      {
        score: last.rrfScore,
        paperId: last.paper.id,
        pageNumber: last.pageNumber,
        ord: row.ord,
        chunkId: last.chunkId
      },
      {
        workspaceId: WS1,
        viewerId: U1,
        scope: "paper",
        scopeId: paperId,
        query: "m4endtoken"
      },
      secret
    );
    const empty = await retrieveCanonicalV2(
      { ...request, cursor: endCursor },
      prisma,
      { cursorSecret: secret }
    );
    expect(empty.items).toEqual([]);
    expect(empty.pagination).toMatchObject({ hasMore: false, nextCursor: null });
  });

  it("returns typed canonical citation metadata with page geometry", async () => {
    const paperId = `${run}-m4-citation`;
    await createPaper({ workspaceId: WS1, paperId, title: "M4 Citation", ownerId: U1 });
    await createCanonicalDocument({
      workspaceId: WS1,
      paperId,
      pageWidthPt: 612,
      pageHeightPt: 792,
      pageRotation: 90,
      pageTextSource: "OCR",
      chunks: [
        {
          key: "citation",
          ord: 0,
          pageNumber: 2,
          blockKind: "TABLE",
          text: "m4citationtoken alpha",
          sectionPath: "3 Results > 3.1 Tables",
          bbox: { x: 10, y: 20, w: 100, h: 50 }
        }
      ]
    });
    const result = await retrieveCanonicalV2(
      {
        workspaceId: WS1,
        viewerId: U1,
        scope: "paper",
        scopeId: paperId,
        query: "m4citationtoken",
        limit: 10
      },
      prisma
    );
    const item = result.items[0]!;
    expect(item.bbox).toEqual({ x: 10, y: 20, w: 100, h: 50 });
    expect(item.citation).toMatchObject({
      chunkId: item.chunkId,
      paper: { id: paperId, title: "M4 Citation" },
      documentVersion: { version: 1, current: true },
      extraction: { chunkerVersion: "t3-3.1", engine: "test", engineVersion: "1" },
      locator: {
        pageNumber: 2,
        endPage: 2,
        pageRange: { from: 2, to: 2 },
        pagesComplete: true,
        pages: [
          {
            pageNumber: 2,
            widthPt: 612,
            heightPt: 792,
            rotation: 90,
            textSource: "OCR"
          }
        ]
      },
      geometry: {
        bbox: { x: 10, y: 20, w: 100, h: 50 },
        status: "available",
        coordinateSystem: "pdf-points-top-left-unrotated"
      },
      section: { path: "3 Results > 3.1 Tables", headingLevel: null }
    });
    expect(item.citation.documentVersion.sha256).toBe(`sha-${paperId}`);
  });

  it("represents missing and invalid citation geometry honestly", async () => {
    const paperId = `${run}-m4-geometry`;
    await createPaper({ workspaceId: WS1, paperId, title: "M4 Geometry", ownerId: U1 });
    await createCanonicalDocument({
      workspaceId: WS1,
      paperId,
      chunks: [
        {
          key: "missing",
          ord: 0,
          pageNumber: 1,
          blockKind: "PARAGRAPH",
          text: "m4geometrytoken missing"
        },
        {
          key: "invalid",
          ord: 1,
          pageNumber: 2,
          blockKind: "PARAGRAPH",
          text: "m4geometrytoken invalid",
          bbox: { x: "not-a-number", y: 2, w: 3, h: 4 }
        }
      ]
    });
    const result = await retrieveCanonicalV2(
      {
        workspaceId: WS1,
        viewerId: U1,
        scope: "paper",
        scopeId: paperId,
        query: "m4geometrytoken",
        limit: 10
      },
      prisma
    );
    const byChunk = new Map(result.items.map((item) => [item.chunkId, item]));
    const missingId = chunkIds.get(`${paperId}:missing`)!;
    const invalidId = chunkIds.get(`${paperId}:invalid`)!;
    expect(byChunk.get(missingId)!.citation.geometry).toMatchObject({
      bbox: null,
      status: "missing"
    });
    expect(byChunk.get(invalidId)!.citation.geometry).toMatchObject({
      bbox: null,
      status: "invalid"
    });
    expect(byChunk.get(invalidId)!.bbox).toBeNull();
  });

  it("reports partial dense coverage without claiming the whole eligible scope", async () => {
    const result = await retrieveCanonicalV2(
      {
        workspaceId: WS_COVERAGE,
        viewerId: U1,
        scope: "workspace",
        scopeId: null,
        query: "coverage graph",
        limit: 10
      },
      prisma,
      { getQdrantClient: () => ({ client: null, configurationError: false }) }
    );
    expect(result.retrieval.coverage.dense).toEqual({
      eligibleDocuments: 2,
      coveredDocuments: 1,
      status: "partial"
    });
    expect(result.retrieval.degraded).toContainEqual({
      code: "dense-partial",
      retriever: "dense"
    });
  });

  it("reports full dense coverage when every eligible document has a READY generation", async () => {
    const result = await retrieveCanonicalV2(
      {
        workspaceId: WS_COVERAGE,
        viewerId: U1,
        scope: "workspace",
        scopeId: null,
        query: "coverage graph",
        limit: 10,
        filters: { paperIds: [paperIds.coverageFull!] }
      },
      prisma,
      { getQdrantClient: () => ({ client: null, configurationError: false }) }
    );
    expect(result.retrieval.coverage.dense).toEqual({
      eligibleDocuments: 1,
      coveredDocuments: 1,
      status: "full"
    });
    expect(result.retrieval.degraded).not.toContainEqual({
      code: "dense-partial",
      retriever: "dense"
    });
  });

  qdrantIt("returns a canonically validated dense result from a real Qdrant filter", async () => {
    const chunk = await prisma.documentChunk.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: WS_COVERAGE, id: coverageGeneration.chunkIds[0]! } },
      select: {
        id: true,
        documentVersionId: true,
        extractionRunId: true,
        chunkSetId: true,
        blockKind: true,
        pageNumber: true,
        endPage: true,
        chunkSet: {
          select: {
            chunkerVersion: true,
            documentVersion: { select: { paperId: true, documentId: true } }
          }
        },
        embeddings: {
          where: { embeddingGenerationId: coverageGeneration.generationId },
          select: { id: true, qdrantPointId: true }
        }
      }
    });
    const embedding = chunk.embeddings[0]!;
    const collectionName = coverageGeneration.collectionName;
    const config = {
      url: qdrantUrl.replace(/\/+$/, ""),
      apiKey: process.env.QDRANT_TEST_API_KEY ?? "",
      timeoutMs: 15_000,
      allowPrivateNetwork: true,
      trustedHosts: [new URL(qdrantUrl).hostname]
    };
    const client = createQdrantClient(config, { retryDelaysMs: [] });
    try {
      await client.createCollection({
        name: collectionName,
        size: coverageGeneration.dimensions,
        distance: coverageGeneration.distanceMetric as "Cosine"
      });
      await client.createPayloadIndexes(collectionName);
      await client.upsert(collectionName, [
        {
          id: embedding.qdrantPointId,
          vector: [1, 0, 0, 0],
          payload: buildDensePayloadV2({
            workspaceId: WS_COVERAGE,
            paperId: chunk.chunkSet.documentVersion.paperId,
            documentId: chunk.chunkSet.documentVersion.documentId,
            documentVersionId: chunk.documentVersionId,
            extractionRunId: chunk.extractionRunId,
            chunkSetId: chunk.chunkSetId,
            documentChunkId: chunk.id,
            embeddingGenerationId: coverageGeneration.generationId,
            embeddingId: embedding.id,
            representationType: "chunk",
            provider: TEST_CONTRACT.provider,
            model: TEST_CONTRACT.model,
            modelRevision: TEST_CONTRACT.modelRevision,
            dimensions: coverageGeneration.dimensions,
            distanceMetric: coverageGeneration.distanceMetric,
            normalization: coverageGeneration.normalization,
            configFingerprint: coverageGeneration.fingerprint,
            chunkerVersion: chunk.chunkSet.chunkerVersion,
            blockKind: chunk.blockKind,
            pageNumber: chunk.pageNumber,
            endPage: chunk.endPage,
            indexedAt: new Date()
          })
        }
      ]);

      const result = await retrieveCanonicalV2(
        {
          workspaceId: WS_COVERAGE,
          viewerId: U1,
          scope: "workspace",
          scopeId: null,
          query: "coverage graph",
          limit: 10,
          filters: { paperIds: [paperIds.coverageFull!] }
        },
        prisma,
        {
          lexicalSearch: async () => [],
          embedQuery: async () => [1, 0, 0, 0],
          getQdrantClient: () => ({ client, configurationError: false })
        }
      );
      expect(result.items.map((item) => item.chunkId)).toEqual([chunk.id]);
      expect(result.items[0]).toMatchObject({ retrieval: "dense", denseRank: 1 });
      expect(result.retrieval.mode).toBe("hybrid");
    } finally {
      await client.deleteCollection(collectionName).catch(() => undefined);
    }
  }, 60_000);

  it("keeps a PRIVATE paper out of the dense filter for a non-owner member", async () => {
    const privatePaperId = `${run}-coverage-private`;
    await createPaper({
      workspaceId: WS_COVERAGE,
      paperId: privatePaperId,
      title: "Coverage Private Paper",
      ownerId: U1,
      accessScope: "PRIVATE"
    });
    await createCanonicalDocument({
      workspaceId: WS_COVERAGE,
      paperId: privatePaperId,
      chunks: [
        { key: "private", ord: 0, pageNumber: 1, blockKind: "PARAGRAPH", text: "Private coverage graph." }
      ]
    });
    await createReadyGeneration({
      workspaceId: WS_COVERAGE,
      paperId: privatePaperId,
      fingerprint: coverageGeneration.fingerprint,
      dimensions: coverageGeneration.dimensions,
      distanceMetric: coverageGeneration.distanceMetric,
      normalization: coverageGeneration.normalization,
      collectionName: coverageGeneration.collectionName
    });
    await prisma.workspaceMembership.create({
      data: { workspaceId: WS_COVERAGE, userId: U2, role: "member" }
    });

    let capturedPaperIds: readonly string[] = [];
    const qdrant = {
      getCollection: async () => ({
        exists: true as const,
        size: coverageGeneration.dimensions,
        distance: coverageGeneration.distanceMetric
      })
    } as unknown as import("../qdrant/client").QdrantClient;
    await retrieveCanonicalV2(
      {
        workspaceId: WS_COVERAGE,
        viewerId: U2,
        scope: "workspace",
        scopeId: null,
        query: "coverage graph",
        limit: 10
      },
      prisma,
      {
        lexicalSearch: async () => [],
        embedQuery: async () => [1, 0, 0, 0],
        denseSearch: async (input) => {
          capturedPaperIds = input.paperIds;
          return [];
        },
        getQdrantClient: () => ({ client: qdrant, configurationError: false })
      }
    );
    expect(capturedPaperIds).toContain(paperIds.coverageFull);
    expect(capturedPaperIds).not.toContain(privatePaperId);
  });

  it("rejects a simulated Qdrant point with forged ownership metadata through PostgreSQL validation", async () => {
    const taskPaperId = `${run}-paper-forged-task`;
    await createPaper({
      workspaceId: WS_COVERAGE,
      paperId: taskPaperId,
      title: "Forged Task Paper",
      ownerId: U1,
      accessScope: "TASK_PARTICIPANTS"
    });
    await createCanonicalDocument({
      workspaceId: WS_COVERAGE,
      paperId: taskPaperId,
      chunks: [
        { key: "forged", ord: 0, pageNumber: 1, blockKind: "PARAGRAPH", text: "Forged private graph content." }
      ]
    });
    const taskGeneration = await createReadyGeneration({
      workspaceId: WS_COVERAGE,
      paperId: taskPaperId,
      fingerprint: coverageGeneration.fingerprint,
      dimensions: coverageGeneration.dimensions,
      distanceMetric: coverageGeneration.distanceMetric,
      normalization: coverageGeneration.normalization,
      collectionName: coverageGeneration.collectionName
    });

    const authorizedChunk = await prisma.documentChunk.findUniqueOrThrow({
      where: { workspaceId_id: { workspaceId: WS_COVERAGE, id: coverageGeneration.chunkIds[0]! } },
      select: {
        id: true,
        documentVersionId: true,
        extractionRunId: true,
        chunkSetId: true,
        blockKind: true,
        pageNumber: true,
        endPage: true,
        chunkSet: {
          select: {
            chunkerVersion: true,
            documentVersion: { select: { paperId: true, documentId: true } }
          }
        },
        embeddings: {
          where: { embeddingGenerationId: coverageGeneration.generationId },
          select: { id: true }
        }
      }
    });
    const taskEmbedding = await prisma.embedding.findFirstOrThrow({
      where: { workspaceId: WS_COVERAGE, documentChunkId: taskGeneration.chunkIds[0]! }
    });
    // The point claims an authorized paper/chunk/generation but its id belongs
    // to the TASK_PARTICIPANTS chunk. PostgreSQL must reject it.
    const forgedPayload = buildDensePayloadV2({
      workspaceId: WS_COVERAGE,
      paperId: authorizedChunk.chunkSet.documentVersion.paperId,
      documentId: authorizedChunk.chunkSet.documentVersion.documentId,
      documentVersionId: authorizedChunk.documentVersionId,
      extractionRunId: authorizedChunk.extractionRunId,
      chunkSetId: authorizedChunk.chunkSetId,
      documentChunkId: authorizedChunk.id,
      embeddingGenerationId: coverageGeneration.generationId,
      embeddingId: authorizedChunk.embeddings[0]!.id,
      representationType: "chunk",
      provider: TEST_CONTRACT.provider,
      model: TEST_CONTRACT.model,
      modelRevision: TEST_CONTRACT.modelRevision,
      dimensions: coverageGeneration.dimensions,
      distanceMetric: coverageGeneration.distanceMetric,
      normalization: coverageGeneration.normalization,
      configFingerprint: coverageGeneration.fingerprint,
      chunkerVersion: authorizedChunk.chunkSet.chunkerVersion,
      blockKind: authorizedChunk.blockKind,
      pageNumber: authorizedChunk.pageNumber,
      endPage: authorizedChunk.endPage,
      indexedAt: new Date()
    });

    const qdrant = {
      getCollection: async () => ({
        exists: true as const,
        size: coverageGeneration.dimensions,
        distance: coverageGeneration.distanceMetric
      })
    } as unknown as import("../qdrant/client").QdrantClient;

    const result = await retrieveCanonicalV2(
      {
        workspaceId: WS_COVERAGE,
        viewerId: U1,
        scope: "workspace",
        scopeId: null,
        query: "forged graph",
        limit: 10
      },
      prisma,
      {
        lexicalSearch: async () => [],
        embedQuery: async () => [1, 0, 0, 0],
        denseSearch: async () => [
          { id: taskEmbedding.qdrantPointId, score: 0.99, payload: forgedPayload }
        ],
        getQdrantClient: () => ({ client: qdrant, configurationError: false })
      }
    );
    expect(result.items).toEqual([]);
    expect(result.retrieval.counts.staleDenseHitsDropped).toBeGreaterThanOrEqual(1);
  });

  describe("direct canonical dense-candidate validation", () => {
    function activeInput(candidates: CanonicalDenseCandidate[]) {
      return {
        workspaceId: WS_COVERAGE,
        candidates,
        activeFingerprint: coverageGeneration.fingerprint,
        activeDimensions: coverageGeneration.dimensions,
        activeDistanceMetric: coverageGeneration.distanceMetric,
        activeNormalization: coverageGeneration.normalization,
        activeCollectionName: coverageGeneration.collectionName
      };
    }

    it("accepts a valid current candidate", async () => {
      const result = await validateCanonicalDenseCandidates(
        activeInput([
          {
            chunkId: coverageGeneration.chunkIds[0]!,
            generationId: coverageGeneration.generationId
          }
        ]),
        prisma
      );
      expect(result.staleHitsDropped).toBe(0);
      expect([...result.chunks.keys()]).toEqual([coverageGeneration.chunkIds[0]]);
    });

    it("accepts a candidate only when the v2 payload matches the canonical chunk exactly", async () => {
      const chunkId = coverageGeneration.chunkIds[0]!;
      const row = await prisma.documentChunk.findUniqueOrThrow({
        where: { workspaceId_id: { workspaceId: WS_COVERAGE, id: chunkId } },
        select: {
          chunkSetId: true,
          documentVersionId: true,
          extractionRunId: true,
          blockKind: true,
          pageNumber: true,
          endPage: true,
          chunkSet: {
            select: {
              chunkerVersion: true,
              documentVersion: { select: { paperId: true } }
            }
          }
        }
      });
      const expected = {
        paperId: row.chunkSet.documentVersion.paperId,
        extractionRunId: row.extractionRunId,
        chunkSetId: row.chunkSetId,
        documentVersionId: row.documentVersionId,
        chunkerVersion: row.chunkSet.chunkerVersion,
        blockKind: row.blockKind,
        pageNumber: row.pageNumber,
        endPage: row.endPage
      };
      const valid = await validateCanonicalDenseCandidates(
        activeInput([{ chunkId, generationId: coverageGeneration.generationId, expected }]),
        prisma
      );
      expect([...valid.chunks.keys()]).toEqual([chunkId]);

      for (const forged of [
        { ...expected, paperId: `${run}-private-paper` },
        { ...expected, extractionRunId: "foreign-run" },
        { ...expected, chunkSetId: "foreign-set" },
        { ...expected, documentVersionId: "foreign-version" },
        { ...expected, chunkerVersion: "forged-chunker" },
        { ...expected, blockKind: "TABLE" as const },
        { ...expected, pageNumber: expected.pageNumber + 1 },
        { ...expected, endPage: expected.endPage + 1 }
      ]) {
        const rejected = await validateCanonicalDenseCandidates(
          activeInput([{ chunkId, generationId: coverageGeneration.generationId, expected: forged }]),
          prisma
        );
        expect(rejected.chunks.size).toBe(0);
        expect(rejected.staleCandidateIds).toEqual([chunkId]);
      }
    });

    it("rejects a point that references a nonexistent/deleted canonical chunk", async () => {
      const missingChunkId = `${run}-chunk-does-not-exist`;
      const result = await validateCanonicalDenseCandidates(
        activeInput([{ chunkId: missingChunkId, generationId: coverageGeneration.generationId }]),
        prisma
      );
      expect(result.chunks.size).toBe(0);
      expect(result.staleCandidateIds).toEqual([missingChunkId]);
    });

    it("rejects a candidate from a non-current DocumentVersion", async () => {
      const result = await validateCanonicalDenseCandidates(
        {
          ...activeInput([
            { chunkId: inactiveChunkId, generationId: inactiveDense.generationId }
          ]),
          workspaceId: WS1
        },
        prisma
      );
      expect(result.chunks.size).toBe(0);
      expect(result.staleCandidateIds).toEqual([inactiveChunkId]);
    });

    it("rejects a candidate from an inactive ChunkSet", async () => {
      const chunk = await prisma.documentChunk.findFirstOrThrow({
        where: { workspaceId: WS1, id: inactiveChunkId },
        select: { chunkSetId: true }
      });
      const chunkSet = await prisma.chunkSet.findUniqueOrThrow({
        where: { workspaceId_id: { workspaceId: WS1, id: chunk.chunkSetId } },
        select: { status: true }
      });
      expect(chunkSet.status).not.toBe("READY");
      const result = await validateCanonicalDenseCandidates(
        {
          ...activeInput([
            { chunkId: inactiveChunkId, generationId: inactiveDense.generationId }
          ]),
          workspaceId: WS1
        },
        prisma
      );
      expect(result.chunks.size).toBe(0);
    });

    it("rejects a candidate whose ExtractionRun did not succeed", async () => {
      const chunk = await prisma.documentChunk.findFirstOrThrow({
        where: { workspaceId: WS1, id: inactiveChunkId },
        select: { extractionRunId: true }
      });
      const run = await prisma.extractionRun.findUniqueOrThrow({
        where: { workspaceId_id: { workspaceId: WS1, id: chunk.extractionRunId } },
        select: { status: true }
      });
      expect(run.status).not.toBe("SUCCEEDED");
      const result = await validateCanonicalDenseCandidates(
        {
          ...activeInput([
            { chunkId: inactiveChunkId, generationId: inactiveDense.generationId }
          ]),
          workspaceId: WS1
        },
        prisma
      );
      expect(result.chunks.size).toBe(0);
    });

    it("rejects a candidate from another Workspace", async () => {
      const result = await validateCanonicalDenseCandidates(
        activeInput([
          {
            chunkId: foreignDense.chunkIds[0]!,
            generationId: foreignDense.generationId
          }
        ]),
        prisma
      );
      expect(result.chunks.size).toBe(0);
    });

    it("rejects a SUPERSEDED generation even when the chunk is still current", async () => {
      const paperId = `${run}-dense-superseded`;
      await createPaper({
        workspaceId: WS_COVERAGE,
        paperId,
        title: "Superseded generation paper",
        ownerId: U1
      });
      await createCanonicalDocument({
        workspaceId: WS_COVERAGE,
        paperId,
        chunks: [
          { key: "only", ord: 0, pageNumber: 1, blockKind: "PARAGRAPH", text: "superseded dense" }
        ]
      });
      const fixture = await createReadyGeneration({
        workspaceId: WS_COVERAGE,
        paperId,
        fingerprint: coverageGeneration.fingerprint,
        collectionName: coverageGeneration.collectionName
      });
      await prisma.embeddingGeneration.update({
        where: { workspaceId_id: { workspaceId: WS_COVERAGE, id: fixture.generationId } },
        data: { status: "SUPERSEDED", supersededAt: new Date() }
      });
      const result = await validateCanonicalDenseCandidates(
        activeInput([{ chunkId: fixture.chunkIds[0]!, generationId: fixture.generationId }]),
        prisma
      );
      expect(result.chunks.size).toBe(0);
    });

    it("rejects a generation with an incompatible fingerprint", async () => {
      const paperId = `${run}-dense-incompatible`;
      await createPaper({
        workspaceId: WS_COVERAGE,
        paperId,
        title: "Incompatible generation paper",
        ownerId: U1
      });
      await createCanonicalDocument({
        workspaceId: WS_COVERAGE,
        paperId,
        chunks: [
          { key: "only", ord: 0, pageNumber: 1, blockKind: "PARAGRAPH", text: "incompatible dense" }
        ]
      });
      const incompatibleFingerprint = computeConfigFingerprint({
        ...TEST_CONTRACT,
        modelRevision: "rev-incompatible"
      });
      const fixture = await createReadyGeneration({
        workspaceId: WS_COVERAGE,
        paperId,
        fingerprint: incompatibleFingerprint,
        collectionName: coverageGeneration.collectionName
      });
      const result = await validateCanonicalDenseCandidates(
        activeInput([{ chunkId: fixture.chunkIds[0]!, generationId: fixture.generationId }]),
        prisma
      );
      expect(result.chunks.size).toBe(0);
    });

    it("rejects a candidate whose Embedding sync state is not UPSERTED", async () => {
      const paperId = `${run}-dense-pending`;
      await createPaper({
        workspaceId: WS_COVERAGE,
        paperId,
        title: "Pending embedding paper",
        ownerId: U1
      });
      await createCanonicalDocument({
        workspaceId: WS_COVERAGE,
        paperId,
        chunks: [
          { key: "only", ord: 0, pageNumber: 1, blockKind: "PARAGRAPH", text: "pending dense" }
        ]
      });
      const fixture = await createReadyGeneration({
        workspaceId: WS_COVERAGE,
        paperId,
        fingerprint: coverageGeneration.fingerprint,
        collectionName: coverageGeneration.collectionName,
        embeddingSyncStatus: "PENDING"
      });
      const result = await validateCanonicalDenseCandidates(
        activeInput([{ chunkId: fixture.chunkIds[0]!, generationId: fixture.generationId }]),
        prisma
      );
      expect(result.chunks.size).toBe(0);
    });
  });
});
