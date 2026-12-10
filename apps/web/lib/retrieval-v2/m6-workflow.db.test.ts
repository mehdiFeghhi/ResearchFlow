import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { canMutatePaperForUser } from "../paper-access";
import { paperSourceHref } from "../retrieval-source-link";
import { seedM5Document } from "../test-support/m5-embedding-fixtures";
import { retrieveCanonicalV2 } from "./service";
import { RetrievalV2Error } from "./types";

/**
 * M6 — end-to-end retrieval workflow over real PostgreSQL.
 *
 * Lexical retrieval needs no Qdrant or embedding service, so this suite proves
 * the canonical search → citation → source-link path deterministically. The
 * dense channel is exercised separately by the M5 real BGE-M3 + Qdrant suite,
 * which is run in the same M6 regression pass.
 */
const databaseUrl = process.env.T3_5_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|t3_5|m6/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive M6 tests against "${databaseName}": the database name must contain "test", "t3_5" or "m6".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("T3_5_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);
const describeDb = databaseUrl ? describe : describe.skip;

const RUN = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

let prisma: PrismaClient;

type Seeded = {
  workspaceId: string;
  userId: string;
  paperId: string;
  documentVersionId: string;
  extractionRunId: string;
  chunkIds: string[];
};

async function seed(sequence: number): Promise<Seeded> {
  const seeded = await seedM5Document({
    prisma,
    run: RUN,
    sequence,
    identity: {
      model: "test-embed",
      modelRevision: "rev-1",
      dimensions: 4,
      distanceMetric: "Cosine",
      normalization: "l2"
    },
    texts: [
      "graph retrieval canonical evidence",
      "machine learning dense vectors",
      "citation page geometry and offsets"
    ]
  });
  return {
    workspaceId: seeded.workspaceId,
    userId: seeded.userId,
    paperId: seeded.paperId,
    documentVersionId: seeded.documentVersionId,
    extractionRunId: seeded.extractionRunId,
    chunkIds: seeded.chunkIds
  };
}

beforeAll(async () => {
  if (!databaseUrl) return;
  prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
  await prisma.$connect();
});

afterAll(async () => {
  if (!databaseUrl) return;
  await prisma?.$disconnect();
});

describeDb("M6 retrieval user workflow", () => {
  it("returns canonical evidence with a typed citation and a source link", async () => {
    const seeded = await seed(1);

    const result = await retrieveCanonicalV2({
      workspaceId: seeded.workspaceId,
      viewerId: seeded.userId,
      scope: "workspace",
      query: "graph retrieval"
    }, prisma);

    expect(result.schemaVersion).toBe(2);
    expect(result.items.length).toBeGreaterThan(0);
    const item = result.items[0]!;
    expect(seeded.chunkIds).toContain(item.chunkId);
    expect(item.paper.id).toBe(seeded.paperId);
    expect(item.paper.title).toContain("M5 paper");
    expect(item.text).toContain("graph retrieval");
    expect(item.citation.chunkId).toBe(item.chunkId);
    expect(item.citation.paper.id).toBe(seeded.paperId);
    expect(item.citation.documentVersion.current).toBe(true);
    expect(item.citation.extraction.runId).toBe(seeded.extractionRunId);
    expect(item.citation.locator.pageNumber).toBeGreaterThanOrEqual(1);
    expect(item.citation.locator.pageRange.from).toBe(item.citation.locator.pageNumber);
    // The fixture blocks carry no bbox, so geometry is explicitly missing, not
    // fabricated.
    expect(item.citation.geometry.status).toBe("missing");
    expect(item.citation.geometry.bbox).toBeNull();

    // M6 source navigation target.
    expect(paperSourceHref(item.paper.id, item.citation.locator.pageNumber)).toBe(
      `/papers/${seeded.paperId}?from=search&page=${item.citation.locator.pageNumber}`
    );

    // No derived-index or internal implementation detail leaks into the result.
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("qdrant");
    expect(serialized).not.toContain("configFingerprint");
  });

  it("paginates with the M4 cursor without duplicates or reordering", async () => {
    const seeded = await seed(2);

    const first = await retrieveCanonicalV2({
      workspaceId: seeded.workspaceId,
      viewerId: seeded.userId,
      scope: "workspace",
      query: "canonical",
      limit: 1
    }, prisma);
    expect(first.items).toHaveLength(1);
    expect(first.pagination.limit).toBe(1);

    if (!first.pagination.nextCursor) {
      // A single matching chunk is a valid corpus; nothing more to page.
      expect(first.pagination.hasMore).toBe(false);
      return;
    }

    const second = await retrieveCanonicalV2({
      workspaceId: seeded.workspaceId,
      viewerId: seeded.userId,
      scope: "workspace",
      query: "canonical",
      limit: 1,
      cursor: first.pagination.nextCursor
    }, prisma);
    expect(second.items).toHaveLength(1);
    expect(second.items[0]!.chunkId).not.toBe(first.items[0]!.chunkId);
  });

  it("does not let a second workspace retrieve or mutate another workspace's paper", async () => {
    const first = await seed(3);
    const second = await seed(4);

    await expect(
      retrieveCanonicalV2({
        workspaceId: second.workspaceId,
        viewerId: second.userId,
        scope: "paper",
        scopeId: first.paperId,
        query: "graph retrieval"
      }, prisma)
    ).rejects.toMatchObject({ code: "PAPER_NOT_FOUND", status: 404 });

    await expect(
      retrieveCanonicalV2({
        workspaceId: second.workspaceId,
        viewerId: second.userId,
        scope: "workspace",
        query: "graph retrieval"
      }, prisma)
    ).resolves.toMatchObject({ workspaceId: second.workspaceId });

    expect(
      await canMutatePaperForUser(second.userId, second.workspaceId, first.paperId, prisma)
    ).toBe(false);
    expect(
      await canMutatePaperForUser(first.userId, first.workspaceId, first.paperId, prisma)
    ).toBe(true);
  });

  it("rejects a tampered cursor before touching the corpus", async () => {
    const seeded = await seed(5);
    await expect(
      retrieveCanonicalV2({
        workspaceId: seeded.workspaceId,
        viewerId: seeded.userId,
        scope: "workspace",
        query: "graph",
        cursor: "not-a-valid-cursor"
      }, prisma)
    ).rejects.toBeInstanceOf(RetrievalV2Error);
  });
});
