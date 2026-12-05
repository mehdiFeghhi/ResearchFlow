import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * F-01 cross-route proof: drive the real conference-sync production boundary
 * (no route-level mocks) against a disposable PostgreSQL database and assert
 * that duplicate feed entries resolve to one global Paper through the shared
 * identity service.
 */
const databaseUrl = vi.hoisted(
  () =>
    process.env.PAPER_IDENTITY_TEST_DATABASE_URL ??
    process.env.PAPER_PUBLICATION_TEST_DATABASE_URL ??
    ""
);

vi.mock("@paper-viewer/db", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return {
    prisma: new PrismaClient({
      datasources: { db: { url: databaseUrl || "postgresql://invalid/unused" } }
    })
  };
});

const { prisma } = await import("@paper-viewer/db");
const { syncConferencePapers } = await import("./conference-sync");

const run = `f01-conference-${Date.now()}`;
const venue = "F01TEST";
const year = 2026;
const arxivId = "2405.12345";
const doi = `10.5555/${run}-cross`;
const title = `${run} cross route identity`;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test/i.test(databaseName)) {
    throw new Error(
      `Refusing to run cross-route identity tests against "${databaseName}": the database name must contain "test".`
    );
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);
const describeDb = databaseUrl ? describe : describe.skip;

describeDb("conference sync uses the shared identity service (PostgreSQL)", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.paper.deleteMany({ where: { title: { startsWith: run } } });
    await prisma.$disconnect();
  });

  it("creates one Paper for two feed entries that agree by DOI and arXiv", async () => {
    const feed = {
      meta: { venue, year },
      papers: [
        {
          title,
          arxiv_id: arxivId,
          doi: `https://doi.org/${doi}`,
          authors: ["Cross Route Tester"],
          abstract: "first spelling"
        },
        {
          title: `${title} renamed`,
          arxiv_id: `arXiv:${arxivId}v2`,
          doi: `DOI:${doi.toUpperCase()}`,
          authors: ["Cross Route Tester"],
          abstract: "second spelling"
        }
      ]
    };

    const first = await syncConferencePapers(feed);
    expect(first.entries).toBe(2);
    expect(first.createdPapers).toBe(1);
    expect(await prisma.paper.count({ where: { doi } })).toBe(1);
    expect(await prisma.paper.count({ where: { arxivId } })).toBe(1);

    const second = await syncConferencePapers(feed);
    expect(second.createdPapers).toBe(0);
    expect(await prisma.paper.count({ where: { doi } })).toBe(1);
    expect(await prisma.paper.count({ where: { arxivId } })).toBe(1);
    expect(
      await prisma.conferenceEntry.count({
        where: { venue, year, paper: { doi } }
      })
    ).toBe(1);
  });
});
