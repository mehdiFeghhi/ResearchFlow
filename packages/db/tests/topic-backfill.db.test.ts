import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { truncateDisposableFixture } from "../../../test-support/truncate-fixtures";
import { runTopicBackfill } from "../src/topic-backfill";

/**
 * P2-T02 database-invariant tests.
 *
 * These need a real, disposable PostgreSQL database with the full migration
 * history applied. The normal unit-test job skips them. To run them:
 *
 *   dropdb --if-exists paper_viewer_p2t02_test && createdb paper_viewer_p2t02_test
 *   DATABASE_URL=… DIRECT_URL=… pnpm --filter @paper-viewer/db prisma:migrate:deploy
 *   P2_T02_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/db test:topic-backfill-db
 *
 * The tests deliberately use raw SQL for malformed arrays (NULL elements) so
 * they exercise the same reads the operator script performs.
 */
const databaseUrl = process.env.P2_T02_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|p2_t02/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive topic backfill tests against "${databaseName}": the database name must contain "test" or "p2_t02".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("P2_T02_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) {
  assertDisposableDatabase(databaseUrl);
}

const describeDb = databaseUrl ? describe : describe.skip;

let prisma: PrismaClient;
let sequence = 0;

async function seedWorkspace(): Promise<{ userId: string; workspaceId: string }> {
  sequence += 1;
  const user = await prisma.user.create({
    data: { email: `p2t02-user-${sequence}@example.com`, passwordHash: "test" }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `P2T02 Workspace ${sequence}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  return { userId: user.id, workspaceId: workspace.id };
}

async function seedPreferences(
  workspaceId: string,
  topics: string[],
  keywords: string[] = []
): Promise<void> {
  await prisma.researchPreferences.create({
    data: { workspaceId, topics, keywords }
  });
}

async function seedPaper(workspaceId: string, tags: string[]): Promise<string> {
  sequence += 1;
  const paper = await prisma.paper.create({
    data: {
      title: `P2T02 Paper ${sequence}`,
      authors: [],
      source: "test",
      sourceId: `p2t02-source-${sequence}`
    }
  });
  await prisma.workspacePaper.create({
    data: { workspaceId, paperId: paper.id, tags }
  });
  return paper.id;
}

async function topicsIn(workspaceId: string) {
  return prisma.topic.findMany({
    where: { workspaceId },
    orderBy: [{ name: "asc" }, { id: "asc" }]
  });
}

async function linksIn(workspaceId: string) {
  return prisma.workspacePaperTopic.findMany({
    where: { workspaceId },
    orderBy: [{ paperId: "asc" }, { topicId: "asc" }]
  });
}

async function legacyPreferences(
  workspaceId: string
): Promise<{ topics: Array<string | null>; keywords: Array<string | null> }> {
  const rows = await prisma.$queryRaw<
    Array<{ topics: Array<string | null>; keywords: Array<string | null> }>
  >`
    SELECT "topics", "keywords" FROM "ResearchPreferences" WHERE "workspaceId" = ${workspaceId}
  `;
  return rows[0]!;
}

async function legacyTags(workspaceId: string): Promise<Array<string | null>> {
  const rows = await prisma.$queryRaw<Array<{ tags: Array<string | null> }>>`
    SELECT "tags" FROM "WorkspacePaper" WHERE "workspaceId" = ${workspaceId} ORDER BY "id" ASC
  `;
  return rows.flatMap((row) => row.tags);
}

describeDb("P2-T02 legacy topic backfill", () => {
  beforeAll(() => {
    prisma = new PrismaClient({ datasourceUrl: databaseUrl! });
  });

  beforeEach(async () => {
    await truncateDisposableFixture(
      prisma,
      'TRUNCATE TABLE "WorkspacePaperTopic", "Topic", "WorkspacePaper", "ResearchPreferences", "Paper", "WorkspaceMembership", "Workspace", "User" RESTART IDENTITY CASCADE'
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("migrates preference topics into distinct root topics", async () => {
    const { workspaceId } = await seedWorkspace();
    await seedPreferences(workspaceId, ["LLM Serving", "KV Cache", "LLM Serving"]);

    const report = await runTopicBackfill(prisma, { dryRun: false });

    const topics = await topicsIn(workspaceId);
    expect(topics.map((topic) => topic.name)).toEqual(["KV Cache", "LLM Serving"]);
    expect(topics.every((topic) => topic.parentId === null && topic.depth === 0)).toBe(true);
    expect(topics.every((topic) => /^[a-z0-9-]+-[0-9a-f]{10}$/.test(topic.slug))).toBe(true);
    expect(report.totals.topicsCreated).toBe(2);
    expect(report.workspaces[0]!.preferencesTopics).toMatchObject({
      entries: 3,
      accepted: 3,
      rejected: 0,
      createdTopics: 2,
      reusedTopics: 1
    });
    expect((await legacyPreferences(workspaceId)).topics).toEqual([
      "LLM Serving",
      "KV Cache",
      "LLM Serving"
    ]);
  });

  it("migrates keywords and merges only exact case-insensitive identities", async () => {
    const { workspaceId } = await seedWorkspace();
    await seedPreferences(
      workspaceId,
      ["LLM Serving"],
      ["llm serving", "Retrieval Augmented Generation"]
    );

    const report = await runTopicBackfill(prisma, { dryRun: false });

    const topics = await topicsIn(workspaceId);
    expect(topics.map((topic) => topic.name)).toEqual([
      "LLM Serving",
      "Retrieval Augmented Generation"
    ]);
    expect(report.workspaces[0]!.preferencesKeywords).toMatchObject({
      entries: 2,
      accepted: 2,
      createdTopics: 1,
      reusedTopics: 1
    });
    // The explicit topic keeps its display casing; the keyword does not rename it.
    expect(topics.find((topic) => topic.name.toLowerCase() === "llm serving")!.name).toBe(
      "LLM Serving"
    );
    expect((await legacyPreferences(workspaceId)).keywords).toEqual([
      "llm serving",
      "Retrieval Augmented Generation"
    ]);
  });

  it("migrates paper tags into workspace-scoped associations", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const firstPaper = await seedPaper(workspaceId, ["KV Cache", "LLM Serving", "kv cache"]);
    const secondPaper = await seedPaper(workspaceId, ["LLM Serving"]);

    const report = await runTopicBackfill(prisma, { dryRun: false });

    const topics = await topicsIn(workspaceId);
    expect(topics.map((topic) => topic.name)).toEqual(["KV Cache", "LLM Serving"]);

    const links = await linksIn(workspaceId);
    expect(links).toHaveLength(3);
    expect(links.every((link) => link.workspaceId === workspaceId)).toBe(true);
    expect(links.filter((link) => link.paperId === firstPaper)).toHaveLength(2);
    expect(links.filter((link) => link.paperId === secondPaper)).toHaveLength(1);
    expect(new Set(links.map((link) => link.topicId))).toEqual(new Set(topics.map((topic) => topic.id)));
    expect(report.workspaces[0]!.paperTags).toMatchObject({
      papers: 2,
      entries: 4,
      accepted: 4,
      rejected: 0,
      createdTopics: 2,
      associationsCreated: 3,
      associationsExisting: 0
    });
    expect(await legacyTags(workspaceId)).toEqual(
      expect.arrayContaining(["KV Cache", "LLM Serving", "kv cache"])
    );
    expect(userId).toBeDefined();
  });

  it("deduplicates repeated values within and across sources", async () => {
    const { workspaceId } = await seedWorkspace();
    await seedPreferences(workspaceId, ["A", "a", " A "], ["a", "A"]);
    await seedPaper(workspaceId, ["a", "A", " a "]);

    await runTopicBackfill(prisma, { dryRun: false, batchSize: 1 });

    const topics = await topicsIn(workspaceId);
    expect(topics).toHaveLength(1);
    expect(topics[0]!.name).toBe("A");
    expect(await linksIn(workspaceId)).toHaveLength(1);
  });

  it("resolves case-insensitive collisions without creating duplicates", async () => {
    const { workspaceId } = await seedWorkspace();
    await seedPreferences(workspaceId, ["LLM Serving", "llm serving", "LLM  SERVING"]);

    await runTopicBackfill(prisma, { dryRun: false });

    const topics = await topicsIn(workspaceId);
    expect(topics).toHaveLength(1);
    expect(topics[0]!.name).toBe("LLM Serving");
    expect(topics[0]!.slug).toMatch(/^llm-serving-[0-9a-f]{10}$/);
  });

  it("gives distinct identities with the same readable base distinct stable slugs", async () => {
    const { workspaceId } = await seedWorkspace();
    await seedPaper(workspaceId, ["LLM Serving", "llm-serving", "LLM/Serving"]);

    const first = await runTopicBackfill(prisma, { dryRun: false, batchSize: 1 });
    const topics = await topicsIn(workspaceId);
    expect(topics).toHaveLength(3);
    expect(new Set(topics.map((topic) => topic.slug)).size).toBe(3);
    expect(topics.every((topic) => topic.slug.startsWith("llm-serving-"))).toBe(true);
    expect(first.workspaces[0]!.paperTags.createdTopics).toBe(3);

    const before = topics.map((topic) => [topic.name, topic.slug]);
    const second = await runTopicBackfill(prisma, { dryRun: false, batchSize: 2 });
    const after = (await topicsIn(workspaceId)).map((topic) => [topic.name, topic.slug]);
    expect(after).toEqual(before);
    expect(second.workspaces[0]!.paperTags.createdTopics).toBe(0);
    expect(second.workspaces[0]!.paperTags.reusedTopics).toBe(3);
  });

  it("rejects empty and NULL legacy entries while preserving them", async () => {
    const { workspaceId } = await seedWorkspace();
    await seedPreferences(workspaceId, ["Valid"]);
    await prisma.$executeRaw`
      UPDATE "ResearchPreferences"
      SET "topics" = ARRAY['Valid', NULL, '', '   ']::text[],
          "keywords" = ARRAY[NULL, '  ']::text[]
      WHERE "workspaceId" = ${workspaceId}
    `;
    const paperId = await seedPaper(workspaceId, ["Good"]);
    await prisma.$executeRaw`
      UPDATE "WorkspacePaper"
      SET "tags" = ARRAY['Good', NULL, '', '   ']::text[]
      WHERE "workspaceId" = ${workspaceId} AND "paperId" = ${paperId}
    `;

    const report = await runTopicBackfill(prisma, { dryRun: false });

    expect((await topicsIn(workspaceId)).map((topic) => topic.name)).toEqual(["Good", "Valid"]);
    expect(await linksIn(workspaceId)).toHaveLength(1);
    expect(report.workspaces[0]!.preferencesTopics.rejected).toBe(3);
    expect(report.workspaces[0]!.preferencesKeywords.rejected).toBe(2);
    expect(report.workspaces[0]!.paperTags.rejected).toBe(3);
    expect(report.totals.legacyEntriesRejected).toBe(8);

    const legacy = await legacyPreferences(workspaceId);
    expect(legacy.topics).toEqual(["Valid", null, "", "   "]);
    expect((await legacyTags(workspaceId))[0]).toEqual("Good");
  });

  it("skips preferences whose workspace does not exist without guessing ownership", async () => {
    const orphanWorkspaceId = `missing-workspace-p2t02-${++sequence}`;
    await seedPreferences(orphanWorkspaceId, ["Orphan Topic"], ["Orphan Keyword"]);

    const report = await runTopicBackfill(prisma, { dryRun: false });

    expect(await prisma.topic.count()).toBe(0);
    expect(report.orphanPreferences.count).toBe(1);
    expect(report.orphanPreferences.sampleWorkspaceIds).toEqual([orphanWorkspaceId]);
    expect(report.orphanWorkspacePapers).toBe(0);
    // The orphan row itself is untouched.
    expect(await prisma.researchPreferences.count({ where: { workspaceId: orphanWorkspaceId } })).toBe(1);
  });

  it("keeps identical names and tags isolated per workspace", async () => {
    const first = await seedWorkspace();
    const second = await seedWorkspace();
    await seedPreferences(first.workspaceId, ["Shared Topic"]);
    await seedPreferences(second.workspaceId, ["Shared Topic"]);
    await seedPaper(first.workspaceId, ["Shared Tag"]);
    await seedPaper(second.workspaceId, ["Shared Tag"]);

    const report = await runTopicBackfill(prisma, { dryRun: false });

    const firstTopics = await topicsIn(first.workspaceId);
    const secondTopics = await topicsIn(second.workspaceId);
    expect(firstTopics).toHaveLength(2);
    expect(secondTopics).toHaveLength(2);
    expect(firstTopics.map((topic) => topic.id)).not.toEqual(secondTopics.map((topic) => topic.id));
    expect(report.workspacesProcessed).toBe(2);
    expect(report.totals.topicsCreated).toBe(4);
    expect(report.totals.paperTagAssociationsCreated).toBe(2);

    // Composite keys make a cross-workspace association impossible; the engine
    // also never queries papers from another workspace.
    const links = await prisma.workspacePaperTopic.findMany();
    for (const link of links) {
      const topic = await prisma.topic.findUniqueOrThrow({ where: { id: link.topicId } });
      expect(topic.workspaceId).toBe(link.workspaceId);
    }
  });

  it("can restrict a run to one workspace", async () => {
    const first = await seedWorkspace();
    const second = await seedWorkspace();
    await seedPreferences(first.workspaceId, ["First Topic"]);
    await seedPreferences(second.workspaceId, ["Second Topic"]);

    const report = await runTopicBackfill(prisma, {
      dryRun: false,
      workspaceId: first.workspaceId
    });

    expect(report.workspacesScanned).toBe(1);
    expect((await topicsIn(first.workspaceId)).map((topic) => topic.name)).toEqual(["First Topic"]);
    expect(await prisma.topic.count({ where: { workspaceId: second.workspaceId } })).toBe(0);
  });

  it("is idempotent and never duplicates associations", async () => {
    const { workspaceId } = await seedWorkspace();
    await seedPreferences(workspaceId, ["LLM Serving"], ["KV Cache"]);
    await seedPaper(workspaceId, ["KV Cache", "LLM Serving"]);
    await seedPaper(workspaceId, ["LLM Serving"]);

    const first = await runTopicBackfill(prisma, { dryRun: false, batchSize: 1 });
    const firstTopics = (await topicsIn(workspaceId)).map((topic) => ({
      id: topic.id,
      name: topic.name,
      slug: topic.slug
    }));
    const firstLinks = await linksIn(workspaceId);
    expect(first.totals.topicsCreated).toBe(2);
    expect(first.totals.paperTagAssociationsCreated).toBe(3);

    const second = await runTopicBackfill(prisma, { dryRun: false, batchSize: 2 });
    expect((await topicsIn(workspaceId)).map((topic) => ({
      id: topic.id,
      name: topic.name,
      slug: topic.slug
    }))).toEqual(firstTopics);
    expect(await linksIn(workspaceId)).toEqual(firstLinks);
    expect(second.totals.topicsCreated).toBe(0);
    expect(second.totals.paperTagAssociationsCreated).toBe(0);
    expect(second.totals.topicsReused).toBeGreaterThan(0);
    expect(second.totals.paperTagAssociationsExisting).toBe(3);
  });

  it("resumes safely after a partial failure", async () => {
    const { workspaceId } = await seedWorkspace();
    await seedPreferences(workspaceId, ["Preference Topic"]);
    await seedPaper(workspaceId, ["First Tag"]);
    await seedPaper(workspaceId, ["Second Tag"]);

    const failed = await runTopicBackfill(prisma, {
      dryRun: false,
      batchSize: 1,
      onProgress: (event) => {
        if (event.event === "workspace_phase" && event.phase === "papers.tags") {
          throw new Error("simulated interruption");
        }
      }
    });

    expect(failed.workspacesFailed).toBe(1);
    expect(failed.failures[0]!.message).toBe("simulated interruption");
    // At least the preference batch and the first paper page committed.
    expect(await prisma.topic.count({ where: { workspaceId } })).toBeGreaterThanOrEqual(1);

    const resumed = await runTopicBackfill(prisma, { dryRun: false, batchSize: 2 });

    expect(resumed.workspacesFailed).toBe(0);
    expect((await topicsIn(workspaceId)).map((topic) => topic.name)).toEqual([
      "First Tag",
      "Preference Topic",
      "Second Tag"
    ]);
    expect(await linksIn(workspaceId)).toHaveLength(2);
    expect(new Set((await linksIn(workspaceId)).map((link) => `${link.paperId}:${link.topicId}`)).size).toBe(2);
  });

  it("allows concurrent runs without duplicate logical topics or links", async () => {
    const { workspaceId } = await seedWorkspace();
    await seedPreferences(workspaceId, ["Shared"], ["shared", "Keyword"]);
    await seedPaper(workspaceId, ["Shared", "Paper Tag"]);
    await seedPaper(workspaceId, ["paper tag", "Shared"]);

    const secondClient = new PrismaClient({ datasourceUrl: databaseUrl! });
    try {
      const [first, second] = await Promise.all([
        runTopicBackfill(prisma, { dryRun: false, batchSize: 1 }),
        runTopicBackfill(secondClient, { dryRun: false, batchSize: 2 })
      ]);

      expect(first.workspacesFailed).toBe(0);
      expect(second.workspacesFailed).toBe(0);
      expect(await prisma.topic.count({ where: { workspaceId } })).toBe(3);
      const links = await linksIn(workspaceId);
      expect(links).toHaveLength(4);
      expect(new Set(links.map((link) => `${link.paperId}:${link.topicId}`)).size).toBe(4);
      expect(
        await prisma.topic.count({
          where: { workspaceId, parentId: null, name: "Shared" }
        })
      ).toBe(1);
    } finally {
      await secondClient.$disconnect();
    }
  });

  it("dry-run reports the same plan without writing anything", async () => {
    const { workspaceId } = await seedWorkspace();
    await seedPreferences(workspaceId, ["A", "a", "B"]);
    await seedPaper(workspaceId, ["B", "C"]);

    const dry = await runTopicBackfill(prisma, { dryRun: true, batchSize: 1 });

    expect(await prisma.topic.count({ where: { workspaceId } })).toBe(0);
    expect(await prisma.workspacePaperTopic.count({ where: { workspaceId } })).toBe(0);
    expect(dry.dryRun).toBe(true);
    expect(dry.totals.topicsCreated).toBe(3);
    expect(dry.totals.paperTagAssociationsCreated).toBe(2);
    // The planner keeps duplicate values across batches as reuse, not creation.
    expect(dry.workspaces[0]!.preferencesTopics.createdTopics).toBe(2);
    expect(dry.workspaces[0]!.preferencesTopics.reusedTopics).toBe(1);

    const actual = await runTopicBackfill(prisma, { dryRun: false, batchSize: 1 });
    expect(actual.totals.topicsCreated).toBe(dry.totals.topicsCreated);
    expect(actual.totals.paperTagAssociationsCreated).toBe(dry.totals.paperTagAssociationsCreated);
    expect((await topicsIn(workspaceId)).map((topic) => topic.name)).toEqual(["A", "B", "C"]);
  });

  it("preserves every legacy row and array across runs", async () => {
    const { workspaceId } = await seedWorkspace();
    await seedPreferences(workspaceId, ["Topic X"], ["Keyword Y"]);
    await seedPaper(workspaceId, ["Tag Z"]);
    const preferencesBefore = await legacyPreferences(workspaceId);
    const tagsBefore = await legacyTags(workspaceId);
    const legacyFilterBefore = await prisma.workspacePaper.findMany({
      where: { workspaceId, tags: { has: "Tag Z" } },
      select: { paperId: true }
    });
    const countsBefore = {
      topics: await prisma.topic.count(),
      links: await prisma.workspacePaperTopic.count(),
      papers: await prisma.workspacePaper.count(),
      preferences: await prisma.researchPreferences.count()
    };

    await runTopicBackfill(prisma, { dryRun: false });
    await runTopicBackfill(prisma, { dryRun: false });

    expect(await legacyPreferences(workspaceId)).toEqual(preferencesBefore);
    expect(await legacyTags(workspaceId)).toEqual(tagsBefore);
    // The existing library `?tag=` path still sees the same rows.
    expect(
      await prisma.workspacePaper.findMany({
        where: { workspaceId, tags: { has: "Tag Z" } },
        select: { paperId: true }
      })
    ).toEqual(legacyFilterBefore);
    expect(await prisma.workspacePaper.count()).toBe(countsBefore.papers);
    expect(await prisma.researchPreferences.count()).toBe(countsBefore.preferences);
    expect(await prisma.topic.count()).toBe(countsBefore.topics + 3);
    expect(await prisma.workspacePaperTopic.count()).toBe(countsBefore.links + 1);
  });
});
