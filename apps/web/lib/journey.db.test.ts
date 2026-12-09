import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  JourneyError,
  addJourneyNode,
  createJourneyPath,
  listJourneyCandidates,
  listJourneyPathNodes,
  listJourneySnapshot,
  filterVisibleJourneyActivities,
  moveJourneyNode,
  removeJourneyNode,
  updateJourneyNodeStatus,
  updateJourneyPath
} from "./journey";
import { listReadingReports, listResearchFindings } from "./research-outputs";

/**
 * WF-1 — real-PostgreSQL checks for the Journey trajectory layer.
 *
 * Skipped unless JOURNEY_TEST_DATABASE_URL points at a disposable database.
 * The suite proves the security-critical behavior: shared canonical resources,
 * D-02 filtering, Library access filtering, owner-only mutation, cross-Workspace
 * rejection, ordering, and archive behavior.
 */
const databaseUrl = process.env.JOURNEY_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|journey/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive Journey tests against "${databaseName}": the database name must contain "test" or "journey".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("JOURNEY_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) {
  assertDisposableDatabase(databaseUrl);
}

const describeDb = databaseUrl ? describe : describe.skip;
const run = `journey-${Date.now()}`;
const WS1 = `${run}-ws-1`;
const WS2 = `${run}-ws-2`;
const USER_A = `${run}-alice`;
const USER_B = `${run}-bob`;
const USER_C = `${run}-carol`;

let prisma: PrismaClient;

interface Fixture {
  sharedPaperId: string;
  privatePaperId: string;
  foreignPaperId: string;
  taskId: string;
  topicId: string;
  workspaceReportId: string;
  alicePersonalReportId: string;
  bobPersonalReportId: string;
  workspaceFindingId: string;
  bobPersonalFindingId: string;
  privateAnchoredReportId: string;
  privateAnchoredFindingId: string;
  sharedAnchoredReportId: string;
  sharedAnchoredFindingId: string;
}

async function seedPaper(input: {
  workspaceId: string;
  label: string;
  ownerId: string | null;
  accessScope: "WORKSPACE" | "PRIVATE";
}): Promise<string> {
  const paper = await prisma.paper.create({
    data: {
      title: `${input.label} ${run}`,
      authors: ["Alice", "Bob"],
      source: "journey-test",
      sourceId: `${run}-${input.label}`
    }
  });
  await prisma.workspacePaper.create({
    data: { workspaceId: input.workspaceId, paperId: paper.id, importedById: input.ownerId }
  });
  await prisma.libraryResource.create({
    data: {
      workspaceId: input.workspaceId,
      paperId: paper.id,
      category: "PAPER",
      title: paper.title,
      ownerId: input.ownerId,
      ownerNameSnapshot: input.ownerId ? "Owner" : "Unassigned",
      accessScope: input.accessScope
    }
  });
  return paper.id;
}

function actorA() {
  return { id: USER_A, email: `${USER_A}@example.test`, name: "Alice" };
}
function actorB() {
  return { id: USER_B, email: `${USER_B}@example.test`, name: "Bob" };
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Hold the same per-path advisory lock used by the service, run a scenario,
 * and release it deterministically. The callback must release before it
 * returns; the helper still releases on failure.
 */
async function runWithHeldPathLock<T>(
  pathId: string,
  run: (release: () => void) => Promise<T>
): Promise<T> {
  const lockPrisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let acquired!: () => void;
  const acquiredPromise = new Promise<void>((resolve) => {
    acquired = resolve;
  });
  const lockTransaction = lockPrisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`journey-path:${pathId}`}))::text AS "lock"`;
    acquired();
    await released;
  });
  await acquiredPromise;
  try {
    return await run(release);
  } finally {
    release();
    await lockTransaction.catch(() => undefined);
    await lockPrisma.$disconnect();
  }
}

describeDb("WF-1 Journey service", () => {
  let fixture: Fixture;
  let pathAId: string;
  let pathBId: string;
  let sharedNodeAId: string;
  let privateNodeAId: string;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });

    await prisma.user.createMany({
      data: [
        { id: USER_A, email: `${USER_A}@example.test`, name: "Alice", passwordHash: "test" },
        { id: USER_B, email: `${USER_B}@example.test`, name: "Bob", passwordHash: "test" },
        { id: USER_C, email: `${USER_C}@example.test`, name: "Carol", passwordHash: "test" }
      ]
    });
    await prisma.workspace.createMany({
      data: [
        { id: WS1, name: "Journey workspace one", createdById: USER_A },
        { id: WS2, name: "Journey workspace two", createdById: USER_C }
      ]
    });
    await prisma.workspaceMembership.createMany({
      data: [
        { workspaceId: WS1, userId: USER_A, role: "owner" },
        { workspaceId: WS1, userId: USER_B, role: "member" },
        { workspaceId: WS2, userId: USER_C, role: "owner" }
      ]
    });

    const sharedPaperId = await seedPaper({
      workspaceId: WS1,
      label: "shared-paper",
      ownerId: USER_A,
      accessScope: "WORKSPACE"
    });
    const privatePaperId = await seedPaper({
      workspaceId: WS1,
      label: "alice-private-paper",
      ownerId: USER_A,
      accessScope: "PRIVATE"
    });
    const foreignPaperId = await seedPaper({
      workspaceId: WS2,
      label: "foreign-paper",
      ownerId: USER_C,
      accessScope: "WORKSPACE"
    });

    const task = await prisma.researchTask.create({
      data: {
        workspaceId: WS1,
        title: `Journey task ${run}`,
        createdById: USER_A,
        createdByNameSnapshot: "Alice"
      }
    });
    const topic = await prisma.topic.create({
      data: { workspaceId: WS1, name: `Journey topic ${run}`, slug: `${run}-topic`, createdById: USER_A }
    });
    const workspaceReport = await prisma.readingReport.create({
      data: {
        workspaceId: WS1,
        authorId: USER_B,
        authorNameSnapshot: "Bob",
        title: `Workspace report ${run}`,
        visibility: "WORKSPACE"
      }
    });
    const alicePersonalReport = await prisma.readingReport.create({
      data: {
        workspaceId: WS1,
        authorId: USER_A,
        authorNameSnapshot: "Alice",
        title: `Alice personal report ${run}`,
        visibility: "PERSONAL"
      }
    });
    const bobPersonalReport = await prisma.readingReport.create({
      data: {
        workspaceId: WS1,
        authorId: USER_B,
        authorNameSnapshot: "Bob",
        title: `Bob personal report ${run}`,
        visibility: "PERSONAL"
      }
    });
    const workspaceFinding = await prisma.researchFinding.create({
      data: {
        workspaceId: WS1,
        authorId: USER_A,
        authorNameSnapshot: "Alice",
        statement: `Workspace finding ${run}`,
        visibility: "WORKSPACE"
      }
    });
    const bobPersonalFinding = await prisma.researchFinding.create({
      data: {
        workspaceId: WS1,
        authorId: USER_B,
        authorNameSnapshot: "Bob",
        statement: `Bob personal finding ${run}`,
        visibility: "PERSONAL"
      }
    });
    const privateAnchoredReport = await prisma.readingReport.create({
      data: {
        workspaceId: WS1,
        paperId: privatePaperId,
        authorId: USER_A,
        authorNameSnapshot: "Alice",
        title: `Private-paper report ${run}`,
        visibility: "WORKSPACE"
      }
    });
    const privateAnchoredFinding = await prisma.researchFinding.create({
      data: {
        workspaceId: WS1,
        paperId: privatePaperId,
        authorId: USER_A,
        authorNameSnapshot: "Alice",
        statement: `Private-paper finding ${run}`,
        visibility: "WORKSPACE"
      }
    });
    const sharedAnchoredReport = await prisma.readingReport.create({
      data: {
        workspaceId: WS1,
        paperId: sharedPaperId,
        authorId: USER_A,
        authorNameSnapshot: "Alice",
        title: `Shared-paper report ${run}`,
        visibility: "WORKSPACE"
      }
    });
    const sharedAnchoredFinding = await prisma.researchFinding.create({
      data: {
        workspaceId: WS1,
        paperId: sharedPaperId,
        authorId: USER_A,
        authorNameSnapshot: "Alice",
        statement: `Shared-paper finding ${run}`,
        visibility: "WORKSPACE"
      }
    });

    fixture = {
      sharedPaperId,
      privatePaperId,
      foreignPaperId,
      taskId: task.id,
      topicId: topic.id,
      workspaceReportId: workspaceReport.id,
      alicePersonalReportId: alicePersonalReport.id,
      bobPersonalReportId: bobPersonalReport.id,
      workspaceFindingId: workspaceFinding.id,
      bobPersonalFindingId: bobPersonalFinding.id,
      privateAnchoredReportId: privateAnchoredReport.id,
      privateAnchoredFindingId: privateAnchoredFinding.id,
      sharedAnchoredReportId: sharedAnchoredReport.id,
      sharedAnchoredFindingId: sharedAnchoredFinding.id
    };

    const pathA = await createJourneyPath(
      { workspaceId: WS1, actor: actorA(), name: "Alice reading path" },
      prisma
    );
    const pathB = await createJourneyPath(
      { workspaceId: WS1, actor: actorB(), name: "Bob reading path" },
      prisma
    );
    pathAId = pathA.id;
    pathBId = pathB.id;

    sharedNodeAId = (
      await addJourneyNode(
        {
          workspaceId: WS1,
          actor: actorA(),
          pathId: pathAId,
          entityType: "PAPER",
          entityId: sharedPaperId
        },
        prisma
      )
    ).node.id;
    privateNodeAId = (
      await addJourneyNode(
        {
          workspaceId: WS1,
          actor: actorA(),
          pathId: pathAId,
          entityType: "PAPER",
          entityId: privatePaperId
        },
        prisma
      )
    ).node.id;

    for (const [entityType, entityId] of [
      ["TASK", task.id],
      ["TOPIC", topic.id],
      ["REPORT", workspaceReport.id],
      ["REPORT", alicePersonalReport.id],
      ["FINDING", workspaceFinding.id],
      ["REPORT", privateAnchoredReport.id],
      ["FINDING", privateAnchoredFinding.id],
      ["REPORT", sharedAnchoredReport.id],
      ["FINDING", sharedAnchoredFinding.id]
    ] as const) {
      await addJourneyNode(
        { workspaceId: WS1, actor: actorA(), pathId: pathAId, entityType, entityId },
        prisma
      );
    }

    await addJourneyNode(
      {
        workspaceId: WS1,
        actor: actorB(),
        pathId: pathBId,
        entityType: "PAPER",
        entityId: sharedPaperId
      },
      prisma
    );
    await addJourneyNode(
      {
        workspaceId: WS1,
        actor: actorB(),
        pathId: pathBId,
        entityType: "REPORT",
        entityId: bobPersonalReport.id
      },
      prisma
    );
    await addJourneyNode(
      {
        workspaceId: WS1,
        actor: actorB(),
        pathId: pathBId,
        entityType: "FINDING",
        entityId: bobPersonalFinding.id
      },
      prisma
    );
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.activity.deleteMany({ where: { workspaceId: { in: [WS1, WS2] } } });
    await prisma.workspace.deleteMany({ where: { id: { in: [WS1, WS2] } } });
    await prisma.user.deleteMany({ where: { id: { in: [USER_A, USER_B, USER_C] } } });
    await prisma.$disconnect();
  });

  it("derives one shared paper node across two researcher paths", async () => {
    const snapshot = await listJourneySnapshot(
      {
        workspaceId: WS1,
        viewer: { id: USER_A, role: "owner" },
        workspaceWritable: true
      },
      prisma
    );

    expect(snapshot.paths.map((path) => path.id).sort()).toEqual([pathAId, pathBId].sort());
    const pathA = snapshot.paths.find((path) => path.id === pathAId)!;
    const pathB = snapshot.paths.find((path) => path.id === pathBId)!;

    const sharedA = pathA.nodes.find((node) => node.entityId === fixture.sharedPaperId)!;
    const sharedB = pathB.nodes.find((node) => node.entityId === fixture.sharedPaperId)!;
    expect(sharedA.target.entityType).toBe("PAPER");
    expect(sharedA.target.title).toContain("shared-paper");
    expect(sharedA.id).not.toBe(sharedB.id);
    expect(sharedA.participants.map((participant) => participant.pathId).sort()).toEqual(
      [pathAId, pathBId].sort()
    );
    expect(sharedB.participants).toHaveLength(2);
  });

  it("omits another member's private paper and personal content", async () => {
    const snapshot = await listJourneySnapshot(
      {
        workspaceId: WS1,
        viewer: { id: USER_B, role: "member" },
        workspaceWritable: true
      },
      prisma
    );
    const pathA = snapshot.paths.find((path) => path.id === pathAId)!;
    const pathB = snapshot.paths.find((path) => path.id === pathBId)!;

    expect(pathA.nodes.some((node) => node.entityId === fixture.privatePaperId)).toBe(false);
    expect(pathA.nodes.some((node) => node.entityId === fixture.alicePersonalReportId)).toBe(false);
    // The anchored-paper rule must hide WORKSPACE-visible outputs whose Paper
    // is private, while keeping outputs anchored to a readable Paper.
    expect(pathA.nodes.some((node) => node.entityId === fixture.privateAnchoredReportId)).toBe(false);
    expect(pathA.nodes.some((node) => node.entityId === fixture.privateAnchoredFindingId)).toBe(false);
    expect(pathA.nodes.some((node) => node.entityId === fixture.sharedAnchoredReportId)).toBe(true);
    expect(pathA.nodes.some((node) => node.entityId === fixture.sharedAnchoredFindingId)).toBe(true);
    // Alice's path remains visible, but its inaccessible nodes are absent from
    // the node count as well as the list.
    expect(pathA.nodeCount).toBe(pathA.nodes.length);
    expect(pathA.nodeCount).toBe(7);
    expect(pathB.nodes.some((node) => node.entityId === fixture.bobPersonalReportId)).toBe(true);
    expect(pathB.nodes.some((node) => node.entityId === fixture.bobPersonalFindingId)).toBe(true);
  });

  it("shows Alice her own private nodes and excludes Bob's personal content", async () => {
    const snapshot = await listJourneySnapshot(
      {
        workspaceId: WS1,
        viewer: { id: USER_A, role: "owner" },
        workspaceWritable: true
      },
      prisma
    );
    const pathA = snapshot.paths.find((path) => path.id === pathAId)!;
    const pathB = snapshot.paths.find((path) => path.id === pathBId)!;

    expect(pathA.nodes.some((node) => node.entityId === fixture.privatePaperId)).toBe(true);
    expect(pathA.nodes.some((node) => node.entityId === fixture.alicePersonalReportId)).toBe(true);
    expect(pathA.nodes.some((node) => node.entityId === fixture.privateAnchoredReportId)).toBe(true);
    expect(pathA.nodes.some((node) => node.entityId === fixture.privateAnchoredFindingId)).toBe(true);
    expect(pathA.nodeCount).toBe(11);
    expect(pathB.nodes.some((node) => node.entityId === fixture.bobPersonalReportId)).toBe(false);
    expect(pathB.nodes.some((node) => node.entityId === fixture.bobPersonalFindingId)).toBe(false);
    expect(pathB.nodeCount).toBe(1);
  });

  it("filters candidate lists by Library and D-02 visibility", async () => {
    const alicePapers = await listJourneyCandidates(
      { workspaceId: WS1, viewerId: USER_A, entityType: "PAPER" },
      prisma
    );
    expect(alicePapers.map((row) => row.entityId)).toEqual(
      expect.arrayContaining([fixture.sharedPaperId, fixture.privatePaperId])
    );
    expect(alicePapers.map((row) => row.entityId)).not.toContain(fixture.foreignPaperId);

    const bobPapers = await listJourneyCandidates(
      { workspaceId: WS1, viewerId: USER_B, entityType: "PAPER" },
      prisma
    );
    expect(bobPapers.map((row) => row.entityId)).not.toContain(fixture.privatePaperId);

    const aliceReports = await listJourneyCandidates(
      { workspaceId: WS1, viewerId: USER_A, entityType: "REPORT" },
      prisma
    );
    expect(aliceReports.map((row) => row.entityId)).toEqual(
      expect.arrayContaining([
        fixture.workspaceReportId,
        fixture.alicePersonalReportId,
        fixture.privateAnchoredReportId,
        fixture.sharedAnchoredReportId
      ])
    );
    expect(aliceReports.map((row) => row.entityId)).not.toContain(fixture.bobPersonalReportId);
    expect(aliceReports.map((row) => row.entityId)).not.toContain(fixture.sharedAnchoredFindingId);

    const bobReports = await listJourneyCandidates(
      { workspaceId: WS1, viewerId: USER_B, entityType: "REPORT" },
      prisma
    );
    expect(bobReports.map((row) => row.entityId)).toContain(fixture.sharedAnchoredReportId);
    expect(bobReports.map((row) => row.entityId)).not.toContain(fixture.privateAnchoredReportId);
    expect(bobReports.map((row) => row.entityId)).toContain(fixture.bobPersonalReportId);

    const bobFindings = await listJourneyCandidates(
      { workspaceId: WS1, viewerId: USER_B, entityType: "FINDING" },
      prisma
    );
    expect(bobFindings.map((row) => row.entityId)).toContain(fixture.sharedAnchoredFindingId);
    expect(bobFindings.map((row) => row.entityId)).not.toContain(fixture.privateAnchoredFindingId);
    expect(bobFindings.map((row) => row.entityId)).toContain(fixture.bobPersonalFindingId);
  });

  it("matches canonical ResearchOutput visibility for anchored Papers", async () => {
    const canonicalReports = await listReadingReports(
      { workspaceId: WS1, viewerId: USER_B, filters: { includeArchived: false, limit: 50 } },
      prisma
    );
    const canonicalFindings = await listResearchFindings(
      { workspaceId: WS1, viewerId: USER_B, filters: { includeArchived: false, limit: 50 } },
      prisma
    );
    const reportIds = canonicalReports.items.map((row) => row.id);
    const findingIds = canonicalFindings.items.map((row) => row.id);
    expect(reportIds).toContain(fixture.sharedAnchoredReportId);
    expect(reportIds).not.toContain(fixture.privateAnchoredReportId);
    expect(findingIds).toContain(fixture.sharedAnchoredFindingId);
    expect(findingIds).not.toContain(fixture.privateAnchoredFindingId);

    const snapshot = await listJourneySnapshot(
      { workspaceId: WS1, viewer: { id: USER_B, role: "member" }, workspaceWritable: true },
      prisma
    );
    const pathA = snapshot.paths.find((path) => path.id === pathAId)!;
    const journeyReportIds = pathA.nodes.filter((node) => node.entityType === "REPORT").map((node) => node.entityId);
    const journeyFindingIds = pathA.nodes.filter((node) => node.entityType === "FINDING").map((node) => node.entityId);
    expect(journeyReportIds).toContain(fixture.sharedAnchoredReportId);
    expect(journeyReportIds).not.toContain(fixture.privateAnchoredReportId);
    expect(journeyFindingIds).toContain(fixture.sharedAnchoredFindingId);
    expect(journeyFindingIds).not.toContain(fixture.privateAnchoredFindingId);
    expect(JSON.stringify(snapshot)).not.toContain(`Private-paper report ${run}`);
    expect(JSON.stringify(snapshot)).not.toContain(`Private-paper finding ${run}`);
  });

  it("filters Journey Activity by canonical access and path visibility", async () => {
    const rows = await prisma.activity.findMany({
      where: {
        workspaceId: WS1,
        type: { in: ["JOURNEY_PATH_CREATED", "JOURNEY_NODE_ADDED", "JOURNEY_NODE_STATUS_CHANGED"] }
      }
    });
    const entityIdOf = (row: unknown): string | undefined => {
      const metadata = (row as { metadata?: unknown }).metadata;
      if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return undefined;
      const value = (metadata as { entityId?: unknown }).entityId;
      return typeof value === "string" ? value : undefined;
    };

    const bobRows = await filterVisibleJourneyActivities(
      { workspaceId: WS1, viewerId: USER_B, activities: rows },
      prisma
    );
    const aliceRows = await filterVisibleJourneyActivities(
      { workspaceId: WS1, viewerId: USER_A, activities: rows },
      prisma
    );

    expect(bobRows.some((row) => entityIdOf(row) === fixture.privatePaperId)).toBe(false);
    expect(bobRows.some((row) => entityIdOf(row) === fixture.privateAnchoredReportId)).toBe(false);
    expect(bobRows.some((row) => entityIdOf(row) === fixture.privateAnchoredFindingId)).toBe(false);
    expect(bobRows.some((row) => entityIdOf(row) === fixture.sharedPaperId)).toBe(true);
    expect(aliceRows.some((row) => entityIdOf(row) === fixture.privatePaperId)).toBe(true);
  });

  it("pages a large path with a bounded window and stable cursor", async () => {
    const path = await createJourneyPath(
      { workspaceId: WS1, actor: actorA(), name: "Bounded page path" },
      prisma
    );
    const total = 250;
    const taskTitles = Array.from({ length: total }, (_, index) => `Bounded task ${index} ${run}`);
    await prisma.researchTask.createMany({
      data: taskTitles.map((title) => ({
        workspaceId: WS1,
        title,
        createdById: USER_A,
        createdByNameSnapshot: "Alice"
      }))
    });
    const taskRows = await prisma.researchTask.findMany({
      where: { workspaceId: WS1, title: { in: taskTitles } },
      select: { id: true, title: true }
    });
    const taskByTitle = new Map(taskRows.map((row) => [row.title, row.id]));
    const taskIds = taskTitles.map((title) => taskByTitle.get(title)!);
    await prisma.journeyPathNode.createMany({
      data: taskIds.map((entityId, position) => ({
        workspaceId: WS1,
        pathId: path.id,
        entityType: "TASK" as const,
        entityId,
        position
      }))
    });

    const first = await listJourneySnapshot(
      {
        workspaceId: WS1,
        viewer: { id: USER_A, role: "owner" },
        workspaceWritable: true,
        nodeLimit: 100
      },
      prisma
    );
    const firstPage = first.paths.find((candidate) => candidate.id === path.id)!;
    expect(firstPage.nodes).toHaveLength(100);
    expect(firstPage.nodeCount).toBe(100);
    expect(firstPage.hasMoreNodes).toBe(true);
    expect(firstPage.nextNodeCursor).toBeTruthy();

    const collected = firstPage.nodes.map((node) => node.entityId);
    let cursor = firstPage.nextNodeCursor;
    let pages = 1;
    while (cursor) {
      const page = await listJourneyPathNodes(
        {
          workspaceId: WS1,
          viewer: { id: USER_A, role: "owner" },
          workspaceWritable: true,
          pathId: path.id,
          cursor,
          limit: 100
        },
        prisma
      );
      expect(page.path.nodes.length).toBeLessThanOrEqual(100);
      collected.push(...page.path.nodes.map((node) => node.entityId));
      cursor = page.path.nextNodeCursor;
      pages += 1;
      if (pages > 10) throw new Error("pagination did not terminate");
    }
    expect(pages).toBe(3);
    expect(collected).toEqual(taskIds);
    expect(new Set(collected).size).toBe(total);

    const focused = await listJourneyPathNodes(
      {
        workspaceId: WS1,
        viewer: { id: USER_A, role: "owner" },
        workspaceWritable: true,
        pathId: path.id,
        limit: 50,
        focus: { entityType: "TASK", entityId: taskIds[150]! }
      },
      prisma
    );
    expect(focused.focusFound).toBe(true);
    expect(focused.path.nodes[0]?.entityId).toBe(taskIds[150]);
  });

  it("keeps hidden rows out of every page and rejects hidden focus", async () => {
    const collected: Array<{ entityId: string; title: string }> = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page = await listJourneyPathNodes(
        {
          workspaceId: WS1,
          viewer: { id: USER_B, role: "member" },
          workspaceWritable: true,
          pathId: pathAId,
          limit: 2,
          ...(cursor ? { cursor } : {})
        },
        prisma
      );
      collected.push(
        ...page.path.nodes.map((node) => ({
          entityId: node.entityId,
          title: node.target.title
        }))
      );
      cursor = page.path.nextNodeCursor;
      pages += 1;
      if (pages > 20) throw new Error("pagination did not terminate");
    } while (cursor);

    expect(collected).toHaveLength(7);
    expect(collected.map((row) => row.entityId)).not.toContain(fixture.privatePaperId);
    expect(collected.map((row) => row.entityId)).not.toContain(fixture.privateAnchoredReportId);
    expect(collected.map((row) => row.entityId)).not.toContain(fixture.privateAnchoredFindingId);
    expect(collected.some((row) => row.title.includes("Private-paper"))).toBe(false);

    await expect(
      listJourneyPathNodes(
        {
          workspaceId: WS1,
          viewer: { id: USER_B, role: "member" },
          workspaceWritable: true,
          pathId: pathAId,
          focus: {
            entityType: "REPORT",
            entityId: fixture.privateAnchoredReportId
          }
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "NODE_NOT_FOUND" });
  });

  it("rejects malformed and cross-path cursors", async () => {
    const first = await listJourneyPathNodes(
      {
        workspaceId: WS1,
        viewer: { id: USER_A, role: "owner" },
        workspaceWritable: true,
        pathId: pathAId,
        limit: 2
      },
      prisma
    );
    const cursor = first.path.nextNodeCursor;
    expect(cursor).toBeTruthy();
    await expect(
      listJourneyPathNodes(
        {
          workspaceId: WS1,
          viewer: { id: USER_A, role: "owner" },
          workspaceWritable: true,
          pathId: pathBId,
          cursor: cursor!
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 400, code: "INVALID_INPUT" });
    await expect(
      listJourneyPathNodes(
        {
          workspaceId: WS1,
          viewer: { id: USER_A, role: "owner" },
          workspaceWritable: true,
          pathId: pathAId,
          cursor: "not-a-cursor"
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 400, code: "INVALID_INPUT" });
  });

  it("rejects another member mutating the path and cross-Workspace entities", async () => {
    await expect(
      updateJourneyPath(
        { workspaceId: WS1, actor: actorB(), pathId: pathAId, name: "Hijacked" },
        prisma
      )
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });

    await expect(
      addJourneyNode(
        {
          workspaceId: WS1,
          actor: actorA(),
          pathId: pathAId,
          entityType: "PAPER",
          entityId: fixture.foreignPaperId
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "ENTITY_NOT_FOUND" });

    await expect(
      updateJourneyPath(
        { workspaceId: WS2, actor: actorA(), pathId: pathAId, name: "Nope" },
        prisma
      )
    ).rejects.toBeInstanceOf(JourneyError);
  });

  it("is idempotent for adding the same canonical resource to one path", async () => {
    const result = await addJourneyNode(
      {
        workspaceId: WS1,
        actor: actorA(),
        pathId: pathAId,
        entityType: "PAPER",
        entityId: fixture.sharedPaperId
      },
      prisma
    );
    expect(result.created).toBe(false);
    const count = await prisma.journeyPathNode.count({
      where: { workspaceId: WS1, pathId: pathAId, entityType: "PAPER", entityId: fixture.sharedPaperId }
    });
    expect(count).toBe(1);
  });

  it("moves a node and retains the owner-only status transition", async () => {
    const before = await listJourneySnapshot(
      { workspaceId: WS1, viewer: { id: USER_A, role: "owner" }, workspaceWritable: true },
      prisma
    );
    const pathBefore = before.paths.find((path) => path.id === pathAId)!;
    const first = pathBefore.nodes[0]!;
    expect(first.id).toBe(sharedNodeAId);

    await moveJourneyNode(
      {
        workspaceId: WS1,
        actor: actorA(),
        pathId: pathAId,
        nodeId: first.id,
        direction: "down"
      },
      prisma
    );
    const after = await listJourneySnapshot(
      { workspaceId: WS1, viewer: { id: USER_A, role: "owner" }, workspaceWritable: true },
      prisma
    );
    const pathAfter = after.paths.find((path) => path.id === pathAId)!;
    expect(pathAfter.nodes[0]!.id).not.toBe(first.id);
    expect(pathAfter.nodes[1]!.id).toBe(first.id);

    await updateJourneyNodeStatus(
      {
        workspaceId: WS1,
        actor: actorA(),
        pathId: pathAId,
        nodeId: privateNodeAId,
        status: "ACTIVE"
      },
      prisma
    );
    const statusAfter = await listJourneySnapshot(
      { workspaceId: WS1, viewer: { id: USER_A, role: "owner" }, workspaceWritable: true },
      prisma
    );
    const moved = statusAfter.paths
      .find((path) => path.id === pathAId)!
      .nodes.find((node) => node.id === privateNodeAId)!;
    expect(moved.status).toBe("ACTIVE");

    await expect(
      updateJourneyNodeStatus(
        {
          workspaceId: WS1,
          actor: actorB(),
          pathId: pathAId,
          nodeId: privateNodeAId,
          status: "COMPLETED"
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 403 });
  });

  it("removes a node without deleting the canonical entity", async () => {
    const node = await prisma.journeyPathNode.findFirst({
      where: { workspaceId: WS1, pathId: pathAId, entityType: "FINDING" }
    });
    expect(node).not.toBeNull();
    await removeJourneyNode(
      {
        workspaceId: WS1,
        actor: actorA(),
        pathId: pathAId,
        nodeId: node!.id
      },
      prisma
    );
    expect(
      await prisma.researchFinding.findUnique({ where: { id: fixture.workspaceFindingId } })
    ).not.toBeNull();
  });

  it("omits orphaned nodes and lets the owner remove one by opaque id", async () => {
    const path = await createJourneyPath(
      { workspaceId: WS1, actor: actorA(), name: "Orphan lifecycle" },
      prisma
    );
    const topic = await prisma.topic.create({
      data: { workspaceId: WS1, name: `Orphan topic ${run}`, slug: `${run}-orphan-topic` }
    });
    const added = await addJourneyNode(
      { workspaceId: WS1, actor: actorA(), pathId: path.id, entityType: "TOPIC", entityId: topic.id },
      prisma
    );
    await prisma.topic.delete({ where: { id: topic.id } });

    const snapshot = await listJourneySnapshot(
      { workspaceId: WS1, viewer: { id: USER_A, role: "owner" }, workspaceWritable: true },
      prisma
    );
    const pathDto = snapshot.paths.find((row) => row.id === path.id)!;
    expect(pathDto.nodeCount).toBe(0);
    expect(await prisma.journeyPathNode.count({ where: { id: added.node.id } })).toBe(1);

    await removeJourneyNode(
      {
        workspaceId: WS1,
        actor: actorA(),
        pathId: path.id,
        nodeId: added.node.id
      },
      prisma
    );
    expect(await prisma.journeyPathNode.count({ where: { id: added.node.id } })).toBe(0);
  });

  it("hides an archived path from default views and shows it only to its owner", async () => {
    await updateJourneyPath(
      { workspaceId: WS1, actor: actorA(), pathId: pathAId, archived: true },
      prisma
    );

    const aliceDefault = await listJourneySnapshot(
      { workspaceId: WS1, viewer: { id: USER_A, role: "owner" }, workspaceWritable: true },
      prisma
    );
    expect(aliceDefault.paths.map((path) => path.id)).not.toContain(pathAId);

    const aliceArchived = await listJourneySnapshot(
      {
        workspaceId: WS1,
        viewer: { id: USER_A, role: "owner" },
        workspaceWritable: true,
        includeArchived: true
      },
      prisma
    );
    expect(aliceArchived.paths.map((path) => path.id)).toContain(pathAId);

    const bobArchived = await listJourneySnapshot(
      {
        workspaceId: WS1,
        viewer: { id: USER_B, role: "member" },
        workspaceWritable: true,
        includeArchived: true
      },
      prisma
    );
    expect(bobArchived.paths.map((path) => path.id)).not.toContain(pathAId);

    await expect(
      addJourneyNode(
        {
          workspaceId: WS1,
          actor: actorA(),
          pathId: pathAId,
          entityType: "TASK",
          entityId: fixture.taskId
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 409, code: "PATH_ARCHIVED" });

    await updateJourneyPath(
      { workspaceId: WS1, actor: actorA(), pathId: pathAId, archived: false },
      prisma
    );
  });

  it("records activity for path and node mutations", async () => {
    const rows = await prisma.activity.findMany({
      where: { workspaceId: WS1, resourceType: { in: ["journey_path", "journey_path_node"] } }
    });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.actorNameSnapshot)).toBe(true);
    expect(rows.some((row) => row.type === "JOURNEY_PATH_CREATED")).toBe(true);
    expect(rows.some((row) => row.type === "JOURNEY_NODE_ADDED")).toBe(true);
  });

  it("records every supported Journey mutation Activity type", async () => {
    const path = await createJourneyPath(
      { workspaceId: WS1, actor: actorA(), name: "Activity coverage" },
      prisma
    );
    const first = await addJourneyNode(
      { workspaceId: WS1, actor: actorA(), pathId: path.id, entityType: "TASK", entityId: fixture.taskId },
      prisma
    );
    const second = await addJourneyNode(
      { workspaceId: WS1, actor: actorA(), pathId: path.id, entityType: "TOPIC", entityId: fixture.topicId },
      prisma
    );
    await updateJourneyPath(
      { workspaceId: WS1, actor: actorA(), pathId: path.id, name: "Activity coverage renamed" },
      prisma
    );
    await updateJourneyPath(
      { workspaceId: WS1, actor: actorA(), pathId: path.id, colorKey: "teal" },
      prisma
    );
    await updateJourneyNodeStatus(
      { workspaceId: WS1, actor: actorA(), pathId: path.id, nodeId: first.node.id, status: "ACTIVE" },
      prisma
    );
    await moveJourneyNode(
      { workspaceId: WS1, actor: actorA(), pathId: path.id, nodeId: first.node.id, direction: "down" },
      prisma
    );
    await removeJourneyNode(
      { workspaceId: WS1, actor: actorA(), pathId: path.id, nodeId: second.node.id },
      prisma
    );
    await updateJourneyPath(
      { workspaceId: WS1, actor: actorA(), pathId: path.id, archived: true },
      prisma
    );
    await updateJourneyPath(
      { workspaceId: WS1, actor: actorA(), pathId: path.id, archived: false },
      prisma
    );

    const rows = await prisma.activity.findMany({
      where: {
        workspaceId: WS1,
        resourceId: { in: [path.id, first.node.id, second.node.id] }
      }
    });
    const types = new Set(rows.map((row) => row.type));
    expect(types).toEqual(new Set([
      "JOURNEY_PATH_CREATED",
      "JOURNEY_PATH_UPDATED",
      "JOURNEY_PATH_ARCHIVED",
      "JOURNEY_PATH_RESTORED",
      "JOURNEY_NODE_ADDED",
      "JOURNEY_NODE_REMOVED",
      "JOURNEY_NODE_STATUS_CHANGED",
      "JOURNEY_NODE_MOVED"
    ]));
    expect(rows.every((row) => row.actorNameSnapshot === "Alice")).toBe(true);
  });

  it("serializes archive with add-node under the path lock", async () => {
    const path = await createJourneyPath(
      { workspaceId: WS1, actor: actorA(), name: "Archive/add race" },
      prisma
    );
    const paper = await prisma.paper.create({
      data: {
        title: `Race paper ${run}`,
        authors: [],
        source: "journey-test",
        sourceId: `${run}-race-paper`
      }
    });
    await prisma.workspacePaper.create({ data: { workspaceId: WS1, paperId: paper.id } });
    await prisma.libraryResource.create({
      data: {
        workspaceId: WS1,
        paperId: paper.id,
        category: "PAPER",
        title: paper.title,
        ownerId: USER_A,
        ownerNameSnapshot: "Alice",
        accessScope: "WORKSPACE"
      }
    });

    await runWithHeldPathLock(path.id, async (release) => {
      const add = addJourneyNode(
        {
          workspaceId: WS1,
          actor: actorA(),
          pathId: path.id,
          entityType: "PAPER",
          entityId: paper.id
        },
        prisma
      );
      await sleep(100);
      const archive = updateJourneyPath(
        { workspaceId: WS1, actor: actorA(), pathId: path.id, archived: true },
        prisma
      );
      await sleep(100);
      release();
      await Promise.allSettled([add, archive]);
    });

    const storedPath = await prisma.journeyPath.findUnique({ where: { id: path.id } });
    const storedNode = await prisma.journeyPathNode.findFirst({
      where: { pathId: path.id, entityType: "PAPER", entityId: paper.id }
    });
    expect(storedPath?.archivedAt).not.toBeNull();
    if (storedNode) {
      expect(storedNode.createdAt.getTime()).toBeLessThanOrEqual(storedPath!.archivedAt!.getTime());
    }
  });

  it("serializes reorder with archive without corrupting positions", async () => {
    const path = await createJourneyPath(
      { workspaceId: WS1, actor: actorA(), name: "Archive/reorder race" },
      prisma
    );
    const first = await addJourneyNode(
      { workspaceId: WS1, actor: actorA(), pathId: path.id, entityType: "PAPER", entityId: fixture.sharedPaperId },
      prisma
    );
    await addJourneyNode(
      { workspaceId: WS1, actor: actorA(), pathId: path.id, entityType: "TASK", entityId: fixture.taskId },
      prisma
    );
    await addJourneyNode(
      { workspaceId: WS1, actor: actorA(), pathId: path.id, entityType: "TOPIC", entityId: fixture.topicId },
      prisma
    );

    await runWithHeldPathLock(path.id, async (release) => {
      const move = moveJourneyNode(
        { workspaceId: WS1, actor: actorA(), pathId: path.id, nodeId: first.node.id, direction: "up" },
        prisma
      );
      await sleep(100);
      const archive = updateJourneyPath(
        { workspaceId: WS1, actor: actorA(), pathId: path.id, archived: true },
        prisma
      );
      await sleep(100);
      release();
      await Promise.allSettled([move, archive]);
    });

    const nodes = await prisma.journeyPathNode.findMany({
      where: { pathId: path.id },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }]
    });
    expect(new Set(nodes.map((node) => node.position)).size).toBe(nodes.length);
  });

  it("serializes status update with archive", async () => {
    const path = await createJourneyPath(
      { workspaceId: WS1, actor: actorA(), name: "Archive/status race" },
      prisma
    );
    const node = await addJourneyNode(
      { workspaceId: WS1, actor: actorA(), pathId: path.id, entityType: "TASK", entityId: fixture.taskId },
      prisma
    );

    let statusRejected = false;
    await runWithHeldPathLock(path.id, async (release) => {
      const status = updateJourneyNodeStatus(
        {
          workspaceId: WS1,
          actor: actorA(),
          pathId: path.id,
          nodeId: node.node.id,
          status: "ACTIVE"
        },
        prisma
      );
      await sleep(100);
      const archive = updateJourneyPath(
        { workspaceId: WS1, actor: actorA(), pathId: path.id, archived: true },
        prisma
      );
      await sleep(100);
      release();
      const results = await Promise.allSettled([status, archive]);
      statusRejected = results[0]!.status === "rejected";
      if (results[0]!.status === "rejected") {
        expect(results[0]!.reason).toBeInstanceOf(JourneyError);
      }
    });
    const stored = await prisma.journeyPathNode.findUnique({ where: { id: node.node.id } });
    expect(stored?.status).toBe(statusRejected ? "PLANNED" : "ACTIVE");
  });

  it("serializes remove and reorder, leaving valid positions", async () => {
    const path = await createJourneyPath(
      { workspaceId: WS1, actor: actorA(), name: "Remove/reorder race" },
      prisma
    );
    const first = await addJourneyNode(
      { workspaceId: WS1, actor: actorA(), pathId: path.id, entityType: "PAPER", entityId: fixture.sharedPaperId },
      prisma
    );
    const second = await addJourneyNode(
      { workspaceId: WS1, actor: actorA(), pathId: path.id, entityType: "TASK", entityId: fixture.taskId },
      prisma
    );
    await addJourneyNode(
      { workspaceId: WS1, actor: actorA(), pathId: path.id, entityType: "TOPIC", entityId: fixture.topicId },
      prisma
    );

    const results = await Promise.allSettled([
      moveJourneyNode(
        { workspaceId: WS1, actor: actorA(), pathId: path.id, nodeId: first.node.id, direction: "down" },
        prisma
      ),
      removeJourneyNode(
        { workspaceId: WS1, actor: actorA(), pathId: path.id, nodeId: second.node.id },
        prisma
      )
    ]);
    expect(results.some((result) => result.status === "fulfilled")).toBe(true);
    for (const result of results) {
      if (result.status === "rejected") expect(result.reason).toBeInstanceOf(JourneyError);
    }
    const nodes = await prisma.journeyPathNode.findMany({ where: { pathId: path.id } });
    expect(new Set(nodes.map((node) => node.position)).size).toBe(nodes.length);
  });

  it("handles two concurrent removals without a database error", async () => {
    const path = await createJourneyPath(
      { workspaceId: WS1, actor: actorA(), name: "Two removes" },
      prisma
    );
    const node = await addJourneyNode(
      { workspaceId: WS1, actor: actorA(), pathId: path.id, entityType: "TASK", entityId: fixture.taskId },
      prisma
    );
    const results = await Promise.allSettled([
      removeJourneyNode(
        { workspaceId: WS1, actor: actorA(), pathId: path.id, nodeId: node.node.id },
        prisma
      ),
      removeJourneyNode(
        { workspaceId: WS1, actor: actorA(), pathId: path.id, nodeId: node.node.id },
        prisma
      )
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(
      await prisma.journeyPathNode.count({ where: { id: node.node.id } })
    ).toBe(0);
    for (const result of results) {
      if (result.status === "rejected") expect(result.reason).toBeInstanceOf(JourneyError);
    }
  });

  it("keeps one membership under two concurrent same-entity adds", async () => {
    const path = await createJourneyPath(
      { workspaceId: WS1, actor: actorA(), name: "Two adds" },
      prisma
    );
    const results = await Promise.all([
      addJourneyNode(
        { workspaceId: WS1, actor: actorA(), pathId: path.id, entityType: "PAPER", entityId: fixture.sharedPaperId },
        prisma
      ),
      addJourneyNode(
        { workspaceId: WS1, actor: actorA(), pathId: path.id, entityType: "PAPER", entityId: fixture.sharedPaperId },
        prisma
      )
    ]);
    expect(results.map((result) => result.created).sort()).toEqual([false, true]);
    expect(await prisma.journeyPathNode.count({ where: { pathId: path.id } })).toBe(1);
  });

  it("keeps positions unique under two concurrent moves", async () => {
    const path = await createJourneyPath(
      { workspaceId: WS1, actor: actorA(), name: "Two moves" },
      prisma
    );
    const first = await addJourneyNode(
      { workspaceId: WS1, actor: actorA(), pathId: path.id, entityType: "PAPER", entityId: fixture.sharedPaperId },
      prisma
    );
    const second = await addJourneyNode(
      { workspaceId: WS1, actor: actorA(), pathId: path.id, entityType: "TASK", entityId: fixture.taskId },
      prisma
    );
    await Promise.all([
      moveJourneyNode(
        { workspaceId: WS1, actor: actorA(), pathId: path.id, nodeId: first.node.id, direction: "down" },
        prisma
      ),
      moveJourneyNode(
        { workspaceId: WS1, actor: actorA(), pathId: path.id, nodeId: second.node.id, direction: "up" },
        prisma
      )
    ]);
    const nodes = await prisma.journeyPathNode.findMany({ where: { pathId: path.id } });
    expect(new Set(nodes.map((node) => node.position)).size).toBe(nodes.length);
  });
});
