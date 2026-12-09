import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";

vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env")>();
  return {
    ...actual,
    getS3Config: () => ({
      endpoint: "http://localhost:9000",
      region: "us-east-1",
      accessKeyId: "t3-6-test",
      secretAccessKey: "t3-6-test-secret",
      bucket: "t3-6-test-bucket",
      forcePathStyle: true
    })
  };
});

import {
  activateDocumentVersionIfEligible,
  createDocumentVersionForFile,
  ensureDocument
} from "@paper-viewer/db/document-lifecycle";
import {
  createExtractionRun,
  failExtractionRun,
  markDocumentVersionFailed,
  markDocumentVersionProcessing,
  startExtractionRun,
  succeedExtractionRun
} from "@paper-viewer/db/extraction";
import {
  createChunkSet,
  insertDocumentChunks,
  markChunkSetReady
} from "@paper-viewer/db/chunking";
import { getPaperProcessingStatus } from "@/lib/documents/document-processing-status";
import {
  enqueuePaperFileProcessing,
  reprocessDocument
} from "@/lib/documents/document-lifecycle";
import { resolveExtractionConfigIdentity } from "@/lib/documents/extraction-config";
import {
  findBackfillCandidates,
  runBackfillBatch
} from "@/lib/documents/document-backfill";
import {
  createDocumentChunkTaskHandler,
  createDocumentExtractTaskHandler
} from "@/lib/documents/document-task-handlers";
import type { TaskHandlerContext } from "@/lib/background/handlers";
import type { PageAwareExtraction } from "@/lib/documents/page-extraction";
import type { ResolvedExtractionPipeline } from "@/lib/documents/extraction-strategy";
import { canProcessPaperForUser } from "@/lib/paper-access";
import { deletePaperFileMetadata } from "@/lib/paper-file-deletion";
import { requeueStaleTasks, transitionTask } from "@/lib/background/store";

/**
 * T3-6 database integration tests.
 *
 * Requires a disposable PostgreSQL database with the full migration history.
 * Object storage, Docling, OCR and the embedding provider are not contacted;
 * the lifecycle/status/backfill/authorization invariants are exercised against
 * real PostgreSQL constraints and triggers.
 */
const databaseUrl = process.env.T3_6_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|t3_6/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive T3-6 tests against "${databaseName}": the database name must contain "test" or "t3_6".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("T3_6_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}
if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const runToken = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const collectionToken = runToken.toLowerCase().replace(/[^a-z0-9]/g, "_");
let sequence = 0;
let db: PrismaClient;

type Seeded = {
  ownerId: string;
  adminId: string;
  memberId: string;
  outsiderId: string;
  workspaceId: string;
  outsiderWorkspaceId: string;
  paperId: string;
  paperFileId: string;
  sha256: string;
  documentId: string;
  documentVersionId: string;
};

async function seedWorkspacePaper(options: {
  accessScope?: "WORKSPACE" | "PRIVATE" | "TASK_PARTICIPANTS";
  resourceState?: "ACTIVE" | "ARCHIVED";
  workspaceState?: "visible" | "archived";
  withFile?: boolean;
  withDocument?: boolean;
  sha256?: string;
  objectKeySuffix?: string;
} = {}): Promise<Seeded> {
  sequence += 1;
  const suffix = `${runToken}-${sequence}`;
  const sha256 =
    options.sha256 ?? createHash("sha256").update(`t3-6-bytes-${suffix}`).digest("hex");

  const owner = await db.user.create({
    data: { email: `t36-owner-${suffix}@example.com`, passwordHash: "test" }
  });
  const admin = await db.user.create({
    data: { email: `t36-admin-${suffix}@example.com`, passwordHash: "test" }
  });
  const member = await db.user.create({
    data: { email: `t36-member-${suffix}@example.com`, passwordHash: "test" }
  });
  const outsider = await db.user.create({
    data: { email: `t36-outsider-${suffix}@example.com`, passwordHash: "test" }
  });

  const workspace = await db.workspace.create({
    data: { name: `T3-6 Workspace ${suffix}`, createdById: owner.id }
  });
  const outsiderWorkspace = await db.workspace.create({
    data: { name: `T3-6 Outsider ${suffix}`, createdById: outsider.id }
  });
  await db.workspaceMembership.createMany({
    data: [
      { workspaceId: workspace.id, userId: owner.id, role: "owner" },
      { workspaceId: workspace.id, userId: admin.id, role: "admin" },
      { workspaceId: workspace.id, userId: member.id, role: "member" },
      { workspaceId: outsiderWorkspace.id, userId: outsider.id, role: "owner" }
    ]
  });

  const paper = await db.paper.create({
    data: {
      title: `T3-6 Paper ${suffix}`,
      authors: [],
      source: "test",
      sourceId: `t36-source-${suffix}`
    }
  });
  await db.workspacePaper.create({
    data: {
      workspaceId: workspace.id,
      paperId: paper.id,
      state: options.workspaceState ?? "visible",
      importedById: owner.id
    }
  });
  const resourceOwner = options.accessScope === "PRIVATE" ? member.id : owner.id;
  await db.libraryResource.create({
    data: {
      workspaceId: workspace.id,
      category: "PAPER",
      title: paper.title,
      ownerId: resourceOwner,
      ownerNameSnapshot: "T3-6 owner",
      accessScope: options.accessScope ?? "WORKSPACE",
      state: options.resourceState ?? "ACTIVE",
      archivedAt: options.resourceState === "ARCHIVED" ? new Date() : null,
      paperId: paper.id
    }
  });

  let paperFileId = "";
  if (options.withFile !== false) {
    const file = await db.paperFile.create({
      data: {
        paperId: paper.id,
        ownerWorkspaceId: workspace.id,
        objectKey: `workspaces/${workspace.id}/papers/${paper.id}/files/${options.objectKeySuffix ?? suffix}.pdf`,
        fileName: `paper-${suffix}.pdf`,
        contentType: "application/pdf",
        byteLength: 1024,
        sha256,
        status: "ready"
      }
    });
    paperFileId = file.id;
  }

  let documentId = "";
  let documentVersionId = "";
  if (options.withDocument !== false) {
    const document = await db.document.create({
      data: { workspaceId: workspace.id, paperId: paper.id }
    });
    const version = await db.documentVersion.create({
      data: {
        workspaceId: workspace.id,
        documentId: document.id,
        paperId: paper.id,
        paperFileId,
        version: 1,
        sha256,
        status: "PENDING"
      }
    });
    documentId = document.id;
    documentVersionId = version.id;
  }

  return {
    ownerId: owner.id,
    adminId: admin.id,
    memberId: member.id,
    outsiderId: outsider.id,
    workspaceId: workspace.id,
    outsiderWorkspaceId: outsiderWorkspace.id,
    paperId: paper.id,
    paperFileId,
    sha256,
    documentId,
    documentVersionId
  };
}

async function seedPaperInWorkspace(
  workspaceId: string,
  ownerId: string,
  options: {
    accessScope?: "WORKSPACE" | "PRIVATE" | "TASK_PARTICIPANTS";
    resourceState?: "ACTIVE" | "ARCHIVED";
    withFile?: boolean;
    withDocument?: boolean;
  } = {}
): Promise<{
  paperId: string;
  paperFileId: string;
  sha256: string;
  documentId: string;
  documentVersionId: string;
}> {
  sequence += 1;
  const suffix = `${runToken}-${sequence}`;
  const sha256 = createHash("sha256").update(`t3-6-backfill-${suffix}`).digest("hex");
  const paper = await db.paper.create({
    data: {
      title: `T3-6 Backfill Paper ${suffix}`,
      authors: [],
      source: "test",
      sourceId: `t36-backfill-${suffix}`
    }
  });
  await db.workspacePaper.create({
    data: { workspaceId, paperId: paper.id, state: "visible", importedById: ownerId }
  });
  await db.libraryResource.create({
    data: {
      workspaceId,
      category: "PAPER",
      title: paper.title,
      ownerId,
      ownerNameSnapshot: "T3-6 owner",
      accessScope: options.accessScope ?? "WORKSPACE",
      state: options.resourceState ?? "ACTIVE",
      archivedAt: options.resourceState === "ARCHIVED" ? new Date() : null,
      paperId: paper.id
    }
  });

  let paperFileId = "";
  if (options.withFile !== false) {
    const file = await db.paperFile.create({
      data: {
        paperId: paper.id,
        ownerWorkspaceId: workspaceId,
        objectKey: `workspaces/${workspaceId}/papers/${paper.id}/files/${suffix}.pdf`,
        fileName: `backfill-${suffix}.pdf`,
        contentType: "application/pdf",
        byteLength: 1024,
        sha256,
        status: "ready"
      }
    });
    paperFileId = file.id;
  }

  let documentId = "";
  let documentVersionId = "";
  if (options.withDocument) {
    const document = await db.document.create({
      data: { workspaceId, paperId: paper.id }
    });
    const version = await db.documentVersion.create({
      data: {
        workspaceId,
        documentId: document.id,
        paperId: paper.id,
        paperFileId,
        version: 1,
        sha256,
        status: "PENDING"
      }
    });
    documentId = document.id;
    documentVersionId = version.id;
  }

  return { paperId: paper.id, paperFileId, sha256, documentId, documentVersionId };
}

async function seedReadyGeneration(seeded: Seeded, configHash = resolveExtractionConfigIdentity().configHash) {
  const createdRun = await createExtractionRun(db, {
    workspaceId: seeded.workspaceId,
    documentVersionId: seeded.documentVersionId,
    kind: "extract",
    engine: "unpdf",
    engineVersion: "1.6.2",
    configHash
  });
  await startExtractionRun(db, {
    workspaceId: seeded.workspaceId,
    extractionRunId: createdRun.id
  });
  const page = await db.extractedPage.create({
    data: {
      workspaceId: seeded.workspaceId,
      extractionRunId: createdRun.id,
      pageNumber: 1,
      widthPt: 612,
      heightPt: 792,
      text: "Hello canonical text",
      textSha256: createHash("sha256").update("Hello canonical text").digest("hex"),
      textSource: "DIRECT_TEXT"
    }
  });
  await db.extractionBlock.create({
    data: {
      workspaceId: seeded.workspaceId,
      extractionRunId: createdRun.id,
      pageId: page.id,
      ord: 0,
      kind: "PARAGRAPH",
      text: "Hello canonical text",
      charStart: 0,
      charEnd: 20
    }
  });
  await succeedExtractionRun(db, {
    workspaceId: seeded.workspaceId,
    extractionRunId: createdRun.id
  });
  const run = await db.extractionRun.findUniqueOrThrow({ where: { id: createdRun.id } });
  const chunkSet = await createChunkSet(db, {
    workspaceId: seeded.workspaceId,
    documentVersionId: seeded.documentVersionId,
    extractionRunId: run.id,
    chunkerVersion: "t3-3",
    configHash: "t3-6-chunk-config"
  });
  await insertDocumentChunks(db, {
    workspaceId: seeded.workspaceId,
    chunkSetId: chunkSet.id,
    chunks: [
      {
        text: "Hello canonical text",
        pageId: page.id,
        pageNumber: 1,
        endPage: 1,
        blockKind: "PARAGRAPH",
        sectionPath: null,
        bbox: null,
        charStart: 0,
        charEnd: 20,
        tokenCount: 3,
        ord: 0,
        chunkKey: `t3-6-chunk-${run.id}`
      }
    ]
  });
  await markChunkSetReady(db, {
    workspaceId: seeded.workspaceId,
    chunkSetId: chunkSet.id
  });
  await db.documentVersion.update({
    where: { id: seeded.documentVersionId },
    data: {
      status: "READY",
      activeExtractionRunId: run.id,
      activeChunkSetId: chunkSet.id,
      pageCount: 1,
      extractor: "unpdf@1.6.2"
    }
  });
  return { run, chunkSet, page };
}

async function seedSucceededRunOnly(seeded: Seeded) {
  const createdRun = await createExtractionRun(db, {
    workspaceId: seeded.workspaceId,
    documentVersionId: seeded.documentVersionId,
    kind: "extract",
    engine: "unpdf",
    engineVersion: "1.6.2",
    configHash: "t3-6-run-only"
  });
  await startExtractionRun(db, {
    workspaceId: seeded.workspaceId,
    extractionRunId: createdRun.id
  });
  const page = await db.extractedPage.create({
    data: {
      workspaceId: seeded.workspaceId,
      extractionRunId: createdRun.id,
      pageNumber: 1,
      widthPt: 612,
      heightPt: 792,
      text: "Run only page",
      textSha256: createHash("sha256").update("Run only page").digest("hex"),
      textSource: "DIRECT_TEXT"
    }
  });
  await succeedExtractionRun(db, {
    workspaceId: seeded.workspaceId,
    extractionRunId: createdRun.id
  });
  return { run: await db.extractionRun.findUniqueOrThrow({ where: { id: createdRun.id } }), page };
}

function taskContext(task: {
  id: string;
  type: string;
  payload: unknown;
  createdById?: string;
}): TaskHandlerContext {
  return {
    taskId: task.id,
    workspaceId: "",
    type: task.type,
    payload: task.payload as Record<string, unknown>,
    ...(task.createdById ? { createdById: task.createdById } : {}),
    reportProgress: async () => undefined
  };
}

function fastTextPipeline(): ResolvedExtractionPipeline {
  return {
    requestedStrategy: "FAST_TEXT",
    strategy: "FAST_TEXT",
    docling: null,
    ocr: null,
    ocrDowngraded: false
  };
}

function syntheticExtraction(): PageAwareExtraction {
  const text = "Canonical T3-6 integration page";
  return {
    pageCount: 1,
    pages: [
      {
        pageNumber: 1,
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
            ord: 0,
            kind: "PARAGRAPH",
            text,
            bbox: null,
            charStart: 0,
            charEnd: text.length,
            sectionPath: null,
            headingLevel: null,
            tableMeta: null
          }
        ]
      }
    ],
    engine: "unpdf",
    engineVersion: "1.6.2",
    strategy: "FAST_TEXT"
  };
}

beforeAll(async () => {
  if (!databaseUrl) return;
  process.env.AUTH_SECRET = process.env.AUTH_SECRET ?? "t3-6-test-auth-secret-000000";
  process.env.INGEST_API_KEY = process.env.INGEST_API_KEY ?? "t3-6-test-ingest-key-0000";
  db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  await db.$connect();
});

afterAll(async () => {
  if (!databaseUrl) return;
  await db.$disconnect();
});

describeDb("T3-6 canonical DocumentVersion allocation", () => {
  it("is idempotent for the same Document/bytes and allocates distinct versions for new bytes", async () => {
    const seeded = await seedWorkspacePaper({ withDocument: false, withFile: false });
    const file1 = await db.paperFile.create({
      data: {
        paperId: seeded.paperId,
        ownerWorkspaceId: seeded.workspaceId,
        objectKey: `workspaces/${seeded.workspaceId}/papers/${seeded.paperId}/files/a-${runToken}.pdf`,
        fileName: "a.pdf",
        contentType: "application/pdf",
        byteLength: 10,
        sha256: "sha-a",
        status: "ready"
      }
    });
    const file2 = await db.paperFile.create({
      data: {
        paperId: seeded.paperId,
        ownerWorkspaceId: seeded.workspaceId,
        objectKey: `workspaces/${seeded.workspaceId}/papers/${seeded.paperId}/files/b-${runToken}.pdf`,
        fileName: "b.pdf",
        contentType: "application/pdf",
        byteLength: 11,
        sha256: "sha-b",
        status: "ready"
      }
    });

    const ensured = await ensureDocument(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId
    });
    expect(ensured.created).toBe(true);

    const first = await createDocumentVersionForFile(db, {
      workspaceId: seeded.workspaceId,
      documentId: ensured.document.id,
      paperId: seeded.paperId,
      paperFileId: file1.id,
      sha256: file1.sha256
    });
    const duplicate = await createDocumentVersionForFile(db, {
      workspaceId: seeded.workspaceId,
      documentId: ensured.document.id,
      paperId: seeded.paperId,
      paperFileId: file1.id,
      sha256: file1.sha256
    });
    const second = await createDocumentVersionForFile(db, {
      workspaceId: seeded.workspaceId,
      documentId: ensured.document.id,
      paperId: seeded.paperId,
      paperFileId: file2.id,
      sha256: file2.sha256
    });

    expect(first.created).toBe(true);
    expect(duplicate.created).toBe(false);
    expect(duplicate.version.id).toBe(first.version.id);
    expect(first.version.version).toBe(1);
    expect(second.version.version).toBe(2);
  });

  it("deduplicates concurrent uploads of the same immutable bytes", async () => {
    const seeded = await seedWorkspacePaper({ withDocument: false, withFile: false });
    const ensured = await ensureDocument(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId
    });
    const [fileA, fileB] = await Promise.all([
      db.paperFile.create({
        data: {
          paperId: seeded.paperId,
          ownerWorkspaceId: seeded.workspaceId,
          objectKey: `workspaces/${seeded.workspaceId}/papers/${seeded.paperId}/files/same-a-${runToken}.pdf`,
          fileName: "same-a.pdf",
          contentType: "application/pdf",
          byteLength: 10,
          sha256: `sha-same-${runToken}`,
          status: "ready"
        }
      }),
      db.paperFile.create({
        data: {
          paperId: seeded.paperId,
          ownerWorkspaceId: seeded.workspaceId,
          objectKey: `workspaces/${seeded.workspaceId}/papers/${seeded.paperId}/files/same-b-${runToken}.pdf`,
          fileName: "same-b.pdf",
          contentType: "application/pdf",
          byteLength: 10,
          sha256: `sha-same-${runToken}`,
          status: "ready"
        }
      })
    ]);

    const [first, second] = await Promise.all([
      createDocumentVersionForFile(db, {
        workspaceId: seeded.workspaceId,
        documentId: ensured.document.id,
        paperId: seeded.paperId,
        paperFileId: fileA.id,
        sha256: fileA.sha256
      }),
      createDocumentVersionForFile(db, {
        workspaceId: seeded.workspaceId,
        documentId: ensured.document.id,
        paperId: seeded.paperId,
        paperFileId: fileB.id,
        sha256: fileB.sha256
      })
    ]);
    expect(first.version.id).toBe(second.version.id);
    expect(
      await db.documentVersion.count({
        where: { workspaceId: seeded.workspaceId, documentId: ensured.document.id }
      })
    ).toBe(1);
  });

  it("keeps version numbers unique under concurrent allocation", async () => {
    const seeded = await seedWorkspacePaper({ withDocument: false, withFile: false });
    const ensured = await ensureDocument(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId
    });
    const files = await Promise.all(
      [0, 1, 2, 3].map((index) =>
        db.paperFile.create({
          data: {
            paperId: seeded.paperId,
            ownerWorkspaceId: seeded.workspaceId,
            objectKey: `workspaces/${seeded.workspaceId}/papers/${seeded.paperId}/files/c-${runToken}-${index}.pdf`,
            fileName: `c-${index}.pdf`,
            contentType: "application/pdf",
            byteLength: 10 + index,
            sha256: `sha-concurrent-${runToken}-${index}`,
            status: "ready"
          }
        })
      )
    );

    const results = await Promise.all(
      files.map((file) =>
        createDocumentVersionForFile(db, {
          workspaceId: seeded.workspaceId,
          documentId: ensured.document.id,
          paperId: seeded.paperId,
          paperFileId: file.id,
          sha256: file.sha256
        })
      )
    );
    expect(new Set(results.map((result) => result.version.version)).size).toBe(4);
  });
});

describeDb("T3-6 end-to-end lifecycle integration", () => {
  it("uploads through the canonical service, processes, and activates exactly one current version", async () => {
    const seeded = await seedWorkspacePaper({ withDocument: false, withFile: false });
    const bytes = new TextEncoder().encode("%PDF-1.4 synthetic canonical bytes");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const file = await db.paperFile.create({
      data: {
        paperId: seeded.paperId,
        ownerWorkspaceId: seeded.workspaceId,
        objectKey: `workspaces/${seeded.workspaceId}/papers/${seeded.paperId}/files/e2e-${runToken}.pdf`,
        fileName: "e2e.pdf",
        contentType: "application/pdf",
        byteLength: bytes.byteLength,
        sha256,
        status: "ready"
      }
    });

    const enqueued = await enqueuePaperFileProcessing(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId,
      paperFileId: file.id,
      createdById: seeded.ownerId
    });
    expect(enqueued.state).toBe("QUEUED");
    expect(enqueued.versionCreated).toBe(true);
    expect(enqueued.taskId).not.toBeNull();

    const extractTask = await db.backgroundTask.findUniqueOrThrow({
      where: { id: enqueued.taskId! }
    });
    const extractHandler = createDocumentExtractTaskHandler({
      db,
      resolvePipeline: fastTextPipeline,
      extract: async () => syntheticExtraction(),
      readPinnedPdf: async () => ({
        bytes,
        sha256,
        byteLength: bytes.byteLength
      })
    });
    const extractResult = await extractHandler({
      ...taskContext(extractTask),
      workspaceId: seeded.workspaceId
    });
    expect(extractResult.outcome).toBe("EXTRACTED");

    const chunkTask = await db.backgroundTask.findFirstOrThrow({
      where: {
        workspaceId: seeded.workspaceId,
        type: "document.chunk"
      }
    });
    const chunkHandler = createDocumentChunkTaskHandler({ db });
    const chunkResult = await chunkHandler({
      ...taskContext(chunkTask),
      workspaceId: seeded.workspaceId
    });
    expect(chunkResult.outcome).toBe("CHUNKS_ACTIVATED");
    expect(chunkResult.currentVersionActivated).toBe(true);

    const document = await db.document.findUniqueOrThrow({
      where: { id: enqueued.documentId! }
    });
    const version = await db.documentVersion.findUniqueOrThrow({
      where: { id: enqueued.documentVersionId! }
    });
    expect(version.status).toBe("READY");
    expect(version.activeExtractionRunId).not.toBeNull();
    expect(version.activeChunkSetId).not.toBeNull();
    expect(document.currentVersionId).toBe(version.id);

    await db.backgroundTask.update({
      where: { id: extractTask.id },
      data: { status: "COMPLETED", finishedAt: new Date() }
    });
    await db.backgroundTask.update({
      where: { id: chunkTask.id },
      data: { status: "COMPLETED", finishedAt: new Date() }
    });

    const status = await getPaperProcessingStatus(
      { workspaceId: seeded.workspaceId, paperId: seeded.paperId },
      db
    );
    expect(status.state).toBe("READY");
    expect(status.usable).toBe(true);
    expect(status.currentVersion?.id).toBe(version.id);
  });
});

describeDb("T3-6 monotonic current-version activation", () => {
  it("requires READY with an active SUCCEEDED run and a READY active chunk set", async () => {
    const seeded = await seedWorkspacePaper();
    const readyWithoutRun = await activateDocumentVersionIfEligible(db, {
      workspaceId: seeded.workspaceId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });
    expect(readyWithoutRun.activated).toBe(false);
    if (!readyWithoutRun.activated) expect(readyWithoutRun.reason).toBe("NOT_READY");

    await db.documentVersion.update({
      where: { id: seeded.documentVersionId },
      data: { status: "READY" }
    });
    const noRun = await activateDocumentVersionIfEligible(db, {
      workspaceId: seeded.workspaceId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });
    expect(noRun.activated).toBe(false);
    if (!noRun.activated) expect(noRun.reason).toBe("NO_ACTIVE_EXTRACTION_RUN");

    const run = (await seedSucceededRunOnly(seeded)).run;
    await db.documentVersion.update({
      where: { id: seeded.documentVersionId },
      data: { activeExtractionRunId: run.id }
    });
    const noChunkSet = await activateDocumentVersionIfEligible(db, {
      workspaceId: seeded.workspaceId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });
    expect(noChunkSet.activated).toBe(false);
    if (!noChunkSet.activated) expect(noChunkSet.reason).toBe("NO_ACTIVE_CHUNK_SET");

    const document = await db.document.findUniqueOrThrow({ where: { id: seeded.documentId } });
    expect(document.currentVersionId).toBeNull();
  });

  it("never lets a failed new version displace the usable current version", async () => {
    const seeded = await seedWorkspacePaper();
    await seedReadyGeneration(seeded);
    const first = await activateDocumentVersionIfEligible(db, {
      workspaceId: seeded.workspaceId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });
    expect(first.activated).toBe(true);

    const secondFile = await db.paperFile.create({
      data: {
        paperId: seeded.paperId,
        ownerWorkspaceId: seeded.workspaceId,
        objectKey: `workspaces/${seeded.workspaceId}/papers/${seeded.paperId}/files/v2-${runToken}.pdf`,
        fileName: "v2.pdf",
        contentType: "application/pdf",
        byteLength: 12,
        sha256: `sha-v2-${runToken}`,
        status: "ready"
      }
    });
    const second = await createDocumentVersionForFile(db, {
      workspaceId: seeded.workspaceId,
      documentId: seeded.documentId,
      paperId: seeded.paperId,
      paperFileId: secondFile.id,
      sha256: secondFile.sha256
    });
    await db.documentVersion.update({
      where: { id: second.version.id },
      data: { status: "FAILED" }
    });

    const failedActivation = await activateDocumentVersionIfEligible(db, {
      workspaceId: seeded.workspaceId,
      documentId: seeded.documentId,
      documentVersionId: second.version.id
    });
    expect(failedActivation.activated).toBe(false);

    const document = await db.document.findUniqueOrThrow({ where: { id: seeded.documentId } });
    expect(document.currentVersionId).toBe(seeded.documentVersionId);
  });

  it("is monotonic: a delayed older activation cannot replace a newer current version", async () => {
    const seeded = await seedWorkspacePaper();
    await seedReadyGeneration(seeded);

    const secondFile = await db.paperFile.create({
      data: {
        paperId: seeded.paperId,
        ownerWorkspaceId: seeded.workspaceId,
        objectKey: `workspaces/${seeded.workspaceId}/papers/${seeded.paperId}/files/v2b-${runToken}.pdf`,
        fileName: "v2b.pdf",
        contentType: "application/pdf",
        byteLength: 13,
        sha256: `sha-v2b-${runToken}`,
        status: "ready"
      }
    });
    const second = await createDocumentVersionForFile(db, {
      workspaceId: seeded.workspaceId,
      documentId: seeded.documentId,
      paperId: seeded.paperId,
      paperFileId: secondFile.id,
      sha256: secondFile.sha256
    });
    await seedReadyGeneration({
      ...seeded,
      documentVersionId: second.version.id
    });

    const secondActivation = await activateDocumentVersionIfEligible(db, {
      workspaceId: seeded.workspaceId,
      documentId: seeded.documentId,
      documentVersionId: second.version.id
    });
    expect(secondActivation.activated).toBe(true);

    const lateFirst = await activateDocumentVersionIfEligible(db, {
      workspaceId: seeded.workspaceId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });
    expect(lateFirst.activated).toBe(false);
    if (!lateFirst.activated) expect(lateFirst.reason).toBe("NOT_NEWER");

    const document = await db.document.findUniqueOrThrow({ where: { id: seeded.documentId } });
    expect(document.currentVersionId).toBe(second.version.id);
  });

  it("does not let embedding generation failure block activation", async () => {
    const seeded = await seedWorkspacePaper();
    const generation = await seedReadyGeneration(seeded);
    const embeddingGeneration = await db.embeddingGeneration.create({
      data: {
        workspaceId: seeded.workspaceId,
        documentId: seeded.documentId,
        documentVersionId: seeded.documentVersionId,
        extractionRunId: generation.run.id,
        chunkSetId: generation.chunkSet.id,
        provider: "test",
        model: "test",
        modelRevision: "1",
        dimensions: 3,
        distanceMetric: "Cosine",
        normalization: "none",
        representationType: "chunk",
        configFingerprint: `sha256:${"a".repeat(32)}`,
        collectionName: `t3_6_${collectionToken}`,
        status: "PENDING",
        expectedChunkCount: 1
      }
    });
    await db.embeddingGeneration.update({
      where: { id: embeddingGeneration.id },
      data: { status: "FAILED", error: "synthetic embedding failure" }
    });

    const activated = await activateDocumentVersionIfEligible(db, {
      workspaceId: seeded.workspaceId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });
    expect(activated.activated).toBe(true);
  });
});

describeDb("T3-6 reprocessing", () => {
  it("is an idempotent no-op for the same bytes/configuration and forces a new task only when asked", async () => {
    const seeded = await seedWorkspacePaper();
    await seedReadyGeneration(seeded);
    await activateDocumentVersionIfEligible(db, {
      workspaceId: seeded.workspaceId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });

    const noop = await reprocessDocument(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId,
      userId: seeded.ownerId,
      force: false
    });
    expect(noop.state).toBe("NOOP");
    expect(
      await db.backgroundTask.count({ where: { workspaceId: seeded.workspaceId } })
    ).toBe(0);

    const forced = await reprocessDocument(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId,
      userId: seeded.ownerId,
      force: true,
      requestId: `force-${runToken}`
    });
    expect(forced.state).toBe("QUEUED");
    expect(forced.taskId).not.toBeNull();
    expect(
      await db.backgroundTask.count({ where: { workspaceId: seeded.workspaceId } })
    ).toBe(1);
  });

  it("creates a new run when the extraction configuration changed", async () => {
    const seeded = await seedWorkspacePaper();
    await seedReadyGeneration(seeded, "old-config-hash");
    await activateDocumentVersionIfEligible(db, {
      workspaceId: seeded.workspaceId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });

    const result = await reprocessDocument(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId,
      userId: seeded.ownerId,
      force: false
    });
    expect(result.state).toBe("QUEUED");
    expect(result.configHash).toBe(resolveExtractionConfigIdentity().configHash);
  });

  it("deduplicates concurrent explicit reprocess requests and never destroys the active generation", async () => {
    const seeded = await seedWorkspacePaper();
    const generation = await seedReadyGeneration(seeded);
    await activateDocumentVersionIfEligible(db, {
      workspaceId: seeded.workspaceId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });

    const [first, second] = await Promise.all([
      reprocessDocument(db, {
        workspaceId: seeded.workspaceId,
        paperId: seeded.paperId,
        userId: seeded.ownerId,
        force: true,
        requestId: `same-${runToken}`
      }),
      reprocessDocument(db, {
        workspaceId: seeded.workspaceId,
        paperId: seeded.paperId,
        userId: seeded.ownerId,
        force: true,
        requestId: `same-${runToken}`
      })
    ]);
    expect(first.state).toBe("QUEUED");
    expect(second.state).toBe("QUEUED");
    expect(first.taskId).toBe(second.taskId);
    expect(
      await db.backgroundTask.count({ where: { workspaceId: seeded.workspaceId } })
    ).toBe(1);

    const version = await db.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(version.status).toBe("READY");
    expect(version.activeExtractionRunId).toBe(generation.run.id);
    expect(version.activeChunkSetId).toBe(generation.chunkSet.id);
    expect(
      await db.chunkSet.count({
        where: { workspaceId: seeded.workspaceId, documentVersionId: seeded.documentVersionId }
      })
    ).toBe(1);
  });

  it("permits reprocessing a NO_EXTRACTABLE_TEXT version without making it current", async () => {
    const seeded = await seedWorkspacePaper();
    await seedReadyGeneration(seeded);
    await db.documentVersion.update({
      where: { id: seeded.documentVersionId },
      data: { status: "NO_EXTRACTABLE_TEXT" }
    });

    const result = await reprocessDocument(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId,
      userId: seeded.ownerId,
      force: false
    });
    expect(result.state).toBe("QUEUED");

    const document = await db.document.findUniqueOrThrow({ where: { id: seeded.documentId } });
    expect(document.currentVersionId).toBeNull();
  });

  it("creates a new retry task after a failed task that never produced an ExtractionRun", async () => {
    const seeded = await seedWorkspacePaper();

    const first = await reprocessDocument(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId,
      userId: seeded.ownerId,
      force: false
    });
    expect(first.state).toBe("QUEUED");
    expect(first.taskId).not.toBeNull();

    await db.backgroundTask.update({
      where: { id: first.taskId! },
      data: { status: "FAILED", lastError: "chain verification failed" }
    });

    const second = await reprocessDocument(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId,
      userId: seeded.ownerId,
      force: false
    });
    expect(second.state).toBe("QUEUED");
    expect(second.taskId).not.toBeNull();
    expect(second.taskId).not.toBe(first.taskId);
    expect(
      await db.backgroundTask.count({
        where: { workspaceId: seeded.workspaceId, type: "document.extract" }
      })
    ).toBe(2);
  });

  it("keeps historical ExtractionRuns and ChunkSets after a forced reprocess", async () => {
    const seeded = await seedWorkspacePaper();
    const generation = await seedReadyGeneration(seeded);
    await activateDocumentVersionIfEligible(db, {
      workspaceId: seeded.workspaceId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });
    await reprocessDocument(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId,
      userId: seeded.ownerId,
      force: true,
      requestId: `history-${runToken}`
    });

    expect(
      await db.extractionRun.count({
        where: { workspaceId: seeded.workspaceId, id: generation.run.id }
      })
    ).toBe(1);
    expect(
      await db.chunkSet.count({
        where: { workspaceId: seeded.workspaceId, id: generation.chunkSet.id }
      })
    ).toBe(1);
    expect(
      await db.documentChunk.count({
        where: { workspaceId: seeded.workspaceId, chunkSetId: generation.chunkSet.id }
      })
    ).toBe(1);
  });
});

describeDb("T3-6 read-only processing status", () => {
  it("reports current/latest/run/chunk-set/task state without mutating or enqueuing", async () => {
    const seeded = await seedWorkspacePaper();
    const generation = await seedReadyGeneration(seeded);
    await activateDocumentVersionIfEligible(db, {
      workspaceId: seeded.workspaceId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });
    await db.backgroundTask.create({
      data: {
        workspaceId: seeded.workspaceId,
        createdById: seeded.ownerId,
        type: "document.extract",
        payload: {
          paperId: seeded.paperId,
          documentId: seeded.documentId,
          documentVersionId: seeded.documentVersionId
        },
        status: "COMPLETED",
        idempotencyKey: `status-task-${runToken}`
      }
    });

    const before = await Promise.all([
      db.document.count({ where: { workspaceId: seeded.workspaceId } }),
      db.documentVersion.count({ where: { workspaceId: seeded.workspaceId } }),
      db.extractionRun.count({ where: { workspaceId: seeded.workspaceId } }),
      db.chunkSet.count({ where: { workspaceId: seeded.workspaceId } }),
      db.backgroundTask.count({ where: { workspaceId: seeded.workspaceId } })
    ]);
    const documentBefore = await db.document.findUniqueOrThrow({ where: { id: seeded.documentId } });
    const versionBefore = await db.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });

    const first = await getPaperProcessingStatus(
      { workspaceId: seeded.workspaceId, paperId: seeded.paperId },
      db
    );
    const second = await getPaperProcessingStatus(
      { workspaceId: seeded.workspaceId, paperId: seeded.paperId },
      db
    );

    expect(first.state).toBe("READY");
    expect(first.usable).toBe(true);
    expect(first.currentVersion?.id).toBe(seeded.documentVersionId);
    expect(first.latestVersion?.id).toBe(seeded.documentVersionId);
    expect(first.latestExtractionRun?.id).toBe(generation.run.id);
    expect(first.activeExtractionRun?.id).toBe(generation.run.id);
    expect(first.activeChunkSet?.id).toBe(generation.chunkSet.id);
    expect(first.latestTask?.id).not.toBeNull();
    expect(second).toEqual(first);

    const after = await Promise.all([
      db.document.count({ where: { workspaceId: seeded.workspaceId } }),
      db.documentVersion.count({ where: { workspaceId: seeded.workspaceId } }),
      db.extractionRun.count({ where: { workspaceId: seeded.workspaceId } }),
      db.chunkSet.count({ where: { workspaceId: seeded.workspaceId } }),
      db.backgroundTask.count({ where: { workspaceId: seeded.workspaceId } })
    ]);
    expect(after).toEqual(before);
    const documentAfter = await db.document.findUniqueOrThrow({ where: { id: seeded.documentId } });
    const versionAfter = await db.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(documentAfter.updatedAt.getTime()).toBe(documentBefore.updatedAt.getTime());
    expect(versionAfter.updatedAt.getTime()).toBe(versionBefore.updatedAt.getTime());
  });

  it("reports extraction and embedding readiness independently", async () => {
    const seeded = await seedWorkspacePaper();
    const generation = await seedReadyGeneration(seeded);
    await activateDocumentVersionIfEligible(db, {
      workspaceId: seeded.workspaceId,
      documentId: seeded.documentId,
      documentVersionId: seeded.documentVersionId
    });
    const embeddingGeneration = await db.embeddingGeneration.create({
      data: {
        workspaceId: seeded.workspaceId,
        documentId: seeded.documentId,
        documentVersionId: seeded.documentVersionId,
        extractionRunId: generation.run.id,
        chunkSetId: generation.chunkSet.id,
        provider: "test",
        model: "test",
        modelRevision: "1",
        dimensions: 3,
        distanceMetric: "Cosine",
        normalization: "none",
        representationType: "chunk",
        configFingerprint: `sha256:${"b".repeat(32)}`,
        collectionName: `t3_6_status_${collectionToken}`,
        status: "PENDING",
        expectedChunkCount: 1
      }
    });
    await db.embeddingGeneration.update({
      where: { id: embeddingGeneration.id },
      data: { status: "SYNC_PENDING" }
    });

    const status = await getPaperProcessingStatus(
      { workspaceId: seeded.workspaceId, paperId: seeded.paperId },
      db
    );
    expect(status.usable).toBe(true);
    expect(status.state).toBe("READY");
    expect(status.embedding?.status).toBe("SYNC_PENDING");
    expect(status.embedding?.current).toBe(false);
  });
});

describeDb("T3-6 bounded lazy backfill", () => {
  it("discovers only visible ACTIVE WORKSPACE resources with an S3 source and no represented version, plus F-02 orphans", async () => {
    const base = await seedWorkspacePaper({ withDocument: false });
    const eligibleA = await seedPaperInWorkspace(base.workspaceId, base.ownerId);
    const eligibleB = await seedPaperInWorkspace(base.workspaceId, base.ownerId);
    const privateResource = await seedPaperInWorkspace(base.workspaceId, base.ownerId, {
      accessScope: "PRIVATE"
    });
    const archivedResource = await seedPaperInWorkspace(base.workspaceId, base.ownerId, {
      resourceState: "ARCHIVED"
    });
    const noFile = await seedPaperInWorkspace(base.workspaceId, base.ownerId, {
      withFile: false
    });
    // A READY version is already represented and must never be re-enqueued.
    const represented = await seedPaperInWorkspace(base.workspaceId, base.ownerId, {
      withDocument: true
    });
    await db.documentVersion.update({
      where: { id: represented.documentVersionId },
      data: { status: "READY" }
    });
    // A PENDING version with no extraction task is the F-02 orphan state and
    // must be discovered so backfill can recover it.
    const orphan = await seedPaperInWorkspace(base.workspaceId, base.ownerId, {
      withDocument: true
    });

    const candidates = await findBackfillCandidates(db, {
      workspaceId: base.workspaceId,
      limit: 25
    });
    const candidatePaperIds = new Set(candidates.map((candidate) => candidate.paperId));
    expect(candidatePaperIds.has(eligibleA.paperId)).toBe(true);
    expect(candidatePaperIds.has(eligibleB.paperId)).toBe(true);
    expect(candidatePaperIds.has(privateResource.paperId)).toBe(false);
    expect(candidatePaperIds.has(archivedResource.paperId)).toBe(false);
    expect(candidatePaperIds.has(noFile.paperId)).toBe(false);
    expect(candidatePaperIds.has(represented.paperId)).toBe(false);
    expect(candidatePaperIds.has(orphan.paperId)).toBe(true);
  });

  it("enforces the batch limit, is idempotent and isolates a failing candidate", async () => {
    const base = await seedWorkspacePaper({ withDocument: false });
    await seedPaperInWorkspace(base.workspaceId, base.ownerId);
    await seedPaperInWorkspace(base.workspaceId, base.ownerId);

    const limited = await findBackfillCandidates(db, {
      workspaceId: base.workspaceId,
      limit: 1
    });
    expect(limited).toHaveLength(1);

    let calls = 0;
    const result = await runBackfillBatch(db, {
      workspaceId: base.workspaceId,
      createdById: base.ownerId,
      limit: 25,
      enqueue: async (database, input) => {
        calls += 1;
        if (calls === 1) {
          throw new Error("synthetic candidate failure");
        }
        return enqueuePaperFileProcessing(database, input);
      }
    });
    expect(result.failed).toBe(1);
    expect(result.enqueued).toBe(2);

    const second = await runBackfillBatch(db, {
      workspaceId: base.workspaceId,
      createdById: base.ownerId,
      limit: 25
    });
    // The previously failed candidate is retried; the two already-enqueued
    // candidates are no longer discovered because their versions exist.
    expect(second.enqueued).toBe(1);
    expect(second.discovered).toBe(1);
    expect(
      await db.backgroundTask.count({
        where: { workspaceId: base.workspaceId, type: "document.extract" }
      })
    ).toBe(3);
  });

  it("does not enter the pipeline for a Blob-only paper without a PaperFile", async () => {
    const seeded = await seedWorkspacePaper({ withDocument: false, withFile: false });
    await db.workspacePaper.update({
      where: { workspaceId_paperId: { workspaceId: seeded.workspaceId, paperId: seeded.paperId } },
      data: { blobUrl: `workspaces/${seeded.workspaceId}/papers/${seeded.paperId}/blob.pdf` }
    });

    const result = await enqueuePaperFileProcessing(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId,
      paperFileId: "missing-paper-file",
      createdById: seeded.ownerId
    });
    expect(result.state).toBe("NO_SOURCE");
    expect(
      await db.document.count({ where: { workspaceId: seeded.workspaceId } })
    ).toBe(0);
  });
});

describeDb("T3-6 storage retention", () => {
  it("fails closed without a READY version when the pinned S3 object is unavailable", async () => {
    const seeded = await seedWorkspacePaper({ withDocument: false, withFile: false });
    const file = await db.paperFile.create({
      data: {
        paperId: seeded.paperId,
        ownerWorkspaceId: seeded.workspaceId,
        objectKey: `workspaces/${seeded.workspaceId}/papers/${seeded.paperId}/files/missing-${runToken}.pdf`,
        fileName: "missing.pdf",
        contentType: "application/pdf",
        byteLength: 1024,
        sha256: `sha-missing-${runToken}`,
        status: "ready"
      }
    });
    const enqueued = await enqueuePaperFileProcessing(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId,
      paperFileId: file.id,
      createdById: seeded.ownerId
    });
    expect(enqueued.state).toBe("QUEUED");

    const task = await db.backgroundTask.findUniqueOrThrow({ where: { id: enqueued.taskId! } });
    const handler = createDocumentExtractTaskHandler({
      db,
      resolvePipeline: fastTextPipeline,
      readPinnedPdf: async () => null
    });
    await expect(
      handler({ ...taskContext(task), workspaceId: seeded.workspaceId })
    ).rejects.toThrow();

    const version = await db.documentVersion.findUniqueOrThrow({
      where: { id: enqueued.documentVersionId! }
    });
    expect(version.status).toBe("FAILED");
    expect(version.activeExtractionRunId).toBeNull();
    expect(version.activeChunkSetId).toBeNull();
    const document = await db.document.findUniqueOrThrow({
      where: { id: enqueued.documentId! }
    });
    expect(document.currentVersionId).toBeNull();
  });

  it("rejects deleting a PaperFile referenced by a retained DocumentVersion", async () => {
    const seeded = await seedWorkspacePaper();
    const file = await db.paperFile.findUniqueOrThrow({ where: { id: seeded.paperFileId } });
    const result = await deletePaperFileMetadata(
      {
        fileId: seeded.paperFileId,
        workspaceId: seeded.workspaceId,
        paperId: seeded.paperId,
        objectKey: file.objectKey
      },
      db
    );
    expect(result.kind).toBe("in_use");
    expect(
      await db.paperFile.count({ where: { id: seeded.paperFileId } })
    ).toBe(1);
  });
});

describeDb("T3-6 PRIVATE/WORKSPACE authorization matrix", () => {
  it("keeps WORKSPACE member read, OWNER/ADMIN reprocess and PRIVATE owner-only distinct", async () => {
    const workspaceResource = await seedWorkspacePaper();
    const privateResource = await seedWorkspacePaper({ accessScope: "PRIVATE" });
    const archivedResource = await seedWorkspacePaper({ resourceState: "ARCHIVED" });

    expect(
      (await canProcessPaperForUser(workspaceResource.memberId, workspaceResource.workspaceId, workspaceResource.paperId, "read", db)).ok
    ).toBe(true);
    expect(
      (await canProcessPaperForUser(workspaceResource.ownerId, workspaceResource.workspaceId, workspaceResource.paperId, "reprocess", db)).ok
    ).toBe(true);
    expect(
      (await canProcessPaperForUser(workspaceResource.adminId, workspaceResource.workspaceId, workspaceResource.paperId, "reprocess", db)).ok
    ).toBe(true);
    const memberReprocess = await canProcessPaperForUser(
      workspaceResource.memberId,
      workspaceResource.workspaceId,
      workspaceResource.paperId,
      "reprocess",
      db
    );
    expect(memberReprocess.ok).toBe(false);
    if (!memberReprocess.ok) expect(memberReprocess.status).toBe(403);

    expect(
      (await canProcessPaperForUser(privateResource.memberId, privateResource.workspaceId, privateResource.paperId, "read", db)).ok
    ).toBe(true);
    expect(
      (await canProcessPaperForUser(privateResource.memberId, privateResource.workspaceId, privateResource.paperId, "reprocess", db)).ok
    ).toBe(true);
    const ownerBypass = await canProcessPaperForUser(
      privateResource.ownerId,
      privateResource.workspaceId,
      privateResource.paperId,
      "read",
      db
    );
    expect(ownerBypass.ok).toBe(false);
    if (!ownerBypass.ok) expect(ownerBypass.status).toBe(404);
    expect(
      (await canProcessPaperForUser(privateResource.adminId, privateResource.workspaceId, privateResource.paperId, "reprocess", db)).ok
    ).toBe(false);

    expect(
      (await canProcessPaperForUser(archivedResource.ownerId, archivedResource.workspaceId, archivedResource.paperId, "read", db)).ok
    ).toBe(true);
    const archivedReprocess = await canProcessPaperForUser(
      archivedResource.ownerId,
      archivedResource.workspaceId,
      archivedResource.paperId,
      "reprocess",
      db
    );
    expect(archivedReprocess.ok).toBe(false);

    const foreign = await canProcessPaperForUser(
      workspaceResource.outsiderId,
      workspaceResource.outsiderWorkspaceId,
      workspaceResource.paperId,
      "read",
      db
    );
    expect(foreign.ok).toBe(false);
    if (!foreign.ok) expect(foreign.status).toBe(404);
  });
});

type OrphanVersion = {
  paperId: string;
  paperFileId: string;
  sha256: string;
  documentId: string;
  documentVersionId: string;
};

/**
 * F-02 fixture — reproduce the exact commit boundary: the DocumentVersion is
 * committed but no extraction BackgroundTask exists.
 */
async function seedOrphanPendingVersion(
  workspaceId: string,
  ownerId: string
): Promise<OrphanVersion> {
  const paper = await seedPaperInWorkspace(workspaceId, ownerId, { withDocument: false });
  const ensured = await ensureDocument(db, { workspaceId, paperId: paper.paperId });
  const version = await createDocumentVersionForFile(db, {
    workspaceId,
    documentId: ensured.document.id,
    paperId: paper.paperId,
    paperFileId: paper.paperFileId,
    sha256: paper.sha256
  });
  return {
    paperId: paper.paperId,
    paperFileId: paper.paperFileId,
    sha256: paper.sha256,
    documentId: ensured.document.id,
    documentVersionId: version.version.id
  };
}

async function seedCurrentReady(seeded: Seeded): Promise<void> {
  await seedReadyGeneration(seeded);
  const activation = await activateDocumentVersionIfEligible(db, {
    workspaceId: seeded.workspaceId,
    documentId: seeded.documentId,
    documentVersionId: seeded.documentVersionId
  });
  expect(activation.activated).toBe(true);
}

async function seedNewerVersionWithTask(
  seeded: Seeded,
  suffix: string
): Promise<{ paperFileId: string; documentVersionId: string; taskId: string }> {
  sequence += 1;
  const unique = `${runToken}-${sequence}`;
  const file = await db.paperFile.create({
    data: {
      paperId: seeded.paperId,
      ownerWorkspaceId: seeded.workspaceId,
      objectKey: `workspaces/${seeded.workspaceId}/papers/${seeded.paperId}/files/${suffix}-${unique}.pdf`,
      fileName: `${suffix}.pdf`,
      contentType: "application/pdf",
      byteLength: 1024,
      sha256: `sha-${suffix}-${unique}`,
      status: "ready"
    }
  });
  const enqueued = await enqueuePaperFileProcessing(db, {
    workspaceId: seeded.workspaceId,
    paperId: seeded.paperId,
    paperFileId: file.id,
    createdById: seeded.ownerId
  });
  expect(enqueued.state).toBe("QUEUED");
  expect(enqueued.documentVersionId).not.toBeNull();
  expect(enqueued.taskId).not.toBeNull();
  return {
    paperFileId: file.id,
    documentVersionId: enqueued.documentVersionId!,
    taskId: enqueued.taskId!
  };
}

function countExtractTasks(workspaceId: string): Promise<number> {
  return db.backgroundTask.count({
    where: { workspaceId, type: "document.extract" }
  });
}

describeDb("T3-6 F-01 current-usability status precedence", () => {
  it("keeps READY while a newer attempt is queued and exposes current/latest separately", async () => {
    const seeded = await seedWorkspacePaper();
    await seedCurrentReady(seeded);
    const newer = await seedNewerVersionWithTask(seeded, "f01-queued");

    const status = await getPaperProcessingStatus(
      { workspaceId: seeded.workspaceId, paperId: seeded.paperId },
      db
    );
    expect(status.state).toBe("READY");
    expect(status.usable).toBe(true);
    expect(status.currentVersion?.id).toBe(seeded.documentVersionId);
    expect(status.latestVersion?.id).toBe(newer.documentVersionId);
    expect(status.latestVersion?.status).toBe("PENDING");
    expect(status.latestTask?.status).toBe("PENDING");
  });

  it("keeps READY while a newer attempt is processing", async () => {
    const seeded = await seedWorkspacePaper();
    await seedCurrentReady(seeded);
    const newer = await seedNewerVersionWithTask(seeded, "f01-processing");
    await markDocumentVersionProcessing(db, {
      workspaceId: seeded.workspaceId,
      documentVersionId: newer.documentVersionId
    });
    await db.backgroundTask.update({
      where: { id: newer.taskId },
      data: { status: "RUNNING" }
    });

    const status = await getPaperProcessingStatus(
      { workspaceId: seeded.workspaceId, paperId: seeded.paperId },
      db
    );
    expect(status.state).toBe("READY");
    expect(status.usable).toBe(true);
    expect(status.currentVersion?.id).toBe(seeded.documentVersionId);
    expect(status.latestVersion?.status).toBe("PROCESSING");
    expect(status.latestTask?.status).toBe("RUNNING");
  });

  it("keeps READY while a newer attempt failed, with the failure visible", async () => {
    const seeded = await seedWorkspacePaper();
    await seedCurrentReady(seeded);
    const newer = await seedNewerVersionWithTask(seeded, "f01-failed");
    const run = await createExtractionRun(db, {
      workspaceId: seeded.workspaceId,
      documentVersionId: newer.documentVersionId,
      kind: "extract",
      engine: "unpdf",
      engineVersion: "1.6.2",
      configHash: "f01-failed-config"
    });
    await startExtractionRun(db, { workspaceId: seeded.workspaceId, extractionRunId: run.id });
    await failExtractionRun(db, {
      workspaceId: seeded.workspaceId,
      extractionRunId: run.id,
      error: new Error("synthetic F-01 failure")
    });
    await markDocumentVersionFailed(db, {
      workspaceId: seeded.workspaceId,
      documentVersionId: newer.documentVersionId
    });
    await db.backgroundTask.update({
      where: { id: newer.taskId },
      data: { status: "FAILED", lastError: "synthetic F-01 failure" }
    });

    const status = await getPaperProcessingStatus(
      { workspaceId: seeded.workspaceId, paperId: seeded.paperId },
      db
    );
    expect(status.state).toBe("READY");
    expect(status.usable).toBe(true);
    expect(status.currentVersion?.id).toBe(seeded.documentVersionId);
    expect(status.latestVersion?.status).toBe("FAILED");
    expect(status.latestExtractionRun?.status).toBe("FAILED");
    expect(status.latestTask?.status).toBe("FAILED");
  });

  it("keeps READY while a newer attempt found no extractable text", async () => {
    const seeded = await seedWorkspacePaper();
    await seedCurrentReady(seeded);
    const newer = await seedNewerVersionWithTask(seeded, "f01-notext");
    await db.documentVersion.update({
      where: { id: newer.documentVersionId },
      data: { status: "NO_EXTRACTABLE_TEXT" }
    });

    const status = await getPaperProcessingStatus(
      { workspaceId: seeded.workspaceId, paperId: seeded.paperId },
      db
    );
    expect(status.state).toBe("READY");
    expect(status.usable).toBe(true);
    expect(status.currentVersion?.id).toBe(seeded.documentVersionId);
    expect(status.latestVersion?.status).toBe("NO_EXTRACTABLE_TEXT");
  });

  it("reports QUEUED when nothing is current and the first attempt is pending", async () => {
    const seeded = await seedWorkspacePaper();
    const enqueued = await enqueuePaperFileProcessing(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId,
      paperFileId: seeded.paperFileId,
      createdById: seeded.ownerId
    });
    expect(enqueued.state).toBe("QUEUED");

    const status = await getPaperProcessingStatus(
      { workspaceId: seeded.workspaceId, paperId: seeded.paperId },
      db
    );
    expect(status.state).toBe("QUEUED");
    expect(status.usable).toBe(false);
    expect(status.currentVersion).toBeNull();
    expect(status.latestVersion?.status).toBe("PENDING");
    expect(status.latestTask?.status).toBe("PENDING");
  });

  it("reports PROCESSING when nothing is current and the first attempt is running", async () => {
    const seeded = await seedWorkspacePaper();
    const enqueued = await enqueuePaperFileProcessing(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId,
      paperFileId: seeded.paperFileId,
      createdById: seeded.ownerId
    });
    await markDocumentVersionProcessing(db, {
      workspaceId: seeded.workspaceId,
      documentVersionId: enqueued.documentVersionId!
    });
    await db.backgroundTask.update({
      where: { id: enqueued.taskId! },
      data: { status: "RUNNING" }
    });

    const status = await getPaperProcessingStatus(
      { workspaceId: seeded.workspaceId, paperId: seeded.paperId },
      db
    );
    expect(status.state).toBe("PROCESSING");
    expect(status.usable).toBe(false);
    expect(status.currentVersion).toBeNull();
    expect(status.latestVersion?.status).toBe("PROCESSING");
  });

  it("reports FAILED when nothing is current and the first attempt failed", async () => {
    const seeded = await seedWorkspacePaper();
    const enqueued = await enqueuePaperFileProcessing(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId,
      paperFileId: seeded.paperFileId,
      createdById: seeded.ownerId
    });
    const run = await createExtractionRun(db, {
      workspaceId: seeded.workspaceId,
      documentVersionId: enqueued.documentVersionId!,
      kind: "extract",
      engine: "unpdf",
      engineVersion: "1.6.2",
      configHash: "f01-first-failed-config"
    });
    await startExtractionRun(db, { workspaceId: seeded.workspaceId, extractionRunId: run.id });
    await failExtractionRun(db, {
      workspaceId: seeded.workspaceId,
      extractionRunId: run.id,
      error: new Error("synthetic first failure")
    });
    await markDocumentVersionFailed(db, {
      workspaceId: seeded.workspaceId,
      documentVersionId: enqueued.documentVersionId!
    });
    await db.backgroundTask.update({
      where: { id: enqueued.taskId! },
      data: { status: "FAILED", lastError: "synthetic first failure" }
    });

    const status = await getPaperProcessingStatus(
      { workspaceId: seeded.workspaceId, paperId: seeded.paperId },
      db
    );
    expect(status.state).toBe("FAILED");
    expect(status.usable).toBe(false);
    expect(status.currentVersion).toBeNull();
    expect(status.latestVersion?.status).toBe("FAILED");
    expect(status.latestExtractionRun?.status).toBe("FAILED");
  });

  it("reflects a newly completed eligible version as READY and current", async () => {
    const seeded = await seedWorkspacePaper();
    await seedCurrentReady(seeded);
    const newer = await seedNewerVersionWithTask(seeded, "f01-completed");
    await seedReadyGeneration(
      { ...seeded, documentVersionId: newer.documentVersionId },
      "f01-completed-config"
    );
    const activation = await activateDocumentVersionIfEligible(db, {
      workspaceId: seeded.workspaceId,
      documentId: seeded.documentId,
      documentVersionId: newer.documentVersionId
    });
    expect(activation.activated).toBe(true);

    const status = await getPaperProcessingStatus(
      { workspaceId: seeded.workspaceId, paperId: seeded.paperId },
      db
    );
    expect(status.state).toBe("READY");
    expect(status.usable).toBe(true);
    expect(status.currentVersion?.id).toBe(newer.documentVersionId);
    expect(status.latestVersion?.id).toBe(newer.documentVersionId);
  });
});

describeDb("T3-6 F-02 orphaned PENDING version recovery", () => {
  it("recovers a PENDING version whose extraction task was never enqueued", async () => {
    const seeded = await seedWorkspacePaper({ withDocument: false, withFile: false });
    const orphan = await seedOrphanPendingVersion(seeded.workspaceId, seeded.ownerId);

    const version = await db.documentVersion.findUniqueOrThrow({
      where: { id: orphan.documentVersionId }
    });
    expect(version.status).toBe("PENDING");
    expect(await countExtractTasks(seeded.workspaceId)).toBe(0);

    const candidates = await findBackfillCandidates(db, {
      workspaceId: seeded.workspaceId,
      limit: 25
    });
    expect(candidates.some((candidate) => candidate.paperId === orphan.paperId)).toBe(true);

    const result = await runBackfillBatch(db, {
      workspaceId: seeded.workspaceId,
      createdById: seeded.ownerId,
      limit: 25
    });
    expect(result.discovered).toBe(1);
    expect(result.enqueued).toBe(1);

    const tasks = await db.backgroundTask.findMany({
      where: { workspaceId: seeded.workspaceId, type: "document.extract" }
    });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]!.status).toBe("PENDING");
    const payload = tasks[0]!.payload as { documentVersionId?: string };
    expect(payload.documentVersionId).toBe(orphan.documentVersionId);

    const after = await db.documentVersion.findUniqueOrThrow({
      where: { id: orphan.documentVersionId }
    });
    expect(after.status).toBe("PENDING");
    const document = await db.document.findUniqueOrThrow({ where: { id: orphan.documentId } });
    expect(document.currentVersionId).toBeNull();
  });

  it("does not duplicate work on repeated orphan recovery", async () => {
    const seeded = await seedWorkspacePaper({ withDocument: false, withFile: false });
    const orphan = await seedOrphanPendingVersion(seeded.workspaceId, seeded.ownerId);

    await runBackfillBatch(db, {
      workspaceId: seeded.workspaceId,
      createdById: seeded.ownerId,
      limit: 25
    });
    const second = await runBackfillBatch(db, {
      workspaceId: seeded.workspaceId,
      createdById: seeded.ownerId,
      limit: 25
    });
    expect(second.enqueued).toBe(0);
    expect(await countExtractTasks(seeded.workspaceId)).toBe(1);
    expect(
      await db.documentVersion.count({
        where: { workspaceId: seeded.workspaceId, documentId: orphan.documentId }
      })
    ).toBe(1);
  });

  it("converges concurrent orphan recovery on one task and one version", async () => {
    const seeded = await seedWorkspacePaper({ withDocument: false, withFile: false });
    const orphan = await seedOrphanPendingVersion(seeded.workspaceId, seeded.ownerId);

    await Promise.all([
      runBackfillBatch(db, {
        workspaceId: seeded.workspaceId,
        createdById: seeded.ownerId,
        limit: 25
      }),
      runBackfillBatch(db, {
        workspaceId: seeded.workspaceId,
        createdById: seeded.ownerId,
        limit: 25
      })
    ]);

    expect(await countExtractTasks(seeded.workspaceId)).toBe(1);
    expect(
      await db.documentVersion.count({
        where: { workspaceId: seeded.workspaceId, documentId: orphan.documentId }
      })
    ).toBe(1);
  });

  it("does not duplicate an existing active extraction task", async () => {
    const seeded = await seedWorkspacePaper({ withDocument: false, withFile: false });
    const orphan = await seedOrphanPendingVersion(seeded.workspaceId, seeded.ownerId);
    const enqueued = await enqueuePaperFileProcessing(db, {
      workspaceId: seeded.workspaceId,
      paperId: orphan.paperId,
      paperFileId: orphan.paperFileId,
      createdById: seeded.ownerId
    });
    expect(enqueued.state).toBe("QUEUED");

    const candidates = await findBackfillCandidates(db, {
      workspaceId: seeded.workspaceId,
      limit: 25
    });
    expect(candidates.some((candidate) => candidate.paperId === orphan.paperId)).toBe(false);
    const result = await runBackfillBatch(db, {
      workspaceId: seeded.workspaceId,
      createdById: seeded.ownerId,
      limit: 25
    });
    expect(result.enqueued).toBe(0);
    expect(await countExtractTasks(seeded.workspaceId)).toBe(1);
  });

  it("leaves a retryable task to the existing queue/retry policy", async () => {
    const seeded = await seedWorkspacePaper({ withDocument: false, withFile: false });
    const orphan = await seedOrphanPendingVersion(seeded.workspaceId, seeded.ownerId);
    const enqueued = await enqueuePaperFileProcessing(db, {
      workspaceId: seeded.workspaceId,
      paperId: orphan.paperId,
      paperFileId: orphan.paperFileId,
      createdById: seeded.ownerId
    });
    await db.backgroundTask.update({
      where: { id: enqueued.taskId! },
      data: { status: "PENDING", runAfter: new Date(Date.now() + 3_600_000) }
    });

    const candidates = await findBackfillCandidates(db, {
      workspaceId: seeded.workspaceId,
      limit: 25
    });
    expect(candidates.some((candidate) => candidate.paperId === orphan.paperId)).toBe(false);
    const result = await runBackfillBatch(db, {
      workspaceId: seeded.workspaceId,
      createdById: seeded.ownerId,
      limit: 25
    });
    expect(result.enqueued).toBe(0);
    expect(await countExtractTasks(seeded.workspaceId)).toBe(1);
  });

  it("does not re-enqueue a completed usable version", async () => {
    const seeded = await seedWorkspacePaper();
    await seedReadyGeneration(seeded);

    const candidates = await findBackfillCandidates(db, {
      workspaceId: seeded.workspaceId,
      limit: 25
    });
    expect(candidates.some((candidate) => candidate.paperId === seeded.paperId)).toBe(false);
    const result = await runBackfillBatch(db, {
      workspaceId: seeded.workspaceId,
      createdById: seeded.ownerId,
      limit: 25
    });
    expect(result.enqueued).toBe(0);
  });

  it("does not loop on a terminal failed task and keeps reprocess as the recovery path", async () => {
    const seeded = await seedWorkspacePaper({ withDocument: false, withFile: false });
    const orphan = await seedOrphanPendingVersion(seeded.workspaceId, seeded.ownerId);
    const failedTask = await db.backgroundTask.create({
      data: {
        workspaceId: seeded.workspaceId,
        createdById: seeded.ownerId,
        type: "document.extract",
        payload: {
          paperId: orphan.paperId,
          documentId: orphan.documentId,
          documentVersionId: orphan.documentVersionId
        },
        status: "FAILED",
        attempts: 3,
        maxAttempts: 3,
        idempotencyKey: `f02-terminal-${orphan.documentVersionId}`,
        lastError: "synthetic terminal failure"
      }
    });

    const candidates = await findBackfillCandidates(db, {
      workspaceId: seeded.workspaceId,
      limit: 25
    });
    expect(candidates.some((candidate) => candidate.paperId === orphan.paperId)).toBe(false);
    const backfill = await runBackfillBatch(db, {
      workspaceId: seeded.workspaceId,
      createdById: seeded.ownerId,
      limit: 25
    });
    expect(backfill.enqueued).toBe(0);
    expect(await countExtractTasks(seeded.workspaceId)).toBe(1);

    const reprocessed = await reprocessDocument(db, {
      workspaceId: seeded.workspaceId,
      paperId: orphan.paperId,
      userId: seeded.ownerId,
      force: false
    });
    expect(reprocessed.state).toBe("QUEUED");
    expect(reprocessed.taskId).not.toBe(failedTask.id);
    expect(await countExtractTasks(seeded.workspaceId)).toBe(2);
  });

  it("does not repeatedly enqueue a NO_EXTRACTABLE_TEXT version", async () => {
    const seeded = await seedWorkspacePaper();
    await db.documentVersion.update({
      where: { id: seeded.documentVersionId },
      data: { status: "NO_EXTRACTABLE_TEXT" }
    });

    const candidates = await findBackfillCandidates(db, {
      workspaceId: seeded.workspaceId,
      limit: 25
    });
    expect(candidates.some((candidate) => candidate.paperId === seeded.paperId)).toBe(false);
    const first = await runBackfillBatch(db, {
      workspaceId: seeded.workspaceId,
      createdById: seeded.ownerId,
      limit: 25
    });
    const second = await runBackfillBatch(db, {
      workspaceId: seeded.workspaceId,
      createdById: seeded.ownerId,
      limit: 25
    });
    expect(first.enqueued).toBe(0);
    expect(second.enqueued).toBe(0);
    expect(await countExtractTasks(seeded.workspaceId)).toBe(0);
  });

  it("converges a user reprocess racing with orphan recovery on one task", async () => {
    const seeded = await seedWorkspacePaper({ withDocument: false, withFile: false });
    const orphan = await seedOrphanPendingVersion(seeded.workspaceId, seeded.ownerId);

    const [, reprocessed] = await Promise.all([
      runBackfillBatch(db, {
        workspaceId: seeded.workspaceId,
        createdById: seeded.ownerId,
        limit: 25
      }),
      reprocessDocument(db, {
        workspaceId: seeded.workspaceId,
        paperId: orphan.paperId,
        userId: seeded.ownerId,
        force: false
      })
    ]);

    expect(["QUEUED", "IN_PROGRESS"]).toContain(reprocessed.state);
    expect(await countExtractTasks(seeded.workspaceId)).toBe(1);
    expect(
      await db.documentVersion.count({
        where: { workspaceId: seeded.workspaceId, documentId: orphan.documentId }
      })
    ).toBe(1);
  });

  it("does not recover a foreign Workspace's orphan", async () => {
    const a = await seedWorkspacePaper({ withDocument: false, withFile: false });
    const orphan = await seedOrphanPendingVersion(a.workspaceId, a.ownerId);
    const b = await seedWorkspacePaper({ withDocument: false, withFile: false });

    const candidates = await findBackfillCandidates(db, {
      workspaceId: b.workspaceId,
      limit: 25
    });
    expect(candidates.some((candidate) => candidate.paperId === orphan.paperId)).toBe(false);
    const result = await runBackfillBatch(db, {
      workspaceId: b.workspaceId,
      createdById: b.ownerId,
      limit: 25
    });
    expect(result.enqueued).toBe(0);
    expect(await countExtractTasks(a.workspaceId)).toBe(0);
  });

  it("keeps the 25-candidate bound and makes progress across batches", async () => {
    const base = await seedWorkspacePaper({ withDocument: false, withFile: false });
    for (let index = 0; index < 26; index += 1) {
      await seedOrphanPendingVersion(base.workspaceId, base.ownerId);
    }

    const firstCandidates = await findBackfillCandidates(db, {
      workspaceId: base.workspaceId,
      limit: 25
    });
    expect(firstCandidates).toHaveLength(25);

    const first = await runBackfillBatch(db, {
      workspaceId: base.workspaceId,
      createdById: base.ownerId,
      limit: 25
    });
    expect(first.discovered).toBe(25);
    expect(first.enqueued).toBe(25);

    const second = await runBackfillBatch(db, {
      workspaceId: base.workspaceId,
      createdById: base.ownerId,
      limit: 25
    });
    expect(second.discovered).toBe(1);
    expect(second.enqueued).toBe(1);
    expect(await countExtractTasks(base.workspaceId)).toBe(26);
  });

  it("isolates a failed orphan recovery and retries it on the next batch", async () => {
    const base = await seedWorkspacePaper({ withDocument: false, withFile: false });
    const orphans: OrphanVersion[] = [];
    for (let index = 0; index < 3; index += 1) {
      orphans.push(await seedOrphanPendingVersion(base.workspaceId, base.ownerId));
    }
    const failingPaperId = orphans[0]!.paperId;

    const first = await runBackfillBatch(db, {
      workspaceId: base.workspaceId,
      createdById: base.ownerId,
      limit: 25,
      enqueue: async (database, input) => {
        if (input.paperId === failingPaperId) {
          throw new Error("synthetic orphan recovery failure");
        }
        return enqueuePaperFileProcessing(database, input);
      }
    });
    expect(first.failed).toBe(1);
    expect(first.enqueued).toBe(2);
    expect(await countExtractTasks(base.workspaceId)).toBe(2);

    const second = await runBackfillBatch(db, {
      workspaceId: base.workspaceId,
      createdById: base.ownerId,
      limit: 25
    });
    expect(second.discovered).toBe(1);
    expect(second.enqueued).toBe(1);
    expect(await countExtractTasks(base.workspaceId)).toBe(3);
  });
});

describeDb("T3-6 R-01 forced reprocess concurrency", () => {
  // The primary invariant for one (workspaceId, documentId, documentVersionId)
  // is at most one active extraction operation at a time. These tests exercise
  // the real advisory-lock transaction, unique constraint and task rows; no
  // mock replaces the database boundary.
  function extractTasks(workspaceId: string) {
    return db.backgroundTask.findMany({
      where: { workspaceId, type: "document.extract" },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }]
    });
  }

  function versionOf(task: { payload: unknown }): string | null {
    const payload = task.payload as { documentVersionId?: string };
    return payload.documentVersionId ?? null;
  }

  it("creates one active task when a forced reprocess races with orphan recovery", async () => {
    const seeded = await seedWorkspacePaper({ withDocument: false, withFile: false });
    const orphan = await seedOrphanPendingVersion(seeded.workspaceId, seeded.ownerId);

    const [, reprocessed] = await Promise.all([
      runBackfillBatch(db, {
        workspaceId: seeded.workspaceId,
        createdById: seeded.ownerId,
        limit: 25
      }),
      reprocessDocument(db, {
        workspaceId: seeded.workspaceId,
        paperId: orphan.paperId,
        userId: seeded.ownerId,
        force: true,
        requestId: "r01-backfill-race"
      })
    ]);

    const tasks = await extractTasks(seeded.workspaceId);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]!.status).toBe("PENDING");
    expect(versionOf(tasks[0]!)).toBe(orphan.documentVersionId);
    expect(["QUEUED", "IN_PROGRESS"]).toContain(reprocessed.state);
    expect(reprocessed.documentVersionId).toBe(orphan.documentVersionId);
    expect(
      await db.documentVersion.count({
        where: { workspaceId: seeded.workspaceId, documentId: orphan.documentId }
      })
    ).toBe(1);
  });

  it("creates one task when two forced reprocess requests race", async () => {
    const seeded = await seedWorkspacePaper();

    const [first, second] = await Promise.all([
      reprocessDocument(db, {
        workspaceId: seeded.workspaceId,
        paperId: seeded.paperId,
        userId: seeded.ownerId,
        force: true,
        requestId: "r01-two-forced-a"
      }),
      reprocessDocument(db, {
        workspaceId: seeded.workspaceId,
        paperId: seeded.paperId,
        userId: seeded.ownerId,
        force: true,
        requestId: "r01-two-forced-b"
      })
    ]);

    expect([first.state, second.state].sort()).toEqual(["IN_PROGRESS", "QUEUED"]);
    const tasks = await extractTasks(seeded.workspaceId);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]!.status).toBe("PENDING");
    expect(versionOf(tasks[0]!)).toBe(seeded.documentVersionId);
  });

  it("creates one task when a forced and a non-forced reprocess race", async () => {
    const seeded = await seedWorkspacePaper();

    const [forced, nonForced] = await Promise.all([
      reprocessDocument(db, {
        workspaceId: seeded.workspaceId,
        paperId: seeded.paperId,
        userId: seeded.ownerId,
        force: true,
        requestId: "r01-forced-vs-nonforced"
      }),
      reprocessDocument(db, {
        workspaceId: seeded.workspaceId,
        paperId: seeded.paperId,
        userId: seeded.ownerId,
        force: false
      })
    ]);

    expect([forced.state, nonForced.state].sort()).toEqual(["IN_PROGRESS", "QUEUED"]);
    const tasks = await extractTasks(seeded.workspaceId);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]!.status).toBe("PENDING");
    expect(versionOf(tasks[0]!)).toBe(seeded.documentVersionId);
  });

  it("reuses an existing active task for a forced reprocess", async () => {
    const seeded = await seedWorkspacePaper();
    const enqueued = await enqueuePaperFileProcessing(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId,
      paperFileId: seeded.paperFileId,
      createdById: seeded.ownerId
    });
    expect(enqueued.state).toBe("QUEUED");

    const reprocessed = await reprocessDocument(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId,
      userId: seeded.ownerId,
      force: true,
      requestId: "r01-existing-active"
    });

    expect(reprocessed.state).toBe("IN_PROGRESS");
    expect(reprocessed.taskId).toBe(enqueued.taskId);
    expect(await countExtractTasks(seeded.workspaceId)).toBe(1);
  });

  it("creates a new forced task after a terminal failure without duplicate active work", async () => {
    const seeded = await seedWorkspacePaper({ withDocument: false, withFile: false });
    const orphan = await seedOrphanPendingVersion(seeded.workspaceId, seeded.ownerId);
    const failed = await db.backgroundTask.create({
      data: {
        workspaceId: seeded.workspaceId,
        createdById: seeded.ownerId,
        type: "document.extract",
        payload: {
          paperId: orphan.paperId,
          documentId: orphan.documentId,
          documentVersionId: orphan.documentVersionId
        },
        status: "FAILED",
        attempts: 3,
        maxAttempts: 3,
        idempotencyKey: `r01-terminal-${orphan.documentVersionId}`,
        lastError: "synthetic terminal failure"
      }
    });

    const reprocessed = await reprocessDocument(db, {
      workspaceId: seeded.workspaceId,
      paperId: orphan.paperId,
      userId: seeded.ownerId,
      force: true,
      requestId: "r01-after-terminal"
    });

    expect(reprocessed.state).toBe("QUEUED");
    expect(reprocessed.taskId).not.toBe(failed.id);
    const tasks = await extractTasks(seeded.workspaceId);
    expect(tasks).toHaveLength(2);
    expect(tasks.filter((task) => task.status === "FAILED")).toHaveLength(1);
    const pending = tasks.filter((task) => task.status === "PENDING");
    expect(pending).toHaveLength(1);
    expect(versionOf(pending[0]!)).toBe(orphan.documentVersionId);
  });

  it("allows a forced reprocess after success without downgrading the current version", async () => {
    const seeded = await seedWorkspacePaper();
    await seedCurrentReady(seeded);
    expect(await countExtractTasks(seeded.workspaceId)).toBe(0);

    const reprocessed = await reprocessDocument(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId,
      userId: seeded.ownerId,
      force: true,
      requestId: "r01-after-success"
    });

    expect(reprocessed.state).toBe("QUEUED");
    expect(reprocessed.documentVersionId).toBe(seeded.documentVersionId);
    expect(reprocessed.versionCreated).toBe(false);
    const tasks = await extractTasks(seeded.workspaceId);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]!.status).toBe("PENDING");

    const version = await db.documentVersion.findUniqueOrThrow({
      where: { id: seeded.documentVersionId }
    });
    expect(version.status).toBe("READY");
    const document = await db.document.findUniqueOrThrow({ where: { id: seeded.documentId } });
    expect(document.currentVersionId).toBe(seeded.documentVersionId);
  });

  it("does not duplicate active work across repeated forced requests", async () => {
    const seeded = await seedWorkspacePaper();

    const first = await reprocessDocument(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId,
      userId: seeded.ownerId,
      force: true,
      requestId: "r01-repeat-1"
    });
    const second = await reprocessDocument(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId,
      userId: seeded.ownerId,
      force: true,
      requestId: "r01-repeat-2"
    });
    const third = await reprocessDocument(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId,
      userId: seeded.ownerId,
      force: true,
      requestId: "r01-repeat-3"
    });

    expect(first.state).toBe("QUEUED");
    expect(second.state).toBe("IN_PROGRESS");
    expect(third.state).toBe("IN_PROGRESS");
    expect(second.taskId).toBe(first.taskId);
    expect(third.taskId).toBe(first.taskId);
    expect(await countExtractTasks(seeded.workspaceId)).toBe(1);
  });

  it("keeps deduplication when a worker claim races a forced reprocess", async () => {
    const seeded = await seedWorkspacePaper();
    const enqueued = await enqueuePaperFileProcessing(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId,
      paperFileId: seeded.paperFileId,
      createdById: seeded.ownerId
    });
    expect(enqueued.state).toBe("QUEUED");
    const task = await db.backgroundTask.findUniqueOrThrow({ where: { id: enqueued.taskId! } });
    const now = new Date();
    const workerId = `r01-claim-${runToken}`;

    const [claimed, reprocessed] = await Promise.all([
      transitionTask(db, task, "RUNNING", {
        attempts: { increment: 1 },
        lockedAt: now,
        lockedBy: workerId,
        startedAt: now
      }),
      reprocessDocument(db, {
        workspaceId: seeded.workspaceId,
        paperId: seeded.paperId,
        userId: seeded.ownerId,
        force: true,
        requestId: "r01-claim-race"
      })
    ]);

    expect(claimed).toBe(true);
    expect(reprocessed.state).toBe("IN_PROGRESS");
    const tasks = await extractTasks(seeded.workspaceId);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]!.id).toBe(enqueued.taskId);
    expect(tasks[0]!.status).toBe("RUNNING");
  });

  it("keeps forced reprocess and backfill recovery isolated across Workspaces", async () => {
    const a = await seedWorkspacePaper({ withDocument: false, withFile: false });
    const orphanA = await seedOrphanPendingVersion(a.workspaceId, a.ownerId);
    const b = await seedWorkspacePaper({ withDocument: false, withFile: false });
    const orphanB = await seedOrphanPendingVersion(b.workspaceId, b.ownerId);

    const [reprocessA, backfillB] = await Promise.all([
      reprocessDocument(db, {
        workspaceId: a.workspaceId,
        paperId: orphanA.paperId,
        userId: a.ownerId,
        force: true,
        requestId: "r01-cross-workspace"
      }),
      runBackfillBatch(db, {
        workspaceId: b.workspaceId,
        createdById: b.ownerId,
        limit: 25
      })
    ]);

    expect(reprocessA.state).toBe("QUEUED");
    expect(backfillB.enqueued).toBe(1);
    const tasksA = await extractTasks(a.workspaceId);
    const tasksB = await extractTasks(b.workspaceId);
    expect(tasksA).toHaveLength(1);
    expect(tasksB).toHaveLength(1);
    expect(versionOf(tasksA[0]!)).toBe(orphanA.documentVersionId);
    expect(versionOf(tasksB[0]!)).toBe(orphanB.documentVersionId);
  });

  it("does not let a settled forced operation block a later forced request", async () => {
    const seeded = await seedWorkspacePaper();
    const first = await reprocessDocument(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId,
      userId: seeded.ownerId,
      force: true,
      requestId: "r01-settled-1"
    });
    expect(first.state).toBe("QUEUED");
    await db.backgroundTask.update({
      where: { id: first.taskId! },
      data: { status: "COMPLETED", finishedAt: new Date() }
    });

    const second = await reprocessDocument(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId,
      userId: seeded.ownerId,
      force: true,
      requestId: "r01-settled-2"
    });

    expect(second.state).toBe("QUEUED");
    expect(second.taskId).not.toBe(first.taskId);
    const tasks = await extractTasks(seeded.workspaceId);
    expect(tasks).toHaveLength(2);
    expect(tasks.filter((task) => task.status === "PENDING")).toHaveLength(1);
  });

  it("preserves a single task when lease recovery races a forced reprocess", async () => {
    const seeded = await seedWorkspacePaper();
    const enqueued = await enqueuePaperFileProcessing(db, {
      workspaceId: seeded.workspaceId,
      paperId: seeded.paperId,
      paperFileId: seeded.paperFileId,
      createdById: seeded.ownerId
    });
    expect(enqueued.state).toBe("QUEUED");
    const lockedAt = new Date(Date.now() - 600_000);
    await db.backgroundTask.update({
      where: { id: enqueued.taskId! },
      data: {
        status: "RUNNING",
        lockedAt,
        lockedBy: "r01-dead-worker",
        startedAt: lockedAt,
        attempts: 1
      }
    });

    const [, batch, reprocessed] = await Promise.all([
      requeueStaleTasks(db, new Date(Date.now() - 300_000)),
      runBackfillBatch(db, {
        workspaceId: seeded.workspaceId,
        createdById: seeded.ownerId,
        limit: 25
      }),
      reprocessDocument(db, {
        workspaceId: seeded.workspaceId,
        paperId: seeded.paperId,
        userId: seeded.ownerId,
        force: true,
        requestId: "r01-lease-race"
      })
    ]);

    expect(batch.enqueued).toBe(0);
    expect(reprocessed.state).toBe("IN_PROGRESS");
    expect(reprocessed.taskId).toBe(enqueued.taskId);
    const tasks = await extractTasks(seeded.workspaceId);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]!.id).toBe(enqueued.taskId);
    expect(["PENDING", "RUNNING"]).toContain(tasks[0]!.status);
  });

  it("creates distinct versions and one task each for concurrent new bytes", async () => {
    const seeded = await seedWorkspacePaper();
    const originalFile = await db.paperFile.findFirstOrThrow({
      where: { paperId: seeded.paperId, ownerWorkspaceId: seeded.workspaceId }
    });
    const secondFile = await db.paperFile.create({
      data: {
        paperId: seeded.paperId,
        ownerWorkspaceId: seeded.workspaceId,
        objectKey: `workspaces/${seeded.workspaceId}/papers/${seeded.paperId}/files/r01-new-${runToken}.pdf`,
        fileName: "r01-new.pdf",
        contentType: "application/pdf",
        byteLength: 2048,
        sha256: `sha-r01-new-${runToken}`,
        status: "ready"
      }
    });

    const [first, second] = await Promise.all([
      enqueuePaperFileProcessing(db, {
        workspaceId: seeded.workspaceId,
        paperId: seeded.paperId,
        paperFileId: originalFile.id,
        createdById: seeded.ownerId
      }),
      enqueuePaperFileProcessing(db, {
        workspaceId: seeded.workspaceId,
        paperId: seeded.paperId,
        paperFileId: secondFile.id,
        createdById: seeded.ownerId
      })
    ]);

    expect(first.state).toBe("QUEUED");
    expect(second.state).toBe("QUEUED");
    expect(first.documentVersionId).not.toBe(second.documentVersionId);

    const versions = await db.documentVersion.findMany({
      where: { workspaceId: seeded.workspaceId, documentId: seeded.documentId },
      orderBy: { version: "asc" }
    });
    expect(versions).toHaveLength(2);
    expect(versions.map((version) => version.version)).toEqual([1, 2]);
    expect(new Set(versions.map((version) => version.sha256)).size).toBe(2);

    const tasks = await extractTasks(seeded.workspaceId);
    expect(tasks).toHaveLength(2);
    expect(new Set(tasks.map(versionOf)).size).toBe(2);
  });

  it("does not enqueue while a READY version is being activated", async () => {
    const seeded = await seedWorkspacePaper();
    await seedCurrentReady(seeded);

    const newerFile = await db.paperFile.create({
      data: {
        paperId: seeded.paperId,
        ownerWorkspaceId: seeded.workspaceId,
        objectKey: `workspaces/${seeded.workspaceId}/papers/${seeded.paperId}/files/r01-activate-${runToken}.pdf`,
        fileName: "r01-activate.pdf",
        contentType: "application/pdf",
        byteLength: 4096,
        sha256: `sha-r01-activate-${runToken}`,
        status: "ready"
      }
    });
    const newerVersion = await createDocumentVersionForFile(db, {
      workspaceId: seeded.workspaceId,
      documentId: seeded.documentId,
      paperId: seeded.paperId,
      paperFileId: newerFile.id,
      sha256: newerFile.sha256
    });
    await seedReadyGeneration({
      ...seeded,
      documentVersionId: newerVersion.version.id
    });

    const [batch, activation] = await Promise.all([
      runBackfillBatch(db, {
        workspaceId: seeded.workspaceId,
        createdById: seeded.ownerId,
        limit: 25
      }),
      activateDocumentVersionIfEligible(db, {
        workspaceId: seeded.workspaceId,
        documentId: seeded.documentId,
        documentVersionId: newerVersion.version.id
      })
    ]);

    expect(batch.enqueued).toBe(0);
    expect(activation.activated).toBe(true);
    const document = await db.document.findUniqueOrThrow({ where: { id: seeded.documentId } });
    expect(document.currentVersionId).toBe(newerVersion.version.id);
    expect(await countExtractTasks(seeded.workspaceId)).toBe(0);
  });
});
