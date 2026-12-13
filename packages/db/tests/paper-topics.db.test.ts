import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { truncateDisposableFixture } from "../../../test-support/truncate-fixtures";
import { syncPaperTopics, syncPaperTopicsInTransaction } from "../src/paper-topics";
import { getTopicSubtreeIds } from "../src/topic-graph";

/**
 * P2-T05 real-PostgreSQL tests for canonical paper-topic dual-write and
 * descendant filtering. Run with:
 *
 *   P2_T05_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/db test:paper-topics-db
 */
const databaseUrl = process.env.P2_T05_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|p2_t05/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive paper-topic tests against "${databaseName}": the database name must contain "test" or "p2_t05".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("P2_T05_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;

let prisma: PrismaClient;
let sequence = 0;

async function seedWorkspace(): Promise<{ userId: string; workspaceId: string }> {
  sequence += 1;
  const user = await prisma.user.create({
    data: { email: `p2t05-user-${sequence}@example.com`, passwordHash: "test" }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `P2T05 Workspace ${sequence}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  return { userId: user.id, workspaceId: workspace.id };
}

async function seedPaper(
  workspaceId: string,
  userId: string | null
): Promise<{ paperId: string; workspacePaperId: string }> {
  sequence += 1;
  const paper = await prisma.paper.create({
    data: {
      title: `P2T05 Paper ${sequence}`,
      authors: [],
      source: "test",
      sourceId: `p2t05-source-${sequence}`
    }
  });
  const link = await prisma.workspacePaper.create({
    data: { workspaceId, paperId: paper.id, importedById: userId, tags: [] }
  });
  return { paperId: paper.id, workspacePaperId: link.id };
}

async function createTopic(
  workspaceId: string,
  name: string,
  parentId: string | null = null,
  depth = 0
): Promise<string> {
  sequence += 1;
  const topic = await prisma.topic.create({
    data: {
      workspaceId,
      parentId,
      name,
      slug: `p2t05-${sequence}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      depth
    }
  });
  return topic.id;
}

describeDb("P2-T05 canonical paper-topic projection", () => {
  beforeAll(() => {
    prisma = new PrismaClient({ datasourceUrl: databaseUrl! });
  });

  beforeEach(async () => {
    await truncateDisposableFixture(
      prisma,
      'TRUNCATE TABLE "TopicRelation", "WorkspacePaperTopic", "Topic", "WorkspacePaper", "ResearchPreferences", "Paper", "WorkspaceMembership", "Workspace", "User" RESTART IDENTITY CASCADE'
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("creates canonical roots, links and the legacy tag projection idempotently", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const { paperId } = await seedPaper(workspaceId, userId);

    const first = await syncPaperTopics(prisma, {
      workspaceId,
      paperId,
      actorId: userId,
      newTopicNames: ["LLM Serving", "KV Cache"],
      mode: "replace"
    });
    expect(first.topicIds).toHaveLength(2);
    expect(first.createdTopicIds).toHaveLength(2);
    expect(first.legacyTags.sort()).toEqual(["KV Cache", "LLM Serving"]);
    expect(await prisma.topic.count({ where: { workspaceId } })).toBe(2);
    expect(await prisma.workspacePaperTopic.count({ where: { workspaceId, paperId } })).toBe(2);

    const second = await syncPaperTopics(prisma, {
      workspaceId,
      paperId,
      actorId: userId,
      newTopicNames: ["llm serving", "KV Cache"],
      mode: "replace"
    });
    expect(second.createdTopicIds).toEqual([]);
    expect(second.topicIds.sort()).toEqual(first.topicIds.slice().sort());
    expect(await prisma.topic.count({ where: { workspaceId } })).toBe(2);
    expect(await prisma.workspacePaperTopic.count({ where: { workspaceId, paperId } })).toBe(2);
  });

  it("reuses an explicit canonical id and scopes unknown ids to the workspace", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const other = await seedWorkspace();
    const ownTopic = await createTopic(workspaceId, "Own Topic");
    const foreignTopic = await createTopic(other.workspaceId, "Foreign Topic");
    const { paperId } = await seedPaper(workspaceId, userId);

    const result = await syncPaperTopics(prisma, {
      workspaceId,
      paperId,
      actorId: userId,
      topicIds: [ownTopic, foreignTopic, "missing"],
      newTopicNames: [],
      mode: "replace"
    });
    expect(result.topicIds).toEqual([ownTopic]);
    expect(await prisma.workspacePaperTopic.count({ where: { workspaceId, paperId } })).toBe(1);
    expect(
      await prisma.workspacePaperTopic.count({
        where: { workspaceId: other.workspaceId, topicId: foreignTopic }
      })
    ).toBe(0);
  });

  it("preserves curated tags in fill mode while still writing links", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const { paperId, workspacePaperId } = await seedPaper(workspaceId, userId);
    await prisma.workspacePaper.update({
      where: { id: workspacePaperId },
      data: { tags: ["curated-tag"] }
    });

    const result = await syncPaperTopics(prisma, {
      workspaceId,
      paperId,
      actorId: userId,
      newTopicNames: ["Analysis Topic"],
      mode: "fill"
    });
    expect(result.legacyTags).toEqual(["curated-tag"]);
    expect(await prisma.workspacePaperTopic.count({ where: { workspaceId, paperId } })).toBe(1);
    expect((await prisma.workspacePaper.findUnique({ where: { id: workspacePaperId } }))?.tags).toEqual([
      "curated-tag"
    ]);
  });

  it("rolls back topic, link and tag writes with the caller transaction", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const { paperId, workspacePaperId } = await seedPaper(workspaceId, userId);

    await expect(
      prisma.$transaction(async (tx) => {
        await syncPaperTopicsInTransaction(tx, {
          workspaceId,
          paperId,
          actorId: userId,
          newTopicNames: ["Rolled Back Topic"],
          mode: "replace"
        });
        throw new Error("force rollback");
      })
    ).rejects.toThrow("force rollback");

    expect(await prisma.topic.count({ where: { workspaceId } })).toBe(0);
    expect(await prisma.workspacePaperTopic.count({ where: { workspaceId, paperId } })).toBe(0);
    expect((await prisma.workspacePaper.findUnique({ where: { id: workspacePaperId } }))?.tags).toEqual([]);
  });

  it("keeps one canonical root and one link under concurrent writers", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const { paperId } = await seedPaper(workspaceId, userId);
    const second = new PrismaClient({ datasourceUrl: databaseUrl! });

    try {
      const results = await Promise.all([
        syncPaperTopics(prisma, {
          workspaceId,
          paperId,
          actorId: userId,
          newTopicNames: ["Concurrent Topic"],
          mode: "replace"
        }),
        syncPaperTopics(second, {
          workspaceId,
          paperId,
          actorId: userId,
          newTopicNames: ["concurrent topic"],
          mode: "replace"
        })
      ]);
      expect(results[0]!.topicIds).toEqual(results[1]!.topicIds);
      expect(await prisma.topic.count({ where: { workspaceId } })).toBe(1);
      expect(await prisma.workspacePaperTopic.count({ where: { workspaceId, paperId } })).toBe(1);
    } finally {
      await second.$disconnect();
    }
  });

  it("reuses an archived canonical root without unarchiving it", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const archivedId = await createTopic(workspaceId, "Archived Root");
    await prisma.topic.update({
      where: { id: archivedId },
      data: { archivedAt: new Date(), archiveBatchId: "p2t05-batch" }
    });
    const { paperId } = await seedPaper(workspaceId, userId);

    const result = await syncPaperTopics(prisma, {
      workspaceId,
      paperId,
      actorId: userId,
      newTopicNames: ["Archived Root"],
      mode: "replace"
    });
    expect(result.topicIds).toEqual([archivedId]);
    expect(result.createdTopicIds).toEqual([]);
    expect((await prisma.topic.findUnique({ where: { id: archivedId } }))?.archivedAt).not.toBeNull();
  });

  it("returns the active subtree, excludes archived descendants, and isolates workspaces", async () => {
    const first = await seedWorkspace();
    const second = await seedWorkspace();
    const root = await createTopic(first.workspaceId, "Root");
    const child = await createTopic(first.workspaceId, "Child", root, 1);
    const grandchild = await createTopic(first.workspaceId, "Grandchild", child, 2);
    const archivedChild = await createTopic(first.workspaceId, "Archived Child", root, 1);
    const sibling = await createTopic(first.workspaceId, "Sibling");
    await prisma.topic.update({
      where: { id: archivedChild },
      data: { archivedAt: new Date(), archiveBatchId: "p2t05-archive" }
    });

    const active = await getTopicSubtreeIds(prisma, {
      workspaceId: first.workspaceId,
      topicId: root
    });
    expect(active.sort()).toEqual([root, child, grandchild].sort());
    expect(active).not.toContain(archivedChild);
    expect(active).not.toContain(sibling);

    const all = await getTopicSubtreeIds(prisma, {
      workspaceId: first.workspaceId,
      topicId: root,
      includeArchived: true
    });
    expect(all).toContain(archivedChild);

    await expect(
      getTopicSubtreeIds(prisma, {
        workspaceId: second.workspaceId,
        topicId: root
      })
    ).rejects.toMatchObject({ code: "TOPIC_NOT_FOUND" });
  });

  it("rejects a paper that is not in the target workspace", async () => {
    const first = await seedWorkspace();
    const second = await seedWorkspace();
    const { paperId } = await seedPaper(first.workspaceId, first.userId);

    await expect(
      syncPaperTopics(prisma, {
        workspaceId: second.workspaceId,
        paperId,
        newTopicNames: ["Cross Workspace"],
        mode: "replace"
      })
    ).rejects.toThrow(/not in workspace/);
    expect(await prisma.topic.count({ where: { workspaceId: second.workspaceId } })).toBe(0);
  });
});
