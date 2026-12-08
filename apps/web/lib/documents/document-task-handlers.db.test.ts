import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Prisma, PrismaClient } from "@prisma/client";
import { taskWorkspacePolicy } from "@/lib/background/task-types";
import { createTask } from "@/lib/background/store";
import type { TaskHandlerContext } from "@/lib/background/handlers";
import type { PageAwareExtraction } from "./page-extraction";
import {
  DOCUMENT_CHUNK_TASK_TYPE,
  DOCUMENT_EXTRACT_TASK_TYPE,
  DOCUMENT_HANDLERS,
  DocumentTaskHashMismatchError,
  DocumentTaskNotFoundError,
  DocumentTaskOcrError,
  createDocumentChunkTaskHandler,
  createDocumentExtractTaskHandler
} from "./document-task-handlers";
import type { ExtractedPageDraft } from "./page-extraction";
import type { DoclingBlock, DoclingPage, DoclingResponse, DoclingRuntimeConfig } from "./docling/types";
import type { OcrBackendConfig } from "./ocr/types";
import type { ResolvedExtractionPipeline } from "./extraction-strategy";

/**
 * T3-4a handler integration tests.
 *
 * These require a real, disposable PostgreSQL database (DATABASE_URL and
 * T3_4A_TEST_DATABASE_URL point at it) with the full migration history. Object
 * storage and `unpdf` are injected or replaced, so this test verifies the
 * handler's relational/tenant/lifecycle behavior without MinIO.
 */
const databaseUrl = process.env.T3_4A_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|t3_4a/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive T3-4a handler tests against "${databaseName}": the database name must contain "test" or "t3_4a".`
    );
  }
}

if (databaseUrl) {
  assertDisposableDatabase(databaseUrl);
}

const describeDb = databaseUrl ? describe : describe.skip;

let db: PrismaClient;

const samplePath = new URL("../../tests/fixtures/sample-paper.pdf", import.meta.url);

let sequence = 0;
const runToken = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

type Seeded = {
  userId: string;
  workspaceId: string;
  paperId: string;
  paperFileId: string;
  documentId: string;
  documentVersionId: string;
  bytes: Uint8Array;
  sha256: string;
};

async function seedDocument(options: { withBytes?: boolean; mismatchSha?: boolean } = {}): Promise<Seeded> {
  sequence += 1;
  const bytes = options.withBytes === false ? new Uint8Array([1, 2, 3]) : new Uint8Array(await readFile(samplePath));
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const fileSha = options.mismatchSha ? `${sha256}-different` : sha256;

  const user = await db.user.create({
    data: { email: `t34a-handler-${runToken}-${sequence}@example.com`, passwordHash: "test" }
  });
  const workspace = await db.workspace.create({
    data: { name: `T3-4a Handler Workspace ${sequence}`, createdById: user.id }
  });
  await db.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  const paper = await db.paper.create({
    data: {
      title: `T3-4a Handler Paper ${sequence}`,
      authors: [],
      source: "test",
      sourceId: `t34a-handler-source-${runToken}-${sequence}`
    }
  });
  await db.workspacePaper.create({
    data: { workspaceId: workspace.id, paperId: paper.id }
  });
  const paperFile = await db.paperFile.create({
    data: {
      paperId: paper.id,
      ownerWorkspaceId: workspace.id,
      objectKey: `workspaces/${workspace.id}/papers/${paper.id}/files/${sha256}.pdf`,
      fileName: `paper-${sequence}.pdf`,
      contentType: "application/pdf",
      byteLength: bytes.byteLength,
      sha256: fileSha
    }
  });
  const document = await db.document.create({
    data: { workspaceId: workspace.id, paperId: paper.id }
  });
  const version = await db.documentVersion.create({
    data: {
      workspaceId: workspace.id,
      documentId: document.id,
      paperId: paper.id,
      paperFileId: paperFile.id,
      version: 1,
      sha256
    }
  });
  return {
    userId: user.id,
    workspaceId: workspace.id,
    paperId: paper.id,
    paperFileId: paperFile.id,
    documentId: document.id,
    documentVersionId: version.id,
    bytes,
    sha256
  };
}

async function seedTask(seeded: Seeded, type: string, payload: Prisma.InputJsonValue) {
  return db.backgroundTask.create({
    data: {
      workspaceId: seeded.workspaceId,
      createdById: seeded.userId,
      type,
      payload,
      status: "RUNNING",
      attempts: 1
    }
  });
}

function context(
  task: { id: string; type: string; payload: unknown },
  workspaceId: string
): TaskHandlerContext {
  return {
    taskId: task.id,
    workspaceId,
    type: task.type,
    payload: task.payload as Record<string, unknown>,
    reportProgress: async () => undefined
  };
}

beforeAll(async () => {
  if (!databaseUrl) return;
  db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  await db.$connect();
});

afterAll(async () => {
  if (!databaseUrl) return;
  await db.$disconnect();
});

describe("task policy registration", () => {
  it("registers both document types as USER workspace-scoped tasks", () => {
    for (const type of [DOCUMENT_EXTRACT_TASK_TYPE, DOCUMENT_CHUNK_TASK_TYPE]) {
      expect(taskWorkspacePolicy(type)).toEqual({
        workspaceContext: "REQUIRED",
        ownership: "USER"
      });
    }
  });

  it("registers exactly the two T3-4a handlers on the existing worker", () => {
    expect(Object.keys(DOCUMENT_HANDLERS).sort()).toEqual([
      DOCUMENT_CHUNK_TASK_TYPE,
      DOCUMENT_EXTRACT_TASK_TYPE
    ]);
  });
});

describeDb("document.extract + document.chunk", () => {
  it("extracts page-aware data, builds chunks and activates one generation", async () => {
    const seeded = await seedDocument();
    const task = await seedTask(seeded, DOCUMENT_EXTRACT_TASK_TYPE, {
      paperId: seeded.paperId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });

    const handler = createDocumentExtractTaskHandler({
      db,
      resolvePipeline: fastTextPipeline,
      readPinnedPdf: async () => ({
        bytes: seeded.bytes,
        sha256: seeded.sha256,
        byteLength: seeded.bytes.byteLength
      })
    });

    const result = await (async () => {
      const captured: string[] = [];
      const originalWrite = process.stdout.write.bind(process.stdout);
      process.stdout.write = ((chunk: unknown) => {
        captured.push(String(chunk));
        return true;
      }) as typeof process.stdout.write;
      try {
        const value = await handler(context(task, seeded.workspaceId));
        expect(captured.join("")).not.toContain("Annotation fixture page one");
        return value;
      } finally {
        process.stdout.write = originalWrite;
      }
    })();
    expect(result.outcome).toBe("EXTRACTED");
    expect(result.pages).toBe(2);
    expect(result.blocks).toBe(2);
    expect(JSON.stringify(result)).not.toContain("Annotation fixture page one");

    const run = await db.extractionRun.findFirstOrThrow({
      where: { workspaceId: seeded.workspaceId, documentVersionId: seeded.documentVersionId }
    });
    expect(run.status).toBe("SUCCEEDED");
    expect(run.engine).toBe("unpdf");

    const pages = await db.extractedPage.findMany({
      where: { workspaceId: seeded.workspaceId, extractionRunId: run.id },
      orderBy: { pageNumber: "asc" }
    });
    expect(pages).toHaveLength(2);
    expect(pages[0]!.widthPt).toBe(612);
    expect(pages[0]!.heightPt).toBe(792);

    const blocks = await db.extractionBlock.findMany({
      where: { workspaceId: seeded.workspaceId, extractionRunId: run.id },
      orderBy: { ord: "asc" }
    });
    expect(blocks).toHaveLength(2);
    for (const block of blocks) {
      const page = pages.find((candidate) => candidate.id === block.pageId)!;
      expect(Array.from(page.text).slice(block.charStart!, block.charEnd!).join("")).toBe(block.text);
    }

    const chunkTask = await db.backgroundTask.findFirstOrThrow({
      where: { workspaceId: seeded.workspaceId, type: DOCUMENT_CHUNK_TASK_TYPE }
    });
    expect(chunkTask.payload).toMatchObject({
      paperId: seeded.paperId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId,
      extractionRunId: run.id
    });

    const chunkHandler = createDocumentChunkTaskHandler({ db });
    const chunkResult = await chunkHandler(context(chunkTask, seeded.workspaceId));
    expect(chunkResult.outcome).toBe("CHUNKS_ACTIVATED");
    expect(chunkResult.chunks).toBeGreaterThan(0);

    const version = await db.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(version.status).toBe("READY");
    expect(version.activeExtractionRunId).toBe(run.id);
    expect(version.activeChunkSetId).toBe(chunkResult.chunkSetId);
    expect(version.pageCount).toBe(2);
    expect(version.extractor).toBe("unpdf@1.6.2");

    const chunkCount = await db.documentChunk.count({
      where: { workspaceId: seeded.workspaceId, chunkSetId: String(chunkResult.chunkSetId) }
    });
    expect(chunkCount).toBe(chunkResult.chunks);
  });

  it("fails closed when PaperFile and DocumentVersion hashes disagree", async () => {
    const seeded = await seedDocument({ mismatchSha: true });
    const task = await seedTask(seeded, DOCUMENT_EXTRACT_TASK_TYPE, {
      paperId: seeded.paperId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });

    const handler = createDocumentExtractTaskHandler({
      db,
      resolvePipeline: fastTextPipeline,
      readPinnedPdf: async () => ({
        bytes: seeded.bytes,
        sha256: seeded.sha256,
        byteLength: seeded.bytes.byteLength
      })
    });

    await expect(handler(context(task, seeded.workspaceId))).rejects.toBeInstanceOf(
      DocumentTaskHashMismatchError
    );
    expect(
      await db.extractionRun.count({ where: { workspaceId: seeded.workspaceId } })
    ).toBe(0);
    expect(
      await db.extractedPage.count({ where: { workspaceId: seeded.workspaceId } })
    ).toBe(0);
  });

  it("rejects a version from another Workspace", async () => {
    const owner = await seedDocument();
    const foreign = await seedDocument();
    const task = await seedTask(foreign, DOCUMENT_EXTRACT_TASK_TYPE, {
      paperId: owner.paperId,
      documentId: owner.documentId,
      documentVersionId: owner.documentVersionId
    });

    const handler = createDocumentExtractTaskHandler({
      db,
      resolvePipeline: fastTextPipeline,
      readPinnedPdf: async () => ({
        bytes: owner.bytes,
        sha256: owner.sha256,
        byteLength: owner.bytes.byteLength
      })
    });

    await expect(handler(context(task, foreign.workspaceId))).rejects.toBeInstanceOf(
      DocumentTaskNotFoundError
    );
  });

  it("fails the run and version when extraction throws", async () => {
    const seeded = await seedDocument();
    const task = await seedTask(seeded, DOCUMENT_EXTRACT_TASK_TYPE, {
      paperId: seeded.paperId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });

    const handler = createDocumentExtractTaskHandler({
      db,
      resolvePipeline: fastTextPipeline,
      readPinnedPdf: async () => ({
        bytes: seeded.bytes,
        sha256: seeded.sha256,
        byteLength: seeded.bytes.byteLength
      }),
      extract: async () => {
        throw new Error("synthetic parser failure");
      }
    });

    await expect(handler(context(task, seeded.workspaceId))).rejects.toThrow(
      "synthetic parser failure"
    );

    const run = await db.extractionRun.findFirstOrThrow({
      where: { workspaceId: seeded.workspaceId }
    });
    expect(run.status).toBe("FAILED");
    expect(run.error).toContain("synthetic parser failure");

    const version = await db.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(version.status).toBe("FAILED");
    expect(version.activeExtractionRunId).toBeNull();
    expect(version.activeChunkSetId).toBeNull();
  });

  it("records page-only degradation without fabricating a chunk", async () => {
    const seeded = await seedDocument();
    const emptyExtraction: PageAwareExtraction = {
      pageCount: 1,
      engine: "unpdf",
      engineVersion: "1.6.2",
      pages: [
        {
          pageNumber: 1,
          widthPt: 612,
          heightPt: 792,
          rotation: 0,
          text: "",
          textSha256: "empty-page",
          textSource: "NO_TEXT",
          ocrConfidence: null,
          ocrProvider: null,
          ocrProviderVersion: null,
          ocrModel: null,
          ocrModelVersion: null,
          ocrError: null,
          blocks: []
        }
      ]
    };
    const task = await seedTask(seeded, DOCUMENT_EXTRACT_TASK_TYPE, {
      paperId: seeded.paperId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });

    const extractHandler = createDocumentExtractTaskHandler({
      db,
      resolvePipeline: fastTextPipeline,
      readPinnedPdf: async () => ({
        bytes: seeded.bytes,
        sha256: seeded.sha256,
        byteLength: seeded.bytes.byteLength
      }),
      extract: async () => emptyExtraction
    });
    const extractResult = await extractHandler(context(task, seeded.workspaceId));
    expect(extractResult.outcome).toBe("NO_EXTRACTABLE_TEXT");

    const run = await db.extractionRun.findFirstOrThrow({
      where: { workspaceId: seeded.workspaceId }
    });
    expect(await db.extractionBlock.count({ where: { extractionRunId: run.id } })).toBe(0);
    expect(await db.extractedPage.count({ where: { extractionRunId: run.id } })).toBe(1);
    expect(
      await db.backgroundTask.count({
        where: { workspaceId: seeded.workspaceId, type: DOCUMENT_CHUNK_TASK_TYPE }
      })
    ).toBe(0);

    const version = await db.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(version.status).toBe("NO_EXTRACTABLE_TEXT");
    expect(version.activeExtractionRunId).toBe(run.id);
    expect(version.activeChunkSetId).toBeNull();
    expect(version.pageCount).toBe(1);
    expect(await db.chunkSet.count({ where: { workspaceId: seeded.workspaceId } })).toBe(0);
  });

  it("does not invoke Docling when FAST_TEXT is selected", async () => {
    const seeded = await seedDocument();
    let doclingCalls = 0;
    const task = await seedTask(seeded, DOCUMENT_EXTRACT_TASK_TYPE, {
      paperId: seeded.paperId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });
    const handler = createDocumentExtractTaskHandler({
      db,
      resolvePipeline: fastTextPipeline,
      convertWithDocling: async () => {
        doclingCalls += 1;
        return doclingResponse([doclingPage(1, [doclingBlock(0, "x")])]);
      },
      readPinnedPdf: async () => ({
        bytes: seeded.bytes,
        sha256: seeded.sha256,
        byteLength: seeded.bytes.byteLength
      }),
      extract: async () => extractionWithPages([directPage(1, "direct page")])
    });
    const result = await handler(context(task, seeded.workspaceId));
    expect(result.outcome).toBe("EXTRACTED");
    expect(doclingCalls).toBe(0);
    const run = await db.extractionRun.findFirstOrThrow({
      where: { workspaceId: seeded.workspaceId }
    });
    expect(run.engine).toBe("unpdf");
  });

  it("processes mixed direct and no-text pages with FAST_TEXT", async () => {
    const seeded = await seedDocument();
    const task = await seedTask(seeded, DOCUMENT_EXTRACT_TASK_TYPE, {
      paperId: seeded.paperId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });
    const handler = createDocumentExtractTaskHandler({
      db,
      resolvePipeline: fastTextPipeline,
      readPinnedPdf: async () => ({
        bytes: seeded.bytes,
        sha256: seeded.sha256,
        byteLength: seeded.bytes.byteLength
      }),
      extract: async () => extractionWithPages([directPage(1, "direct page"), emptyPage(2)])
    });
    const result = await handler(context(task, seeded.workspaceId));
    expect(result.outcome).toBe("EXTRACTED");

    const chunkTask = await db.backgroundTask.findFirstOrThrow({
      where: { workspaceId: seeded.workspaceId, type: DOCUMENT_CHUNK_TASK_TYPE }
    });
    expect(
      (await createDocumentChunkTaskHandler({ db })(context(chunkTask, seeded.workspaceId))).outcome
    ).toBe("CHUNKS_ACTIVATED");

    const pages = await db.extractedPage.findMany({
      where: { workspaceId: seeded.workspaceId },
      orderBy: { pageNumber: "asc" }
    });
    expect(pages.map((page) => page.textSource)).toEqual(["DIRECT_TEXT", "NO_TEXT"]);
    const version = await db.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(version.status).toBe("READY");
    expect(version.extractor).toBe("unpdf@1.6.2");
  });

  it("STRUCTURED persists Docling structure and parser provenance", async () => {
    const seeded = await seedDocument();
    let unpdfCalls = 0;
    const task = await seedTask(seeded, DOCUMENT_EXTRACT_TASK_TYPE, {
      paperId: seeded.paperId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });
    const handler = createDocumentExtractTaskHandler({
      db,
      resolvePipeline: () => doclingPipeline(false),
      extract: async () => {
        unpdfCalls += 1;
        return extractionWithPages([directPage(1, "should not be used")]);
      },
      convertWithDocling: async () =>
        doclingResponse([
          doclingPage(1, [
            doclingBlock(0, "Introduction", {
              kind: "HEADING",
              headingLevel: 1,
              sectionPath: "Introduction"
            }),
            doclingBlock(1, "Body paragraph", { sectionPath: "Introduction" }),
            doclingBlock(2, "A | B\n1 | 2", {
              kind: "TABLE",
              sectionPath: "Introduction",
              tableMeta: { numRows: 2, numCols: 2 }
            })
          ])
        ]),
      readPinnedPdf: async () => ({
        bytes: seeded.bytes,
        sha256: seeded.sha256,
        byteLength: seeded.bytes.byteLength
      })
    });
    expect((await handler(context(task, seeded.workspaceId))).outcome).toBe("EXTRACTED");
    expect(unpdfCalls).toBe(0);

    const chunkTask = await db.backgroundTask.findFirstOrThrow({
      where: { workspaceId: seeded.workspaceId, type: DOCUMENT_CHUNK_TASK_TYPE }
    });
    expect(
      (await createDocumentChunkTaskHandler({ db })(context(chunkTask, seeded.workspaceId))).outcome
    ).toBe("CHUNKS_ACTIVATED");

    const run = await db.extractionRun.findFirstOrThrow({
      where: { workspaceId: seeded.workspaceId }
    });
    expect(run.engine).toBe("docling");
    expect(run.engineVersion).toBe("2.157.0");

    const page = await db.extractedPage.findFirstOrThrow({
      where: { workspaceId: seeded.workspaceId }
    });
    expect(page.textSource).toBe("DIRECT_TEXT");
    const blocks = await db.extractionBlock.findMany({
      where: { workspaceId: seeded.workspaceId },
      orderBy: { ord: "asc" }
    });
    expect(blocks.map((block) => block.kind)).toEqual(["HEADING", "PARAGRAPH", "TABLE"]);
    expect(blocks[0]!.headingLevel).toBe(1);
    expect(blocks[0]!.sectionPath).toBe("Introduction");
    expect(blocks[2]!.tableMeta).toEqual({ numRows: 2, numCols: 2 });

    const version = await db.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(version.status).toBe("READY");
    expect(version.extractor).toBe("docling@2.157.0");
  });

  it("STRUCTURED_WITH_OCR trusts Docling direct pages and never consults unpdf", async () => {
    const seeded = await seedDocument();
    let unpdfCalls = 0;
    const task = await seedTask(seeded, DOCUMENT_EXTRACT_TASK_TYPE, {
      paperId: seeded.paperId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });
    const handler = createDocumentExtractTaskHandler({
      db,
      resolvePipeline: () => doclingPipeline(true),
      extract: async () => {
        unpdfCalls += 1;
        return extractionWithPages([emptyPage(1), emptyPage(2)]);
      },
      convertWithDocling: async () =>
        doclingResponse(
          [
            doclingPage(1, [doclingBlock(0, "docling direct text")]),
            doclingPage(2, [doclingBlock(1, "vlm text")], "OCR")
          ],
          {
            parser: { name: "docling", version: "2.157.0", pipeline: "HYBRID" },
            ocr: {
              enabled: true,
              provider: "vllm",
              providerVersion: "0.11.0",
              model: "ibm-granite/granite-docling-258M",
              modelVersion: "untied"
            }
          }
        ),
      readPinnedPdf: async () => ({
        bytes: seeded.bytes,
        sha256: seeded.sha256,
        byteLength: seeded.bytes.byteLength
      })
    });
    const result = await handler(context(task, seeded.workspaceId));
    expect(result.outcome).toBe("EXTRACTED");
    // Docling is the sole authority; the unpdf classification scan is gone.
    expect(unpdfCalls).toBe(0);
    const pages = await db.extractedPage.findMany({
      where: { workspaceId: seeded.workspaceId },
      orderBy: { pageNumber: "asc" }
    });
    expect(pages.map((page) => page.textSource)).toEqual(["DIRECT_TEXT", "OCR"]);
    expect(pages[0]!.text).toBe("docling direct text");
    expect(pages[1]!.text).toBe("vlm text");
  });

  it("STRUCTURED_WITH_OCR classifies OCR pages and persists model provenance", async () => {
    const seeded = await seedDocument();
    const task = await seedTask(seeded, DOCUMENT_EXTRACT_TASK_TYPE, {
      paperId: seeded.paperId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });
    const handler = createDocumentExtractTaskHandler({
      db,
      resolvePipeline: () => doclingPipeline(true),
      convertWithDocling: async () =>
        doclingResponse(
          [
            doclingPage(1, [doclingBlock(0, "direct page")]),
            doclingPage(2, [doclingBlock(1, "ocr page")], "OCR")
          ],
          {
            parser: { name: "docling", version: "2.157.0", pipeline: "HYBRID" },
            ocr: {
              enabled: true,
              provider: "vllm",
              providerVersion: "0.11.0",
              model: "ibm-granite/granite-docling-258M",
              modelVersion: "untied"
            }
          }
        ),
      readPinnedPdf: async () => ({
        bytes: seeded.bytes,
        sha256: seeded.sha256,
        byteLength: seeded.bytes.byteLength
      })
    });
    expect((await handler(context(task, seeded.workspaceId))).outcome).toBe("EXTRACTED");

    const chunkTask = await db.backgroundTask.findFirstOrThrow({
      where: { workspaceId: seeded.workspaceId, type: DOCUMENT_CHUNK_TASK_TYPE }
    });
    expect(
      (await createDocumentChunkTaskHandler({ db })(context(chunkTask, seeded.workspaceId))).outcome
    ).toBe("CHUNKS_ACTIVATED");

    const pages = await db.extractedPage.findMany({
      where: { workspaceId: seeded.workspaceId },
      orderBy: { pageNumber: "asc" }
    });
    expect(pages.map((page) => page.textSource)).toEqual(["DIRECT_TEXT", "OCR"]);
    expect(pages[1]).toMatchObject({
      ocrProvider: "vllm",
      ocrProviderVersion: "0.11.0",
      ocrModel: "ibm-granite/granite-docling-258M",
      ocrModelVersion: "untied",
      ocrConfidence: null
    });
  });

  it("keeps direct pages when OCR fails for an additional scanned page", async () => {
    const seeded = await seedDocument();
    const task = await seedTask(seeded, DOCUMENT_EXTRACT_TASK_TYPE, {
      paperId: seeded.paperId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });
    const handler = createDocumentExtractTaskHandler({
      db,
      resolvePipeline: () => doclingPipeline(true),
      convertWithDocling: async () =>
        doclingResponse(
          [
            doclingPage(1, [doclingBlock(0, "direct page")]),
            doclingPage(2, [], "OCR_FAILED")
          ],
          {
            parser: { name: "docling", version: "2.157.0", pipeline: "HYBRID" },
            ocr: {
              enabled: true,
              provider: "vllm",
              providerVersion: "0.11.0",
              model: "m",
              modelVersion: null
            },
            pageFailures: [{ pageNumber: 2, code: "OCR_INFERENCE_FAILED" }]
          }
        ),
      readPinnedPdf: async () => ({
        bytes: seeded.bytes,
        sha256: seeded.sha256,
        byteLength: seeded.bytes.byteLength
      })
    });
    const result = await handler(context(task, seeded.workspaceId));
    expect(result.outcome).toBe("EXTRACTED_PARTIAL_OCR");

    const chunkTask = await db.backgroundTask.findFirstOrThrow({
      where: { workspaceId: seeded.workspaceId, type: DOCUMENT_CHUNK_TASK_TYPE }
    });
    expect(
      (await createDocumentChunkTaskHandler({ db })(context(chunkTask, seeded.workspaceId))).outcome
    ).toBe("CHUNKS_ACTIVATED");

    const pages = await db.extractedPage.findMany({
      where: { workspaceId: seeded.workspaceId },
      orderBy: { pageNumber: "asc" }
    });
    expect(pages.map((page) => page.textSource)).toEqual(["DIRECT_TEXT", "OCR_FAILED"]);
    expect(pages[1]!.ocrError).toBe("OCR_INFERENCE_FAILED");
    expect(
      await db.extractionBlock.count({
        where: { workspaceId: seeded.workspaceId, pageId: pages[1]!.id }
      })
    ).toBe(0);
    const version = await db.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(version.status).toBe("READY");
  });

  it("fails retryably when no usable text exists and OCR failed", async () => {
    const seeded = await seedDocument();
    const task = await seedTask(seeded, DOCUMENT_EXTRACT_TASK_TYPE, {
      paperId: seeded.paperId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });
    const handler = createDocumentExtractTaskHandler({
      db,
      resolvePipeline: () => doclingPipeline(true),
      convertWithDocling: async () =>
        doclingResponse([doclingPage(1, [], "OCR_FAILED")], {
          parser: { name: "docling", version: "2.157.0", pipeline: "HYBRID" },
          ocr: {
            enabled: true,
            provider: "vllm",
            providerVersion: "0.11.0",
            model: "m",
            modelVersion: null
          },
          pageFailures: [{ pageNumber: 1, code: "OCR_INFERENCE_FAILED" }]
        }),
      readPinnedPdf: async () => ({
        bytes: seeded.bytes,
        sha256: seeded.sha256,
        byteLength: seeded.bytes.byteLength
      })
    });
    await expect(handler(context(task, seeded.workspaceId))).rejects.toBeInstanceOf(
      DocumentTaskOcrError
    );
    const run = await db.extractionRun.findFirstOrThrow({
      where: { workspaceId: seeded.workspaceId }
    });
    expect(run.status).toBe("FAILED");
    const version = await db.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(version.status).toBe("FAILED");
    expect(version.activeExtractionRunId).toBeNull();
    expect(version.activeChunkSetId).toBeNull();
  });

  it("uses NO_EXTRACTABLE_TEXT for a scanned PDF when OCR is disabled", async () => {
    const seeded = await seedDocument();
    const task = await seedTask(seeded, DOCUMENT_EXTRACT_TASK_TYPE, {
      paperId: seeded.paperId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });
    const handler = createDocumentExtractTaskHandler({
      db,
      resolvePipeline: () => doclingPipeline(false),
      convertWithDocling: async () =>
        doclingResponse([doclingPage(1, [], "NO_TEXT")], {
          parser: { name: "docling", version: "2.157.0", pipeline: "STANDARD" }
        }),
      readPinnedPdf: async () => ({
        bytes: seeded.bytes,
        sha256: seeded.sha256,
        byteLength: seeded.bytes.byteLength
      })
    });
    const result = await handler(context(task, seeded.workspaceId));
    expect(result.outcome).toBe("NO_EXTRACTABLE_TEXT");
    const version = await db.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(version.status).toBe("NO_EXTRACTABLE_TEXT");
    expect(version.activeChunkSetId).toBeNull();
    expect(await db.chunkSet.count({ where: { workspaceId: seeded.workspaceId } })).toBe(0);
  });

  it("treats a whitespace-only Docling page as NO_EXTRACTABLE_TEXT", async () => {
    const seeded = await seedDocument();
    const task = await seedTask(seeded, DOCUMENT_EXTRACT_TASK_TYPE, {
      paperId: seeded.paperId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });
    const handler = createDocumentExtractTaskHandler({
      db,
      resolvePipeline: () => doclingPipeline(false),
      convertWithDocling: async () =>
        doclingResponse([doclingPage(1, [doclingBlock(0, "   \n\t")], "NO_TEXT")]),
      readPinnedPdf: async () => ({
        bytes: seeded.bytes,
        sha256: seeded.sha256,
        byteLength: seeded.bytes.byteLength
      })
    });
    const result = await handler(context(task, seeded.workspaceId));
    expect(result.outcome).toBe("NO_EXTRACTABLE_TEXT");
    const version = await db.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(version.status).toBe("NO_EXTRACTABLE_TEXT");
    const page = await db.extractedPage.findFirstOrThrow({
      where: { workspaceId: seeded.workspaceId }
    });
    expect(page.textSource).toBe("NO_TEXT");
  });

  it("fails the run and version when the Docling adapter throws", async () => {
    const seeded = await seedDocument();
    const task = await seedTask(seeded, DOCUMENT_EXTRACT_TASK_TYPE, {
      paperId: seeded.paperId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });
    const handler = createDocumentExtractTaskHandler({
      db,
      resolvePipeline: () => doclingPipeline(false),
      convertWithDocling: async () => {
        throw new Error("docling unavailable");
      },
      readPinnedPdf: async () => ({
        bytes: seeded.bytes,
        sha256: seeded.sha256,
        byteLength: seeded.bytes.byteLength
      })
    });
    await expect(handler(context(task, seeded.workspaceId))).rejects.toThrow(
      "docling unavailable"
    );
    const run = await db.extractionRun.findFirstOrThrow({
      where: { workspaceId: seeded.workspaceId }
    });
    expect(run.status).toBe("FAILED");
    const version = await db.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(version.status).toBe("FAILED");
  });

  it("processes a fully scanned PDF through Docling VLM/OCR into the same pipeline", async () => {
    const seeded = await seedDocument();
    const task = await seedTask(seeded, DOCUMENT_EXTRACT_TASK_TYPE, {
      paperId: seeded.paperId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });
    const handler = createDocumentExtractTaskHandler({
      db,
      resolvePipeline: () => doclingPipeline(true),
      convertWithDocling: async () =>
        doclingResponse(
          [
            doclingPage(1, [doclingBlock(0, "ocr page 1")], "OCR"),
            doclingPage(2, [doclingBlock(1, "ocr page 2")], "OCR")
          ],
          {
            parser: { name: "docling", version: "2.157.0", pipeline: "HYBRID" },
            ocr: {
              enabled: true,
              provider: "vllm",
              providerVersion: "0.11.0",
              model: "ibm-granite/granite-docling-258M",
              modelVersion: "untied"
            }
          }
        ),
      readPinnedPdf: async () => ({
        bytes: seeded.bytes,
        sha256: seeded.sha256,
        byteLength: seeded.bytes.byteLength
      })
    });
    expect((await handler(context(task, seeded.workspaceId))).outcome).toBe("EXTRACTED");

    const chunkTask = await db.backgroundTask.findFirstOrThrow({
      where: { workspaceId: seeded.workspaceId, type: DOCUMENT_CHUNK_TASK_TYPE }
    });
    expect(
      (await createDocumentChunkTaskHandler({ db })(context(chunkTask, seeded.workspaceId))).outcome
    ).toBe("CHUNKS_ACTIVATED");

    const pages = await db.extractedPage.findMany({
      where: { workspaceId: seeded.workspaceId },
      orderBy: { pageNumber: "asc" }
    });
    expect(pages.map((page) => page.textSource)).toEqual(["OCR", "OCR"]);
    expect(pages.map((page) => page.text)).toEqual(["ocr page 1", "ocr page 2"]);
    const version = await db.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(version.status).toBe("READY");
  });

  it("reuses one succeeded run and one chunk generation on duplicate execution", async () => {
    const seeded = await seedDocument();
    const task = await seedTask(seeded, DOCUMENT_EXTRACT_TASK_TYPE, {
      paperId: seeded.paperId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });
    const handler = createDocumentExtractTaskHandler({
      db,
      resolvePipeline: fastTextPipeline,
      readPinnedPdf: async () => ({
        bytes: seeded.bytes,
        sha256: seeded.sha256,
        byteLength: seeded.bytes.byteLength
      }),
      extract: async () => extractionWithPages([directPage(1, "stable direct text")])
    });

    const first = await handler(context(task, seeded.workspaceId));
    const second = await handler(context(task, seeded.workspaceId));
    expect(first.outcome).toBe("EXTRACTED");
    expect(second.outcome).toBe("REUSED_SUCCEEDED_RUN");
    expect(await db.extractionRun.count({ where: { workspaceId: seeded.workspaceId } })).toBe(1);
    expect(
      await db.backgroundTask.count({
        where: { workspaceId: seeded.workspaceId, type: DOCUMENT_CHUNK_TASK_TYPE }
      })
    ).toBe(1);

    const chunkTask = await db.backgroundTask.findFirstOrThrow({
      where: { workspaceId: seeded.workspaceId, type: DOCUMENT_CHUNK_TASK_TYPE }
    });
    const chunkHandler = createDocumentChunkTaskHandler({ db });
    await chunkHandler(context(chunkTask, seeded.workspaceId));
    await chunkHandler(context(chunkTask, seeded.workspaceId));
    expect(await db.chunkSet.count({ where: { workspaceId: seeded.workspaceId } })).toBe(1);
    const version = await db.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(version.status).toBe("READY");
    expect(version.activeExtractionRunId).not.toBeNull();
    expect(version.activeChunkSetId).not.toBeNull();
  });
});

function directPage(pageNumber: number, text: string): ExtractedPageDraft {
  return {
    pageNumber,
    widthPt: 612,
    heightPt: 792,
    rotation: 0,
    text,
    textSha256: createHash("sha256").update(text).digest("hex"),
    textSource: "DIRECT_TEXT",
    ocrConfidence: null,
    ocrProvider: null,
    ocrProviderVersion: null,
    ocrModel: null,
    ocrModelVersion: null,
    ocrError: null,
    blocks: [
      {
        ord: pageNumber - 1,
        kind: "PARAGRAPH",
        text,
        bbox: { x: 72, y: 72, w: 468, h: 12 },
        charStart: 0,
        charEnd: Array.from(text).length,
        sectionPath: null,
        headingLevel: null,
        tableMeta: null
      }
    ]
  };
}

function emptyPage(pageNumber: number): ExtractedPageDraft {
  return {
    pageNumber,
    widthPt: 612,
    heightPt: 792,
    rotation: 0,
    text: "",
    textSha256: createHash("sha256").update("").digest("hex"),
    textSource: "NO_TEXT",
    ocrConfidence: null,
    ocrProvider: null,
    ocrProviderVersion: null,
    ocrModel: null,
    ocrModelVersion: null,
    ocrError: null,
    blocks: []
  };
}

function extractionWithPages(pages: ExtractedPageDraft[]): PageAwareExtraction {
  return {
    pageCount: pages.length,
    pages,
    engine: "unpdf",
    engineVersion: "1.6.2",
    strategy: "FAST_TEXT"
  };
}

const fakeDoclingConfig: DoclingRuntimeConfig = {
  serviceUrl: "https://docling.example.com/convert",
  apiKey: null,
  timeoutMs: 120_000,
  maxRetries: 1,
  allowPrivateNetwork: false,
  trustedPrivateHosts: [],
  fingerprint: "docling-test"
};

const fakeOcrConfig: OcrBackendConfig = {
  serviceUrl: "https://vllm.example.com/v1/chat/completions",
  apiKey: null,
  provider: "vllm",
  model: "ibm-granite/granite-docling-258M",
  modelRevision: "untied",
  preset: "granite_docling",
  timeoutMs: 120_000,
  maxRetries: 1,
  allowPrivateNetwork: false,
  trustedHosts: [],
  fingerprint: "ocr-test"
};

function fastTextPipeline(): ResolvedExtractionPipeline {
  return {
    requestedStrategy: "FAST_TEXT",
    strategy: "FAST_TEXT",
    docling: null,
    ocr: null,
    ocrDowngraded: false
  };
}

function doclingPipeline(withOcr: boolean): ResolvedExtractionPipeline {
  return {
    requestedStrategy: withOcr ? "STRUCTURED_WITH_OCR" : "STRUCTURED",
    strategy: withOcr ? "STRUCTURED_WITH_OCR" : "STRUCTURED",
    docling: fakeDoclingConfig,
    ocr: withOcr ? fakeOcrConfig : null,
    ocrDowngraded: false
  };
}

function doclingBlock(
  ord: number,
  text: string,
  overrides: Partial<DoclingBlock> = {}
): DoclingBlock {
  return {
    ord,
    kind: "PARAGRAPH",
    text,
    bbox: null,
    headingLevel: null,
    sectionPath: null,
    tableMeta: null,
    ...overrides
  };
}

function doclingPage(
  pageNumber: number,
  blocks: DoclingBlock[],
  textSource: DoclingPage["textSource"] = blocks.length > 0 ? "DIRECT_TEXT" : "NO_TEXT"
): DoclingPage {
  return { pageNumber, widthPt: 612, heightPt: 792, rotation: 0, textSource, blocks };
}

function doclingResponse(
  pages: DoclingPage[],
  overrides: Partial<DoclingResponse> = {}
): DoclingResponse {
  return {
    protocolVersion: "1",
    parser: { name: "docling", version: "2.157.0", pipeline: "STANDARD" },
    ocr: null,
    pageCount: pages.length,
    pages,
    pageFailures: [],
    warnings: [],
    timings: { convertMs: 12 },
    ...overrides
  };
}
