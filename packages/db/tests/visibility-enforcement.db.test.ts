import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { visibleAnnotationWhere, visibleCommentWhere, effectiveCommentVisibility } from "@paper-viewer/core/visibility";
import { canDeleteAnnotation, canModifyComment } from "@paper-viewer/core/permissions";

/**
 * P3-T02 — SQL-level visibility enforcement rehearsal.
 *
 * These tests execute the exact `where` clauses used by the web routes against
 * a disposable PostgreSQL database seeded with a legacy-style mixed set of
 * PERSONAL and WORKSPACE annotations and inherited comment threads. Tests are
 * skipped unless `P3_T02_TEST_DATABASE_URL` is set, so the default unit job
 * stays database-free.
 *
 *   dropdb --if-exists paper_viewer_p3t02_test && createdb paper_viewer_p3t02_test
 *   DATABASE_URL=… DIRECT_URL=… pnpm --filter @paper-viewer/db exec prisma migrate deploy
 *   P3_T02_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/db test:visibility-enforcement-db
 */
const databaseUrl = process.env.P3_T02_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|p3_t02/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive visibility tests against "${databaseName}": the database name must contain "test" or "p3_t02".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("P3_T02_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) {
  assertDisposableDatabase(databaseUrl);
}

const describeDb = databaseUrl ? describe : describe.skip;

const WS1 = "p3t02-ws-1";
const WS2 = "p3t02-ws-2";
const PAPER1 = "p3t02-paper-1";
const PAPER2 = "p3t02-paper-2";
const AUTHOR = "p3t02-user-author";
const MEMBER = "p3t02-user-member";
const ADMIN = "p3t02-user-admin";
const OWNER = "p3t02-user-owner";
const OUTSIDER = "p3t02-user-outsider";
const LABEL = "p3t02-label-1";

const A_PERSONAL_AUTHOR = "p3t02-ann-personal-author";
const A_PERSONAL_MEMBER = "p3t02-ann-personal-member";
const A_WORKSPACE_AUTHOR = "p3t02-ann-workspace-author";
const A_WORKSPACE_MEMBER = "p3t02-ann-workspace-member";
const A_PERSONAL_OUTSIDER = "p3t02-ann-personal-outsider";

const C_PAPER_LEVEL = "p3t02-comment-paper-level";
const C_PERSONAL_AUTHOR = "p3t02-comment-personal-author";
const C_PERSONAL_REPLY = "p3t02-comment-personal-reply";
const C_WORKSPACE = "p3t02-comment-workspace";
const C_PERSONAL_MEMBER = "p3t02-comment-personal-member";
const C_OUTSIDER = "p3t02-comment-outsider";

const userIds = [AUTHOR, MEMBER, ADMIN, OWNER, OUTSIDER];
const annotationIds = [
  A_PERSONAL_AUTHOR,
  A_PERSONAL_MEMBER,
  A_WORKSPACE_AUTHOR,
  A_WORKSPACE_MEMBER,
  A_PERSONAL_OUTSIDER
];

let prisma: PrismaClient;

async function seedUser(id: string, email: string): Promise<void> {
  await prisma.user.create({
    data: { id, email, name: id, passwordHash: "test" }
  });
}

async function seedMembership(userId: string, workspaceId: string, role: "owner" | "admin" | "member"): Promise<void> {
  await prisma.workspaceMembership.create({
    data: { id: `${userId}-membership-${workspaceId}`, workspaceId, userId, role }
  });
}

function annotation(
  id: string,
  workspaceId: string,
  paperId: string,
  authorId: string,
  visibility: "PERSONAL" | "WORKSPACE"
) {
  return {
    id,
    workspaceId,
    paperId,
    authorId,
    visibility,
    type: "highlight" as const,
    pageNumber: 1,
    position: { boundingRect: { x1: 0, y1: 0, x2: 1, y2: 1, width: 1, height: 1 } }
  };
}

describeDb("P3-T02 visibility enforcement", () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ datasourceUrl: databaseUrl! });

    // Clean only our own fixed-id fixtures; other suites may share this DB.
    await prisma.annotationLabel.deleteMany({ where: { annotationId: { in: annotationIds } } });
    await prisma.comment.deleteMany({ where: { id: { in: [C_PAPER_LEVEL, C_PERSONAL_AUTHOR, C_PERSONAL_REPLY, C_WORKSPACE, C_PERSONAL_MEMBER, C_OUTSIDER] } } });
    await prisma.annotation.deleteMany({ where: { id: { in: annotationIds } } });
    await prisma.workspacePaper.deleteMany({ where: { workspaceId: { in: [WS1, WS2] } } });
    await prisma.paper.deleteMany({ where: { id: { in: [PAPER1, PAPER2] } } });
    await prisma.label.deleteMany({ where: { id: LABEL } });
    await prisma.workspaceMembership.deleteMany({ where: { workspaceId: { in: [WS1, WS2] } } });
    await prisma.workspace.deleteMany({ where: { id: { in: [WS1, WS2] } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });

    for (const id of userIds) {
      await seedUser(id, `${id}@example.com`);
    }
    await prisma.workspace.create({ data: { id: WS1, name: "P3T02 Workspace 1", createdById: OWNER } });
    await prisma.workspace.create({ data: { id: WS2, name: "P3T02 Workspace 2", createdById: OUTSIDER } });
    await seedMembership(OWNER, WS1, "owner");
    await seedMembership(ADMIN, WS1, "admin");
    await seedMembership(AUTHOR, WS1, "member");
    await seedMembership(MEMBER, WS1, "member");
    await seedMembership(OUTSIDER, WS2, "owner");

    await prisma.paper.create({ data: { id: PAPER1, title: "P3T02 Paper 1", authors: [], source: "test", sourceId: "p3t02-1" } });
    await prisma.paper.create({ data: { id: PAPER2, title: "P3T02 Paper 2", authors: [], source: "test", sourceId: "p3t02-2" } });
    await prisma.workspacePaper.create({ data: { workspaceId: WS1, paperId: PAPER1 } });
    await prisma.workspacePaper.create({ data: { workspaceId: WS2, paperId: PAPER2 } });
    await prisma.label.create({ data: { id: LABEL, workspaceId: WS1, name: "P3T02 label", color: "#112233", scope: "annotation" } });

    await prisma.annotation.createMany({
      data: [
        annotation(A_PERSONAL_AUTHOR, WS1, PAPER1, AUTHOR, "PERSONAL"),
        annotation(A_PERSONAL_MEMBER, WS1, PAPER1, MEMBER, "PERSONAL"),
        annotation(A_WORKSPACE_AUTHOR, WS1, PAPER1, AUTHOR, "WORKSPACE"),
        annotation(A_WORKSPACE_MEMBER, WS1, PAPER1, MEMBER, "WORKSPACE"),
        annotation(A_PERSONAL_OUTSIDER, WS2, PAPER2, OUTSIDER, "PERSONAL")
      ]
    });

    await prisma.comment.createMany({
      data: [
        { id: C_PAPER_LEVEL, workspaceId: WS1, paperId: PAPER1, authorId: MEMBER, body: "paper level" },
        { id: C_PERSONAL_AUTHOR, workspaceId: WS1, paperId: PAPER1, authorId: AUTHOR, annotationId: A_PERSONAL_AUTHOR, body: "author thread root" },
        { id: C_PERSONAL_REPLY, workspaceId: WS1, paperId: PAPER1, authorId: MEMBER, annotationId: A_PERSONAL_AUTHOR, parentId: C_PERSONAL_AUTHOR, body: "reply in personal thread" },
        { id: C_WORKSPACE, workspaceId: WS1, paperId: PAPER1, authorId: MEMBER, annotationId: A_WORKSPACE_AUTHOR, body: "workspace thread" },
        { id: C_PERSONAL_MEMBER, workspaceId: WS1, paperId: PAPER1, authorId: MEMBER, annotationId: A_PERSONAL_MEMBER, body: "member's personal thread" },
        { id: C_OUTSIDER, workspaceId: WS2, paperId: PAPER2, authorId: OUTSIDER, annotationId: A_PERSONAL_OUTSIDER, body: "other workspace thread" }
      ]
    });

    await prisma.annotationLabel.createMany({
      data: [
        { annotationId: A_PERSONAL_AUTHOR, labelId: LABEL },
        { annotationId: A_PERSONAL_MEMBER, labelId: LABEL },
        { annotationId: A_WORKSPACE_AUTHOR, labelId: LABEL }
      ]
    });
  });

  afterAll(async () => {
    await prisma.annotationLabel.deleteMany({ where: { annotationId: { in: annotationIds } } });
    await prisma.comment.deleteMany({ where: { workspaceId: { in: [WS1, WS2] } } });
    await prisma.annotation.deleteMany({ where: { id: { in: annotationIds } } });
    await prisma.workspacePaper.deleteMany({ where: { workspaceId: { in: [WS1, WS2] } } });
    await prisma.paper.deleteMany({ where: { id: { in: [PAPER1, PAPER2] } } });
    await prisma.label.deleteMany({ where: { id: LABEL } });
    await prisma.workspaceMembership.deleteMany({ where: { workspaceId: { in: [WS1, WS2] } } });
    await prisma.workspace.deleteMany({ where: { id: { in: [WS1, WS2] } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  async function listAnnotations(userId: string, workspaceId = WS1, paperId = PAPER1): Promise<string[]> {
    const rows = await prisma.annotation.findMany({
      where: { workspaceId, paperId, ...visibleAnnotationWhere(userId) },
      select: { id: true },
      orderBy: { id: "asc" }
    });
    return rows.map((row) => row.id);
  }

  async function listComments(userId: string, workspaceId = WS1, paperId = PAPER1): Promise<string[]> {
    const rows = await prisma.comment.findMany({
      where: { workspaceId, paperId, ...visibleCommentWhere(userId) },
      select: { id: true },
      orderBy: { id: "asc" }
    });
    return rows.map((row) => row.id);
  }

  it("lets an author see their own PERSONAL rows and every WORKSPACE row", async () => {
    expect(await listAnnotations(AUTHOR)).toEqual([
      A_PERSONAL_AUTHOR,
      A_WORKSPACE_AUTHOR,
      A_WORKSPACE_MEMBER
    ]);
  });

  it("hides another member's PERSONAL rows from members, admins and owners alike", async () => {
    expect(await listAnnotations(MEMBER)).toEqual([
      A_PERSONAL_MEMBER,
      A_WORKSPACE_AUTHOR,
      A_WORKSPACE_MEMBER
    ]);
    // D-02a: no OWNER/ADMIN override.
    expect(await listAnnotations(ADMIN)).toEqual([A_WORKSPACE_AUTHOR, A_WORKSPACE_MEMBER]);
    expect(await listAnnotations(OWNER)).toEqual([A_WORKSPACE_AUTHOR, A_WORKSPACE_MEMBER]);
  });

  it("keeps cross-workspace reads isolated by the caller's tenant scope", async () => {
    // Routes scope with requireCurrentUser().workspaceId, so a viewer can only
    // ever query their own workspace. The visibility predicate is orthogonal.
    expect(await listAnnotations(OUTSIDER, WS2, PAPER2)).toEqual([A_PERSONAL_OUTSIDER]);
    expect(await listAnnotations(AUTHOR, WS1, PAPER1)).not.toContain(A_PERSONAL_OUTSIDER);
    expect(await listComments(OUTSIDER, WS2, PAPER2)).toEqual([C_OUTSIDER]);
    expect(await listComments(AUTHOR, WS1, PAPER1)).not.toContain(C_OUTSIDER);
  });

  it("derives comment visibility from the annotation thread and defaults paper-level threads to WORKSPACE", async () => {
    expect(await listComments(AUTHOR)).toEqual([
      C_PAPER_LEVEL,
      C_PERSONAL_AUTHOR,
      C_PERSONAL_REPLY,
      C_WORKSPACE
    ]);
    expect(await listComments(MEMBER)).toEqual([
      C_PAPER_LEVEL,
      C_PERSONAL_MEMBER,
      C_WORKSPACE
    ]);
    expect(await listComments(ADMIN)).toEqual([C_PAPER_LEVEL, C_WORKSPACE]);
    expect(await listComments(OWNER)).toEqual([C_PAPER_LEVEL, C_WORKSPACE]);
    expect(await listComments(OUTSIDER, WS2, PAPER2)).toEqual([C_OUTSIDER]);
  });

  it("returns null for a direct id lookup of hidden content", async () => {
    const hiddenAnnotation = await prisma.annotation.findFirst({
      where: { id: A_PERSONAL_AUTHOR, ...visibleAnnotationWhere(ADMIN) }
    });
    expect(hiddenAnnotation).toBeNull();

    const hiddenComment = await prisma.comment.findFirst({
      where: { id: C_PERSONAL_AUTHOR, ...visibleCommentWhere(ADMIN) }
    });
    expect(hiddenComment).toBeNull();

    const ownAnnotation = await prisma.annotation.findFirst({
      where: { id: A_PERSONAL_AUTHOR, ...visibleAnnotationWhere(AUTHOR) }
    });
    expect(ownAnnotation?.id).toBe(A_PERSONAL_AUTHOR);
  });

  it("scopes label usage counts to visible annotation links", async () => {
    async function usageCount(userId: string): Promise<number> {
      const labels = await prisma.label.findMany({
        where: { id: LABEL },
        include: {
          _count: {
            select: { annotationLinks: { where: { annotation: visibleAnnotationWhere(userId) } } }
          }
        }
      });
      return labels[0]?._count.annotationLinks ?? -1;
    }

    expect(await usageCount(AUTHOR)).toBe(2); // own PERSONAL + WORKSPACE
    expect(await usageCount(MEMBER)).toBe(2); // their own PERSONAL + WORKSPACE
    expect(await usageCount(ADMIN)).toBe(1); // WORKSPACE only
    expect(await usageCount(OWNER)).toBe(1); // WORKSPACE only
  });

  it("scopes direct-id detail lookups with the central predicates (F-01/F-02)", async () => {
    // These are the exact `where` shapes now used by the PATCH/DELETE detail
    // lookups. The old `findUnique({ where: { id } })` returned the hidden row.
    async function detailComment(userId: string, id: string) {
      return prisma.comment.findFirst({
        where: { id, workspaceId: WS1, paperId: PAPER1, ...visibleCommentWhere(userId) },
        select: { id: true, body: true }
      });
    }
    async function detailAnnotation(userId: string, id: string) {
      return prisma.annotation.findFirst({
        where: { id, workspaceId: WS1, paperId: PAPER1, ...visibleAnnotationWhere(userId) },
        select: { id: true }
      });
    }

    for (const roleUserId of [MEMBER, ADMIN, OWNER]) {
      expect(await detailComment(roleUserId, C_PERSONAL_AUTHOR)).toBeNull();
      // A reply authored by MEMBER still inherits the other author's PERSONAL thread.
      expect(await detailComment(roleUserId, C_PERSONAL_REPLY)).toBeNull();
      expect(await detailAnnotation(roleUserId, A_PERSONAL_AUTHOR)).toBeNull();
    }
    expect((await detailComment(AUTHOR, C_PERSONAL_AUTHOR))?.id).toBe(C_PERSONAL_AUTHOR);
    expect((await detailAnnotation(AUTHOR, A_PERSONAL_AUTHOR))?.id).toBe(A_PERSONAL_AUTHOR);

    // WORKSPACE content keeps its existing behavior for every role.
    expect((await detailComment(ADMIN, C_WORKSPACE))?.id).toBe(C_WORKSPACE);
    expect((await detailAnnotation(OWNER, A_WORKSPACE_AUTHOR))?.id).toBe(A_WORKSPACE_AUTHOR);

    // Cross-workspace, hidden and missing ids are all indistinguishable: null.
    expect(
      await prisma.comment.findFirst({
        where: { id: C_OUTSIDER, workspaceId: WS1, paperId: PAPER1, ...visibleCommentWhere(AUTHOR) }
      })
    ).toBeNull();
  });

  it("filters derived comment/reply counts with the central predicate (F-02)", async () => {
    const annotation = await prisma.annotation.findFirst({
      where: { id: A_PERSONAL_AUTHOR, workspaceId: WS1, paperId: PAPER1, ...visibleAnnotationWhere(AUTHOR) },
      include: { _count: { select: { comments: { where: visibleCommentWhere(AUTHOR) } } } }
    });
    expect(annotation?._count.comments).toBe(2); // root + reply in the author's own thread

    const replyParent = await prisma.comment.findFirst({
      where: { id: C_PERSONAL_AUTHOR, workspaceId: WS1, paperId: PAPER1, ...visibleCommentWhere(AUTHOR) },
      include: { _count: { select: { replies: { where: visibleCommentWhere(AUTHOR) } } } }
    });
    expect(replyParent?._count.replies).toBe(1);
  });

  it("refuses to resolve hidden parents or annotations for comment creation (F-03)", async () => {
    // The exact validation reads now used by POST /comments.
    async function parent(userId: string, id: string) {
      return prisma.comment.findFirst({
        where: { id, workspaceId: WS1, paperId: PAPER1, ...visibleCommentWhere(userId) },
        select: { id: true }
      });
    }
    async function annotation(userId: string, id: string) {
      return prisma.annotation.findFirst({
        where: { id, workspaceId: WS1, paperId: PAPER1, ...visibleAnnotationWhere(userId) },
        select: { id: true }
      });
    }

    for (const roleUserId of [MEMBER, ADMIN, OWNER]) {
      expect(await parent(roleUserId, C_PERSONAL_AUTHOR)).toBeNull();
      expect(await annotation(roleUserId, A_PERSONAL_AUTHOR)).toBeNull();
    }
    // Legitimate WORKSPACE creation and replying still resolve.
    expect((await parent(MEMBER, C_WORKSPACE))?.id).toBe(C_WORKSPACE);
    expect((await annotation(MEMBER, A_WORKSPACE_AUTHOR))?.id).toBe(A_WORKSPACE_AUTHOR);
    expect((await parent(AUTHOR, C_PERSONAL_AUTHOR))?.id).toBe(C_PERSONAL_AUTHOR);

    // Hidden, missing and cross-workspace ids all resolve to null.
    expect(await parent(AUTHOR, "does-not-exist")).toBeNull();
    expect(await annotation(AUTHOR, "does-not-exist")).toBeNull();
    expect(await parent(AUTHOR, C_OUTSIDER)).toBeNull();
    expect(await annotation(AUTHOR, A_PERSONAL_OUTSIDER)).toBeNull();
  });

  it("applies P3-T03 moderation semantics to real PERSONAL and WORKSPACE rows", async () => {
    const personal = await prisma.annotation.findUniqueOrThrow({ where: { id: A_PERSONAL_MEMBER } });
    const workspace = await prisma.annotation.findUniqueOrThrow({ where: { id: A_WORKSPACE_AUTHOR } });
    const threadComment = await prisma.comment.findUniqueOrThrow({
      where: { id: C_PERSONAL_MEMBER },
      include: { annotation: { select: { visibility: true } } }
    });
    const paperComment = await prisma.comment.findUniqueOrThrow({
      where: { id: C_PAPER_LEVEL },
      include: { annotation: { select: { visibility: true } } }
    });

    const threadVisibility = effectiveCommentVisibility(threadComment);
    const paperVisibility = effectiveCommentVisibility(paperComment);
    expect(threadVisibility).toBe("PERSONAL");
    expect(paperVisibility).toBe("WORKSPACE");

    // Author always manages their own; no role override on another's PERSONAL.
    expect(canDeleteAnnotation("member", true, personal.visibility)).toBe(true);
    expect(canDeleteAnnotation("member", false, personal.visibility)).toBe(false);
    expect(canDeleteAnnotation("admin", false, personal.visibility)).toBe(false);
    expect(canDeleteAnnotation("owner", false, personal.visibility)).toBe(false);

    // WORKSPACE moderation is unchanged.
    expect(canDeleteAnnotation("admin", false, workspace.visibility)).toBe(true);
    expect(canDeleteAnnotation("owner", false, workspace.visibility)).toBe(true);
    expect(canDeleteAnnotation("member", false, workspace.visibility)).toBe(false);

    expect(canModifyComment("member", true, threadVisibility)).toBe(true);
    expect(canModifyComment("admin", false, threadVisibility)).toBe(false);
    expect(canModifyComment("owner", false, threadVisibility)).toBe(false);
    expect(canModifyComment("admin", false, paperVisibility)).toBe(true);
    expect(canModifyComment("owner", false, paperVisibility)).toBe(true);
  });
});
