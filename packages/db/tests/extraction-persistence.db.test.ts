import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { truncateDisposableFixture } from "../../../test-support/truncate-fixtures";
import type { ExtractionRun } from "@prisma/client";
import {
  ExtractionConflictError,
  ExtractionIncompleteError,
  ExtractionNotFoundError,
  ExtractionSnapshotImmutableError,
  ExtractionStateError,
  ExtractionVersionStateError,
  activateDocumentVersion,
  activateExtractionRun,
  createExtractedPage,
  createExtractionBlock,
  createExtractionRun,
  createRetryExtractionRun,
  failExtractionRun,
  getActiveExtractionForDocument,
  getActiveExtractionRun,
  getExtractionRunWithContents,
  listExtractedPages,
  listExtractionBlocks,
  listExtractionRuns,
  startExtractionRun,
  succeedExtractionRun
} from "../src/extraction";

/**
 * T3-2 database-invariant tests, including the remediation invariants:
 *   - completed snapshots are immutable against INSERT/UPDATE/DELETE;
 *   - completed run provenance is immutable;
 *   - retry creates a new run and preserves the failed attempt;
 *   - current-version READY is protected in both directions;
 *   - BackgroundTask correlation is database-tenant-scoped;
 *   - successful extraction requires at least one page;
 *   - activation rollback is exercised after the pointer update.
 *
 * They require a real, disposable PostgreSQL database with the full migration
 * history applied. They are skipped unless T3_2_TEST_DATABASE_URL is set.
 */
const databaseUrl = process.env.T3_2_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|t3_2/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive extraction tests against "${databaseName}": the database name must contain "test" or "t3_2".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("T3_2_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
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

async function seedWorkspaceWithDocument(): Promise<SeededDocument> {
  sequence += 1;
  const user = await prisma.user.create({
    data: { email: `t32-user-${sequence}@example.com`, passwordHash: "test" }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `T3-2 Workspace ${sequence}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  const paper = await prisma.paper.create({
    data: {
      title: `T3-2 Paper ${sequence}`,
      authors: [],
      source: "test",
      sourceId: `t32-source-${sequence}`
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
      sha256: `t32-sha256-${sequence}`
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
      sha256: `t32-version-sha-${sequence}`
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

async function createSecondVersion(
  seeded: SeededDocument,
  version = 2
): Promise<{ id: string }> {
  return prisma.documentVersion.create({
    data: {
      workspaceId: seeded.workspaceId,
      documentId: seeded.documentId,
      paperId: seeded.paperId,
      paperFileId: seeded.paperFileId,
      version,
      sha256: `t32-version-sha-${sequence}-${version}`
    }
  });
}

async function createRun(
  seeded: SeededDocument,
  overrides: { engine?: string; engineVersion?: string; idempotencyKey?: string; backgroundTaskId?: string } = {}
) {
  return createExtractionRun(prisma, {
    workspaceId: seeded.workspaceId,
    documentVersionId: seeded.documentVersionId,
    ...(overrides.engine !== undefined ? { engine: overrides.engine } : {}),
    ...(overrides.engineVersion !== undefined ? { engineVersion: overrides.engineVersion } : {}),
    ...(overrides.idempotencyKey !== undefined ? { idempotencyKey: overrides.idempotencyKey } : {}),
    ...(overrides.backgroundTaskId !== undefined ? { backgroundTaskId: overrides.backgroundTaskId } : {})
  });
}

async function startRun(seeded: SeededDocument, extractionRunId: string) {
  return startExtractionRun(prisma, {
    workspaceId: seeded.workspaceId,
    extractionRunId
  });
}

async function addPage(
  seeded: SeededDocument,
  extractionRunId: string,
  pageNumber = 1,
  text = `page-${pageNumber}-${sequence}`
) {
  return createExtractedPage(prisma, {
    workspaceId: seeded.workspaceId,
    extractionRunId,
    pageNumber,
    widthPt: 612,
    heightPt: 792,
    text,
    textSha256: `hash-${text}`
  });
}

async function addBlock(
  seeded: SeededDocument,
  extractionRunId: string,
  pageId: string,
  ord = 0,
  text = `block-${ord}-${sequence}`
) {
  return createExtractionBlock(prisma, {
    workspaceId: seeded.workspaceId,
    extractionRunId,
    pageId,
    ord,
    kind: "PARAGRAPH",
    text
  });
}

async function createRunningRun(seeded: SeededDocument, engine = "unpdf") {
  const run = await createRun(seeded, { engine, engineVersion: "1.6.2" });
  return startRun(seeded, run.id);
}

async function createSuccessfulRun(seeded: SeededDocument, engine = "unpdf") {
  const run = await createRunningRun(seeded, engine);
  await addPage(seeded, run.id, 1, `successful-${run.id}`);
  await succeedExtractionRun(prisma, {
    workspaceId: seeded.workspaceId,
    extractionRunId: run.id
  });
  return run;
}

async function createFailedRun(
  seeded: SeededDocument,
  error = "provider failure",
  idempotencyKey?: string
) {
  const run = await createRun(seeded, {
    engine: "unpdf",
    engineVersion: "1.6.2",
    ...(idempotencyKey !== undefined ? { idempotencyKey } : {})
  });
  await startRun(seeded, run.id);
  await addPage(seeded, run.id, 1, `failed-${run.id}`);
  await failExtractionRun(prisma, {
    workspaceId: seeded.workspaceId,
    extractionRunId: run.id,
    error
  });
  return run;
}

async function createTask(seeded: SeededDocument, type = "document.extract") {
  return prisma.backgroundTask.create({
    data: {
      workspaceId: seeded.workspaceId,
      createdById: seeded.userId,
      type,
      payload: {}
    }
  });
}

describeDb("T3-2 extraction persistence and remediation invariants", () => {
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

  describe("persistence and snapshot lifecycle", () => {
    it("persists a RUNNING run, page and block with Workspace ownership", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const run = await createRunningRun(seeded);

      expect(run).toMatchObject({
        workspaceId: seeded.workspaceId,
        documentVersionId: seeded.documentVersionId,
        status: "RUNNING",
        engine: "unpdf"
      });
      const beforeActivation = await prisma.documentVersion.findUniqueOrThrow({
        where: { id: seeded.documentVersionId }
      });
      expect(beforeActivation.activeExtractionRunId).toBeNull();

      const page = await addPage(seeded, run.id, 1, "page one text");
      const block = await addBlock(seeded, run.id, page.id, 0, "page one text");
      expect(block).toMatchObject({
        workspaceId: seeded.workspaceId,
        extractionRunId: run.id,
        pageId: page.id,
        ord: 0,
        kind: "PARAGRAPH"
      });

      const withContents = await getExtractionRunWithContents(prisma, {
        workspaceId: seeded.workspaceId,
        extractionRunId: run.id
      });
      expect(withContents?.pages).toHaveLength(1);
      expect(withContents?.pages[0]?.blocks).toHaveLength(1);
      expect(withContents?.pages[0]?.blocks[0]?.id).toBe(block.id);

      expect(
        await listExtractedPages(prisma, {
          workspaceId: seeded.workspaceId,
          extractionRunId: run.id
        })
      ).toHaveLength(1);
      expect(
        await listExtractionBlocks(prisma, {
          workspaceId: seeded.workspaceId,
          extractionRunId: run.id
        })
      ).toHaveLength(1);
    });

    it("enforces one page number per run and one ord per run", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const run = await createRunningRun(seeded);
      const page = await addPage(seeded, run.id, 1, "one");

      await expect(addPage(seeded, run.id, 1, "duplicate")).rejects.toThrow();
      await addBlock(seeded, run.id, page.id, 0, "one");
      await expect(addBlock(seeded, run.id, page.id, 0, "duplicate")).rejects.toThrow();
    });

    it("rejects invalid page/block values at the database level", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const run = await createRunningRun(seeded);

      await expect(
        prisma.extractedPage.create({
          data: {
            workspaceId: seeded.workspaceId,
            extractionRunId: run.id,
            pageNumber: 0,
            widthPt: 612,
            heightPt: 792,
            text: "bad page number",
            textSha256: "bad-page-number"
          }
        })
      ).rejects.toThrow();

      await expect(
        prisma.extractedPage.create({
          data: {
            workspaceId: seeded.workspaceId,
            extractionRunId: run.id,
            pageNumber: 1,
            widthPt: 612,
            heightPt: 792,
            rotation: 45,
            text: "bad rotation",
            textSha256: "bad-rotation"
          }
        })
      ).rejects.toThrow();

      const page = await addPage(seeded, run.id, 1, "valid");
      await expect(
        prisma.extractionBlock.create({
          data: {
            workspaceId: seeded.workspaceId,
            extractionRunId: run.id,
            pageId: page.id,
            ord: -1,
            kind: "PARAGRAPH",
            text: "bad ord"
          }
        })
      ).rejects.toThrow();

      await expect(
        prisma.extractionBlock.create({
          data: {
            workspaceId: seeded.workspaceId,
            extractionRunId: run.id,
            pageId: page.id,
            ord: 0,
            kind: "PARAGRAPH",
            text: "bad range",
            charStart: 10,
            charEnd: 5
          }
        })
      ).rejects.toThrow();
    });

    it("permits snapshot writes while the run is RUNNING but blocks all updates to immutable content", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const run = await createRunningRun(seeded);
      const page = await addPage(seeded, run.id, 1, "immutable text");
      const block = await addBlock(seeded, run.id, page.id, 0, "immutable text");

      const relabeled = await prisma.extractedPage.update({
        where: { id: page.id },
        data: { pageLabel: "iv" }
      });
      expect(relabeled.pageLabel).toBe("iv");

      await expect(
        prisma.extractedPage.update({
          where: { id: page.id },
          data: { text: "rewritten" }
        })
      ).rejects.toThrow(/immutable/i);
      await expect(
        prisma.extractionBlock.update({
          where: { id: block.id },
          data: { text: "rewritten" }
        })
      ).rejects.toThrow(/immutable/i);

      const secondPage = await addPage(seeded, run.id, 2, "second page");
      const secondBlock = await addBlock(seeded, run.id, secondPage.id, 1, "second block");
      await prisma.extractionBlock.delete({ where: { id: secondBlock.id } });
      await prisma.extractedPage.delete({ where: { id: secondPage.id } });
    });

    it("rejects INSERT/UPDATE/DELETE on pages and blocks after SUCCEEDED", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const run = await createRunningRun(seeded);
      const page = await addPage(seeded, run.id, 1, "page");
      const block = await addBlock(seeded, run.id, page.id, 0, "block");
      await succeedExtractionRun(prisma, {
        workspaceId: seeded.workspaceId,
        extractionRunId: run.id
      });

      const pageBefore = await prisma.extractedPage.count({
        where: { workspaceId: seeded.workspaceId, extractionRunId: run.id }
      });
      const blockBefore = await prisma.extractionBlock.count({
        where: { workspaceId: seeded.workspaceId, extractionRunId: run.id }
      });

      await expect(
        createExtractedPage(prisma, {
          workspaceId: seeded.workspaceId,
          extractionRunId: run.id,
          pageNumber: 2,
          widthPt: 612,
          heightPt: 792,
          text: "late page",
          textSha256: "late-page"
        })
      ).rejects.toBeInstanceOf(ExtractionSnapshotImmutableError);

      await expect(
        prisma.$executeRawUnsafe(
          'INSERT INTO "ExtractedPage" ("id","workspaceId","extractionRunId","pageNumber","widthPt","heightPt","text","textSha256","createdAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now())',
          "raw-late-page",
          seeded.workspaceId,
          run.id,
          2,
          612,
          792,
          "raw late page",
          "raw-late-page"
        )
      ).rejects.toThrow(/RUNNING/);

      await expect(
        prisma.$executeRawUnsafe(
          'UPDATE "ExtractedPage" SET "pageLabel"=$1 WHERE "id"=$2',
          "late-label",
          page.id
        )
      ).rejects.toThrow(/RUNNING/);

      await expect(
        prisma.$executeRawUnsafe('DELETE FROM "ExtractedPage" WHERE "id"=$1', page.id)
      ).rejects.toThrow(/RUNNING/);

      await expect(
        prisma.$executeRawUnsafe(
          'INSERT INTO "ExtractionBlock" ("id","workspaceId","extractionRunId","pageId","ord","kind","text","createdAt") VALUES ($1,$2,$3,$4,$5,$6::"BlockKind",$7,now())',
          "raw-late-block",
          seeded.workspaceId,
          run.id,
          page.id,
          1,
          "PARAGRAPH",
          "raw late block"
        )
      ).rejects.toThrow(/RUNNING/);

      await expect(
        prisma.$executeRawUnsafe(
          'UPDATE "ExtractionBlock" SET "text"=$1 WHERE "extractionRunId"=$2',
          "changed",
          run.id
        )
      ).rejects.toThrow(/immutable|RUNNING/);

      await expect(
        prisma.$executeRawUnsafe('DELETE FROM "ExtractionBlock" WHERE "extractionRunId"=$1', run.id)
      ).rejects.toThrow(/RUNNING/);

      expect(
        await prisma.extractedPage.count({
          where: { workspaceId: seeded.workspaceId, extractionRunId: run.id }
        })
      ).toBe(pageBefore);
      expect(
        await prisma.extractionBlock.count({
          where: { workspaceId: seeded.workspaceId, extractionRunId: run.id }
        })
      ).toBe(blockBefore);
      expect(block.id).toBeTruthy();
    });

    it("rejects snapshot mutations after FAILED and preserves the failed attempt", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const run = await createFailedRun(seeded, "provider failed");
      const page = await prisma.extractedPage.findFirstOrThrow({
        where: { workspaceId: seeded.workspaceId, extractionRunId: run.id }
      });

      await expect(addPage(seeded, run.id, 2, "late")).rejects.toBeInstanceOf(
        ExtractionSnapshotImmutableError
      );
      await expect(
        prisma.$executeRawUnsafe('DELETE FROM "ExtractedPage" WHERE "id"=$1', page.id)
      ).rejects.toThrow(/RUNNING/);
      await expect(
        prisma.$executeRawUnsafe('UPDATE "ExtractionRun" SET "error"=$1 WHERE "id"=$2', "changed", run.id)
      ).rejects.toThrow(/terminal/i);

      const stored = await prisma.extractionRun.findUniqueOrThrow({ where: { id: run.id } });
      expect(stored.status).toBe("FAILED");
      expect(stored.error).toContain("provider failed");
    });
  });

  describe("run provenance and deletion", () => {
    it("freezes SUCCEEDED run provenance and rejects direct deletion", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const run = await createSuccessfulRun(seeded);

      for (const data of [
        { engine: "evil-engine" },
        { configHash: "tampered" },
        { error: "injected" },
        { kind: "other" }
      ]) {
        await expect(
          prisma.extractionRun.update({ where: { id: run.id }, data })
        ).rejects.toThrow(/immutable/i);
      }

      await expect(
        prisma.$executeRawUnsafe('DELETE FROM "ExtractionRun" WHERE "id"=$1', run.id)
      ).rejects.toThrow(/Completed ExtractionRun cannot be deleted directly/i);

      const stored = await prisma.extractionRun.findUniqueOrThrow({ where: { id: run.id } });
      expect(stored.status).toBe("SUCCEEDED");
    });

    it("still allows an explicit Document cascade to remove completed history", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const run = await createSuccessfulRun(seeded);
      await prisma.documentVersion.update({
        where: { id: seeded.documentVersionId },
        data: { status: "READY" }
      });
      await activateDocumentVersion(prisma, {
        workspaceId: seeded.workspaceId,
        documentId: seeded.documentId,
        documentVersionId: seeded.documentVersionId
      });

      await prisma.document.delete({ where: { id: seeded.documentId } });

      expect(
        await prisma.extractionRun.count({ where: { id: run.id } })
      ).toBe(0);
      expect(
        await prisma.extractedPage.count({ where: { extractionRunId: run.id } })
      ).toBe(0);
    });
  });

  describe("state machine and retry semantics", () => {
    it("moves QUEUED -> RUNNING -> SUCCEEDED without activating implicitly", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const run = await createRun(seeded, { engine: "unpdf", engineVersion: "1.6.2" });

      const started = await startRun(seeded, run.id);
      expect(started.status).toBe("RUNNING");

      await addPage(seeded, run.id, 1, "page");
      const succeeded = await succeedExtractionRun(prisma, {
        workspaceId: seeded.workspaceId,
        extractionRunId: run.id
      });
      expect(succeeded.status).toBe("SUCCEEDED");
      expect(succeeded.finishedAt).not.toBeNull();

      const version = await prisma.documentVersion.findUniqueOrThrow({
        where: { id: seeded.documentVersionId }
      });
      expect(version.activeExtractionRunId).toBeNull();
      expect(
        await getActiveExtractionRun(prisma, {
          workspaceId: seeded.workspaceId,
          documentVersionId: seeded.documentVersionId
        })
      ).toBeNull();
    });

    it("rejects invalid transitions, including FAILED -> RUNNING", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const run = await createRun(seeded);

      await expect(
        succeedExtractionRun(prisma, {
          workspaceId: seeded.workspaceId,
          extractionRunId: run.id
        })
      ).rejects.toBeInstanceOf(ExtractionIncompleteError);

      await startRun(seeded, run.id);
      await addPage(seeded, run.id, 1, "page");
      await succeedExtractionRun(prisma, {
        workspaceId: seeded.workspaceId,
        extractionRunId: run.id
      });
      await expect(startRun(seeded, run.id)).rejects.toThrow(/SUCCEEDED -> RUNNING/);

      const failed = await createFailedRun(seeded);
      await expect(startRun(seeded, failed.id)).rejects.toThrow(/FAILED -> RUNNING/);
    });

    it("requires at least one page before success", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const run = await createRunningRun(seeded);

      await expect(
        succeedExtractionRun(prisma, {
          workspaceId: seeded.workspaceId,
          extractionRunId: run.id
        })
      ).rejects.toBeInstanceOf(ExtractionIncompleteError);

      await expect(
        prisma.$executeRawUnsafe(
          'UPDATE "ExtractionRun" SET "status"=\'SUCCEEDED\', "finishedAt"=now() WHERE "id"=$1',
          run.id
        )
      ).rejects.toThrow(/requires at least one ExtractedPage/);

      const stored = await prisma.extractionRun.findUniqueOrThrow({ where: { id: run.id } });
      expect(stored.status).toBe("RUNNING");
    });

    it("creates a new QUEUED run on retry and leaves the failed attempt untouched", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const previousActive = await createSuccessfulRun(seeded);
      await activateExtractionRun(prisma, {
        workspaceId: seeded.workspaceId,
        documentVersionId: seeded.documentVersionId,
        extractionRunId: previousActive.id
      });

      const failed = await createFailedRun(seeded, "first attempt failed");
      const failedPage = await prisma.extractedPage.findFirstOrThrow({
        where: { workspaceId: seeded.workspaceId, extractionRunId: failed.id }
      });

      const retry = await createRetryExtractionRun(prisma, {
        workspaceId: seeded.workspaceId,
        failedRunId: failed.id,
        idempotencyKey: "retry:attempt-2"
      });

      expect(retry.id).not.toBe(failed.id);
      expect(retry.status).toBe("QUEUED");
      expect(retry.documentVersionId).toBe(seeded.documentVersionId);

      const source = await prisma.extractionRun.findUniqueOrThrow({ where: { id: failed.id } });
      expect(source.status).toBe("FAILED");
      expect(source.error).toBe("first attempt failed");
      expect(
        await prisma.extractedPage.count({
          where: { id: failedPage.id, extractionRunId: failed.id }
        })
      ).toBe(1);

      const version = await prisma.documentVersion.findUniqueOrThrow({
        where: { id: seeded.documentVersionId }
      });
      expect(version.activeExtractionRunId).toBe(previousActive.id);
    });

    it("serializes concurrent retries with the same idempotency key", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const failed = await createFailedRun(seeded);

      const results = await Promise.allSettled([
        createRetryExtractionRun(prisma, {
          workspaceId: seeded.workspaceId,
          failedRunId: failed.id,
          idempotencyKey: "retry:shared"
        }),
        createRetryExtractionRun(prisma, {
          workspaceId: seeded.workspaceId,
          failedRunId: failed.id,
          idempotencyKey: "retry:shared"
        })
      ]);

      const fulfilled = results.filter(
        (result): result is PromiseFulfilledResult<ExtractionRun> => result.status === "fulfilled"
      );
      expect(fulfilled.length).toBeGreaterThanOrEqual(1);
      const retryIds = new Set(fulfilled.map((result) => result.value.id));
      expect(retryIds.size).toBe(1);
      expect(await prisma.extractionRun.count({ where: { id: { in: [...retryIds] } } })).toBe(1);
    });

    it("rejects retrying a non-FAILED run and reusing the failed run key", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const successful = await createSuccessfulRun(seeded);
      await expect(
        createRetryExtractionRun(prisma, {
          workspaceId: seeded.workspaceId,
          failedRunId: successful.id
        })
      ).rejects.toBeInstanceOf(ExtractionStateError);

      const failed = await createFailedRun(seeded, "failure with key", "failed:key");
      const source = await prisma.extractionRun.findUniqueOrThrow({ where: { id: failed.id } });
      await expect(
        createRetryExtractionRun(prisma, {
          workspaceId: seeded.workspaceId,
          failedRunId: failed.id,
          idempotencyKey: source.idempotencyKey!
        })
      ).rejects.toBeInstanceOf(ExtractionConflictError);

      const retry = await createRetryExtractionRun(prisma, {
        workspaceId: seeded.workspaceId,
        failedRunId: failed.id,
        idempotencyKey: "retry:new-key"
      });
      expect(retry.id).not.toBe(source.id);
      expect(retry.status).toBe("QUEUED");
    });

    it("keeps the previous active run while a new attempt runs or fails", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const first = await createSuccessfulRun(seeded, "unpdf");
      await activateExtractionRun(prisma, {
        workspaceId: seeded.workspaceId,
        documentVersionId: seeded.documentVersionId,
        extractionRunId: first.id
      });

      const second = await createRunningRun(seeded, "docling");
      let version = await prisma.documentVersion.findUniqueOrThrow({
        where: { id: seeded.documentVersionId }
      });
      expect(version.activeExtractionRunId).toBe(first.id);

      await addPage(seeded, second.id, 1, "second attempt");
      await failExtractionRun(prisma, {
        workspaceId: seeded.workspaceId,
        extractionRunId: second.id,
        error: "second attempt failed"
      });
      version = await prisma.documentVersion.findUniqueOrThrow({
        where: { id: seeded.documentVersionId }
      });
      expect(version.activeExtractionRunId).toBe(first.id);

      const retry = await createRetryExtractionRun(prisma, {
        workspaceId: seeded.workspaceId,
        failedRunId: second.id,
        idempotencyKey: "retry:after-second"
      });
      await startRun(seeded, retry.id);
      await addPage(seeded, retry.id, 1, "retry attempt");
      await succeedExtractionRun(prisma, {
        workspaceId: seeded.workspaceId,
        extractionRunId: retry.id
      });
      version = await prisma.documentVersion.findUniqueOrThrow({
        where: { id: seeded.documentVersionId }
      });
      expect(version.activeExtractionRunId).toBe(first.id);

      await activateExtractionRun(prisma, {
        workspaceId: seeded.workspaceId,
        documentVersionId: seeded.documentVersionId,
        extractionRunId: retry.id
      });
      version = await prisma.documentVersion.findUniqueOrThrow({
        where: { id: seeded.documentVersionId }
      });
      expect(version.activeExtractionRunId).toBe(retry.id);
      expect(version.extractor).toBe("docling@1.6.2");
    });

    it("rejects activation of RUNNING and FAILED runs and preserves the pointer", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const previous = await createSuccessfulRun(seeded);
      await activateExtractionRun(prisma, {
        workspaceId: seeded.workspaceId,
        documentVersionId: seeded.documentVersionId,
        extractionRunId: previous.id
      });

      const running = await createRunningRun(seeded);
      await expect(
        activateExtractionRun(prisma, {
          workspaceId: seeded.workspaceId,
          documentVersionId: seeded.documentVersionId,
          extractionRunId: running.id
        })
      ).rejects.toBeInstanceOf(ExtractionStateError);

      const failed = await createFailedRun(seeded);
      await expect(
        activateExtractionRun(prisma, {
          workspaceId: seeded.workspaceId,
          documentVersionId: seeded.documentVersionId,
          extractionRunId: failed.id
        })
      ).rejects.toBeInstanceOf(ExtractionStateError);

      const version = await prisma.documentVersion.findUniqueOrThrow({
        where: { id: seeded.documentVersionId }
      });
      expect(version.activeExtractionRunId).toBe(previous.id);
    });
  });

  describe("current DocumentVersion invariant", () => {
    it("rejects downgrading a READY current version but permits non-current changes", async () => {
      const seeded = await seedWorkspaceWithDocument();
      await prisma.documentVersion.update({
        where: { id: seeded.documentVersionId },
        data: { status: "READY" }
      });
      await activateDocumentVersion(prisma, {
        workspaceId: seeded.workspaceId,
        documentId: seeded.documentId,
        documentVersionId: seeded.documentVersionId
      });

      await expect(
        prisma.documentVersion.update({
          where: { id: seeded.documentVersionId },
          data: { status: "FAILED" }
        })
      ).rejects.toThrow(/current DocumentVersion must remain READY/i);

      const second = await createSecondVersion(seeded);
      const updated = await prisma.documentVersion.update({
        where: { id: second.id },
        data: { status: "FAILED" }
      });
      expect(updated.status).toBe("FAILED");
    });

    it("allows switching currentVersionId between READY versions", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const second = await createSecondVersion(seeded);
      await prisma.documentVersion.update({
        where: { id: seeded.documentVersionId },
        data: { status: "READY" }
      });
      await prisma.documentVersion.update({
        where: { id: second.id },
        data: { status: "READY" }
      });

      await activateDocumentVersion(prisma, {
        workspaceId: seeded.workspaceId,
        documentId: seeded.documentId,
        documentVersionId: seeded.documentVersionId
      });
      const result = await activateDocumentVersion(prisma, {
        workspaceId: seeded.workspaceId,
        documentId: seeded.documentId,
        documentVersionId: second.id
      });
      expect(result.previousCurrentVersionId).toBe(seeded.documentVersionId);
      const document = await prisma.document.findUniqueOrThrow({ where: { id: seeded.documentId } });
      expect(document.currentVersionId).toBe(second.id);
    });

    it("serializes pointer activation against a concurrent status downgrade", async () => {
      const seeded = await seedWorkspaceWithDocument();
      await prisma.documentVersion.update({
        where: { id: seeded.documentVersionId },
        data: { status: "READY" }
      });

      const results = await Promise.allSettled([
        activateDocumentVersion(prisma, {
          workspaceId: seeded.workspaceId,
          documentId: seeded.documentId,
          documentVersionId: seeded.documentVersionId
        }),
        prisma.documentVersion.update({
          where: { id: seeded.documentVersionId },
          data: { status: "FAILED" }
        })
      ]);
      expect(results.some((result) => result.status === "fulfilled")).toBe(true);

      const document = await prisma.document.findUniqueOrThrow({ where: { id: seeded.documentId } });
      const version = await prisma.documentVersion.findUniqueOrThrow({
        where: { id: seeded.documentVersionId }
      });
      if (document.currentVersionId === seeded.documentVersionId) {
        expect(version.status).toBe("READY");
      } else {
        expect(version.status).toBe("FAILED");
      }
    });

    it("rejects an invalid direct SQL current-version downgrade", async () => {
      const seeded = await seedWorkspaceWithDocument();
      await prisma.documentVersion.update({
        where: { id: seeded.documentVersionId },
        data: { status: "READY" }
      });
      await activateDocumentVersion(prisma, {
        workspaceId: seeded.workspaceId,
        documentId: seeded.documentId,
        documentVersionId: seeded.documentVersionId
      });

      await expect(
        prisma.$executeRawUnsafe(
          'UPDATE "DocumentVersion" SET "status"=\'FAILED\' WHERE "id"=$1',
          seeded.documentVersionId
        )
      ).rejects.toThrow(/current DocumentVersion must remain READY/i);
    });
  });

  describe("tenant isolation", () => {
    it("rejects a run attached to another Workspace's DocumentVersion", async () => {
      const first = await seedWorkspaceWithDocument();
      const second = await seedWorkspaceWithDocument();

      await expect(
        createExtractionRun(prisma, {
          workspaceId: second.workspaceId,
          documentVersionId: first.documentVersionId
        })
      ).rejects.toBeInstanceOf(ExtractionNotFoundError);

      await expect(
        prisma.extractionRun.create({
          data: {
            workspaceId: second.workspaceId,
            documentVersionId: first.documentVersionId
          }
        })
      ).rejects.toThrow();
    });

    it("rejects pages and blocks attached across Workspaces or runs", async () => {
      const first = await seedWorkspaceWithDocument();
      const second = await seedWorkspaceWithDocument();
      const run = await createRunningRun(first);
      const otherRun = await createRunningRun(first);
      const page = await addPage(first, run.id, 1, "page");

      await expect(
        createExtractedPage(prisma, {
          workspaceId: second.workspaceId,
          extractionRunId: run.id,
          pageNumber: 2,
          widthPt: 612,
          heightPt: 792,
          text: "foreign page",
          textSha256: "foreign-page"
        })
      ).rejects.toBeInstanceOf(ExtractionNotFoundError);

      await expect(
        prisma.extractedPage.create({
          data: {
            workspaceId: second.workspaceId,
            extractionRunId: run.id,
            pageNumber: 2,
            widthPt: 612,
            heightPt: 792,
            text: "foreign page",
            textSha256: "foreign-page"
          }
        })
      ).rejects.toThrow();

      await expect(
        createExtractionBlock(prisma, {
          workspaceId: first.workspaceId,
          extractionRunId: otherRun.id,
          pageId: page.id,
          ord: 0,
          kind: "PARAGRAPH",
          text: "wrong run"
        })
      ).rejects.toBeInstanceOf(ExtractionNotFoundError);

      await expect(
        prisma.extractionBlock.create({
          data: {
            workspaceId: first.workspaceId,
            extractionRunId: otherRun.id,
            pageId: page.id,
            ord: 0,
            kind: "PARAGRAPH",
            text: "wrong run"
          }
        })
      ).rejects.toThrow();

      await expect(
        prisma.extractionBlock.create({
          data: {
            workspaceId: second.workspaceId,
            extractionRunId: run.id,
            pageId: page.id,
            ord: 0,
            kind: "PARAGRAPH",
            text: "foreign block"
          }
        })
      ).rejects.toThrow();
    });

    it("does not read another Workspace's runs, pages or blocks", async () => {
      const first = await seedWorkspaceWithDocument();
      const second = await seedWorkspaceWithDocument();
      const run = await createRunningRun(first);
      const page = await addPage(first, run.id, 1, "private text");
      await addBlock(first, run.id, page.id, 0, "private text");

      expect(
        await getExtractionRunWithContents(prisma, {
          workspaceId: second.workspaceId,
          extractionRunId: run.id
        })
      ).toBeNull();
      expect(
        await listExtractedPages(prisma, {
          workspaceId: second.workspaceId,
          extractionRunId: run.id
        })
      ).toEqual([]);
      expect(
        await listExtractionBlocks(prisma, {
          workspaceId: second.workspaceId,
          extractionRunId: run.id
        })
      ).toEqual([]);
      expect(
        await listExtractionRuns(prisma, {
          workspaceId: second.workspaceId,
          documentVersionId: first.documentVersionId
        })
      ).toEqual([]);
      expect(
        await getActiveExtractionRun(prisma, {
          workspaceId: second.workspaceId,
          documentVersionId: first.documentVersionId
        })
      ).toBeNull();
    });

    it("rejects cross-Workspace and cross-version active pointer updates at the database", async () => {
      const first = await seedWorkspaceWithDocument();
      const second = await seedWorkspaceWithDocument();
      const firstRun = await createSuccessfulRun(first);
      const secondRun = await createSuccessfulRun(second);

      await expect(
        activateExtractionRun(prisma, {
          workspaceId: first.workspaceId,
          documentVersionId: first.documentVersionId,
          extractionRunId: secondRun.id
        })
      ).rejects.toBeInstanceOf(ExtractionNotFoundError);

      await expect(
        prisma.documentVersion.update({
          where: { id: first.documentVersionId },
          data: { activeExtractionRunId: secondRun.id }
        })
      ).rejects.toThrow();

      const secondVersion = await createSecondVersion(first);
      const otherVersionRun = await createRunningRun({
        ...first,
        documentVersionId: secondVersion.id
      });
      await addPage({ ...first, documentVersionId: secondVersion.id }, otherVersionRun.id, 1, "other");
      await succeedExtractionRun(prisma, {
        workspaceId: first.workspaceId,
        extractionRunId: otherVersionRun.id
      });

      await expect(
        activateExtractionRun(prisma, {
          workspaceId: first.workspaceId,
          documentVersionId: first.documentVersionId,
          extractionRunId: otherVersionRun.id
        })
      ).rejects.toBeInstanceOf(ExtractionNotFoundError);

      await expect(
        prisma.documentVersion.update({
          where: { id: first.documentVersionId },
          data: { activeExtractionRunId: otherVersionRun.id }
        })
      ).rejects.toThrow();

      const stored = await prisma.extractionRun.findUniqueOrThrow({ where: { id: firstRun.id } });
      expect(stored.status).toBe("SUCCEEDED");
    });

    it("rejects a current-version pointer to another Document's version", async () => {
      const first = await seedWorkspaceWithDocument();
      const second = await seedWorkspaceWithDocument();
      await prisma.documentVersion.update({
        where: { id: second.documentVersionId },
        data: { status: "READY" }
      });

      await expect(
        activateDocumentVersion(prisma, {
          workspaceId: first.workspaceId,
          documentId: first.documentId,
          documentVersionId: second.documentVersionId
        })
      ).rejects.toBeInstanceOf(ExtractionNotFoundError);

      await expect(
        prisma.document.update({
          where: { id: first.documentId },
          data: { currentVersionId: second.documentVersionId }
        })
      ).rejects.toThrow();
    });
  });

  describe("BackgroundTask integration and tenant isolation", () => {
    it("links a same-Workspace task, accepts NULL, and rejects a foreign task", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const task = await createTask(seeded);
      const linked = await createRun(seeded, { backgroundTaskId: task.id });
      expect(linked.backgroundTaskId).toBe(task.id);

      const nullTask = await createRun(seeded);
      expect(nullTask.backgroundTaskId).toBeNull();

      const foreign = await seedWorkspaceWithDocument();
      const foreignTask = await createTask(foreign);
      await expect(
        createExtractionRun(prisma, {
          workspaceId: seeded.workspaceId,
          documentVersionId: seeded.documentVersionId,
          backgroundTaskId: foreignTask.id
        })
      ).rejects.toBeInstanceOf(ExtractionNotFoundError);

      await expect(
        prisma.extractionRun.create({
          data: {
            workspaceId: seeded.workspaceId,
            documentVersionId: seeded.documentVersionId,
            backgroundTaskId: foreignTask.id
          }
        })
      ).rejects.toThrow();
    });

    it("prevents deleting a BackgroundTask still referenced by a run", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const task = await createTask(seeded);
      await createRun(seeded, { backgroundTaskId: task.id });

      await expect(prisma.backgroundTask.delete({ where: { id: task.id } })).rejects.toThrow();
    });

    it("returns the existing run for the same Workspace idempotency key", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const first = await createRun(seeded, { idempotencyKey: "extract:v1" });
      const second = await createRun(seeded, { idempotencyKey: "extract:v1" });
      expect(second.id).toBe(first.id);
      expect(await prisma.extractionRun.count()).toBe(1);
    });
  });

  describe("activation concurrency and rollback", () => {
    it("serializes concurrent activations and leaves one consistent pointer", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const first = await createSuccessfulRun(seeded, "unpdf");
      const second = await createSuccessfulRun(seeded, "docling");

      const results = await Promise.all([
        activateExtractionRun(prisma, {
          workspaceId: seeded.workspaceId,
          documentVersionId: seeded.documentVersionId,
          extractionRunId: first.id
        }),
        activateExtractionRun(prisma, {
          workspaceId: seeded.workspaceId,
          documentVersionId: seeded.documentVersionId,
          extractionRunId: second.id
        })
      ]);
      expect(results).toHaveLength(2);

      const version = await prisma.documentVersion.findUniqueOrThrow({
        where: { id: seeded.documentVersionId }
      });
      expect([first.id, second.id]).toContain(version.activeExtractionRunId);
      const activeRun = await prisma.extractionRun.findFirstOrThrow({
        where: {
          id: version.activeExtractionRunId!,
          workspaceId: seeded.workspaceId,
          documentVersionId: seeded.documentVersionId
        }
      });
      expect(activeRun.status).toBe("SUCCEEDED");
    });

    it("rolls back when activation fails after the pointer update", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const previous = await createSuccessfulRun(seeded);
      await activateExtractionRun(prisma, {
        workspaceId: seeded.workspaceId,
        documentVersionId: seeded.documentVersionId,
        extractionRunId: previous.id
      });
      const next = await createSuccessfulRun(seeded);

      await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "t3_2_audit_rollback_guard" ON "DocumentVersion"`);
      await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "t3_2_audit_rollback_fn"()`);
      await prisma.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION "t3_2_audit_rollback_fn"()
        RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          RAISE EXCEPTION 'forced audit rollback after pointer update';
        END;
        $$;
      `);
      await prisma.$executeRawUnsafe(`
        CREATE CONSTRAINT TRIGGER "t3_2_audit_rollback_guard"
        AFTER UPDATE OF "activeExtractionRunId" ON "DocumentVersion"
        DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW
        EXECUTE FUNCTION "t3_2_audit_rollback_fn"();
      `);

      try {
        await expect(
          activateExtractionRun(prisma, {
            workspaceId: seeded.workspaceId,
            documentVersionId: seeded.documentVersionId,
            extractionRunId: next.id
          })
        ).rejects.toThrow(/forced audit rollback/);
      } finally {
        await prisma.$executeRawUnsafe(
          `DROP TRIGGER IF EXISTS "t3_2_audit_rollback_guard" ON "DocumentVersion"`
        );
        await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "t3_2_audit_rollback_fn"()`);
      }

      const version = await prisma.documentVersion.findUniqueOrThrow({
        where: { id: seeded.documentVersionId }
      });
      expect(version.activeExtractionRunId).toBe(previous.id);
      const nextRun = await prisma.extractionRun.findUniqueOrThrow({ where: { id: next.id } });
      expect(nextRun.status).toBe("SUCCEEDED");
    });

    it("serializes a late page insert against RUNNING -> SUCCEEDED", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const run = await createRunningRun(seeded);
      await addPage(seeded, run.id, 1, "existing");

      const other = new PrismaClient({ datasourceUrl: databaseUrl! });
      try {
        let lockResolve!: () => void;
        const lockAcquired = new Promise<void>((resolve) => {
          lockResolve = resolve;
        });
        const success = prisma.$transaction(
          async (tx) => {
            await tx.$executeRawUnsafe(
              'SELECT 1 FROM "ExtractionRun" WHERE "id"=$1 FOR UPDATE',
              run.id
            );
            lockResolve();
            await tx.$executeRawUnsafe('SELECT pg_sleep(0.4)');
            await tx.$executeRawUnsafe(
              'UPDATE "ExtractionRun" SET "status"=\'SUCCEEDED\', "finishedAt"=now() WHERE "id"=$1',
              run.id
            );
          },
          { timeout: 10_000 }
        );

        await lockAcquired;
        const late = createExtractedPage(other, {
          workspaceId: seeded.workspaceId,
          extractionRunId: run.id,
          pageNumber: 2,
          widthPt: 612,
          heightPt: 792,
          text: "late",
          textSha256: "late"
        });
        await expect(late).rejects.toThrow(/RUNNING/);
        await success;

        expect(
          await prisma.extractedPage.count({
            where: { workspaceId: seeded.workspaceId, extractionRunId: run.id }
          })
        ).toBe(1);
      } finally {
        await other.$disconnect();
      }
    });

    it("makes a success transition wait for an in-flight page insert", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const run = await createRunningRun(seeded);
      await addPage(seeded, run.id, 1, "existing");

      const other = new PrismaClient({ datasourceUrl: databaseUrl! });
      try {
        let lockResolve!: () => void;
        const lockAcquired = new Promise<void>((resolve) => {
          lockResolve = resolve;
        });
        const insert = prisma.$transaction(
          async (tx) => {
            await tx.$executeRawUnsafe(
              'SELECT 1 FROM "ExtractionRun" WHERE "id"=$1 FOR UPDATE',
              run.id
            );
            lockResolve();
            await tx.$executeRawUnsafe('SELECT pg_sleep(0.4)');
            await tx.$executeRawUnsafe(
              'INSERT INTO "ExtractedPage" ("id","workspaceId","extractionRunId","pageNumber","widthPt","heightPt","text","textSha256","createdAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now())',
              "concurrent-page",
              seeded.workspaceId,
              run.id,
              2,
              612,
              792,
              "concurrent page",
              "concurrent-page"
            );
          },
          { timeout: 10_000 }
        );

        await lockAcquired;
        const success = succeedExtractionRun(other, {
          workspaceId: seeded.workspaceId,
          extractionRunId: run.id
        });
        await insert;
        await success;

        const stored = await prisma.extractionRun.findUniqueOrThrow({ where: { id: run.id } });
        expect(stored.status).toBe("SUCCEEDED");
        expect(
          await prisma.extractedPage.count({
            where: { workspaceId: seeded.workspaceId, extractionRunId: run.id }
          })
        ).toBe(2);
      } finally {
        await other.$disconnect();
      }
    });
  });

  describe("Document active extraction resolution", () => {
    it("resolves Document active extraction through currentVersion + activeExtractionRun pointers", async () => {
      const seeded = await seedWorkspaceWithDocument();
      const run = await createSuccessfulRun(seeded);
      await activateExtractionRun(prisma, {
        workspaceId: seeded.workspaceId,
        documentVersionId: seeded.documentVersionId,
        extractionRunId: run.id
      });
      await prisma.documentVersion.update({
        where: { id: seeded.documentVersionId },
        data: { status: "READY" }
      });
      await activateDocumentVersion(prisma, {
        workspaceId: seeded.workspaceId,
        documentId: seeded.documentId,
        documentVersionId: seeded.documentVersionId
      });

      const active = await getActiveExtractionForDocument(prisma, {
        workspaceId: seeded.workspaceId,
        documentId: seeded.documentId
      });
      expect(active?.documentVersionId).toBe(seeded.documentVersionId);
      expect(active?.extractionRun.id).toBe(run.id);
    });
  });
});
