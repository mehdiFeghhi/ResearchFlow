import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { truncateDisposableFixture } from "../../../test-support/truncate-fixtures";
import { wouldCreateCycle, type TopicHierarchyNode } from "@paper-viewer/core/topic-tree";

/**
 * P2-T01 database-invariant tests.
 *
 * These tests need a real, disposable PostgreSQL database with the full
 * migration history applied. They are skipped unless
 * `P2_T01_TEST_DATABASE_URL` is set, so the normal CI unit-test job (which has
 * no database) stays green. To run them:
 *
 *   dropdb --if-exists paper_viewer_p2t01_test && createdb paper_viewer_p2t01_test
 *   DATABASE_URL=… DIRECT_URL=… pnpm --filter @paper-viewer/db prisma:migrate:deploy
 *   P2_T01_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/db test:topic-db
 */
const databaseUrl = process.env.P2_T01_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|p2_t01/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive topic tests against "${databaseName}": the database name must contain "test" or "p2_t01".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("P2_T01_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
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
    data: { email: `p2t01-user-${sequence}@example.com`, passwordHash: "test" }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `P2T01 Workspace ${sequence}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  return { userId: user.id, workspaceId: workspace.id };
}

async function seedWorkspacePaper(workspaceId: string): Promise<{ paperId: string }> {
  sequence += 1;
  const paper = await prisma.paper.create({
    data: {
      title: `P2T01 Paper ${sequence}`,
      authors: [],
      source: "test",
      sourceId: `p2t01-source-${sequence}`
    }
  });
  await prisma.workspacePaper.create({ data: { workspaceId, paperId: paper.id } });
  return { paperId: paper.id };
}

async function createTopic(input: {
  workspaceId: string;
  name: string;
  slug: string;
  parentId?: string | null;
  depth?: number;
  sortOrder?: number;
  createdById?: string | null;
}): Promise<{ id: string }> {
  return prisma.topic.create({
    data: {
      workspaceId: input.workspaceId,
      name: input.name,
      slug: input.slug,
      parentId: input.parentId ?? null,
      depth: input.depth ?? 0,
      sortOrder: input.sortOrder ?? 0,
      createdById: input.createdById ?? null
    }
  });
}

describeDb("P2-T01 topic hierarchy database invariants", () => {
  beforeAll(() => {
    prisma = new PrismaClient({ datasourceUrl: databaseUrl! });
  });

  beforeEach(async () => {
    await truncateDisposableFixture(
      prisma,
      'TRUNCATE TABLE "WorkspacePaperTopic", "Topic", "WorkspacePaper", "Paper", "WorkspaceMembership", "Workspace", "User" RESTART IDENTITY CASCADE'
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("creates roots, children and multiple levels", async () => {
    const { workspaceId } = await seedWorkspace();
    const root = await createTopic({ workspaceId, name: "LLM Serving", slug: "llm-serving" });
    const child = await createTopic({
      workspaceId,
      name: "KV Cache",
      slug: "kv-cache",
      parentId: root.id,
      depth: 1
    });
    const grandchild = await createTopic({
      workspaceId,
      name: "Paged Attention",
      slug: "paged-attention",
      parentId: child.id,
      depth: 2
    });

    const rows = await prisma.topic.findMany({
      where: { workspaceId },
      orderBy: [{ depth: "asc" }, { name: "asc" }]
    });
    expect(rows.map((row) => row.id)).toEqual([root.id, child.id, grandchild.id]);
    expect(rows.map((row) => row.depth)).toEqual([0, 1, 2]);
  });

  it("rejects self-parenting at the database level", async () => {
    const { workspaceId } = await seedWorkspace();
    await expect(
      prisma.topic.create({
        data: {
          id: "self-topic",
          workspaceId,
          name: "Self",
          slug: "self",
          parentId: "self-topic"
        }
      })
    ).rejects.toThrow();

    const root = await createTopic({ workspaceId, name: "Root", slug: "root" });
    await expect(
      prisma.topic.update({ where: { id: root.id }, data: { parentId: root.id } })
    ).rejects.toThrow();
  });

  it("rejects a parent from another workspace through the composite FK", async () => {
    const first = await seedWorkspace();
    const second = await seedWorkspace();
    const parent = await createTopic({ workspaceId: first.workspaceId, name: "Parent", slug: "parent" });
    const localChild = await createTopic({
      workspaceId: first.workspaceId,
      name: "Local Child",
      slug: "local-child",
      parentId: parent.id,
      depth: 1
    });
    const foreignParent = await createTopic({
      workspaceId: second.workspaceId,
      name: "Foreign Parent",
      slug: "foreign-parent"
    });

    await expect(
      createTopic({
        workspaceId: second.workspaceId,
        name: "Child",
        slug: "child",
        parentId: parent.id
      })
    ).rejects.toMatchObject({ code: "P2003" });

    // The same rule applies to a move (update), not only to creation.
    await expect(
      prisma.topic.update({ where: { id: localChild.id }, data: { parentId: foreignParent.id } })
    ).rejects.toMatchObject({ code: "P2003" });

    // Moving the row itself to another workspace would also detach it from its
    // parent; the composite FK rejects that tenant move.
    await expect(
      prisma.topic.update({ where: { id: localChild.id }, data: { workspaceId: second.workspaceId } })
    ).rejects.toMatchObject({ code: "P2003" });
  });

  it("rejects an invalid parent reference", async () => {
    const { workspaceId } = await seedWorkspace();
    await expect(
      createTopic({ workspaceId, name: "Orphan", slug: "orphan", parentId: "missing-parent" })
    ).rejects.toMatchObject({ code: "P2003" });
  });

  it("does not rely on the self-FK to prevent multi-row cycles", async () => {
    const { workspaceId } = await seedWorkspace();
    const a = await createTopic({ workspaceId, name: "A", slug: "a" });
    const b = await createTopic({ workspaceId, name: "B", slug: "b", parentId: a.id, depth: 1 });

    // The FK accepts this: it only proves that B exists, not that B is not an
    // ancestor of A. Cycle prevention is the application-level invariant below.
    await prisma.topic.update({ where: { id: a.id }, data: { parentId: b.id } });

    const nodes: TopicHierarchyNode[] = (
      await prisma.topic.findMany({
        where: { workspaceId },
        select: { id: true, parentId: true, workspaceId: true }
      })
    ).map((row) => ({ ...row, workspaceId: row.workspaceId }));
    expect(wouldCreateCycle(a.id, b.id, nodes)).toBe(true);
  });

  it("enforces case-insensitive root and sibling uniqueness", async () => {
    const { workspaceId } = await seedWorkspace();
    const root = await createTopic({ workspaceId, name: "LLM Serving", slug: "llm-serving" });

    await expect(createTopic({ workspaceId, name: "llm serving", slug: "llm-serving-2" })).rejects.toMatchObject({
      code: "P2002"
    });

    const child = await createTopic({
      workspaceId,
      name: "KV Cache",
      slug: "kv-cache",
      parentId: root.id,
      depth: 1
    });
    await expect(
      createTopic({
        workspaceId,
        name: "kv cache",
        slug: "kv-cache-2",
        parentId: root.id,
        depth: 1
      })
    ).rejects.toMatchObject({ code: "P2002" });

    // Same name under a different parent is legitimate.
    const otherParent = await createTopic({ workspaceId, name: "Systems", slug: "systems" });
    await expect(
      createTopic({
        workspaceId,
        name: "KV Cache",
        slug: "kv-cache-3",
        parentId: otherParent.id,
        depth: 1
      })
    ).resolves.toBeDefined();
    expect(child.id).toBeDefined();
  });

  it("allows the same names in different workspaces", async () => {
    const first = await seedWorkspace();
    const second = await seedWorkspace();
    await createTopic({ workspaceId: first.workspaceId, name: "Shared Name", slug: "shared-name" });
    await expect(
      createTopic({ workspaceId: second.workspaceId, name: "Shared Name", slug: "shared-name" })
    ).resolves.toBeDefined();
  });

  it("rejects negative cached depth but allows deep hierarchies", async () => {
    const { workspaceId } = await seedWorkspace();
    await expect(
      createTopic({ workspaceId, name: "Negative", slug: "negative", depth: -1 })
    ).rejects.toThrow();

    // P2-T03 removed the arbitrary depth <= 8 domain cap. A depth of 9 is
    // valid cached hierarchy metadata; graph traversal limits are API-only.
    const deep = await createTopic({
      workspaceId,
      name: "Deep",
      slug: "deep",
      depth: 9
    });
    expect(deep.id).toBeDefined();
    expect((await prisma.topic.findUniqueOrThrow({ where: { id: deep.id } })).depth).toBe(9);
  });

  it("creates a paper-topic association and rejects duplicates", async () => {
    const { workspaceId, userId } = await seedWorkspace();
    const { paperId } = await seedWorkspacePaper(workspaceId);
    const topic = await createTopic({ workspaceId, name: "Topic", slug: "topic" });

    await prisma.workspacePaperTopic.create({
      data: { workspaceId, paperId, topicId: topic.id, createdById: userId }
    });

    await expect(
      prisma.workspacePaperTopic.create({
        data: { workspaceId, paperId, topicId: topic.id }
      })
    ).rejects.toMatchObject({ code: "P2002" });
  });

  it("rejects a topic association from another workspace", async () => {
    const first = await seedWorkspace();
    const second = await seedWorkspace();
    const { paperId } = await seedWorkspacePaper(first.workspaceId);
    const foreignTopic = await createTopic({
      workspaceId: second.workspaceId,
      name: "Foreign Topic",
      slug: "foreign-topic"
    });

    await expect(
      prisma.workspacePaperTopic.create({
        data: { workspaceId: first.workspaceId, paperId, topicId: foreignTopic.id }
      })
    ).rejects.toMatchObject({ code: "P2003" });
  });

  it("rejects a WorkspacePaper association from another workspace", async () => {
    const first = await seedWorkspace();
    const second = await seedWorkspace();
    const topic = await createTopic({ workspaceId: first.workspaceId, name: "Topic", slug: "topic" });
    const { paperId } = await seedWorkspacePaper(second.workspaceId);

    await expect(
      prisma.workspacePaperTopic.create({
        data: { workspaceId: first.workspaceId, paperId, topicId: topic.id }
      })
    ).rejects.toMatchObject({ code: "P2003" });
  });

  it("keeps workspaces isolated when queried by workspace", async () => {
    const first = await seedWorkspace();
    const second = await seedWorkspace();
    const firstTopic = await createTopic({ workspaceId: first.workspaceId, name: "First", slug: "first" });
    await createTopic({ workspaceId: second.workspaceId, name: "Second", slug: "second" });

    const visible = await prisma.topic.findMany({ where: { workspaceId: first.workspaceId } });
    expect(visible.map((row) => row.id)).toEqual([firstTopic.id]);
  });

  it("orders siblings deterministically by sortOrder and name", async () => {
    const { workspaceId } = await seedWorkspace();
    await createTopic({ workspaceId, name: "Zeta", slug: "zeta", sortOrder: 1 });
    await createTopic({ workspaceId, name: "Beta", slug: "beta", sortOrder: 0 });
    await createTopic({ workspaceId, name: "Alpha", slug: "alpha", sortOrder: 0 });

    const rows = await prisma.topic.findMany({
      where: { workspaceId, parentId: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }, { id: "asc" }]
    });
    expect(rows.map((row) => row.name)).toEqual(["Alpha", "Beta", "Zeta"]);
  });

  it("restricts deleting a topic that has children", async () => {
    const { workspaceId } = await seedWorkspace();
    const parent = await createTopic({ workspaceId, name: "Parent", slug: "parent" });
    await createTopic({ workspaceId, name: "Child", slug: "child", parentId: parent.id, depth: 1 });

    await expect(prisma.topic.delete({ where: { id: parent.id } })).rejects.toMatchObject({ code: "P2003" });
    // The child can be deleted first, then the parent.
    const child = await prisma.topic.findFirstOrThrow({ where: { workspaceId, parentId: parent.id } });
    await prisma.topic.delete({ where: { id: child.id } });
    await expect(prisma.topic.delete({ where: { id: parent.id } })).resolves.toBeDefined();
  });

  it("restricts deleting a topic that still has paper associations", async () => {
    const { workspaceId } = await seedWorkspace();
    const { paperId } = await seedWorkspacePaper(workspaceId);
    const topic = await createTopic({ workspaceId, name: "Topic", slug: "topic" });
    await prisma.workspacePaperTopic.create({ data: { workspaceId, paperId, topicId: topic.id } });

    await expect(prisma.topic.delete({ where: { id: topic.id } })).rejects.toMatchObject({ code: "P2003" });

    await prisma.workspacePaperTopic.delete({
      where: { workspaceId_paperId_topicId: { workspaceId, paperId, topicId: topic.id } }
    });
    await expect(prisma.topic.delete({ where: { id: topic.id } })).resolves.toBeDefined();
  });

  it("keeps associations when a topic is archived, and cascades them when the paper leaves", async () => {
    const { workspaceId } = await seedWorkspace();
    const { paperId } = await seedWorkspacePaper(workspaceId);
    const topic = await createTopic({ workspaceId, name: "Topic", slug: "topic" });
    await prisma.workspacePaperTopic.create({ data: { workspaceId, paperId, topicId: topic.id } });

    await prisma.topic.update({ where: { id: topic.id }, data: { archivedAt: new Date() } });
    expect(
      await prisma.workspacePaperTopic.count({ where: { workspaceId, topicId: topic.id } })
    ).toBe(1);

    await prisma.workspacePaper.delete({ where: { workspaceId_paperId: { workspaceId, paperId } } });
    expect(
      await prisma.workspacePaperTopic.count({ where: { workspaceId, topicId: topic.id } })
    ).toBe(0);
    // The topic itself survives a paper leaving the library.
    expect(await prisma.topic.count({ where: { id: topic.id } })).toBe(1);
  });

  it("cascades topics and associations when a workspace is hard-deleted", async () => {
    const { workspaceId } = await seedWorkspace();
    const { paperId } = await seedWorkspacePaper(workspaceId);
    const root = await createTopic({ workspaceId, name: "Root", slug: "root" });
    await createTopic({ workspaceId, name: "Child", slug: "child", parentId: root.id, depth: 1 });
    await prisma.workspacePaperTopic.create({ data: { workspaceId, paperId, topicId: root.id } });

    await prisma.workspace.delete({ where: { id: workspaceId } });
    expect(await prisma.topic.count({ where: { workspaceId } })).toBe(0);
    expect(await prisma.workspacePaperTopic.count({ where: { workspaceId } })).toBe(0);
  });
});
