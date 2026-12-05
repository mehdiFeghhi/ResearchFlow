import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { ensureLibraryResourceForWorkspacePaper } from "@paper-viewer/db/library-resources";
import { publishPaperOnce, type PaperPublicationResult } from "./paper-publication";

/**
 * B-3 — real-PostgreSQL concurrency tests.
 *
 * Two requests enter the same publication critical section concurrently. The
 * advisory lock is the only serialization mechanism; the assertions prove that
 * exactly one Paper row is created and that a second Workspace can still attach
 * the same global Paper without creating a twin.
 *
 * Set PAPER_PUBLICATION_TEST_DATABASE_URL to a disposable PostgreSQL database
 * whose name contains "test". The suite is skipped otherwise.
 */
const databaseUrl = process.env.PAPER_PUBLICATION_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test/i.test(databaseName)) {
    throw new Error(
      `Refusing to run paperwork concurrency tests against "${databaseName}": the database name must contain "test".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("PAPER_PUBLICATION_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const run = `paper-publication-${Date.now()}`;
const USER_ID = `${run}-user`;
const WS_A = `${run}-ws-a`;
const WS_B = `${run}-ws-b`;

let prisma: PrismaClient;
let arxivSequence = 1;
const nextArxivId = () => `2601.${String(10000 + arxivSequence++).padStart(5, "0")}`;

async function publish(params: {
  workspaceId: string;
  paperId: string;
  title: string;
  arxivId?: string;
}): Promise<PaperPublicationResult<string>> {
  return publishPaperOnce({
    db: prisma,
    userId: USER_ID,
    workspaceId: params.workspaceId,
    identity: {
      title: params.title,
      arxivId: params.arxivId ?? null,
      source: params.arxivId ? "arxiv" : "manual"
    },
    metadata: {
      id: params.paperId,
      authors: ["Concurrency Tester"]
    },
    publish: async (tx, resolved) => {
      await tx.workspacePaper.create({
        data: {
          workspaceId: params.workspaceId,
          paperId: resolved.paper.id,
          importedById: USER_ID
        }
      });
      await ensureLibraryResourceForWorkspacePaper(tx, {
        workspaceId: params.workspaceId,
        paperId: resolved.paper.id,
        syncState: true
      });
      return resolved.paper.id;
    }
  });
}

describeDb("B-3 paper publication concurrency (PostgreSQL)", () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
    await prisma.user.create({
      data: {
        id: USER_ID,
        email: `${run}@example.test`,
        name: "Concurrency Tester",
        passwordHash: "not-used"
      }
    });
    for (const [workspaceId, name] of [
      [WS_A, "Publication A"],
      [WS_B, "Publication B"]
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
    await prisma.workspace.deleteMany({ where: { id: { in: [WS_A, WS_B] } } });
    await prisma.paper.deleteMany({ where: { title: { startsWith: run } } });
    await prisma.user.deleteMany({ where: { id: USER_ID } });
    await prisma.$disconnect();
  });

  it("publishes one Paper when two requests race in the same Workspace", async () => {
    const title = `${run} races once`;
    const draftA = `${run}-paper-a`;
    const draftB = `${run}-paper-b`;

    const results = await Promise.all([
      publish({ workspaceId: WS_A, paperId: draftA, title }),
      publish({ workspaceId: WS_A, paperId: draftB, title })
    ]);

    const created = results.filter((result) => result.kind === "created");
    const duplicates = results.filter((result) => result.kind === "duplicate");
    expect(created).toHaveLength(1);
    expect(duplicates).toHaveLength(1);

    const published = created[0]!;
    const duplicate = duplicates[0]!;
    expect(published.kind === "created" ? published.value : null).toBe(
      duplicate.kind === "duplicate" ? duplicate.paperId : null
    );

    const paperIds = results.map((result) =>
      result.kind === "created" ? result.value : result.paperId
    );
    expect(new Set(paperIds).size).toBe(1);
    const canonicalPaperId = paperIds[0]!;
    expect(await prisma.paper.count({ where: { title } })).toBe(1);
    expect(
      await prisma.workspacePaper.count({
        where: { workspaceId: WS_A, paperId: canonicalPaperId }
      })
    ).toBe(1);
  });

  it("reuses the same Paper in a different Workspace without duplicating it", async () => {
    const title = `${run} shared across workspaces`;
    const arxivId = nextArxivId();

    const first = await publish({
      workspaceId: WS_A,
      paperId: `${run}-shared-a`,
      title,
      arxivId
    });
    const second = await publish({
      workspaceId: WS_B,
      paperId: `${run}-shared-b`,
      title,
      arxivId
    });

    expect(first.kind).toBe("created");
    expect(second.kind).toBe("created");
    const firstId = first.kind === "created" ? first.value : null;
    const secondId = second.kind === "created" ? second.value : null;
    expect(secondId).toBe(firstId);
    const canonicalPaperId = firstId!;
    expect(await prisma.paper.count({ where: { title } })).toBe(1);
    expect(
      await prisma.workspacePaper.count({ where: { paperId: canonicalPaperId } })
    ).toBe(2);
  });
});
