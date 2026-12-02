import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { retrieve } from "./retrieval";

/**
 * T4-1 recovery — real-PostgreSQL ACL/scope rehearsal over the existing
 * `PaperFileExtract` cache. No new table or extraction pipeline is used.
 *
 * Skipped unless `T4_1_TEST_DATABASE_URL` (or an older P4/P5 gate) points at a
 * disposable database.
 */
const databaseUrl =
  process.env.T4_1_TEST_DATABASE_URL ??
  process.env.P5_T04_TEST_DATABASE_URL ??
  process.env.P5_T03_TEST_DATABASE_URL ??
  process.env.P4_T08_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|t4_1|p5_t04|p5_t03|p4_t08/i.test(databaseName)) {
    throw new Error(`Refusing to run destructive retrieval tests against "${databaseName}".`);
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("The T4-1 test database URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const run = `t4t1-${Date.now()}`;
const WS1 = `${run}-ws-1`;
const WS2 = `${run}-ws-2`;
const USER1 = `${run}-user-1`;
const USER2 = `${run}-user-2`;
const USER3 = `${run}-user-3`;
const PROJECT1 = `${run}-project-1`;
const PROJECT_EMPTY = `${run}-project-empty`;
const PROJECT_FOREIGN = `${run}-project-foreign`;

const OWNER = { id: USER1, name: "Alice", role: "owner" as const };
const MEMBER = { id: USER2, name: "Bob", role: "member" as const };
const OUTSIDER = { id: USER3, name: "Carol", role: "owner" as const };

const LONG_GRAPH_TEXT = Array.from(
  { length: 180 },
  (_, index) => `Graph retrieval paragraph ${index} citation source resolution.`
).join("\n\n");

let prisma: PrismaClient;
let p1: string;
let p2: string;
let p3: string;
let p4: string;
let p5: string;

describeDb("T4-1 retrieval substrate", () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
    await prisma.user.createMany({
      data: [
        { id: USER1, email: `${USER1}@example.test`, name: "Alice", passwordHash: "test" },
        { id: USER2, email: `${USER2}@example.test`, name: "Bob", passwordHash: "test" },
        { id: USER3, email: `${USER3}@example.test`, name: "Carol", passwordHash: "test" }
      ]
    });
    await prisma.workspace.createMany({
      data: [
        { id: WS1, name: "T4-1 workspace one" },
        { id: WS2, name: "T4-1 workspace two" }
      ]
    });
    await prisma.workspaceMembership.createMany({
      data: [
        { workspaceId: WS1, userId: USER1, role: "owner" },
        { workspaceId: WS1, userId: USER2, role: "member" },
        { workspaceId: WS2, userId: USER3, role: "owner" }
      ]
    });

    const papers = await prisma.paper.createManyAndReturn({
      data: [
        { id: `${run}-paper-1`, title: "Graph Retrieval Paper", authors: [], source: "manual" },
        { id: `${run}-paper-2`, title: "Biology Paper", authors: [], source: "manual" },
        { id: `${run}-paper-3`, title: "Other Workspace Graph", authors: [], source: "manual" },
        { id: `${run}-paper-4`, title: "Digest Graph Paper", authors: [], source: "manual" },
        { id: `${run}-paper-5`, title: "No Extract Paper", authors: [], source: "manual" }
      ],
      select: { id: true }
    });
    p1 = papers[0]!.id;
    p2 = papers[1]!.id;
    p3 = papers[2]!.id;
    p4 = papers[3]!.id;
    p5 = papers[4]!.id;

    await prisma.project.createMany({
      data: [
        { id: PROJECT1, workspaceId: WS1, name: "Graph project" },
        { id: PROJECT_EMPTY, workspaceId: WS1, name: "Empty project" },
        { id: PROJECT_FOREIGN, workspaceId: WS2, name: "Foreign project" }
      ]
    });
    await prisma.workspacePaper.createMany({
      data: [
        { workspaceId: WS1, paperId: p1, projectId: PROJECT1 },
        { workspaceId: WS1, paperId: p2, projectId: PROJECT1 },
        { workspaceId: WS1, paperId: p5 },
        { workspaceId: WS2, paperId: p3, projectId: PROJECT_FOREIGN }
      ]
    });
    await prisma.libraryResource.createMany({
      data: [
        { workspaceId: WS1, paperId: p1, category: "PAPER", title: "Graph Retrieval Paper", ownerId: USER1, ownerNameSnapshot: "User 1", accessScope: "WORKSPACE" },
        { workspaceId: WS1, paperId: p2, category: "PAPER", title: "Biology Paper", ownerId: USER1, ownerNameSnapshot: "User 1", accessScope: "WORKSPACE" },
        { workspaceId: WS1, paperId: p5, category: "PAPER", title: "No Extract Paper", ownerId: USER1, ownerNameSnapshot: "User 1", accessScope: "WORKSPACE" },
        { workspaceId: WS2, paperId: p3, category: "PAPER", title: "Other Workspace Graph", ownerId: USER3, ownerNameSnapshot: "User 3", accessScope: "WORKSPACE" }
      ]
    });
    await prisma.paperFileExtract.createMany({
      data: [
        { ownerWorkspaceId: WS1, paperId: p1, textContent: LONG_GRAPH_TEXT },
        { ownerWorkspaceId: WS1, paperId: p2, textContent: "Photosynthesis biology only." },
        { ownerWorkspaceId: WS1, paperId: p4, textContent: "Graph digest paper source." },
        { ownerWorkspaceId: WS2, paperId: p3, textContent: "Graph secret other workspace." }
      ]
    });
    await prisma.dailyDigest.create({
      data: {
        workspaceId: WS1,
        date: new Date("2026-11-29"),
        overviewSummary: "digest",
        paperIds: [p4]
      }
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.workspace.deleteMany({ where: { id: { in: [WS1, WS2] } } });
    await prisma.paper.deleteMany({
      where: { id: { in: [p1, p2, p3, p4, p5] } }
    });
    await prisma.user.deleteMany({ where: { id: { in: [USER1, USER2, USER3] } } });
    await prisma.$disconnect();
  });

  it("retrieves paper-scoped chunks with stable source identifiers and offsets", async () => {
    const first = await retrieve(
      {
        workspaceId: WS1,
        viewerId: USER2,
        scope: "paper",
        scopeId: p1,
        query: "graph retrieval",
        limit: 2
      },
      prisma,
      { getEmbedder: async () => null }
    );
    expect(first.mode).toBe("lexical");
    expect(first.degraded).toBe("embeddings-unavailable");
    expect(first.items).toHaveLength(2);
    expect(first.items.every((item) => item.paperId === p1)).toBe(true);
    expect(first.items[0]?.chunkId).toMatch(/^[a-f0-9]{32}$/);
    expect(first.items[0]?.charStart).toBeGreaterThanOrEqual(0);
    expect(first.items[0]?.charEnd).toBeGreaterThan(first.items[0]!.charStart!);
    expect(first.items[0]?.text).toContain("Graph retrieval");

    const again = await retrieve(
      {
        workspaceId: WS1,
        viewerId: USER2,
        scope: "paper",
        scopeId: p1,
        query: "graph retrieval",
        limit: 2
      },
      prisma,
      { getEmbedder: async () => null }
    );
    expect(again.items.map((item) => item.chunkId)).toEqual(
      first.items.map((item) => item.chunkId)
    );
  });

  it("keeps workspace scope inside the workspace and respects the limit", async () => {
    const result = await retrieve(
      {
        workspaceId: WS1,
        viewerId: USER2,
        scope: "workspace",
        query: "graph",
        limit: 1
      },
      prisma,
      { getEmbedder: async () => null }
    );
    expect(result.paperCount).toBe(3);
    expect(result.items).toHaveLength(1);
    expect([p1, p4]).toContain(result.items[0]?.paperId);
    expect(result.items.some((item) => item.paperId === p3)).toBe(false);
  });

  it("allows a digest paper with a workspace-scoped cached extract", async () => {
    const result = await retrieve(
      { workspaceId: WS1, viewerId: USER2, scope: "paper", scopeId: p4, query: "digest" },
      prisma,
      { getEmbedder: async () => null }
    );
    expect(result.items[0]?.paperId).toBe(p4);
    expect(result.items[0]?.text).toContain("Graph digest");
  });

  it("rejects foreign, missing and inaccessible papers with 404", async () => {
    await expect(
      retrieve(
        { workspaceId: WS1, viewerId: USER2, scope: "paper", scopeId: p3, query: "graph" },
        prisma,
        { getEmbedder: async () => null }
      )
    ).rejects.toMatchObject({ status: 404, code: "PAPER_NOT_FOUND" });

    await expect(
      retrieve(
        { workspaceId: WS1, viewerId: USER2, scope: "paper", scopeId: `${run}-missing`, query: "graph" },
        prisma,
        { getEmbedder: async () => null }
      )
    ).rejects.toMatchObject({ status: 404, code: "PAPER_NOT_FOUND" });

    await expect(
      retrieve(
        { workspaceId: WS1, viewerId: USER3, scope: "workspace", query: "graph" },
        prisma,
        { getEmbedder: async () => null }
      )
    ).rejects.toMatchObject({ status: 404, code: "WORKSPACE_NOT_FOUND" });
  });

  it("revokes retrieval for a disabled former membership", async () => {
    await prisma.workspaceMembership.update({
      where: { workspaceId_userId: { workspaceId: WS1, userId: USER2 } },
      data: { status: "DISABLED" }
    });
    await expect(
      retrieve(
        { workspaceId: WS1, viewerId: USER2, scope: "workspace", query: "graph" },
        prisma,
        { getEmbedder: async () => null }
      )
    ).rejects.toMatchObject({ status: 404, code: "WORKSPACE_NOT_FOUND" });
    await expect(
      retrieve(
        {
          workspaceId: WS1,
          viewerId: USER2,
          scope: "project",
          scopeId: PROJECT1,
          query: "graph"
        },
        prisma,
        { getEmbedder: async () => null }
      )
    ).rejects.toMatchObject({ status: 404, code: "WORKSPACE_NOT_FOUND" });
    await prisma.workspaceMembership.update({
      where: { workspaceId_userId: { workspaceId: WS1, userId: USER2 } },
      data: { status: "ACTIVE" }
    });
  });

  it("returns deterministic empty results for empty queries and missing extracts", async () => {
    const emptyQuery = await retrieve(
      { workspaceId: WS1, viewerId: USER1, scope: "workspace", query: "  " },
      prisma,
      { getEmbedder: async () => null }
    );
    expect(emptyQuery.items).toEqual([]);
    expect(emptyQuery.chunkCount).toBe(0);

    const noExtract = await retrieve(
      { workspaceId: WS1, viewerId: USER1, scope: "paper", scopeId: p5, query: "graph" },
      prisma,
      { getEmbedder: async () => null }
    );
    expect(noExtract.items).toEqual([]);
    expect(noExtract.paperCount).toBe(1);
    expect(noExtract.chunkCount).toBe(0);
  });

  it("falls back to lexical when the external embedding call fails", async () => {
    const result = await retrieve(
      { workspaceId: WS1, viewerId: USER1, scope: "paper", scopeId: p1, query: "graph" },
      prisma,
      {
        getEmbedder: async () => ({
          embedBatch: async () => {
            throw new Error("provider down");
          }
        })
      }
    );
    expect(result.mode).toBe("lexical");
    expect(result.degraded).toBe("embedding-failed");
    expect(result.items.length).toBeGreaterThan(0);
  });

  it("falls back to lexical on malformed external vectors", async () => {
    const result = await retrieve(
      { workspaceId: WS1, viewerId: USER1, scope: "paper", scopeId: p1, query: "graph" },
      prisma,
      {
        getEmbedder: async () => ({
          embedBatch: async (texts) => texts.map(() => [1, 0, Number.NaN])
        })
      }
    );
    expect(result.mode).toBe("lexical");
    expect(result.degraded).toBe("embedding-failed");
  });

  it("fuses dense and lexical rankings without changing ACL", async () => {
    const embedBatch = vi.fn(async (texts: readonly string[]) =>
      texts.map((text, index) =>
        index === 0 ? [1, 0] : [text.toLowerCase().includes("retrieval") ? 1 : 0, text.toLowerCase().includes("retrieval") ? 0 : 1]
      )
    );
    const result = await retrieve(
      { workspaceId: WS1, viewerId: USER1, scope: "paper", scopeId: p1, query: "retrieval", limit: 3 },
      prisma,
      { getEmbedder: async () => ({ embedBatch }) }
    );
    expect(result.mode).toBe("hybrid");
    expect(result.degraded).toBeNull();
    expect(result.items).toHaveLength(3);
    expect(result.items.every((item) => item.retrieval === "hybrid")).toBe(true);
    expect(result.items.every((item) => item.paperId === p1)).toBe(true);
    expect(embedBatch).toHaveBeenCalledTimes(1);
  });

  it("returns only papers filed in the project, never workspace-wide fallback", async () => {
    const result = await retrieve(
      {
        workspaceId: WS1,
        viewerId: USER1,
        scope: "project",
        scopeId: PROJECT1,
        query: "graph"
      },
      prisma,
      { getEmbedder: async () => null }
    );
    expect(result.scope).toBe("project");
    expect(result.scopeId).toBe(PROJECT1);
    expect(result.paperCount).toBe(2);
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.items.every((item) => item.paperId === p1)).toBe(true);
    expect(result.items.some((item) => item.paperId === p4)).toBe(false);

    // The digest paper is authorized for the workspace but is not filed in the
    // project; a project query must not borrow workspace-wide candidates.
    const digestOnly = await retrieve(
      {
        workspaceId: WS1,
        viewerId: USER1,
        scope: "project",
        scopeId: PROJECT1,
        query: "digest"
      },
      prisma,
      { getEmbedder: async () => null }
    );
    expect(digestOnly.items).toEqual([]);
    expect(digestOnly.paperCount).toBe(2);
    expect(digestOnly.chunkCount).toBeGreaterThan(0);
  });

  it("returns a deterministic empty result for an empty project", async () => {
    const empty = await retrieve(
      {
        workspaceId: WS1,
        viewerId: USER1,
        scope: "project",
        scopeId: PROJECT_EMPTY,
        query: "graph"
      },
      prisma,
      { getEmbedder: async () => null }
    );
    expect(empty).toMatchObject({
      scope: "project",
      scopeId: PROJECT_EMPTY,
      paperCount: 0,
      chunkCount: 0,
      items: []
    });

    const blankQuery = await retrieve(
      {
        workspaceId: WS1,
        viewerId: USER1,
        scope: "project",
        scopeId: PROJECT_EMPTY,
        query: "   "
      },
      prisma,
      { getEmbedder: async () => null }
    );
    expect(blankQuery.items).toEqual([]);
  });

  it("rejects foreign, missing and malformed project ids without workspace fallback", async () => {
    await expect(
      retrieve(
        {
          workspaceId: WS1,
          viewerId: USER1,
          scope: "project",
          scopeId: PROJECT_FOREIGN,
          query: "graph"
        },
        prisma,
        { getEmbedder: async () => null }
      )
    ).rejects.toMatchObject({ status: 404, code: "PROJECT_NOT_FOUND" });

    await expect(
      retrieve(
        {
          workspaceId: WS1,
          viewerId: USER1,
          scope: "project",
          scopeId: `${run}-missing`,
          query: "graph"
        },
        prisma,
        { getEmbedder: async () => null }
      )
    ).rejects.toMatchObject({ status: 404, code: "PROJECT_NOT_FOUND" });

    await expect(
      retrieve(
        { workspaceId: WS1, viewerId: USER1, scope: "project", query: "graph" },
        prisma,
        { getEmbedder: async () => null }
      )
    ).rejects.toMatchObject({ status: 400, code: "INVALID_INPUT" });
  });

  it("keeps an archived project's filed papers retrievable for an active member", async () => {
    await prisma.project.update({
      where: { id: PROJECT1 },
      data: { archived: true }
    });
    try {
      const result = await retrieve(
        {
          workspaceId: WS1,
          viewerId: USER2,
          scope: "project",
          scopeId: PROJECT1,
          query: "graph"
        },
        prisma,
        { getEmbedder: async () => null }
      );
      expect(result.items.every((item) => item.paperId === p1)).toBe(true);
      expect(result.paperCount).toBe(2);
    } finally {
      await prisma.project.update({
        where: { id: PROJECT1 },
        data: { archived: false }
      });
    }
  });
});
