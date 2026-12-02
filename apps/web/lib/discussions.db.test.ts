import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  createDiscussion,
  deleteDiscussion,
  listDiscussions,
  updateDiscussion
} from "./discussions";
import {
  createReadingReport,
  createResearchFinding,
  publishReadingReport,
  publishResearchFinding
} from "./research-outputs";

/**
 * P5-T03 — real-PostgreSQL rehearsal for Discussion anchoring, D-02 inheritance,
 * tenant isolation, tombstone deletion and explicit publication events.
 *
 * Skipped unless `P5_T03_TEST_DATABASE_URL` (or an older P5/P4 gate) points at a
 * disposable database.
 */
const databaseUrl =
  process.env.P5_T03_TEST_DATABASE_URL ??
  process.env.P5_T01_TEST_DATABASE_URL ??
  process.env.P4_T08_TEST_DATABASE_URL ??
  process.env.P4_T02_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|p5_t03|p5_t01|p4_t08/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive discussion tests against "${databaseName}".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("The P5-T03 test database URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const run = `p5t03-${Date.now()}`;
const WS1 = `${run}-ws-1`;
const WS2 = `${run}-ws-2`;
const USER1 = `${run}-user-1`;
const USER2 = `${run}-user-2`;
const USER3 = `${run}-user-3`;

const OWNER = { id: USER1, name: "Alice", role: "owner" as const };
const MEMBER = { id: USER2, name: "Bob", role: "member" as const };
const OUTSIDER = { id: USER3, name: "Carol", role: "owner" as const };

let prisma: PrismaClient;

describeDb("P5-T03 discussion and publication", () => {
  let sharedReportId: string;
  let personalReportId: string;
  let sharedFindingId: string;
  let personalFindingId: string;
  let taskId: string;
  let otherWorkspaceReportId: string;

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
        { id: WS1, name: "P5-T03 workspace one" },
        { id: WS2, name: "P5-T03 workspace two" }
      ]
    });
    await prisma.workspaceMembership.createMany({
      data: [
        { workspaceId: WS1, userId: USER1, role: "owner" },
        { workspaceId: WS1, userId: USER2, role: "member" },
        { workspaceId: WS2, userId: USER3, role: "owner" }
      ]
    });

    const sharedReport = await createReadingReport(
      { workspaceId: WS1, actor: OWNER, title: "Shared report" },
      prisma
    );
    sharedReportId = sharedReport.id;
    const personalReport = await createReadingReport(
      { workspaceId: WS1, actor: OWNER, title: "Personal report", visibility: "PERSONAL" },
      prisma
    );
    personalReportId = personalReport.id;

    const sharedFinding = await createResearchFinding(
      { workspaceId: WS1, actor: OWNER, statement: "Shared finding" },
      prisma
    );
    sharedFindingId = sharedFinding.id;
    const personalFinding = await createResearchFinding(
      { workspaceId: WS1, actor: OWNER, statement: "Personal finding", visibility: "PERSONAL" },
      prisma
    );
    personalFindingId = personalFinding.id;

    const task = await prisma.researchTask.create({
      data: {
        workspaceId: WS1,
        title: "Discussion task",
        createdById: USER1,
        createdByNameSnapshot: "Alice"
      }
    });
    taskId = task.id;

    const otherReport = await createReadingReport(
      { workspaceId: WS2, actor: OUTSIDER, title: "Other workspace report" },
      prisma
    );
    otherWorkspaceReportId = otherReport.id;
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.workspace.deleteMany({ where: { id: { in: [WS1, WS2] } } });
    await prisma.user.deleteMany({ where: { id: { in: [USER1, USER2, USER3] } } });
    await prisma.$disconnect();
  });

  it("creates anchored threads and replies, emitting id-only Activity rows", async () => {
    const root = await createDiscussion(
      {
        workspaceId: WS1,
        actor: MEMBER,
        anchorType: "REPORT",
        anchorId: sharedReportId,
        body: "First **comment**"
      },
      prisma
    );
    expect(root.anchorType).toBe("REPORT");
    expect(root.anchorId).toBe(sharedReportId);
    expect(root.author).toEqual({ id: USER2, name: "Bob", formerMember: false });

    const reply = await createDiscussion(
      {
        workspaceId: WS1,
        actor: OWNER,
        anchorType: "REPORT",
        anchorId: sharedReportId,
        parentId: root.id,
        body: "A reply"
      },
      prisma
    );
    expect(reply.parentId).toBe(root.id);

    const page = await listDiscussions(
      {
        workspaceId: WS1,
        viewerId: USER1,
        actorRole: "owner",
        filters: { anchorType: "REPORT", anchorId: sharedReportId, limit: 30 }
      },
      prisma
    );
    expect(page.items.map((item) => item.id)).toEqual([root.id, reply.id]);
    expect(page.items[1]?.body).toBe("A reply");

    const taskComment = await createDiscussion(
      {
        workspaceId: WS1,
        actor: MEMBER,
        anchorType: "TASK",
        anchorId: taskId,
        body: "Task discussion"
      },
      prisma
    );
    expect(taskComment.anchorType).toBe("TASK");

    await expect(
      createDiscussion(
        {
          workspaceId: WS1,
          actor: MEMBER,
          anchorType: "FINDING",
          anchorId: sharedFindingId,
          parentId: root.id,
          body: "Wrong anchor"
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 400, code: "DISCUSSION_PARENT_MISMATCH" });

    await expect(
      createDiscussion(
        {
          workspaceId: WS1,
          actor: MEMBER,
          anchorType: "REPORT",
          anchorId: otherWorkspaceReportId,
          body: "Cross tenant"
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "DISCUSSION_ANCHOR_NOT_FOUND" });

    const activity = await prisma.activity.findMany({
      where: { workspaceId: WS1, type: "DISCUSSION_CREATED", resourceId: root.id }
    });
    expect(activity).toHaveLength(1);
    expect(activity[0]?.metadata).toEqual({
      discussionId: root.id,
      anchorType: "REPORT",
      anchorId: sharedReportId
    });
    expect(JSON.stringify(activity[0]?.metadata)).not.toContain("First");
  });

  it("keeps PERSONAL anchors author-only and does not emit shared Activity", async () => {
    await expect(
      listDiscussions(
        {
          workspaceId: WS1,
          viewerId: USER2,
          actorRole: "member",
          filters: { anchorType: "REPORT", anchorId: personalReportId, limit: 30 }
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "DISCUSSION_ANCHOR_NOT_FOUND" });

    await expect(
      createDiscussion(
        {
          workspaceId: WS1,
          actor: MEMBER,
          anchorType: "REPORT",
          anchorId: personalReportId,
          body: "Should not exist"
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "DISCUSSION_ANCHOR_NOT_FOUND" });

    await expect(
      createDiscussion(
        {
          workspaceId: WS1,
          actor: MEMBER,
          anchorType: "FINDING",
          anchorId: personalFindingId,
          body: "Should not exist"
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "DISCUSSION_ANCHOR_NOT_FOUND" });

    const personal = await createDiscussion(
      {
        workspaceId: WS1,
        actor: OWNER,
        anchorType: "REPORT",
        anchorId: personalReportId,
        body: "Private note"
      },
      prisma
    );
    expect(personal.anchorType).toBe("REPORT");
    expect(
      await prisma.activity.count({
        where: { workspaceId: WS1, type: "DISCUSSION_CREATED", resourceId: personal.id }
      })
    ).toBe(0);
  });

  it("allows author edits, narrows moderation and keeps replies after a tombstone", async () => {
    const parent = await createDiscussion(
      {
        workspaceId: WS1,
        actor: OWNER,
        anchorType: "FINDING",
        anchorId: sharedFindingId,
        body: "Original",
        pageNumber: 4,
        quotedText: "Sensitive quote"
      },
      prisma
    );
    const reply = await createDiscussion(
      {
        workspaceId: WS1,
        actor: MEMBER,
        anchorType: "FINDING",
        anchorId: sharedFindingId,
        parentId: parent.id,
        body: "Reply that survives"
      },
      prisma
    );

    await expect(
      updateDiscussion(
        { workspaceId: WS1, discussionId: parent.id, actor: MEMBER, body: "Not mine" },
        prisma
      )
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });

    const edited = await updateDiscussion(
      { workspaceId: WS1, discussionId: parent.id, actor: OWNER, body: "Edited" },
      prisma
    );
    expect(edited.body).toBe("Edited");

    // OWNER may moderate WORKSPACE content; this is the approved role rule.
    const moderated = await updateDiscussion(
      { workspaceId: WS1, discussionId: parent.id, actor: { ...MEMBER, role: "admin" }, body: "Moderated" },
      prisma
    );
    expect(moderated.body).toBe("Moderated");

    await deleteDiscussion(
      { workspaceId: WS1, discussionId: parent.id, actor: OWNER },
      prisma
    );

    const page = await listDiscussions(
      {
        workspaceId: WS1,
        viewerId: USER1,
        actorRole: "owner",
        filters: { anchorType: "FINDING", anchorId: sharedFindingId, limit: 30 }
      },
      prisma
    );
    const tombstone = page.items.find((item) => item.id === parent.id);
    expect(tombstone).toMatchObject({
      deleted: true,
      body: "",
      pageNumber: null,
      quotedText: null
    });
    expect(page.items.find((item) => item.id === reply.id)?.body).toBe("Reply that survives");

    await expect(
      createDiscussion(
        {
          workspaceId: WS1,
          actor: MEMBER,
          anchorType: "FINDING",
          anchorId: sharedFindingId,
          parentId: parent.id,
          body: "Reply to deleted"
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 409, code: "DISCUSSION_PARENT_DELETED" });

    await expect(
      updateDiscussion(
        { workspaceId: WS1, discussionId: parent.id, actor: OWNER, body: "Edit deleted" },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "DISCUSSION_NOT_FOUND" });
  });

  it("paginates deterministically with a bounded page size", async () => {
    const pageTask = await prisma.researchTask.create({
      data: {
        workspaceId: WS1,
        title: "Pagination task",
        createdById: USER1,
        createdByNameSnapshot: "Alice"
      }
    });
    const created: string[] = [];
    for (let index = 0; index < 5; index += 1) {
      const row = await createDiscussion(
        {
          workspaceId: WS1,
          actor: MEMBER,
          anchorType: "TASK",
          anchorId: pageTask.id,
          body: `Message ${index}`
        },
        prisma
      );
      created.push(row.id);
    }

    const first = await listDiscussions(
      {
        workspaceId: WS1,
        viewerId: USER2,
        actorRole: "member",
        filters: { anchorType: "TASK", anchorId: pageTask.id, limit: 2 }
      },
      prisma
    );
    expect(first.items.map((item) => item.id)).toEqual(created.slice(0, 2));
    expect(first.nextCursor).not.toBeNull();

    const second = await listDiscussions(
      {
        workspaceId: WS1,
        viewerId: USER2,
        actorRole: "member",
        filters: {
          anchorType: "TASK",
          anchorId: pageTask.id,
          limit: 2,
          cursor: first.nextCursor!
        }
      },
      prisma
    );
    expect(second.items.map((item) => item.id)).toEqual(created.slice(2, 4));
    const third = await listDiscussions(
      {
        workspaceId: WS1,
        viewerId: USER2,
        actorRole: "member",
        filters: {
          anchorType: "TASK",
          anchorId: pageTask.id,
          limit: 2,
          cursor: second.nextCursor!
        }
      },
      prisma
    );
    expect(third.items.map((item) => item.id)).toEqual(created.slice(4));
    expect(third.nextCursor).toBeNull();
  });

  it("publishes exactly once, emits events and never changes visibility", async () => {
    const workspaceReport = await createReadingReport(
      { workspaceId: WS1, actor: OWNER, title: "Workspace draft" },
      prisma
    );
    const published = await publishReadingReport(
      { workspaceId: WS1, reportId: workspaceReport.id, actor: OWNER },
      prisma
    );
    expect(published.status).toBe("PUBLISHED");
    expect(published.visibility).toBe("WORKSPACE");
    expect(published.publishedAt).not.toBeNull();

    const publishAudit = await prisma.auditEvent.findMany({
      where: {
        workspaceId: WS1,
        action: "CONTENT_PUBLISHED",
        targetType: "reading_report",
        targetId: workspaceReport.id
      }
    });
    expect(publishAudit).toHaveLength(1);
    expect(publishAudit[0]?.metadata).toEqual({ reportId: workspaceReport.id });
    const publishActivity = await prisma.activity.findMany({
      where: {
        workspaceId: WS1,
        type: "CONTENT_PUBLISHED",
        resourceType: "reading_report",
        resourceId: workspaceReport.id
      }
    });
    expect(publishActivity).toHaveLength(1);
    expect(publishActivity[0]?.metadata).toEqual({ reportId: workspaceReport.id });

    const repeated = await publishReadingReport(
      { workspaceId: WS1, reportId: workspaceReport.id, actor: OWNER },
      prisma
    );
    expect(repeated.publishedAt).toBe(published.publishedAt);
    expect(
      await prisma.auditEvent.count({
        where: { workspaceId: WS1, action: "CONTENT_PUBLISHED", targetId: workspaceReport.id }
      })
    ).toBe(1);
    expect(
      await prisma.activity.count({
        where: { workspaceId: WS1, type: "CONTENT_PUBLISHED", resourceId: workspaceReport.id }
      })
    ).toBe(1);

    await expect(
      publishReadingReport(
        { workspaceId: WS1, reportId: workspaceReport.id, actor: MEMBER },
        prisma
      )
    ).rejects.toMatchObject({ status: 403 });
    expect(
      await prisma.auditEvent.count({
        where: { workspaceId: WS1, action: "CONTENT_PUBLISHED", targetId: workspaceReport.id }
      })
    ).toBe(1);

    const personalDraft = await createReadingReport(
      { workspaceId: WS1, actor: OWNER, title: "Personal draft", visibility: "PERSONAL" },
      prisma
    );
    const personalPublished = await publishReadingReport(
      { workspaceId: WS1, reportId: personalDraft.id, actor: OWNER },
      prisma
    );
    expect(personalPublished.status).toBe("PUBLISHED");
    expect(personalPublished.visibility).toBe("PERSONAL");
    expect(
      await prisma.activity.count({
        where: { workspaceId: WS1, type: "CONTENT_PUBLISHED", resourceId: personalDraft.id }
      })
    ).toBe(0);
    expect(
      await prisma.auditEvent.count({
        where: { workspaceId: WS1, action: "CONTENT_PUBLISHED", targetId: personalDraft.id }
      })
    ).toBe(1);

    const finding = await createResearchFinding(
      { workspaceId: WS1, actor: OWNER, statement: "Publishable finding" },
      prisma
    );
    const publishedFinding = await publishResearchFinding(
      { workspaceId: WS1, findingId: finding.id, actor: OWNER },
      prisma
    );
    expect(publishedFinding.status).toBe("PUBLISHED");
    expect(
      await prisma.auditEvent.count({
        where: { workspaceId: WS1, action: "CONTENT_PUBLISHED", targetId: finding.id }
      })
    ).toBe(1);
    expect(
      await prisma.activity.count({
        where: { workspaceId: WS1, type: "CONTENT_PUBLISHED", resourceId: finding.id }
      })
    ).toBe(1);
  });

  it("rejects anchor mismatches and missing anchors at the database boundary", async () => {
    const root = await createDiscussion(
      {
        workspaceId: WS1,
        actor: OWNER,
        anchorType: "REPORT",
        anchorId: sharedReportId,
        body: "Trigger parent"
      },
      prisma
    );

    await expect(
      prisma.discussion.create({
        data: {
          workspaceId: WS1,
          anchorFindingId: sharedFindingId,
          authorId: USER1,
          authorNameSnapshot: "Alice",
          parentId: root.id,
          body: "Mismatched anchor"
        }
      })
    ).rejects.toThrow();

    await expect(
      prisma.discussion.create({
        data: {
          workspaceId: WS1,
          authorId: USER1,
          authorNameSnapshot: "Alice",
          body: "No anchor"
        }
      })
    ).rejects.toThrow();
  });

  it("retains discussion attribution after author deletion", async () => {
    const row = await createDiscussion(
      {
        workspaceId: WS1,
        actor: MEMBER,
        anchorType: "TASK",
        anchorId: taskId,
        body: "Bob's historical comment"
      },
      prisma
    );
    await prisma.user.delete({ where: { id: USER2 } });

    const retained = await prisma.discussion.findUniqueOrThrow({ where: { id: row.id } });
    expect(retained.authorId).toBeNull();
    expect(retained.authorNameSnapshot).toBe("Bob");

    const page = await listDiscussions(
      {
        workspaceId: WS1,
        viewerId: USER1,
        actorRole: "owner",
        filters: { anchorType: "TASK", anchorId: taskId, limit: 30 }
      },
      prisma
    );
    expect(page.items.find((item) => item.id === row.id)?.author).toEqual({
      id: null,
      name: "Bob",
      formerMember: true
    });
  });
});
