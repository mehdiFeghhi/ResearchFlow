import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  ResearchTaskError,
  archiveResearchTask,
  createResearchTask,
  createTaskDeliverable,
  getResearchTask,
  listResearchTaskDeliverables,
  withdrawTaskDeliverable
} from "./research-tasks";

/**
 * P4-T04 — real-PostgreSQL typed-anchor and withdrawal integrity.
 *
 * Skipped unless a P4 test URL points at a disposable database. It exercises
 * the actual CHECK, composite FKs, visibility-filtered annotation validation,
 * multiple-deliverable behavior and submitter-departure retention.
 */
const databaseUrl =
  process.env.P4_T04_TEST_DATABASE_URL ??
  process.env.P4_T03_TEST_DATABASE_URL ??
  process.env.P4_T02_TEST_DATABASE_URL ??
  process.env.P4_T01_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|p4_t0[1234]/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive deliverable tests against "${databaseName}": the database name must contain "test" or "p4_t01"–"p4_t04".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("The P4 test database URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) {
  assertDisposableDatabase(databaseUrl);
}

const describeDb = databaseUrl ? describe : describe.skip;
const run = `p4t04-${Date.now()}`;
const WS1 = `${run}-ws-1`;
const WS2 = `${run}-ws-2`;
const OWNER = `${run}-owner`;
const MEMBER = `${run}-member`;
const SUBMITTER = `${run}-submitter`;
const PAPER1 = `${run}-paper-1`;
const PAPER2 = `${run}-paper-2`;
const TOPIC1 = `${run}-topic-1`;
const TOPIC2 = `${run}-topic-2`;
const ANNOTATION1 = `${run}-annotation-1`;
const ANNOTATION2 = `${run}-annotation-2`;

let prisma: PrismaClient;

async function task(title: string): Promise<string> {
  const created = await createResearchTask(
    { workspaceId: WS1, actor: { id: OWNER, name: "Owner" }, title },
    prisma
  );
  return created.id;
}

describeDb("P4-T04 TaskDeliverable database integrity", () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
    await prisma.user.createMany({
      data: [
        { id: OWNER, email: `${OWNER}@example.test`, name: "Owner", passwordHash: "test" },
        { id: MEMBER, email: `${MEMBER}@example.test`, name: "Member", passwordHash: "test" },
        { id: SUBMITTER, email: `${SUBMITTER}@example.test`, name: "Submitter", passwordHash: "test" }
      ]
    });
    await prisma.workspace.createMany({
      data: [
        { id: WS1, name: "Deliverable workspace one" },
        { id: WS2, name: "Deliverable workspace two" }
      ]
    });
    await prisma.workspaceMembership.createMany({
      data: [
        { id: `${WS1}-${OWNER}`, workspaceId: WS1, userId: OWNER, role: "owner" },
        { id: `${WS1}-${MEMBER}`, workspaceId: WS1, userId: MEMBER, role: "member" },
        { id: `${WS1}-${SUBMITTER}`, workspaceId: WS1, userId: SUBMITTER, role: "member" },
        { id: `${WS2}-${OWNER}`, workspaceId: WS2, userId: OWNER, role: "owner" }
      ]
    });
    await prisma.paper.createMany({
      data: [
        { id: PAPER1, title: "Deliverable paper one", authors: ["A"], source: "manual" },
        { id: PAPER2, title: "Deliverable paper two", authors: ["B"], source: "manual" }
      ]
    });
    await prisma.workspacePaper.createMany({
      data: [
        { id: `${WS1}-${PAPER1}`, workspaceId: WS1, paperId: PAPER1 },
        { id: `${WS2}-${PAPER2}`, workspaceId: WS2, paperId: PAPER2 }
      ]
    });
    await prisma.libraryResource.createMany({
      data: [
        {
          workspaceId: WS1,
          paperId: PAPER1,
          category: "PAPER",
          title: "Deliverable paper one",
          ownerId: OWNER,
          ownerNameSnapshot: "Owner",
          accessScope: "WORKSPACE"
        },
        {
          workspaceId: WS2,
          paperId: PAPER2,
          category: "PAPER",
          title: "Deliverable paper two",
          ownerId: OWNER,
          ownerNameSnapshot: "Owner",
          accessScope: "WORKSPACE"
        }
      ]
    });
    await prisma.topic.createMany({
      data: [
        { id: TOPIC1, workspaceId: WS1, name: "Deliverable topic one", slug: `d1-${run}`, depth: 0 },
        { id: TOPIC2, workspaceId: WS2, name: "Deliverable topic two", slug: `d2-${run}`, depth: 0 }
      ]
    });
    await prisma.annotation.createMany({
      data: [
        {
          id: ANNOTATION1,
          workspaceId: WS1,
          paperId: PAPER1,
          authorId: MEMBER,
          visibility: "PERSONAL",
          type: "highlight",
          pageNumber: 1,
          position: { pageNumber: 1, rects: [] },
          quotedText: "PERSONAL DELIVERABLE QUOTE"
        },
        {
          id: ANNOTATION2,
          workspaceId: WS2,
          paperId: PAPER2,
          authorId: OWNER,
          visibility: "WORKSPACE",
          type: "highlight",
          pageNumber: 1,
          position: { pageNumber: 1, rects: [] },
          quotedText: "OTHER WORKSPACE QUOTE"
        }
      ]
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    // Workspace deletion cascades tasks/deliverables and anchor links; NO ACTION
    // anchor FKs are checked after the same statement's deletes.
    await prisma.workspace.deleteMany({ where: { id: { in: [WS1, WS2] } } });
    await prisma.paper.deleteMany({ where: { id: { in: [PAPER1, PAPER2] } } });
    await prisma.user.deleteMany({ where: { id: { in: [OWNER, MEMBER, SUBMITTER] } } });
    await prisma.$disconnect();
  });

  it("supports each explicit typed anchor and returns resolved DTOs", async () => {
    const taskId = await task("Typed anchors");

    const paperTask = await createTaskDeliverable(
      {
        workspaceId: WS1,
        taskId,
        kind: "PAPER",
        paperId: PAPER1,
        actor: { id: OWNER, name: "Owner" }
      },
      prisma
    );
    expect(paperTask.deliverables[0]?.paper).toEqual({ id: PAPER1, title: "Deliverable paper one" });

    const topicTask = await createTaskDeliverable(
      {
        workspaceId: WS1,
        taskId,
        kind: "TOPIC",
        topicId: TOPIC1,
        actor: { id: OWNER, name: "Owner" }
      },
      prisma
    );
    expect(topicTask.deliverables.map((row) => row.topic?.id)).toContain(TOPIC1);

    const annotationTask = await createTaskDeliverable(
      {
        workspaceId: WS1,
        taskId,
        kind: "ANNOTATION",
        paperId: PAPER1,
        annotationId: ANNOTATION1,
        actor: { id: MEMBER, name: "Member" }
      },
      prisma
    );
    expect(annotationTask.deliverables.map((row) => row.annotation?.id)).toContain(ANNOTATION1);

    // The typed anchor is a real reference: a hard delete of the annotation is
    // refused while the deliverable still points at it.
    await expect(prisma.annotation.delete({ where: { id: ANNOTATION1 } })).rejects.toThrow();

    const textTask = await createTaskDeliverable(
      {
        workspaceId: WS1,
        taskId,
        kind: "TEXT",
        text: "  Literature review summary  ",
        actor: { id: OWNER, name: "Owner" }
      },
      prisma
    );
    const text = textTask.deliverables.find((row) => row.kind === "TEXT");
    expect(text?.text).toBe("Literature review summary");
    expect(text?.submittedBy.name).toBe("Owner");
    expect(textTask.deliverables).toHaveLength(4);

    const listed = await listResearchTaskDeliverables({ workspaceId: WS1, taskId }, prisma);
    expect(listed.items).toHaveLength(4);
  });

  it("rejects invalid anchor shapes, unsupported combinations and hidden annotations", async () => {
    const taskId = await task("Invalid anchors");

    await expect(
      createTaskDeliverable(
        { workspaceId: WS1, taskId, kind: "PAPER", actor: { id: OWNER, name: "Owner" } },
        prisma
      )
    ).rejects.toMatchObject({ status: 400, code: "DELIVERABLE_INVALID_ANCHOR" });

    await expect(
      createTaskDeliverable(
        {
          workspaceId: WS1,
          taskId,
          kind: "ANNOTATION",
          paperId: PAPER1,
          actor: { id: OWNER, name: "Owner" }
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 400, code: "DELIVERABLE_INVALID_ANCHOR" });

    await expect(
      createTaskDeliverable(
        {
          workspaceId: WS1,
          taskId,
          kind: "ANNOTATION",
          paperId: PAPER1,
          annotationId: ANNOTATION1,
          actor: { id: OWNER, name: "Owner" }
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "DELIVERABLE_ANCHOR_NOT_FOUND" });

    await expect(
      createTaskDeliverable(
        { workspaceId: WS1, taskId, kind: "TEXT", text: "   ", actor: { id: OWNER, name: "Owner" } },
        prisma
      )
    ).rejects.toMatchObject({ status: 400, code: "DELIVERABLE_INVALID_ANCHOR" });

    await expect(
      prisma.taskDeliverable.create({
        data: {
          workspaceId: WS1,
          taskId,
          kind: "PAPER",
          submittedById: OWNER,
          submittedByNameSnapshot: "Owner"
        }
      })
    ).rejects.toThrow();

    await expect(
      prisma.taskDeliverable.create({
        data: {
          workspaceId: WS1,
          taskId,
          kind: "TEXT",
          text: "x",
          paperId: PAPER1,
          submittedById: OWNER,
          submittedByNameSnapshot: "Owner"
        }
      })
    ).rejects.toThrow();
  });

  it("rejects cross-workspace paper, topic and annotation anchors at the service and DB", async () => {
    const taskId = await task("Cross workspace anchors");

    await expect(
      createTaskDeliverable(
        {
          workspaceId: WS1,
          taskId,
          kind: "PAPER",
          paperId: PAPER2,
          actor: { id: OWNER, name: "Owner" }
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "DELIVERABLE_ANCHOR_NOT_FOUND" });

    await expect(
      createTaskDeliverable(
        {
          workspaceId: WS1,
          taskId,
          kind: "TOPIC",
          topicId: TOPIC2,
          actor: { id: OWNER, name: "Owner" }
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "DELIVERABLE_ANCHOR_NOT_FOUND" });

    await expect(
      createTaskDeliverable(
        {
          workspaceId: WS1,
          taskId,
          kind: "ANNOTATION",
          paperId: PAPER2,
          annotationId: ANNOTATION2,
          actor: { id: OWNER, name: "Owner" }
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "DELIVERABLE_ANCHOR_NOT_FOUND" });

    await expect(
      prisma.taskDeliverable.create({
        data: {
          workspaceId: WS1,
          taskId,
          kind: "PAPER",
          paperId: PAPER2,
          submittedById: OWNER,
          submittedByNameSnapshot: "Owner"
        }
      })
    ).rejects.toThrow();
  });

  it("allows multiple deliverables and withdraws only the selected row, idempotently", async () => {
    const taskId = await task("Withdrawal");

    const submitted = await createTaskDeliverable(
      { workspaceId: WS1, taskId, kind: "TEXT", text: "First", actor: { id: OWNER, name: "Owner" } },
      prisma
    );
    const firstId = submitted.deliverables[0]!.id;
    await createTaskDeliverable(
      { workspaceId: WS1, taskId, kind: "TEXT", text: "Second", actor: { id: OWNER, name: "Owner" } },
      prisma
    );

    const withdrawn = await withdrawTaskDeliverable(
      { workspaceId: WS1, taskId, deliverableId: firstId, actor: { id: MEMBER, name: "Member" } },
      prisma
    );
    const first = withdrawn.deliverables.find((row) => row.id === firstId);
    expect(first?.status).toBe("WITHDRAWN");
    expect(first?.withdrawnBy?.name).toBe("Member");

    const again = await withdrawTaskDeliverable(
      { workspaceId: WS1, taskId, deliverableId: firstId, actor: { id: MEMBER, name: "Member" } },
      prisma
    );
    expect(again.deliverables.find((row) => row.id === firstId)?.status).toBe("WITHDRAWN");

    const concurrent = await Promise.allSettled([
      withdrawTaskDeliverable(
        { workspaceId: WS1, taskId, deliverableId: firstId, actor: { id: OWNER, name: "Owner" } },
        prisma
      ),
      withdrawTaskDeliverable(
        { workspaceId: WS1, taskId, deliverableId: firstId, actor: { id: MEMBER, name: "Member" } },
        prisma
      )
    ]);
    expect(concurrent.every((result) => result.status === "fulfilled")).toBe(true);
    expect(await prisma.taskDeliverable.count({ where: { workspaceId: WS1, taskId } })).toBe(2);
  });

  it("rejects submission/withdrawal on an archived task but keeps history readable", async () => {
    const taskId = await task("Archive deliverable task");
    const submitted = await createTaskDeliverable(
      { workspaceId: WS1, taskId, kind: "TEXT", text: "Archived history", actor: { id: OWNER, name: "Owner" } },
      prisma
    );
    const deliverableId = submitted.deliverables[0]!.id;
    await archiveResearchTask({ workspaceId: WS1, taskId, actor: { id: OWNER, name: "Owner" } }, prisma);

    await expect(
      createTaskDeliverable(
        { workspaceId: WS1, taskId, kind: "TEXT", text: "Nope", actor: { id: OWNER, name: "Owner" } },
        prisma
      )
    ).rejects.toMatchObject({ status: 409, code: "TASK_ARCHIVED" });

    await expect(
      withdrawTaskDeliverable(
        { workspaceId: WS1, taskId, deliverableId, actor: { id: OWNER, name: "Owner" } },
        prisma
      )
    ).rejects.toMatchObject({ status: 409, code: "TASK_ARCHIVED" });

    const archived = await getResearchTask(
      { workspaceId: WS1, taskId, includeArchived: true },
      prisma
    );
    expect(archived.deliverables[0]?.text).toBe("Archived history");
  });

  it("retains deliverables and submitter snapshots after submitter deletion", async () => {
    const taskId = await task("Attribution deliverable task");
    const submitted = await createTaskDeliverable(
      {
        workspaceId: WS1,
        taskId,
        kind: "TEXT",
        text: "Attribution",
        actor: { id: SUBMITTER, name: "Submitter" }
      },
      prisma
    );
    const deliverableId = submitted.deliverables[0]!.id;

    await prisma.workspaceMembership.deleteMany({ where: { workspaceId: WS1, userId: SUBMITTER } });
    await prisma.user.delete({ where: { id: SUBMITTER } });

    const stored = await prisma.taskDeliverable.findUniqueOrThrow({ where: { id: deliverableId } });
    expect(stored.submittedById).toBeNull();
    expect(stored.submittedByNameSnapshot).toBe("Submitter");

    const view = await getResearchTask({ workspaceId: WS1, taskId }, prisma);
    expect(view.deliverables[0]?.submittedBy.name).toBe("Submitter");
  });
});
