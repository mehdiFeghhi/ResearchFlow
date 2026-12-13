import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { truncateDisposableFixture } from "../../../test-support/truncate-fixtures";
import {
  TopicGraphError,
  associatePaperTopic,
  createTopic,
  createTopicRelation,
  deleteTopicRelation,
  getTopic,
  getTopicGraph,
  getTopicHierarchy,
  getTopicRelation,
  getWorkspaceHierarchy,
  listPapersForTopic,
  listTopicRelations,
  listTopics,
  listTopicsForPaper,
  moveTopic,
  removePaperTopic,
  updateTopic,
  updateTopicRelation
} from "../src/topic-graph";

/**
 * P2-T03 real-PostgreSQL tests. Run with:
 *
 *   dropdb --if-exists paper_viewer_p2t03_test && createdb paper_viewer_p2t03_test
 *   DATABASE_URL=… DIRECT_URL=… pnpm --filter @paper-viewer/db prisma:migrate:deploy
 *   P2_T03_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/db test:topic-graph-db
 *
 * Database constraints, transactions, advisory locks and concurrency are
 * exercised against real PostgreSQL; none of these tests mock Prisma.
 */
const databaseUrl = process.env.P2_T03_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|p2_t03/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive topic graph tests against "${databaseName}": the database name must contain "test" or "p2_t03".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("P2_T03_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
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
    data: { email: `p2t03-user-${sequence}@example.com`, passwordHash: "test" }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `P2T03 Workspace ${sequence}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  return { userId: user.id, workspaceId: workspace.id };
}

async function seedPaper(workspaceId: string, title?: string): Promise<string> {
  sequence += 1;
  const paper = await prisma.paper.create({
    data: {
      title: title ?? `P2T03 Paper ${sequence}`,
      authors: [],
      source: "test",
      sourceId: `p2t03-source-${sequence}`
    }
  });
  await prisma.workspacePaper.create({
    data: { workspaceId, paperId: paper.id, tags: ["seed"] }
  });
  return paper.id;
}

async function topic(
  workspaceId: string,
  actorId: string,
  name: string,
  parentId?: string | null
) {
  return createTopic(prisma, {
    workspaceId,
    actorId,
    name,
    ...(parentId === undefined ? {} : { parentId })
  });
}

async function expectError(promise: Promise<unknown>, code: string): Promise<void> {
  await expect(promise).rejects.toMatchObject({ name: "TopicGraphError", code });
}

describeDb("P2-T03 Topic graph database semantics", () => {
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

  it("creates, reads and lists canonical root and child topics", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const normalized = await topic(workspaceId, userId, "  LLM   Serving  ");
    expect(normalized).toMatchObject({
      name: "LLM Serving",
      parentId: null,
      depth: 0,
      description: null
    });
    expect(normalized.slug).toMatch(/^llm-serving-[0-9a-f]{10}$/);

    const child = await topic(workspaceId, userId, "KV Cache", normalized.id);
    expect(child).toMatchObject({ parentId: normalized.id, depth: 1, name: "KV Cache" });

    const listed = await listTopics(prisma, { workspaceId });
    expect(listed.map((row) => row.name)).toEqual(["LLM Serving", "KV Cache"]);
    expect((await getTopic(prisma, { workspaceId, topicId: child.id })).id).toBe(child.id);

    const hierarchy = await getWorkspaceHierarchy(prisma, { workspaceId });
    expect(hierarchy.rootIds).toEqual([normalized.id]);
    expect(hierarchy.topics).toHaveLength(2);
  });

  it("rejects duplicate sibling names, invalid names and cross-workspace parents", async () => {
    const first = await seedWorkspace();
    const second = await seedWorkspace();
    const root = await topic(first.workspaceId, first.userId, "Alpha");

    await expectError(
      topic(first.workspaceId, first.userId, "alpha"),
      "TOPIC_NAME_CONFLICT"
    );
    // Same display name under a different parent is legal.
    const child = await topic(first.workspaceId, first.userId, "Alpha", root.id);
    expect(child.parentId).toBe(root.id);

    await expectError(topic(first.workspaceId, first.userId, "   "), "TOPIC_INVALID_NAME");
    await expectError(
      topic(first.workspaceId, first.userId, "x".repeat(201)),
      "TOPIC_INVALID_NAME"
    );

    const foreignParent = await topic(second.workspaceId, second.userId, "Foreign");
    await expectError(
      topic(first.workspaceId, first.userId, "Child", foreignParent.id),
      "TOPIC_PARENT_NOT_FOUND"
    );
  });

  it("updates naming, slug and description without breaking identity rules", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const created = await topic(workspaceId, userId, "Old Name");

    const updated = await updateTopic(prisma, {
      workspaceId,
      topicId: created.id,
      name: "New Name",
      description: "  A topic description  "
    });
    expect(updated.topic).toMatchObject({
      name: "New Name",
      description: "A topic description"
    });
    expect(updated.topic.slug).toMatch(/^new-name-[0-9a-f]{10}$/);

    // A case-only rename keeps the same canonical identity and slug.
    const caseOnly = await updateTopic(prisma, {
      workspaceId,
      topicId: created.id,
      name: "new name"
    });
    expect(caseOnly.topic.name).toBe("new name");
    expect(caseOnly.topic.slug).toBe(updated.topic.slug);

    await topic(workspaceId, userId, "Occupied");
    await expectError(
      updateTopic(prisma, { workspaceId, topicId: created.id, name: "occupied" }),
      "TOPIC_NAME_CONFLICT"
    );
  });

  it("archives and restores the subtree as a batch without resurrecting independently archived children", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const root = await topic(workspaceId, userId, "Root");
    const childA = await topic(workspaceId, userId, "Child A", root.id);
    const childB = await topic(workspaceId, userId, "Child B", root.id);
    const grandchild = await topic(workspaceId, userId, "Grandchild", childA.id);

    const childBArchive = await updateTopic(prisma, {
      workspaceId,
      topicId: childB.id,
      archived: true
    });
    expect(childBArchive.topic.archivedAt).not.toBeNull();

    const rootArchive = await updateTopic(prisma, {
      workspaceId,
      topicId: root.id,
      archived: true
    });
    expect(rootArchive.archivedCount).toBe(3); // root, childA, grandchild
    expect((await listTopics(prisma, { workspaceId })).map((row) => row.name)).toEqual([]);
    expect((await listTopics(prisma, { workspaceId, includeArchived: true }))).toHaveLength(4);

    const restore = await updateTopic(prisma, {
      workspaceId,
      topicId: root.id,
      archived: false
    });
    expect(restore.archivedCount).toBe(3);
    expect((await listTopics(prisma, { workspaceId })).map((row) => row.name).sort()).toEqual([
      "Child A",
      "Grandchild",
      "Root"
    ]);
    // Child B was archived independently and stays archived.
    expect((await getTopic(prisma, { workspaceId, topicId: childB.id })).archivedAt).not.toBeNull();
  });

  it("assigns an explicit archive batch id and restores exactly that operation", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const root = await topic(workspaceId, userId, "Root");
    const childA = await topic(workspaceId, userId, "Child A", root.id);
    const childB = await topic(workspaceId, userId, "Child B", root.id);
    const grandchild = await topic(workspaceId, userId, "Grandchild", childA.id);

    const independent = await updateTopic(prisma, {
      workspaceId,
      topicId: childB.id,
      archived: true
    });
    const independentBatch = independent.topic.archiveBatchId;
    expect(independentBatch).not.toBeNull();

    const rootArchive = await updateTopic(prisma, {
      workspaceId,
      topicId: root.id,
      archived: true
    });
    const rootBatch = rootArchive.topic.archiveBatchId;
    expect(rootBatch).not.toBeNull();
    expect(rootBatch).not.toBe(independentBatch);
    expect(rootArchive.archivedCount).toBe(3); // root, childA, grandchild

    for (const id of [root.id, childA.id, grandchild.id]) {
      const row = await getTopic(prisma, { workspaceId, topicId: id });
      expect(row.archiveBatchId).toBe(rootBatch);
      expect(row.archivedAt).not.toBeNull();
    }
    // An already archived descendant keeps its own operation identity.
    expect((await getTopic(prisma, { workspaceId, topicId: childB.id })).archiveBatchId).toBe(
      independentBatch
    );

    const restore = await updateTopic(prisma, {
      workspaceId,
      topicId: root.id,
      archived: false
    });
    expect(restore.archivedCount).toBe(3);

    for (const id of [root.id, childA.id, grandchild.id]) {
      const row = await getTopic(prisma, { workspaceId, topicId: id });
      expect(row.archivedAt).toBeNull();
      expect(row.archiveBatchId).toBeNull();
    }
    const stillArchived = await getTopic(prisma, { workspaceId, topicId: childB.id });
    expect(stillArchived.archivedAt).not.toBeNull();
    expect(stillArchived.archiveBatchId).toBe(independentBatch);

    const independentRestore = await updateTopic(prisma, {
      workspaceId,
      topicId: childB.id,
      archived: false
    });
    expect(independentRestore.archivedCount).toBe(1);
    expect((await getTopic(prisma, { workspaceId, topicId: childB.id })).archiveBatchId).toBeNull();
  });

  it("keeps overlapping archive operations in separate batches", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const root = await topic(workspaceId, userId, "Root");
    const childA = await topic(workspaceId, userId, "Child A", root.id);
    const grandchild = await topic(workspaceId, userId, "Grandchild", childA.id);
    const childB = await topic(workspaceId, userId, "Child B", root.id);

    const childBatch = (
      await updateTopic(prisma, { workspaceId, topicId: childA.id, archived: true })
    ).topic.archiveBatchId;
    expect(childBatch).not.toBeNull();

    const rootArchive = await updateTopic(prisma, {
      workspaceId,
      topicId: root.id,
      archived: true
    });
    const rootBatch = rootArchive.topic.archiveBatchId;
    expect(rootBatch).not.toBeNull();
    expect(rootBatch).not.toBe(childBatch);
    // The overlapping operation covers only rows that were previously visible.
    expect(rootArchive.archivedCount).toBe(2); // root, childB
    expect((await getTopic(prisma, { workspaceId, topicId: root.id })).archiveBatchId).toBe(rootBatch);
    expect((await getTopic(prisma, { workspaceId, topicId: childB.id })).archiveBatchId).toBe(rootBatch);
    expect((await getTopic(prisma, { workspaceId, topicId: childA.id })).archiveBatchId).toBe(childBatch);
    expect((await getTopic(prisma, { workspaceId, topicId: grandchild.id })).archiveBatchId).toBe(
      childBatch
    );

    const restoreRoot = await updateTopic(prisma, {
      workspaceId,
      topicId: root.id,
      archived: false
    });
    expect(restoreRoot.archivedCount).toBe(2);
    expect((await getTopic(prisma, { workspaceId, topicId: root.id })).archivedAt).toBeNull();
    expect((await getTopic(prisma, { workspaceId, topicId: childB.id })).archivedAt).toBeNull();
    // An earlier, overlapping operation remains intact.
    expect((await getTopic(prisma, { workspaceId, topicId: childA.id })).archiveBatchId).toBe(
      childBatch
    );
    expect((await getTopic(prisma, { workspaceId, topicId: grandchild.id })).archiveBatchId).toBe(
      childBatch
    );

    const restoreChild = await updateTopic(prisma, {
      workspaceId,
      topicId: childA.id,
      archived: false
    });
    expect(restoreChild.archivedCount).toBe(2);
  });

  it("generates distinct archive batch ids within the same millisecond", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const firstRoot = await topic(workspaceId, userId, "First");
    const firstChild = await topic(workspaceId, userId, "First child", firstRoot.id);
    const secondRoot = await topic(workspaceId, userId, "Second");
    const secondChild = await topic(workspaceId, userId, "Second child", secondRoot.id);

    let first: Awaited<ReturnType<typeof updateTopic>>;
    let second: Awaited<ReturnType<typeof updateTopic>>;
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-11-25T12:00:00.000Z"));
      first = await updateTopic(prisma, {
        workspaceId,
        topicId: firstRoot.id,
        archived: true
      });
      second = await updateTopic(prisma, {
        workspaceId,
        topicId: secondRoot.id,
        archived: true
      });
    } finally {
      vi.useRealTimers();
    }

    expect(first.topic.archiveBatchId).not.toBeNull();
    expect(second.topic.archiveBatchId).not.toBeNull();
    expect(first.topic.archiveBatchId).not.toBe(second.topic.archiveBatchId);
    expect(first.topic.archivedAt!.getTime()).toBe(second.topic.archivedAt!.getTime());
    expect(first.archivedCount).toBe(2);
    expect(second.archivedCount).toBe(2);
    expect((await getTopic(prisma, { workspaceId, topicId: firstChild.id })).archiveBatchId).toBe(
      first.topic.archiveBatchId
    );
    expect((await getTopic(prisma, { workspaceId, topicId: secondChild.id })).archiveBatchId).toBe(
      second.topic.archiveBatchId
    );
  });

  it("restores legacy archived rows individually when the batch id is null", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const root = await topic(workspaceId, userId, "Legacy root");
    const child = await topic(workspaceId, userId, "Legacy child", root.id);

    // Simulate rows archived before archiveBatchId existed. They share a
    // timestamp but have no reconstructable operation identity.
    const legacyTimestamp = new Date("2026-01-01T00:00:00.000Z");
    await prisma.topic.updateMany({
      where: { workspaceId, id: { in: [root.id, child.id] } },
      data: { archivedAt: legacyTimestamp, archiveBatchId: null }
    });

    const restoredRoot = await updateTopic(prisma, {
      workspaceId,
      topicId: root.id,
      archived: false
    });
    expect(restoredRoot.archivedCount).toBe(1);
    expect((await getTopic(prisma, { workspaceId, topicId: root.id })).archivedAt).toBeNull();
    const legacyChild = await getTopic(prisma, { workspaceId, topicId: child.id });
    expect(legacyChild.archivedAt).not.toBeNull();
    expect(legacyChild.archiveBatchId).toBeNull();

    const restoredChild = await updateTopic(prisma, {
      workspaceId,
      topicId: child.id,
      archived: false
    });
    expect(restoredChild.archivedCount).toBe(1);
    expect((await getTopic(prisma, { workspaceId, topicId: child.id })).archivedAt).toBeNull();
  });

  it("serialises concurrent archive and restore requests without corrupting batch ownership", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const root = await topic(workspaceId, userId, "Root");
    const childA = await topic(workspaceId, userId, "Child A", root.id);
    const childB = await topic(workspaceId, userId, "Child B", root.id);
    const independent = await updateTopic(prisma, {
      workspaceId,
      topicId: childB.id,
      archived: true
    });
    const independentBatch = independent.topic.archiveBatchId!;
    const second = new PrismaClient({ datasourceUrl: databaseUrl! });

    try {
      await Promise.all([
        updateTopic(prisma, { workspaceId, topicId: root.id, archived: true }),
        updateTopic(second, { workspaceId, topicId: childB.id, archived: false })
      ]);
    } finally {
      await second.$disconnect();
    }

    const rootRow = await getTopic(prisma, { workspaceId, topicId: root.id });
    const childARow = await getTopic(prisma, { workspaceId, topicId: childA.id });
    const childBRow = await getTopic(prisma, { workspaceId, topicId: childB.id });

    expect(rootRow.archivedAt).not.toBeNull();
    expect(rootRow.archiveBatchId).not.toBeNull();
    expect(childARow.archiveBatchId).toBe(rootRow.archiveBatchId);

    if (childBRow.archivedAt === null) {
      // Restore serialised before archive: the independent batch is gone.
      expect(childBRow.archiveBatchId).toBeNull();
    } else {
      // Restore serialised first, then the parent archive re-batched the now
      // visible child under the new operation.
      expect(childBRow.archiveBatchId).toBe(rootRow.archiveBatchId);
    }
    expect(
      await prisma.topic.count({ where: { workspaceId, archiveBatchId: independentBatch } })
    ).toBe(0);
  });

  it("keeps archive batch restore workspace-scoped even for a colliding batch id", async () => {
    const first = await seedWorkspace();
    const second = await seedWorkspace();
    const root = await topic(first.workspaceId, first.userId, "Root");
    const child = await topic(first.workspaceId, first.userId, "Child", root.id);
    const foreign = await topic(second.workspaceId, second.userId, "Foreign");

    const archived = await updateTopic(prisma, {
      workspaceId: first.workspaceId,
      topicId: root.id,
      archived: true
    });
    const batch = archived.topic.archiveBatchId!;

    // Simulate an identifier collision across tenants. UUID generation makes
    // this practically impossible, but the workspace filter must still hold.
    await prisma.topic.update({
      where: { id: foreign.id },
      data: { archivedAt: new Date(), archiveBatchId: batch }
    });

    await expectError(
      updateTopic(prisma, {
        workspaceId: second.workspaceId,
        topicId: root.id,
        archived: false
      }),
      "TOPIC_NOT_FOUND"
    );

    const restored = await updateTopic(prisma, {
      workspaceId: first.workspaceId,
      topicId: root.id,
      archived: false
    });
    expect(restored.archivedCount).toBe(2);
    expect((await getTopic(prisma, { workspaceId: first.workspaceId, topicId: child.id })).archivedAt).toBeNull();
    const foreignRow = await getTopic(prisma, { workspaceId: second.workspaceId, topicId: foreign.id });
    expect(foreignRow.archivedAt).not.toBeNull();
    expect(foreignRow.archiveBatchId).toBe(batch);
  });

  it("supports arbitrarily deep hierarchies and recomputes moved subtree depths", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    let parent: string | null = null;
    const chain: string[] = [];
    for (let i = 0; i <= 12; i += 1) {
      const created = await topic(workspaceId, userId, `Level ${i}`, parent);
      chain.push(created.id);
      parent = created.id;
    }
    expect((await getTopic(prisma, { workspaceId, topicId: chain[12]! })).depth).toBe(12);

    // A separate deep branch, so moving Level 1 under it is not a cycle.
    let anchorParent: string | null = null;
    const anchors: string[] = [];
    for (let i = 0; i <= 10; i += 1) {
      const created = await topic(workspaceId, userId, `Anchor ${i}`, anchorParent);
      anchors.push(created.id);
      anchorParent = created.id;
    }

    // Move the whole Level 1 subtree under Anchor 10: Level 1 -> depth 11,
    // Level 12 -> depth 22. No domain cap may reject this.
    const moved = await moveTopic(prisma, {
      workspaceId,
      topicId: chain[1]!,
      parentId: anchors[10]!
    });
    expect(moved.depth).toBe(11);
    expect((await getTopic(prisma, { workspaceId, topicId: chain[12]! })).depth).toBe(22);

    // Remove the parent; the subtree re-roots at depth 0.
    const detached = await moveTopic(prisma, {
      workspaceId,
      topicId: chain[1]!,
      parentId: null
    });
    expect(detached.depth).toBe(0);
    expect((await getTopic(prisma, { workspaceId, topicId: chain[12]! })).depth).toBe(11);

    const hierarchy = await getTopicHierarchy(prisma, {
      workspaceId,
      topicId: chain[12]!,
      includeArchived: true
    });
    expect(hierarchy.ancestors.map((row) => row.id)).toEqual(chain.slice(1, 12));
  });

  it("rejects self-parenting and hierarchy cycles", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const a = await topic(workspaceId, userId, "A");
    const b = await topic(workspaceId, userId, "B", a.id);
    const c = await topic(workspaceId, userId, "C", b.id);

    await expectError(
      moveTopic(prisma, { workspaceId, topicId: a.id, parentId: a.id }),
      "TOPIC_SELF_PARENT"
    );
    await expectError(
      moveTopic(prisma, { workspaceId, topicId: a.id, parentId: c.id }),
      "TOPIC_CYCLE"
    );

    const hierarchy = await getTopicHierarchy(prisma, { workspaceId, topicId: c.id });
    expect(hierarchy.ancestors.map((row) => row.id)).toEqual([a.id, b.id]);
    expect(hierarchy.children).toEqual([]);
  });

  it("serialises concurrent moves and never creates a hierarchy cycle", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const a = await topic(workspaceId, userId, "A");
    const b = await topic(workspaceId, userId, "B");
    const second = new PrismaClient({ datasourceUrl: databaseUrl! });

    try {
      const results = await Promise.allSettled([
        moveTopic(prisma, { workspaceId, topicId: a.id, parentId: b.id }),
        moveTopic(second, { workspaceId, topicId: b.id, parentId: a.id })
      ]);
      const fulfilled = results.filter((result) => result.status === "fulfilled");
      const rejected = results.filter((result) => result.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
        name: "TopicGraphError",
        code: "TOPIC_CYCLE"
      });
    } finally {
      await second.$disconnect();
    }

    const rows = await prisma.$queryRaw<Array<{ cycle: boolean }>>`
      WITH RECURSIVE walk AS (
        SELECT "id", "parentId", ARRAY["id"]::text[] AS "path"
        FROM "Topic"
        WHERE "workspaceId" = ${workspaceId}
        UNION ALL
        SELECT t."id", t."parentId", w."path" || t."id"
        FROM "Topic" t
        JOIN walk w ON t."id" = w."parentId"
        WHERE t."workspaceId" = ${workspaceId}
          AND NOT (t."id" = ANY(w."path"))
      )
      SELECT EXISTS(
        SELECT 1 FROM "Topic" t
        WHERE t."workspaceId" = ${workspaceId}
          AND t."parentId" IS NOT NULL
          AND t."parentId" = t."id"
      ) AS "cycle"
    `;
    expect(rows[0]!.cycle).toBe(false);
    const parentRows = await prisma.topic.findMany({
      where: { workspaceId },
      select: { id: true, parentId: true }
    });
    const byId = new Map(parentRows.map((row) => [row.id, row.parentId] as const));
    for (const start of parentRows) {
      const seen = new Set<string>();
      let current: string | null = start.id;
      while (current !== null) {
        expect(seen.has(current)).toBe(false);
        seen.add(current);
        current = byId.get(current) ?? null;
      }
    }
  });

  it("serialises concurrent archive and restore operations", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const root = await topic(workspaceId, userId, "Root");
    const child = await topic(workspaceId, userId, "Child", root.id);
    const second = new PrismaClient({ datasourceUrl: databaseUrl! });

    try {
      const archived = await Promise.all([
        updateTopic(prisma, { workspaceId, topicId: root.id, archived: true }),
        updateTopic(second, { workspaceId, topicId: root.id, archived: true })
      ]);
      expect(archived[0]!.archivedCount + archived[1]!.archivedCount).toBe(2);
      expect((await listTopics(prisma, { workspaceId })).length).toBe(0);

      const restored = await Promise.all([
        updateTopic(prisma, { workspaceId, topicId: root.id, archived: false }),
        updateTopic(second, { workspaceId, topicId: root.id, archived: false })
      ]);
      expect(restored[0]!.archivedCount + restored[1]!.archivedCount).toBe(2);
      expect((await listTopics(prisma, { workspaceId })).map((row) => row.name).sort()).toEqual([
        "Child",
        "Root"
      ]);
      expect(child.id).toBeDefined();
    } finally {
      await second.$disconnect();
    }
  });

  it("creates directional and symmetric semantic relations with duplicate prevention", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const a = await topic(workspaceId, userId, "A");
    const b = await topic(workspaceId, userId, "B");

    const related = await createTopicRelation(prisma, {
      workspaceId,
      actorId: userId,
      sourceTopicId: b.id,
      targetTopicId: a.id,
      type: "RELATED_TO"
    });
    expect(related.sourceTopicId < related.targetTopicId).toBe(true);
    expect(related).toMatchObject({
      type: "RELATED_TO",
      directed: false,
      symmetric: true,
      cyclesAllowed: true
    });

    await expectError(
      createTopicRelation(prisma, {
        workspaceId,
        actorId: userId,
        sourceTopicId: a.id,
        targetTopicId: b.id,
        type: "RELATED_TO"
      }),
      "TOPIC_RELATION_EXISTS"
    );

    const prerequisite = await createTopicRelation(prisma, {
      workspaceId,
      actorId: userId,
      sourceTopicId: a.id,
      targetTopicId: b.id,
      type: "PREREQUISITE_OF"
    });
    expect(prerequisite).toMatchObject({
      type: "PREREQUISITE_OF",
      directed: true,
      symmetric: false
    });

    await expectError(
      createTopicRelation(prisma, {
        workspaceId,
        actorId: userId,
        sourceTopicId: a.id,
        targetTopicId: a.id,
        type: "RELATED_TO"
      }),
      "TOPIC_RELATION_SELF"
    );
    await expectError(
      createTopicRelation(prisma, {
        workspaceId,
        actorId: userId,
        sourceTopicId: a.id,
        targetTopicId: b.id,
        type: "UNKNOWN_TYPE"
      }),
      "TOPIC_RELATION_INVALID_TYPE"
    );
  });

  it("rejects prerequisite cycles but allows symmetric cycles", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const a = await topic(workspaceId, userId, "A");
    const b = await topic(workspaceId, userId, "B");
    const c = await topic(workspaceId, userId, "C");

    await createTopicRelation(prisma, {
      workspaceId,
      actorId: userId,
      sourceTopicId: a.id,
      targetTopicId: b.id,
      type: "PREREQUISITE_OF"
    });
    await createTopicRelation(prisma, {
      workspaceId,
      actorId: userId,
      sourceTopicId: b.id,
      targetTopicId: c.id,
      type: "PREREQUISITE_OF"
    });
    await expectError(
      createTopicRelation(prisma, {
        workspaceId,
        actorId: userId,
        sourceTopicId: c.id,
        targetTopicId: a.id,
        type: "PREREQUISITE_OF"
      }),
      "TOPIC_RELATION_CYCLE"
    );

    await createTopicRelation(prisma, {
      workspaceId,
      actorId: userId,
      sourceTopicId: a.id,
      targetTopicId: b.id,
      type: "RELATED_TO"
    });
    await createTopicRelation(prisma, {
      workspaceId,
      actorId: userId,
      sourceTopicId: b.id,
      targetTopicId: c.id,
      type: "RELATED_TO"
    });
    await expect(
      createTopicRelation(prisma, {
        workspaceId,
        actorId: userId,
        sourceTopicId: c.id,
        targetTopicId: a.id,
        type: "RELATED_TO"
      })
    ).resolves.toMatchObject({ type: "RELATED_TO" });
  });

  it("lists incoming, outgoing and typed relationships explicitly", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const a = await topic(workspaceId, userId, "A");
    const b = await topic(workspaceId, userId, "B");
    const c = await topic(workspaceId, userId, "C");

    await createTopicRelation(prisma, {
      workspaceId,
      actorId: userId,
      sourceTopicId: a.id,
      targetTopicId: b.id,
      type: "PREREQUISITE_OF"
    });
    await createTopicRelation(prisma, {
      workspaceId,
      actorId: userId,
      sourceTopicId: c.id,
      targetTopicId: a.id,
      type: "PREREQUISITE_OF"
    });
    await createTopicRelation(prisma, {
      workspaceId,
      actorId: userId,
      sourceTopicId: a.id,
      targetTopicId: b.id,
      type: "RELATED_TO"
    });

    const outgoing = await listTopicRelations(prisma, {
      workspaceId,
      topicId: a.id,
      direction: "outgoing"
    });
    expect(outgoing.map((relation) => relation.type).sort()).toEqual([
      "PREREQUISITE_OF",
      "RELATED_TO"
    ]);
    expect(
      outgoing.find((relation) => relation.type === "PREREQUISITE_OF")
    ).toMatchObject({ relativeDirection: "outgoing" });
    expect(
      outgoing.find((relation) => relation.type === "RELATED_TO")
    ).toMatchObject({ relativeDirection: "symmetric" });

    const incoming = await listTopicRelations(prisma, {
      workspaceId,
      topicId: a.id,
      direction: "incoming"
    });
    expect(incoming).toHaveLength(2); // c→a prerequisite, a↔b symmetric
    expect(
      incoming.find((relation) => relation.type === "PREREQUISITE_OF")
    ).toMatchObject({ sourceTopicId: c.id, targetTopicId: a.id, relativeDirection: "incoming" });

    const both = await listTopicRelations(prisma, {
      workspaceId,
      topicId: a.id,
      direction: "both",
      types: ["PREREQUISITE_OF"]
    });
    expect(both).toHaveLength(2);
    expect(both.every((relation) => relation.type === "PREREQUISITE_OF")).toBe(true);
  });

  it("updates relation type with canonicalisation and deletes explicitly", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const a = await topic(workspaceId, userId, "A");
    const b = await topic(workspaceId, userId, "B");
    const relation = await createTopicRelation(prisma, {
      workspaceId,
      actorId: userId,
      sourceTopicId: b.id,
      targetTopicId: a.id,
      type: "RELATED_TO"
    });

    const missingDirection = updateTopicRelation(prisma, {
      workspaceId,
      relationId: relation.id,
      type: "PREREQUISITE_OF"
    });
    await expectError(missingDirection, "TOPIC_RELATION_DIRECTION_REQUIRED");

    const updated = await updateTopicRelation(prisma, {
      workspaceId,
      relationId: relation.id,
      type: "PREREQUISITE_OF",
      sourceTopicId: relation.sourceTopicId,
      targetTopicId: relation.targetTopicId
    });
    expect(updated.type).toBe("PREREQUISITE_OF");
    expect(updated.directed).toBe(true);
    expect(updated.sourceTopicId).toBe(relation.sourceTopicId);
    expect(updated.targetTopicId).toBe(relation.targetTopicId);

    const back = await updateTopicRelation(prisma, {
      workspaceId,
      relationId: relation.id,
      type: "RELATED_TO"
    });
    expect(back.type).toBe("RELATED_TO");
    expect(back.sourceTopicId < back.targetTopicId).toBe(true);

    await deleteTopicRelation(prisma, { workspaceId, relationId: relation.id });
    await expectError(
      getTopicRelation(prisma, { workspaceId, relationId: relation.id }),
      "TOPIC_RELATION_NOT_FOUND"
    );
  });

  it("honours explicit forward and reverse directions when converting symmetric edges", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const a = await topic(workspaceId, userId, "A");
    const b = await topic(workspaceId, userId, "B");
    const c = await topic(workspaceId, userId, "C");
    const d = await topic(workspaceId, userId, "D");

    const forwardRelation = await createTopicRelation(prisma, {
      workspaceId,
      actorId: userId,
      sourceTopicId: b.id,
      targetTopicId: a.id,
      type: "RELATED_TO"
    });
    const forward = await updateTopicRelation(prisma, {
      workspaceId,
      relationId: forwardRelation.id,
      type: "PREREQUISITE_OF",
      sourceTopicId: a.id,
      targetTopicId: b.id
    });
    expect(forward).toMatchObject({
      type: "PREREQUISITE_OF",
      sourceTopicId: a.id,
      targetTopicId: b.id
    });

    const reverseRelation = await createTopicRelation(prisma, {
      workspaceId,
      actorId: userId,
      sourceTopicId: c.id,
      targetTopicId: d.id,
      type: "RELATED_TO"
    });
    await expectError(
      updateTopicRelation(prisma, {
        workspaceId,
        relationId: reverseRelation.id,
        type: "PREREQUISITE_OF",
        sourceTopicId: a.id,
        targetTopicId: b.id
      }),
      "TOPIC_RELATION_DIRECTION_MISMATCH"
    );

    const reverse = await updateTopicRelation(prisma, {
      workspaceId,
      relationId: reverseRelation.id,
      type: "PREREQUISITE_OF",
      sourceTopicId: d.id,
      targetTopicId: c.id
    });
    expect(reverse).toMatchObject({
      type: "PREREQUISITE_OF",
      sourceTopicId: d.id,
      targetTopicId: c.id
    });
  });

  it("revalidates duplicates and cycles against the requested direction", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const a = await topic(workspaceId, userId, "A");
    const b = await topic(workspaceId, userId, "B");
    const c = await topic(workspaceId, userId, "C");

    await createTopicRelation(prisma, {
      workspaceId,
      actorId: userId,
      sourceTopicId: a.id,
      targetTopicId: b.id,
      type: "PREREQUISITE_OF"
    });
    await createTopicRelation(prisma, {
      workspaceId,
      actorId: userId,
      sourceTopicId: b.id,
      targetTopicId: c.id,
      type: "PREREQUISITE_OF"
    });
    const duplicateCandidate = await createTopicRelation(prisma, {
      workspaceId,
      actorId: userId,
      sourceTopicId: a.id,
      targetTopicId: b.id,
      type: "RELATED_TO"
    });
    await expectError(
      updateTopicRelation(prisma, {
        workspaceId,
        relationId: duplicateCandidate.id,
        type: "PREREQUISITE_OF",
        sourceTopicId: a.id,
        targetTopicId: b.id
      }),
      "TOPIC_RELATION_EXISTS"
    );
    expect((await getTopicRelation(prisma, { workspaceId, relationId: duplicateCandidate.id })).type).toBe(
      "RELATED_TO"
    );

    const cycleCandidate = await createTopicRelation(prisma, {
      workspaceId,
      actorId: userId,
      sourceTopicId: c.id,
      targetTopicId: a.id,
      type: "RELATED_TO"
    });
    await expectError(
      updateTopicRelation(prisma, {
        workspaceId,
        relationId: cycleCandidate.id,
        type: "PREREQUISITE_OF",
        sourceTopicId: c.id,
        targetTopicId: a.id
      }),
      "TOPIC_RELATION_CYCLE"
    );
    expect((await getTopicRelation(prisma, { workspaceId, relationId: cycleCandidate.id })).type).toBe(
      "RELATED_TO"
    );

    const acyclic = await updateTopicRelation(prisma, {
      workspaceId,
      relationId: cycleCandidate.id,
      type: "PREREQUISITE_OF",
      sourceTopicId: a.id,
      targetTopicId: c.id
    });
    expect(acyclic).toMatchObject({
      type: "PREREQUISITE_OF",
      sourceTopicId: a.id,
      targetTopicId: c.id
    });
  });

  it("canonicalises directional-to-symmetric changes and preserves existing directions", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const a = await topic(workspaceId, userId, "A");
    const b = await topic(workspaceId, userId, "B");

    const directional = await createTopicRelation(prisma, {
      workspaceId,
      actorId: userId,
      sourceTopicId: b.id,
      targetTopicId: a.id,
      type: "PREREQUISITE_OF"
    });

    const idempotent = await updateTopicRelation(prisma, {
      workspaceId,
      relationId: directional.id,
      type: "PREREQUISITE_OF"
    });
    expect(idempotent).toMatchObject({
      sourceTopicId: b.id,
      targetTopicId: a.id,
      type: "PREREQUISITE_OF"
    });
    await expectError(
      updateTopicRelation(prisma, {
        workspaceId,
        relationId: directional.id,
        type: "PREREQUISITE_OF",
        sourceTopicId: a.id,
        targetTopicId: b.id
      }),
      "TOPIC_RELATION_DIRECTION_MISMATCH"
    );

    const symmetric = await updateTopicRelation(prisma, {
      workspaceId,
      relationId: directional.id,
      type: "RELATED_TO"
    });
    expect(symmetric.type).toBe("RELATED_TO");
    expect(symmetric.sourceTopicId < symmetric.targetTopicId).toBe(true);

    const again = await updateTopicRelation(prisma, {
      workspaceId,
      relationId: directional.id,
      type: "RELATED_TO",
      sourceTopicId: symmetric.targetTopicId,
      targetTopicId: symmetric.sourceTopicId
    });
    expect(again).toMatchObject({
      type: "RELATED_TO",
      sourceTopicId: symmetric.sourceTopicId,
      targetTopicId: symmetric.targetTopicId
    });
  });

  it("serialises concurrent type changes against prerequisite cycles", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const a = await topic(workspaceId, userId, "A");
    const b = await topic(workspaceId, userId, "B");
    const c = await topic(workspaceId, userId, "C");

    await createTopicRelation(prisma, {
      workspaceId,
      actorId: userId,
      sourceTopicId: c.id,
      targetTopicId: a.id,
      type: "PREREQUISITE_OF"
    });
    const ab = await createTopicRelation(prisma, {
      workspaceId,
      actorId: userId,
      sourceTopicId: a.id,
      targetTopicId: b.id,
      type: "RELATED_TO"
    });
    const bc = await createTopicRelation(prisma, {
      workspaceId,
      actorId: userId,
      sourceTopicId: b.id,
      targetTopicId: c.id,
      type: "RELATED_TO"
    });
    const second = new PrismaClient({ datasourceUrl: databaseUrl! });

    try {
      const results = await Promise.allSettled([
        updateTopicRelation(prisma, {
          workspaceId,
          relationId: ab.id,
          type: "PREREQUISITE_OF",
          sourceTopicId: a.id,
          targetTopicId: b.id
        }),
        updateTopicRelation(second, {
          workspaceId,
          relationId: bc.id,
          type: "PREREQUISITE_OF",
          sourceTopicId: b.id,
          targetTopicId: c.id
        })
      ]);
      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      expect(
        (results.find((result) => result.status === "rejected") as PromiseRejectedResult).reason
      ).toMatchObject({ code: "TOPIC_RELATION_CYCLE" });
    } finally {
      await second.$disconnect();
    }

    const prerequisiteEdges = await prisma.topicRelation.findMany({
      where: { workspaceId, type: "PREREQUISITE_OF" },
      select: { sourceTopicId: true, targetTopicId: true }
    });
    expect(prerequisiteEdges).toHaveLength(2); // pre-existing c→a plus one winner
    expect(await prisma.topicRelation.count({ where: { workspaceId } })).toBe(3);
  });

  it("rejects cross-workspace endpoints on relationship updates", async () => {
    const first = await seedWorkspace();
    const second = await seedWorkspace();
    const a = await topic(first.workspaceId, first.userId, "A");
    const b = await topic(first.workspaceId, first.userId, "B");
    const foreign = await topic(second.workspaceId, second.userId, "Foreign");
    const relation = await createTopicRelation(prisma, {
      workspaceId: first.workspaceId,
      actorId: first.userId,
      sourceTopicId: a.id,
      targetTopicId: b.id,
      type: "RELATED_TO"
    });

    await expectError(
      updateTopicRelation(prisma, {
        workspaceId: first.workspaceId,
        relationId: relation.id,
        type: "PREREQUISITE_OF",
        sourceTopicId: a.id,
        targetTopicId: foreign.id
      }),
      "TOPIC_RELATION_DIRECTION_MISMATCH"
    );

    const unchanged = await getTopicRelation(prisma, {
      workspaceId: first.workspaceId,
      relationId: relation.id
    });
    expect(unchanged.type).toBe("RELATED_TO");
    expect(unchanged.sourceTopicId).toBe(relation.sourceTopicId);
    expect(unchanged.targetTopicId).toBe(relation.targetTopicId);
  });

  it("enforces relation endpoint isolation and database checks", async () => {
    const first = await seedWorkspace();
    const second = await seedWorkspace();
    const a = await topic(first.workspaceId, first.userId, "A");
    const b = await topic(first.workspaceId, first.userId, "B");
    const foreign = await topic(second.workspaceId, second.userId, "Foreign");

    await expectError(
      createTopicRelation(prisma, {
        workspaceId: first.workspaceId,
        actorId: first.userId,
        sourceTopicId: a.id,
        targetTopicId: foreign.id,
        type: "RELATED_TO"
      }),
      "TOPIC_RELATION_ENDPOINT_NOT_FOUND"
    );

    await expect(
      prisma.$executeRaw`
        INSERT INTO "TopicRelation" ("id", "workspaceId", "sourceTopicId", "targetTopicId", "type", "updatedAt")
        VALUES ('self-relation', ${first.workspaceId}, ${a.id}, ${a.id}, 'RELATED_TO', CURRENT_TIMESTAMP)
      `
    ).rejects.toThrow();
    await expect(
      prisma.$executeRaw`
        INSERT INTO "TopicRelation" ("id", "workspaceId", "sourceTopicId", "targetTopicId", "type", "updatedAt")
        VALUES ('noncanonical', ${first.workspaceId}, ${a.id > b.id ? a.id : b.id}, ${a.id > b.id ? b.id : a.id}, 'RELATED_TO', CURRENT_TIMESTAMP)
      `
    ).rejects.toThrow();
    await expect(
      prisma.$executeRaw`
        INSERT INTO "TopicRelation" ("id", "workspaceId", "sourceTopicId", "targetTopicId", "type", "updatedAt")
        VALUES ('cross-workspace', ${first.workspaceId}, ${a.id}, ${foreign.id}, 'PREREQUISITE_OF', CURRENT_TIMESTAMP)
      `
    ).rejects.toThrow();
  });

  it("returns a bounded mixed graph with filtering and stable ordering", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const root = await topic(workspaceId, userId, "Root");
    const child = await topic(workspaceId, userId, "Child", root.id);
    const grandchild = await topic(workspaceId, userId, "Grandchild", child.id);
    const other = await topic(workspaceId, userId, "Other");
    await createTopicRelation(prisma, {
      workspaceId,
      actorId: userId,
      sourceTopicId: root.id,
      targetTopicId: other.id,
      type: "RELATED_TO"
    });

    const graph = await getTopicGraph(prisma, {
      workspaceId,
      rootTopicId: root.id,
      depth: 1
    });
    expect(graph.nodes.map((node) => node.name)).toEqual(["Root", "Child", "Other"]);
    expect(graph.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "hierarchy", type: "parent_child", sourceTopicId: root.id, targetTopicId: child.id }),
        expect.objectContaining({ kind: "semantic", type: "RELATED_TO" })
      ])
    );
    expect(graph.truncated).toBe(true); // more hierarchy below Child at depth 2

    const deep = await getTopicGraph(prisma, {
      workspaceId,
      rootTopicId: root.id,
      depth: 2,
      includeHierarchy: true
    });
    expect(deep.nodes.map((node) => node.name)).toContain("Grandchild");

    const semanticOnly = await getTopicGraph(prisma, {
      workspaceId,
      rootTopicId: root.id,
      depth: 2,
      includeHierarchy: false
    });
    expect(semanticOnly.nodes.map((node) => node.name)).toEqual(["Root", "Other"]);
    expect(semanticOnly.edges.every((edge) => edge.kind === "semantic")).toBe(true);

    const typed = await getTopicGraph(prisma, {
      workspaceId,
      rootTopicId: root.id,
      depth: 2,
      types: ["PREREQUISITE_OF"]
    });
    expect(typed.edges.filter((edge) => edge.kind === "semantic")).toHaveLength(0);

    const limited = await getTopicGraph(prisma, {
      workspaceId,
      rootTopicId: root.id,
      depth: 10,
      nodeLimit: 1
    });
    expect(limited.nodes).toHaveLength(1);
    expect(limited.nodeLimitReached).toBe(true);
    expect(limited.truncated).toBe(true);
  });

  it("keeps graph retrieval workspace-scoped and hides archived nodes by default", async () => {
    const first = await seedWorkspace();
    const second = await seedWorkspace();
    const root = await topic(first.workspaceId, first.userId, "Root");
    const child = await topic(first.workspaceId, first.userId, "Child", root.id);
    await topic(second.workspaceId, second.userId, "Foreign");

    await updateTopic(prisma, { workspaceId: first.workspaceId, topicId: child.id, archived: true });

    const graph = await getTopicGraph(prisma, {
      workspaceId: first.workspaceId,
      rootTopicId: root.id,
      depth: 2
    });
    expect(graph.nodes.map((node) => node.name)).toEqual(["Root"]);
    expect(graph.nodes.some((node) => node.name === "Foreign")).toBe(false);

    const withArchived = await getTopicGraph(prisma, {
      workspaceId: first.workspaceId,
      rootTopicId: root.id,
      depth: 2,
      includeArchived: true
    });
    expect(withArchived.nodes.map((node) => node.name)).toEqual(["Root", "Child"]);

    await expectError(
      getTopicGraph(prisma, {
        workspaceId: second.workspaceId,
        rootTopicId: root.id
      }),
      "TOPIC_NOT_FOUND"
    );
  });

  it("associates papers and topics in both directions without duplicates", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const otherWorkspace = await seedWorkspace();
    const paperId = await seedPaper(workspaceId, "Paper One");
    const otherPaperId = await seedPaper(otherWorkspace.workspaceId, "Foreign Paper");
    const first = await topic(workspaceId, userId, "First");
    const second = await topic(workspaceId, userId, "Second");

    await associatePaperTopic(prisma, {
      workspaceId,
      actorId: userId,
      paperId,
      topicId: first.id
    });
    await associatePaperTopic(prisma, {
      workspaceId,
      actorId: userId,
      paperId,
      topicId: second.id
    });

    expect((await listTopicsForPaper(prisma, { workspaceId, paperId })).map((row) => row.name)).toEqual([
      "First",
      "Second"
    ]);
    expect((await listPapersForTopic(prisma, { workspaceId, topicId: first.id })).map((row) => row.paperId)).toEqual([
      paperId
    ]);

    await expectError(
      associatePaperTopic(prisma, {
        workspaceId,
        actorId: userId,
        paperId,
        topicId: first.id
      }),
      "PAPER_TOPIC_EXISTS"
    );
    await expectError(
      associatePaperTopic(prisma, {
        workspaceId,
        actorId: userId,
        paperId: otherPaperId,
        topicId: first.id
      }),
      "PAPER_NOT_FOUND"
    );

    await removePaperTopic(prisma, { workspaceId, paperId, topicId: first.id });
    await expectError(
      removePaperTopic(prisma, { workspaceId, paperId, topicId: first.id }),
      "PAPER_TOPIC_NOT_FOUND"
    );
    expect(await listTopicsForPaper(prisma, { workspaceId, paperId })).toHaveLength(1);
  });

  it("prevents duplicate semantic edges under concurrency", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const a = await topic(workspaceId, userId, "A");
    const b = await topic(workspaceId, userId, "B");
    const second = new PrismaClient({ datasourceUrl: databaseUrl! });

    try {
      const results = await Promise.allSettled([
        createTopicRelation(prisma, {
          workspaceId,
          actorId: userId,
          sourceTopicId: a.id,
          targetTopicId: b.id,
          type: "RELATED_TO"
        }),
        createTopicRelation(second, {
          workspaceId,
          actorId: userId,
          sourceTopicId: b.id,
          targetTopicId: a.id,
          type: "RELATED_TO"
        })
      ]);
      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      expect(
        (results.find((result) => result.status === "rejected") as PromiseRejectedResult).reason
      ).toMatchObject({ code: "TOPIC_RELATION_EXISTS" });
      expect(await prisma.topicRelation.count({ where: { workspaceId, type: "RELATED_TO" } })).toBe(1);
    } finally {
      await second.$disconnect();
    }
  });

  it("prevents duplicate paper-topic associations under concurrency", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const paperId = await seedPaper(workspaceId);
    const target = await topic(workspaceId, userId, "Shared");
    const second = new PrismaClient({ datasourceUrl: databaseUrl! });

    try {
      const results = await Promise.allSettled([
        associatePaperTopic(prisma, {
          workspaceId,
          actorId: userId,
          paperId,
          topicId: target.id
        }),
        associatePaperTopic(second, {
          workspaceId,
          actorId: userId,
          paperId,
          topicId: target.id
        })
      ]);
      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      expect((results.find((result) => result.status === "rejected") as PromiseRejectedResult).reason).toMatchObject({
        code: "PAPER_TOPIC_EXISTS"
      });
      expect(await prisma.workspacePaperTopic.count({ where: { workspaceId, paperId, topicId: target.id } })).toBe(1);
    } finally {
      await second.$disconnect();
    }
  });
});
