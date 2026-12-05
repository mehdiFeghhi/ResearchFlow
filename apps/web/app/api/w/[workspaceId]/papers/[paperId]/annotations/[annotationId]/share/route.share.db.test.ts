import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { visibleCommentWhere } from "@paper-viewer/core/visibility";

/**
 * P3-T05 — real-database share tests.
 *
 * These tests invoke the actual share route handler against a fresh disposable
 * PostgreSQL database. Only the session and the Prisma singleton are replaced;
 * the real client enforces real transactions, the append-only audit trigger and
 * the SQL-level comment visibility predicate.
 *
 *   createdb paper_viewer_p3t05_share_test
 *   DATABASE_URL=… DIRECT_URL=… pnpm --filter @paper-viewer/db exec prisma migrate deploy
 *   P3_T05_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/web exec vitest run app/api/w/\[workspaceId\]/papers/\[paperId\]/annotations/\[annotationId\]/share/route.share.db.test.ts
 */
const databaseUrl = process.env.P3_T05_TEST_DATABASE_URL;

if (databaseUrl) {
  const databaseName = new URL(databaseUrl).pathname.replace(/^\//, "");
  if (!/test|p3_t05/i.test(databaseName) || process.env.DATABASE_URL === databaseUrl) {
    throw new Error("P3_T05_TEST_DATABASE_URL must be a disposable test DB distinct from DATABASE_URL");
  }
}

const describeDb = databaseUrl ? describe : describe.skip;

const mocks = vi.hoisted(() => ({
  session: undefined as unknown as { userId: string; defaultWorkspaceId?: string },
  client: undefined as unknown as PrismaClient,
  failAudit: false,
  failActivity: false,
  failUpdate: false
}));

vi.mock("@/lib/session", () => ({
  getSessionPayload: async () => mocks.session
}));

vi.mock("@paper-viewer/db", () => ({
  get prisma() {
    return mocks.client;
  }
}));

const { POST } = await import("./route");

const run = randomUUID().slice(0, 8);
const WS = `p3t05-ws-${run}`;
const ARCHIVED_WS = `p3t05-archived-${run}`;
const PAPER = `p3t05-paper-${run}`;
const AUTHOR = `p3t05-author-${run}`;
const TEAMMATE = `p3t05-member-${run}`;
const OWNER = `p3t05-owner-${run}`;
const OUTSIDER = `p3t05-outsider-${run}`;

const position = {
  boundingRect: { x1: 0, y1: 0, x2: 1, y2: 1, width: 1, height: 1 },
  rects: [{ x1: 0, y1: 0, x2: 1, y2: 1, width: 1, height: 1 }],
  pageNumber: 1
};

function shareRequest(workspaceId = WS, paperId = PAPER, annotationId = "missing") {
  return new Request(
    `http://localhost/api/w/${workspaceId}/papers/${paperId}/annotations/${annotationId}/share`,
    { method: "POST" }
  );
}
const paramsFor = (workspaceId: string, paperId: string, annotationId: string) => ({
  params: Promise.resolve({ workspaceId, paperId, annotationId })
});

async function createAnnotation(authorId = AUTHOR, visibility: "PERSONAL" | "WORKSPACE" = "PERSONAL") {
  return mocks.client.annotation.create({
    data: {
      workspaceId: WS,
      paperId: PAPER,
      authorId,
      visibility,
      type: "highlight",
      pageNumber: 1,
      position,
      quotedText: "SECRET QUOTED PASSAGE"
    }
  });
}

async function createThread(annotationId: string) {
  const parent = await mocks.client.comment.create({
    data: { workspaceId: WS, paperId: PAPER, authorId: AUTHOR, annotationId, body: "private top-level" }
  });
  await mocks.client.comment.create({
    data: {
      workspaceId: WS,
      paperId: PAPER,
      authorId: TEAMMATE,
      annotationId,
      parentId: parent.id,
      body: "private reply"
    }
  });
}

async function auditRows(annotationId: string) {
  return mocks.client.auditEvent.findMany({
    where: { workspaceId: WS, action: "CONTENT_SHARED", targetId: annotationId }
  });
}
async function activityRows(annotationId: string) {
  return mocks.client.activity.findMany({
    where: { workspaceId: WS, type: "CONTENT_SHARED", resourceId: annotationId }
  });
}
async function visibleThreadFor(annotationId: string, viewerId: string) {
  return mocks.client.comment.findMany({
    where: {
      workspaceId: WS,
      paperId: PAPER,
      annotationId,
      ...visibleCommentWhere(viewerId)
    }
  });
}
async function asUser(userId: string, workspaceId = WS) {
  mocks.session = { userId, defaultWorkspaceId: workspaceId };
}

describeDb("P3-T05 real-database share authorization, atomicity and idempotency", () => {
  let base: PrismaClient;

  beforeAll(async () => {
    base = new PrismaClient({ datasourceUrl: databaseUrl! });
    const db = base.$extends({
      query: {
        annotation: {
          async updateMany({ args, query }: { args: unknown; query: (a: unknown) => Promise<unknown> }) {
            if (mocks.failUpdate) throw new Error("forced annotation update failure");
            return query(args);
          }
        },
        auditEvent: {
          async create({ args, query }: { args: unknown; query: (a: unknown) => Promise<unknown> }) {
            if (mocks.failAudit) throw new Error("forced audit failure");
            return query(args);
          }
        },
        activity: {
          async create({ args, query }: { args: unknown; query: (a: unknown) => Promise<unknown> }) {
            if (mocks.failActivity) throw new Error("forced activity failure");
            return query(args);
          }
        }
      }
    });
    mocks.client = db as unknown as PrismaClient;

    for (const id of [AUTHOR, TEAMMATE, OWNER, OUTSIDER]) {
      await base.user.upsert({
        where: { id },
        update: {},
        create: { id, email: `${id}@example.com`, name: id, passwordHash: "test" }
      });
    }
    await base.workspace.upsert({
      where: { id: WS },
      update: {},
      create: { id: WS, name: "P3T05 share test", createdById: OWNER }
    });
    await base.workspace.upsert({
      where: { id: ARCHIVED_WS },
      update: {},
      create: { id: ARCHIVED_WS, name: "P3T05 archived test", createdById: OWNER, status: "ARCHIVED" }
    });
    for (const [workspaceId, userId, role] of [
      [WS, AUTHOR, "member"],
      [WS, TEAMMATE, "member"],
      [WS, OWNER, "owner"],
      [ARCHIVED_WS, AUTHOR, "member"]
    ] as const) {
      await base.workspaceMembership.upsert({
        where: { workspaceId_userId: { workspaceId, userId } },
        update: {},
        create: { workspaceId, userId, role, status: "ACTIVE" }
      });
    }
    await base.paper.upsert({
      where: { id: PAPER },
      update: {},
      create: { id: PAPER, title: "p", authors: [], source: "test", sourceId: `p3t05-${run}` }
    });
    await base.workspacePaper.upsert({
      where: { workspaceId_paperId: { workspaceId: WS, paperId: PAPER } },
      update: {},
      create: { workspaceId: WS, paperId: PAPER }
    });
    await base.workspacePaper.upsert({
      where: { workspaceId_paperId: { workspaceId: ARCHIVED_WS, paperId: PAPER } },
      update: {},
      create: { workspaceId: ARCHIVED_WS, paperId: PAPER }
    });
    // L1a access composition requires a LibraryResource catalog row; WORKSPACE
    // scope is readable by active members.
    for (const workspaceId of [WS, ARCHIVED_WS]) {
      await base.libraryResource.upsert({
        where: { workspaceId_paperId: { workspaceId, paperId: PAPER } },
        update: {},
        create: {
          workspaceId,
          paperId: PAPER,
          category: "PAPER",
          title: "p",
          ownerId: OWNER,
          ownerNameSnapshot: OWNER,
          accessScope: "WORKSPACE",
          state: "ACTIVE"
        }
      });
    }
  });

  beforeEach(async () => {
    await mocks.client.comment.deleteMany({ where: { workspaceId: WS } });
    await mocks.client.annotation.deleteMany({ where: { workspaceId: WS } });
    await mocks.client.activity.deleteMany({ where: { workspaceId: WS } });
    mocks.failAudit = false;
    mocks.failActivity = false;
    mocks.failUpdate = false;
    await asUser(AUTHOR);
  });

  afterAll(async () => {
    await mocks.client.comment.deleteMany({ where: { workspaceId: WS } });
    await mocks.client.annotation.deleteMany({ where: { workspaceId: WS } });
    await mocks.client.activity.deleteMany({ where: { workspaceId: WS } });
    // AuditEvent is append-only by DB trigger; the uniquely named rows from this
    // run are intentionally left in the disposable database.
    await base.workspacePaper.deleteMany({ where: { workspaceId: { in: [WS, ARCHIVED_WS] } } });
    await base.workspaceMembership.deleteMany({ where: { workspaceId: { in: [WS, ARCHIVED_WS] } } });
    await base.workspace.deleteMany({ where: { id: { in: [WS, ARCHIVED_WS] } } });
    await base.paper.deleteMany({ where: { id: PAPER } });
    await base.user.deleteMany({ where: { id: { in: [AUTHOR, TEAMMATE, OWNER, OUTSIDER] } } });
    await base.$disconnect();
  });

  it("shares an author's PERSONAL annotation, publishes its whole thread, and emits content-free audit + activity rows", async () => {
    const annotation = await createAnnotation();
    await createThread(annotation.id);
    expect(await visibleThreadFor(annotation.id, TEAMMATE)).toHaveLength(0);

    const response = await POST(
      shareRequest(WS, PAPER, annotation.id),
      paramsFor(WS, PAPER, annotation.id)
    );
    expect(response.status).toBe(200);

    const shared = await mocks.client.annotation.findUniqueOrThrow({ where: { id: annotation.id } });
    expect(shared).toMatchObject({ workspaceId: WS, authorId: AUTHOR, visibility: "WORKSPACE" });
    expect(shared.sharedAt).toBeInstanceOf(Date);
    expect(await visibleThreadFor(annotation.id, TEAMMATE)).toHaveLength(2);

    const audits = await auditRows(annotation.id);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      workspaceId: WS,
      actorId: AUTHOR,
      actorName: AUTHOR,
      action: "CONTENT_SHARED",
      targetType: "annotation",
      targetId: annotation.id
    });
    expect(JSON.stringify(audits[0]?.metadata)).not.toMatch(/SECRET|quotedText|body|path|url/i);

    const activities = await activityRows(annotation.id);
    expect(activities).toHaveLength(1);
    expect(activities[0]).toMatchObject({
      workspaceId: WS,
      actorId: AUTHOR,
      type: "CONTENT_SHARED",
      resourceType: "annotation",
      resourceId: annotation.id
    });
    expect(JSON.stringify(activities[0]?.metadata)).not.toMatch(/SECRET|quotedText|body|path|url/i);
  });

  it("is idempotent: a repeated share emits no duplicate audit or activity rows and does not change sharedAt", async () => {
    const annotation = await createAnnotation();
    const first = await POST(shareRequest(WS, PAPER, annotation.id), paramsFor(WS, PAPER, annotation.id));
    const firstRow = await mocks.client.annotation.findUniqueOrThrow({ where: { id: annotation.id } });
    const second = await POST(shareRequest(WS, PAPER, annotation.id), paramsFor(WS, PAPER, annotation.id));
    const secondRow = await mocks.client.annotation.findUniqueOrThrow({ where: { id: annotation.id } });

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(secondRow.sharedAt?.getTime()).toBe(firstRow.sharedAt?.getTime());
    expect(await auditRows(annotation.id)).toHaveLength(1);
    expect(await activityRows(annotation.id)).toHaveLength(1);
  });

  it("emits only one pair of events when two author shares race", async () => {
    const annotation = await createAnnotation();
    const [first, second] = await Promise.all([
      POST(shareRequest(WS, PAPER, annotation.id), paramsFor(WS, PAPER, annotation.id)),
      POST(shareRequest(WS, PAPER, annotation.id), paramsFor(WS, PAPER, annotation.id))
    ]);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await mocks.client.annotation.findUniqueOrThrow({ where: { id: annotation.id } })).toMatchObject({
      visibility: "WORKSPACE"
    });
    expect(await auditRows(annotation.id)).toHaveLength(1);
    expect(await activityRows(annotation.id)).toHaveLength(1);
  });

  it("treats an already-WORKSPACE artifact as a no-op, including a legacy row with sharedAt null", async () => {
    const annotation = await createAnnotation(AUTHOR, "WORKSPACE");
    const response = await POST(shareRequest(WS, PAPER, annotation.id), paramsFor(WS, PAPER, annotation.id));

    expect(response.status).toBe(200);
    const row = await mocks.client.annotation.findUniqueOrThrow({ where: { id: annotation.id } });
    expect(row.sharedAt).toBeNull();
    expect(await auditRows(annotation.id)).toHaveLength(0);
    expect(await activityRows(annotation.id)).toHaveLength(0);
  });

  it("returns 404 for a non-author member and for an OWNER, with no events", async () => {
    const annotation = await createAnnotation();
    for (const userId of [TEAMMATE, OWNER]) {
      await asUser(userId);
      const response = await POST(shareRequest(WS, PAPER, annotation.id), paramsFor(WS, PAPER, annotation.id));
      expect(response.status).toBe(404);
    }
    expect(await mocks.client.annotation.findUniqueOrThrow({ where: { id: annotation.id } })).toMatchObject({
      visibility: "PERSONAL",
      sharedAt: null
    });
    expect(await auditRows(annotation.id)).toHaveLength(0);
    expect(await activityRows(annotation.id)).toHaveLength(0);
  });

  it("returns 404 for a non-member and for a mismatched paper id", async () => {
    const annotation = await createAnnotation();
    await asUser(OUTSIDER);
    expect(
      (await POST(shareRequest(WS, PAPER, annotation.id), paramsFor(WS, PAPER, annotation.id))).status
    ).toBe(404);

    await asUser(AUTHOR);
    expect(
      (await POST(shareRequest(WS, "other-paper", annotation.id), paramsFor(WS, "other-paper", annotation.id))).status
    ).toBe(404);
    expect(await auditRows(annotation.id)).toHaveLength(0);
    expect(await activityRows(annotation.id)).toHaveLength(0);
  });

  it("rejects an archived workspace with 403 and leaves the annotation untouched", async () => {
    const annotation = await mocks.client.annotation.create({
      data: {
        workspaceId: ARCHIVED_WS,
        paperId: PAPER,
        authorId: AUTHOR,
        visibility: "PERSONAL",
        type: "highlight",
        pageNumber: 1,
        position
      }
    });
    await asUser(AUTHOR, ARCHIVED_WS);
    const response = await POST(
      shareRequest(ARCHIVED_WS, PAPER, annotation.id),
      paramsFor(ARCHIVED_WS, PAPER, annotation.id)
    );

    expect(response.status).toBe(403);
    expect(await mocks.client.annotation.findUniqueOrThrow({ where: { id: annotation.id } })).toMatchObject({
      visibility: "PERSONAL",
      sharedAt: null
    });
    await mocks.client.annotation.delete({ where: { id: annotation.id } });
  });

  it("rolls back visibility and emits nothing when the audit insert fails", async () => {
    const annotation = await createAnnotation();
    mocks.failAudit = true;
    await expect(
      POST(shareRequest(WS, PAPER, annotation.id), paramsFor(WS, PAPER, annotation.id))
    ).rejects.toThrow("forced audit failure");
    expect(await mocks.client.annotation.findUniqueOrThrow({ where: { id: annotation.id } })).toMatchObject({
      visibility: "PERSONAL",
      sharedAt: null
    });
    expect(await auditRows(annotation.id)).toHaveLength(0);
    expect(await activityRows(annotation.id)).toHaveLength(0);
  });

  it("rolls back visibility and emits nothing when the activity insert fails", async () => {
    const annotation = await createAnnotation();
    mocks.failActivity = true;
    await expect(
      POST(shareRequest(WS, PAPER, annotation.id), paramsFor(WS, PAPER, annotation.id))
    ).rejects.toThrow("forced activity failure");
    expect(await mocks.client.annotation.findUniqueOrThrow({ where: { id: annotation.id } })).toMatchObject({
      visibility: "PERSONAL",
      sharedAt: null
    });
    expect(await auditRows(annotation.id)).toHaveLength(0);
    expect(await activityRows(annotation.id)).toHaveLength(0);
  });

  it("emits nothing when the visibility update fails", async () => {
    const annotation = await createAnnotation();
    mocks.failUpdate = true;
    await expect(
      POST(shareRequest(WS, PAPER, annotation.id), paramsFor(WS, PAPER, annotation.id))
    ).rejects.toThrow("forced annotation update failure");
    expect(await auditRows(annotation.id)).toHaveLength(0);
    expect(await activityRows(annotation.id)).toHaveLength(0);
  });
});
