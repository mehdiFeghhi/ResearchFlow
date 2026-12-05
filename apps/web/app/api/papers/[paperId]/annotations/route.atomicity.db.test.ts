import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";

/**
 * P3-T04 — real-database transaction atomicity tests.
 *
 * These tests invoke the actual route handlers against a fresh disposable
 * PostgreSQL database. Only authentication and the Prisma singleton are
 * replaced: the real Prisma client (with query extensions used to inject
 * failures) enforces real transactions, constraints and rollbacks.
 *
 *   createdb paper_viewer_p3t04_atomic_test
 *   DATABASE_URL=… DIRECT_URL=… pnpm --filter @paper-viewer/db exec prisma migrate deploy
 *   P3_T04_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/web exec vitest run app/api/papers/\[paperId\]/annotations/route.atomicity.db.test.ts
 */
const databaseUrl = process.env.P3_T04_TEST_DATABASE_URL;

if (databaseUrl) {
  const databaseName = new URL(databaseUrl).pathname.replace(/^\//, "");
  if (!/test|p3_t04/i.test(databaseName) || process.env.DATABASE_URL === databaseUrl) {
    throw new Error("P3_T04_TEST_DATABASE_URL must be a disposable test DB distinct from DATABASE_URL");
  }
}

const describeDb = databaseUrl ? describe : describe.skip;

const mocks = vi.hoisted(() => ({
  user: undefined as unknown as {
    id: string;
    email: string;
    name: string;
    workspaceId: string;
    role: "member";
  },
  client: undefined as unknown as PrismaClient,
  failActivity: false,
  failAnnotationUpdate: false,
  failCommentDelete: false
}));

vi.mock("@/lib/auth", () => ({
  requireCurrentUser: async () => mocks.user
}));

vi.mock("@paper-viewer/db", () => ({
  get prisma() {
    return mocks.client;
  }
}));

const { POST: postAnnotation } = await import("./route");
const { PATCH: patchAnnotation, DELETE: deleteAnnotation } = await import("./[annotationId]/route");
const { POST: postComment } = await import("../comments/route");
const { PATCH: patchComment, DELETE: deleteComment } = await import("../comments/[commentId]/route");

const WS = "p3t04-atomic-ws";
const PAPER = "p3t04-atomic-paper";
const USER = "p3t04-atomic-user";

const position = {
  boundingRect: { x1: 0, y1: 0, x2: 1, y2: 1, width: 1, height: 1 },
  rects: [{ x1: 0, y1: 0, x2: 1, y2: 1, width: 1, height: 1 }],
  pageNumber: 1
};

function annotationRequest(body: Record<string, unknown>): Request {
  return new Request(`http://localhost/api/papers/${PAPER}/annotations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}
const annotationParams = { params: Promise.resolve({ paperId: PAPER }) };

function commentRequest(body: Record<string, unknown>): Request {
  return new Request(`http://localhost/api/papers/${PAPER}/comments`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

function patchCommentRequest(commentId: string): Request {
  return new Request(`http://localhost/api/papers/${PAPER}/comments/${commentId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ body: "updated body" })
  });
}
function patchAnnotationRequest(annotationId: string): Request {
  return new Request(`http://localhost/api/papers/${PAPER}/annotations/${annotationId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ labelIds: [] })
  });
}
function deleteRequest(kind: "annotations" | "comments", id: string): Request {
  return new Request(`http://localhost/api/papers/${PAPER}/${kind}/${id}`, { method: "DELETE" });
}
async function activitiesFor(resourceId: string) {
  return mocks.client.activity.findMany({ where: { workspaceId: WS, resourceId } });
}
async function resetRows() {
  await mocks.client.comment.deleteMany({ where: { workspaceId: WS } });
  await mocks.client.annotation.deleteMany({ where: { workspaceId: WS } });
  await mocks.client.activity.deleteMany({ where: { workspaceId: WS } });
  mocks.failActivity = false;
  mocks.failAnnotationUpdate = false;
  mocks.failCommentDelete = false;
}

describeDb("P3-T04 real-database transaction atomicity and rollback", () => {
  let base: PrismaClient;

  beforeAll(async () => {
    base = new PrismaClient({ datasourceUrl: databaseUrl! });
    const db = base.$extends({
      query: {
        activity: {
          async create({ args, query }: { args: unknown; query: (a: unknown) => Promise<unknown> }) {
            if (mocks.failActivity) throw new Error("forced activity failure");
            return query(args);
          }
        },
        annotation: {
          async update({ args, query }: { args: unknown; query: (a: unknown) => Promise<unknown> }) {
            if (mocks.failAnnotationUpdate) throw new Error("forced annotation mutation failure");
            return query(args);
          }
        },
        comment: {
          async delete({ args, query }: { args: unknown; query: (a: unknown) => Promise<unknown> }) {
            if (mocks.failCommentDelete) throw new Error("forced comment mutation failure");
            return query(args);
          }
        }
      }
    });
    mocks.client = db as unknown as PrismaClient;
    mocks.user = { id: USER, email: `${USER}@example.com`, name: USER, workspaceId: WS, role: "member" };

    await base.user.upsert({ where: { id: USER }, update: {}, create: { id: USER, email: `${USER}@example.com`, name: USER, passwordHash: "test" } });
    await base.workspace.upsert({ where: { id: WS }, update: {}, create: { id: WS, name: "P3T04 atomicity test", createdById: USER } });
    await base.paper.upsert({ where: { id: PAPER }, update: {}, create: { id: PAPER, title: "p", authors: [], source: "test", sourceId: "p3t04-atomic" } });
    await base.workspacePaper.upsert({
      where: { workspaceId_paperId: { workspaceId: WS, paperId: PAPER } },
      update: {},
      create: { workspaceId: WS, paperId: PAPER }
    });
    // L1a access composition requires an ACTIVE WORKSPACE LibraryResource and a
    // live membership before the paper/annotation routes will authorize.
    await base.workspaceMembership.upsert({
      where: { workspaceId_userId: { workspaceId: WS, userId: USER } },
      update: {},
      create: { workspaceId: WS, userId: USER, role: "member", status: "ACTIVE" }
    });
    await base.libraryResource.upsert({
      where: { workspaceId_paperId: { workspaceId: WS, paperId: PAPER } },
      update: {},
      create: {
        workspaceId: WS,
        paperId: PAPER,
        category: "PAPER",
        title: "p",
        ownerId: USER,
        ownerNameSnapshot: USER,
        accessScope: "WORKSPACE",
        state: "ACTIVE"
      }
    });
  });

  beforeEach(async () => {
    await resetRows();
  });

  afterAll(async () => {
    await resetRows();
    await base.workspacePaper.deleteMany({ where: { workspaceId: WS } });
    await base.paper.deleteMany({ where: { id: PAPER } });
    await base.workspace.deleteMany({ where: { id: WS } });
    await base.user.deleteMany({ where: { id: USER } });
    await base.$disconnect();
  });

  it("creates exactly one ANNOTATION_CREATED event on a successful WORKSPACE annotation POST, with no content in metadata", async () => {
    const response = await postAnnotation(
      annotationRequest({ type: "highlight", pageNumber: 1, position, quotedText: "SECRET QUOTED PASSAGE", labelIds: [] }),
      annotationParams
    );
    expect(response.status).toBe(201);
    const { annotation } = (await response.json()) as { annotation: { id: string } };
    const events = await activitiesFor(annotation.id);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "ANNOTATION_CREATED", resourceType: "annotation", resourceId: annotation.id, workspaceId: WS, actorId: USER });
    expect(JSON.stringify(events[0]?.metadata)).not.toMatch(/SECRET|quotedText|body|path/);
  });

  it("rolls the annotation back when Activity creation fails — no orphan event, no artifact", async () => {
    mocks.failActivity = true;
    await expect(
      postAnnotation(annotationRequest({ type: "highlight", pageNumber: 1, position }), annotationParams)
    ).rejects.toThrow("forced activity failure");
    expect(await mocks.client.annotation.count({ where: { workspaceId: WS } })).toBe(0);
    expect(await mocks.client.activity.count({ where: { workspaceId: WS } })).toBe(0);
  });

  it("emits one ANNOTATION_UPDATED for a successful PATCH and no event when the mutation fails", async () => {
    const annotation = await mocks.client.annotation.create({
      data: { workspaceId: WS, paperId: PAPER, authorId: USER, visibility: "WORKSPACE", type: "highlight", pageNumber: 1, position }
    });
    expect((await patchAnnotation(patchAnnotationRequest(annotation.id), { params: Promise.resolve({ paperId: PAPER, annotationId: annotation.id }) })).status).toBe(200);
    expect(await activitiesFor(annotation.id)).toHaveLength(1);
    expect((await activitiesFor(annotation.id))[0]?.type).toBe("ANNOTATION_UPDATED");

    await resetRows();
    const second = await mocks.client.annotation.create({
      data: { workspaceId: WS, paperId: PAPER, authorId: USER, visibility: "WORKSPACE", type: "highlight", pageNumber: 1, position }
    });
    mocks.failAnnotationUpdate = true;
    await expect(
      patchAnnotation(patchAnnotationRequest(second.id), { params: Promise.resolve({ paperId: PAPER, annotationId: second.id }) })
    ).rejects.toThrow("forced annotation mutation failure");
    expect(await activitiesFor(second.id)).toHaveLength(0);
    expect(await mocks.client.activity.count({ where: { workspaceId: WS } })).toBe(0);
  });

  it("emits one ANNOTATION_DELETED for a successful DELETE", async () => {
    const annotation = await mocks.client.annotation.create({
      data: { workspaceId: WS, paperId: PAPER, authorId: USER, visibility: "WORKSPACE", type: "highlight", pageNumber: 1, position }
    });
    const response = await deleteAnnotation(deleteRequest("annotations", annotation.id), { params: Promise.resolve({ paperId: PAPER, annotationId: annotation.id }) });
    expect(response.status).toBe(200);
    const events = await activitiesFor(annotation.id);
    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe("ANNOTATION_DELETED");
    expect(await mocks.client.annotation.count({ where: { id: annotation.id } })).toBe(0);
  });

  it("creates exactly one COMMENT_CREATED event and rolls the comment back when Activity creation fails", async () => {
    const response = await postComment(commentRequest({ body: "SECRET COMMENT BODY" }), annotationParams);
    expect(response.status).toBe(201);
    const { comment } = (await response.json()) as { comment: { id: string } };
    const events = await activitiesFor(comment.id);
    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe("COMMENT_CREATED");
    expect(JSON.stringify(events[0]?.metadata)).not.toContain("SECRET COMMENT BODY");

    await resetRows();
    mocks.failActivity = true;
    await expect(postComment(commentRequest({ body: "x" }), annotationParams)).rejects.toThrow("forced activity failure");
    expect(await mocks.client.comment.count({ where: { workspaceId: WS } })).toBe(0);
    expect(await mocks.client.activity.count({ where: { workspaceId: WS } })).toBe(0);
  });

  it("emits one COMMENT_UPDATED for a successful PATCH and no event when comment DELETE fails", async () => {
    const comment = await mocks.client.comment.create({
      data: { workspaceId: WS, paperId: PAPER, authorId: USER, body: "original" }
    });
    expect((await patchComment(patchCommentRequest(comment.id), { params: Promise.resolve({ paperId: PAPER, commentId: comment.id }) })).status).toBe(200);
    expect((await activitiesFor(comment.id))[0]?.type).toBe("COMMENT_UPDATED");

    await resetRows();
    const second = await mocks.client.comment.create({
      data: { workspaceId: WS, paperId: PAPER, authorId: USER, body: "original" }
    });
    mocks.failCommentDelete = true;
    await expect(
      deleteComment(deleteRequest("comments", second.id), { params: Promise.resolve({ paperId: PAPER, commentId: second.id }) })
    ).rejects.toThrow("forced comment mutation failure");
    expect(await activitiesFor(second.id)).toHaveLength(0);
    expect(await mocks.client.comment.count({ where: { id: second.id } })).toBe(1);
  });

  it("emits no event for PERSONAL annotation or PERSONAL-thread comment mutations", async () => {
    const personal = await mocks.client.annotation.create({
      data: { workspaceId: WS, paperId: PAPER, authorId: USER, visibility: "PERSONAL", type: "highlight", pageNumber: 1, position }
    });
    const commentResponse = await postComment(commentRequest({ body: "private", annotationId: personal.id }), annotationParams);
    expect(commentResponse.status).toBe(201);
    const { comment } = (await commentResponse.json()) as { comment: { id: string } };
    expect(await activitiesFor(comment.id)).toHaveLength(0);

    expect((await patchComment(patchCommentRequest(comment.id), { params: Promise.resolve({ paperId: PAPER, commentId: comment.id }) })).status).toBe(200);
    expect(await activitiesFor(comment.id)).toHaveLength(0);
    expect(await mocks.client.activity.count({ where: { workspaceId: WS } })).toBe(0);
  });
});
