import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, type Prisma } from "@prisma/client";
import { deletePaperFileMetadata } from "./paper-file-deletion";
import { removeLibraryResource } from "./library-resource-management";
import {
  PaperFileObjectKeyOwnershipError,
  persistS3PaperFileReplacement
} from "./paper-file-replacement";

/**
 * M-1 — real-PostgreSQL tests for content-addressed S3 replacement.
 *
 * `PaperFile.objectKey` is unique. These tests exercise the actual database
 * constraint (not a Prisma mock): identical bytes must reuse one metadata row,
 * concurrent identical uploads must reconcile through the unique index, and the
 * row identity must remain valid for DocumentVersion and explicit deletion.
 *
 * Set PAPER_FILE_REPLACEMENT_TEST_DATABASE_URL to a disposable PostgreSQL
 * database whose name contains "test". The suite is skipped otherwise. No live
 * S3/MinIO/Blob provider is required or claimed.
 */
const databaseUrl = process.env.PAPER_FILE_REPLACEMENT_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test/i.test(databaseName)) {
    throw new Error(
      `Refusing to run PaperFile replacement tests against "${databaseName}": the database name must contain "test".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("PAPER_FILE_REPLACEMENT_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const run = `paper-file-replacement-${Date.now()}`;
const USER_ID = `${run}-user`;
const WS_A = `${run}-ws-a`;
const WS_B = `${run}-ws-b`;

let prisma: PrismaClient;

interface Fixture {
  workspaceId: string;
  paperId: string;
}

async function createFixture(label: string, workspaceId = WS_A): Promise<Fixture> {
  const paper = await prisma.paper.create({
    data: {
      title: `PaperFile replacement ${label} ${run}`,
      authors: ["Replacement Tester"],
      source: "manual",
      sourceId: `${run}-${label}-${Math.random().toString(36).slice(2)}`
    }
  });
  await prisma.workspacePaper.create({
    data: {
      workspaceId,
      paperId: paper.id,
      importedById: USER_ID
    }
  });
  return { workspaceId, paperId: paper.id };
}

function objectKeyFor(fixture: Fixture, label: string): string {
  return `workspaces/${fixture.workspaceId}/papers/${fixture.paperId}/files/${run}-${label}.pdf`;
}

async function createFile(
  fixture: Fixture,
  label: string,
  objectKey = objectKeyFor(fixture, label),
  sha256 = `${run}-${label}-sha`
) {
  return prisma.paperFile.create({
    data: {
      paperId: fixture.paperId,
      ownerWorkspaceId: fixture.workspaceId,
      objectKey,
      fileName: `${label}.pdf`,
      contentType: "application/pdf",
      byteLength: 512,
      sha256,
      status: "ready"
    }
  });
}

function replacementInput(
  fixture: Fixture,
  file: {
    objectKey: string;
    sha256: string;
    byteLength: number;
  },
  overrides: Partial<{
    objectKey: string;
    fileName: string;
    sha256: string;
    byteLength: number;
  }> = {}
) {
  return {
    workspaceId: fixture.workspaceId,
    paperId: fixture.paperId,
    objectKey: file.objectKey,
    fileName: "replacement.pdf",
    contentType: "application/pdf",
    byteLength: file.byteLength,
    sha256: file.sha256,
    status: "ready" as const,
    ...overrides
  };
}

async function createExtract(fixture: Fixture, text = "cached extraction") {
  return prisma.paperFileExtract.create({
    data: {
      paperId: fixture.paperId,
      ownerWorkspaceId: fixture.workspaceId,
      textContent: text
    }
  });
}

async function extractCount(fixture: Fixture): Promise<number> {
  return prisma.paperFileExtract.count({
    where: { ownerWorkspaceId: fixture.workspaceId, paperId: fixture.paperId }
  });
}

async function fileRows(fixture: Fixture) {
  return prisma.paperFile.findMany({
    where: { ownerWorkspaceId: fixture.workspaceId, paperId: fixture.paperId },
    orderBy: { createdAt: "asc" }
  });
}

/**
 * Deterministic barrier: every participant announces arrival and only proceeds
 * when all participants have arrived. No sleeps or timing assumptions.
 */
function createBarrier(parties: number) {
  let arrivals = 0;
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    reach() {
      arrivals += 1;
      if (arrivals >= parties) {
        release();
      }
    },
    wait() {
      return arrivals >= parties ? Promise.resolve() : released;
    }
  };
}

/**
 * Test-only Prisma proxy that gates the first `paperFile.findUnique` inside
 * each transaction. Both concurrent callers therefore read "no row" before
 * either create runs, forcing the second insert through the real unique-index
 * conflict path. Production code has no such hook.
 */
function gateFirstFindUnique(
  client: PrismaClient,
  barrier: ReturnType<typeof createBarrier>
): PrismaClient {
  let gated = false;

  function gateTransaction(tx: Prisma.TransactionClient): Prisma.TransactionClient {
    return new Proxy(tx, {
      get(target, property, receiver) {
        if (property !== "paperFile") {
          const value = Reflect.get(target, property, receiver);
          return typeof value === "function" ? value.bind(target) : value;
        }
        const paperFile = target.paperFile;
        return new Proxy(paperFile, {
          get(fileTarget, fileProperty, fileReceiver) {
            if (fileProperty !== "findUnique") {
              const value = Reflect.get(fileTarget, fileProperty, fileReceiver);
              return typeof value === "function" ? value.bind(fileTarget) : value;
            }
            return async (...args: Parameters<typeof fileTarget.findUnique>) => {
              if (!gated) {
                gated = true;
                barrier.reach();
                await barrier.wait();
              }
              return fileTarget.findUnique(...args);
            };
          }
        });
      }
    });
  }

  return new Proxy(client, {
    get(target, property, receiver) {
      if (property !== "$transaction") {
        const value = Reflect.get(target, property, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      }
      const transaction = target.$transaction.bind(target) as unknown as (
        callback: (tx: Prisma.TransactionClient) => Promise<unknown>,
        options?: unknown
      ) => Promise<unknown>;
      return (callback: (tx: Prisma.TransactionClient) => Promise<unknown>, options?: unknown) =>
        transaction((tx) => callback(gateTransaction(tx)), options);
    }
  });
}

describeDb("M-1 content-addressed S3 replacement (PostgreSQL)", () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
    await prisma.user.create({
      data: {
        id: USER_ID,
        email: `${run}@example.test`,
        name: "Replacement Tester",
        passwordHash: "not-used"
      }
    });
    for (const [workspaceId, name] of [
      [WS_A, "Replacement A"],
      [WS_B, "Replacement B"]
    ] as const) {
      await prisma.workspace.create({
        data: {
          id: workspaceId,
          name: `${name} ${run}`,
          createdById: USER_ID
        }
      });
      await prisma.workspaceMembership.create({
        data: { workspaceId, userId: USER_ID, role: "owner" }
      });
    }
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.documentVersion.deleteMany({ where: { workspaceId: { in: [WS_A, WS_B] } } });
    await prisma.document.deleteMany({ where: { workspaceId: { in: [WS_A, WS_B] } } });
    await prisma.paperFileExtract.deleteMany({
      where: { ownerWorkspaceId: { in: [WS_A, WS_B] } }
    });
    await prisma.paperFile.deleteMany({ where: { ownerWorkspaceId: { in: [WS_A, WS_B] } } });
    await prisma.workspacePaper.deleteMany({ where: { workspaceId: { in: [WS_A, WS_B] } } });
    await prisma.workspace.deleteMany({ where: { id: { in: [WS_A, WS_B] } } });
    await prisma.paper.deleteMany({ where: { sourceId: { startsWith: run } } });
    await prisma.user.deleteMany({ where: { id: USER_ID } });
    await prisma.$disconnect();
  });

  it("reuses the existing metadata row for identical S3 content", async () => {
    const fixture = await createFixture("identical");
    const existing = await createFile(fixture, "identical");
    await createExtract(fixture);

    const result = await persistS3PaperFileReplacement(
      replacementInput(fixture, existing, { fileName: "renamed.pdf" }),
      prisma
    );

    expect(result).toMatchObject({
      paperFileId: existing.id,
      objectKey: existing.objectKey,
      reused: true,
      extractionCacheInvalidated: false
    });
    const rows = await fileRows(fixture);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).toBe(existing.id);
    expect(rows[0]!.objectKey).toBe(existing.objectKey);
    expect(rows[0]!.fileName).toBe("renamed.pdf");
    // Identical bytes keep the extraction cache valid.
    expect(await extractCount(fixture)).toBe(1);
  });

  it("reuses the same identity on repeated identical uploads", async () => {
    const fixture = await createFixture("repeated");
    const key = objectKeyFor(fixture, "repeated");
    const input = {
      workspaceId: fixture.workspaceId,
      paperId: fixture.paperId,
      objectKey: key,
      fileName: "repeated.pdf",
      contentType: "application/pdf",
      byteLength: 512,
      sha256: `${run}-repeated-sha`,
      status: "ready" as const
    };

    const first = await persistS3PaperFileReplacement(input, prisma);
    await createExtract(fixture);
    const second = await persistS3PaperFileReplacement(input, prisma);

    expect(first.reused).toBe(false);
    expect(second.reused).toBe(true);
    expect(second.paperFileId).toBe(first.paperFileId);
    const rows = await fileRows(fixture);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).toBe(first.paperFileId);
    expect(await extractCount(fixture)).toBe(1);
  });

  it("reconciles concurrent identical uploads through the unique constraint", async () => {
    const fixture = await createFixture("concurrent");
    const key = objectKeyFor(fixture, "concurrent");
    const input = {
      workspaceId: fixture.workspaceId,
      paperId: fixture.paperId,
      objectKey: key,
      fileName: "concurrent.pdf",
      contentType: "application/pdf",
      byteLength: 512,
      sha256: `${run}-concurrent-sha`,
      status: "ready" as const
    };

    const barrier = createBarrier(2);
    const clientA = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
    const clientB = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
    try {
      const [first, second] = await Promise.all([
        persistS3PaperFileReplacement(input, gateFirstFindUnique(clientA, barrier)),
        persistS3PaperFileReplacement(input, gateFirstFindUnique(clientB, barrier))
      ]);

      // One request inserts; the other observes P2002 and reconciles the row.
      expect(first.paperFileId).toBe(second.paperFileId);
      expect([first.reused, second.reused].filter(Boolean)).toHaveLength(1);
      const rows = await fileRows(fixture);
      expect(rows).toHaveLength(1);
      expect(rows[0]!.id).toBe(first.paperFileId);
      expect(rows[0]!.objectKey).toBe(key);
    } finally {
      await clientA.$disconnect();
      await clientB.$disconnect();
    }
  });

  it("creates a new metadata row for different content and invalidates the cache", async () => {
    const fixture = await createFixture("different");
    const previous = await createFile(fixture, "older", objectKeyFor(fixture, "older"), `${run}-older-sha`);
    await createExtract(fixture, "stale extraction for older bytes");

    const nextKey = objectKeyFor(fixture, "newer");
    const result = await persistS3PaperFileReplacement(
      replacementInput(fixture, previous, {
        objectKey: nextKey,
        sha256: `${run}-newer-sha`,
        fileName: "newer.pdf"
      }),
      prisma
    );

    expect(result.reused).toBe(false);
    expect(result.paperFileId).not.toBe(previous.id);
    expect(result.extractionCacheInvalidated).toBe(true);
    expect(await extractCount(fixture)).toBe(0);
    const rows = await fileRows(fixture);
    // Normal replacement retains the superseded row for explicit deletion/GC.
    expect(rows.map((row) => row.id)).toEqual([previous.id, result.paperFileId]);
    expect(rows.map((row) => row.objectKey)).toEqual([previous.objectKey, nextKey]);
  });

  it("does not reuse an object key across Workspaces or Papers", async () => {
    const fixtureA = await createFixture("tenant-a", WS_A);
    const existing = await createFile(fixtureA, "tenant-a");
    const fixtureB = await createFixture("tenant-b", WS_B);
    const siblingPaper = await createFixture("tenant-a-sibling", WS_A);

    await expect(
      persistS3PaperFileReplacement(
        {
          ...replacementInput(fixtureA, existing),
          workspaceId: WS_B,
          paperId: fixtureB.paperId
        },
        prisma
      )
    ).rejects.toBeInstanceOf(PaperFileObjectKeyOwnershipError);

    await expect(
      persistS3PaperFileReplacement(
        {
          ...replacementInput(fixtureA, existing),
          paperId: siblingPaper.paperId
        },
        prisma
      )
    ).rejects.toBeInstanceOf(PaperFileObjectKeyOwnershipError);

    const rows = await fileRows(fixtureA);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).toBe(existing.id);
    expect(
      await prisma.paperFile.count({
        where: { ownerWorkspaceId: WS_B, paperId: fixtureB.paperId }
      })
    ).toBe(0);
    expect(
      await prisma.paperFile.count({
        where: { ownerWorkspaceId: WS_A, paperId: siblingPaper.paperId }
      })
    ).toBe(0);
  });

  it("keeps existing DocumentVersion references valid across identical replacement", async () => {
    const fixture = await createFixture("document-version");
    const existing = await createFile(fixture, "document-version");
    const document = await prisma.document.create({
      data: { workspaceId: fixture.workspaceId, paperId: fixture.paperId }
    });
    const version = await prisma.documentVersion.create({
      data: {
        workspaceId: fixture.workspaceId,
        documentId: document.id,
        paperId: fixture.paperId,
        version: 1,
        paperFileId: existing.id,
        sha256: existing.sha256
      }
    });

    const result = await persistS3PaperFileReplacement(
      replacementInput(fixture, existing),
      prisma
    );

    expect(result.paperFileId).toBe(existing.id);
    const retainedVersion = await prisma.documentVersion.findUniqueOrThrow({
      where: { id: version.id }
    });
    expect(retainedVersion.paperFileId).toBe(existing.id);
    expect(await prisma.paperFile.count({ where: { id: existing.id } })).toBe(1);
  });

  it("preserves explicit DELETE safety after idempotent replacement", async () => {
    const fixture = await createFixture("explicit-delete");
    const existing = await createFile(fixture, "explicit-delete");
    const replaced = await persistS3PaperFileReplacement(
      replacementInput(fixture, existing),
      prisma
    );
    const document = await prisma.document.create({
      data: { workspaceId: fixture.workspaceId, paperId: fixture.paperId }
    });
    await prisma.documentVersion.create({
      data: {
        workspaceId: fixture.workspaceId,
        documentId: document.id,
        paperId: fixture.paperId,
        version: 1,
        paperFileId: replaced.paperFileId,
        sha256: existing.sha256
      }
    });

    const blocked = await deletePaperFileMetadata(
      {
        fileId: replaced.paperFileId,
        workspaceId: fixture.workspaceId,
        paperId: fixture.paperId,
        objectKey: existing.objectKey
      },
      prisma
    );
    expect(blocked).toEqual({ kind: "in_use" });
    expect(await prisma.paperFile.count({ where: { id: replaced.paperFileId } })).toBe(1);

    await prisma.documentVersion.deleteMany({
      where: { workspaceId: fixture.workspaceId, paperId: fixture.paperId }
    });
    await prisma.document.deleteMany({
      where: { workspaceId: fixture.workspaceId, paperId: fixture.paperId }
    });
    const deleted = await deletePaperFileMetadata(
      {
        fileId: replaced.paperFileId,
        workspaceId: fixture.workspaceId,
        paperId: fixture.paperId,
        objectKey: existing.objectKey
      },
      prisma
    );
    expect(deleted.kind).toBe("deleted");
    expect(await prisma.paperFile.count({ where: { id: replaced.paperFileId } })).toBe(0);
  });

  it("leaves Library removal semantics unchanged", async () => {
    const fixture = await createFixture("library-removal");
    const existing = await createFile(fixture, "library-removal");
    const replaced = await persistS3PaperFileReplacement(
      replacementInput(fixture, existing),
      prisma
    );
    const resource = await prisma.libraryResource.create({
      data: {
        workspaceId: fixture.workspaceId,
        paperId: fixture.paperId,
        category: "PAPER",
        title: `Replacement Library ${run}`,
        ownerId: USER_ID,
        ownerNameSnapshot: "Replacement Tester",
        accessScope: "WORKSPACE",
        state: "ACTIVE"
      }
    });

    await removeLibraryResource(
      {
        userId: USER_ID,
        workspaceId: fixture.workspaceId,
        resourceId: resource.id,
        confirm: true
      },
      prisma
    );

    expect(
      (await prisma.libraryResource.findUniqueOrThrow({ where: { id: resource.id } })).state
    ).toBe("ARCHIVED");
    expect(
      (
        await prisma.workspacePaper.findUniqueOrThrow({
          where: {
            workspaceId_paperId: {
              workspaceId: fixture.workspaceId,
              paperId: fixture.paperId
            }
          }
        })
      ).state
    ).toBe("archived");
    // Removal is a soft retirement; the PaperFile row and object reference stay.
    const rows = await fileRows(fixture);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).toBe(replaced.paperFileId);
    expect(rows[0]!.objectKey).toBe(existing.objectKey);
  });
});
