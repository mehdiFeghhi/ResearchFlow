import { beforeEach, describe, expect, it, vi } from "vitest";
import { visibleCommentWhere } from "@paper-viewer/core/visibility";

type Viewer = {
  id: string;
  email: string;
  name: string;
  workspaceId: string;
  role: "member" | "admin" | "owner";
};

const mocks = vi.hoisted(() => ({
  user: undefined as unknown as Viewer,
  findFirst: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  activityCreate: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/auth", () => ({
  requireCurrentUser: async () => mocks.user
}));

vi.mock("@/lib/paper-access", () => ({ canMutatePaperForUser: async () => true }));

vi.mock("@paper-viewer/db", () => {
  const prisma: Record<string, unknown> = {
    comment: {
      findFirst: mocks.findFirst,
      update: mocks.update,
      delete: mocks.delete
    },
    activity: { create: mocks.activityCreate }
  };
  prisma.$transaction = async (callback: (tx: unknown) => Promise<unknown>) => callback(prisma);
  return { prisma };
});

const { PATCH, DELETE } = await import("./route");

const SECRET = "SECRET PERSONAL COMMENT BODY";

type Annotation = { id: string; visibility: "PERSONAL" | "WORKSPACE"; authorId: string };
type CommentFixture = {
  id: string;
  workspaceId: string;
  paperId: string;
  authorId: string;
  body: string;
  annotationId: string | null;
  annotation: Annotation | null;
  replies: Array<{ id: string; annotationId: string | null; annotation: Annotation | null }>;
};

const A_WORKSPACE: Annotation = { id: "a-workspace", visibility: "WORKSPACE", authorId: "u-member" };
const A_PERSONAL_MEMBER: Annotation = { id: "a-personal-member", visibility: "PERSONAL", authorId: "u-member" };
const A_PERSONAL_AUTHOR: Annotation = { id: "a-personal-own", visibility: "PERSONAL", authorId: "u-author" };

const fixtures: CommentFixture[] = [
  {
    id: "c-workspace",
    workspaceId: "ws-1",
    paperId: "p-1",
    authorId: "u-member",
    body: "WORKSPACE COMMENT BODY",
    annotationId: A_WORKSPACE.id,
    annotation: A_WORKSPACE,
    replies: [
      { id: "r-1", annotationId: A_WORKSPACE.id, annotation: A_WORKSPACE },
      { id: "r-2", annotationId: A_WORKSPACE.id, annotation: A_WORKSPACE }
    ]
  },
  {
    id: "c-personal-member",
    workspaceId: "ws-1",
    paperId: "p-1",
    authorId: "u-member",
    body: SECRET,
    annotationId: A_PERSONAL_MEMBER.id,
    annotation: A_PERSONAL_MEMBER,
    replies: [
      { id: "r-3", annotationId: A_PERSONAL_MEMBER.id, annotation: A_PERSONAL_MEMBER },
      { id: "r-4", annotationId: A_PERSONAL_MEMBER.id, annotation: A_PERSONAL_MEMBER },
      { id: "r-5", annotationId: A_PERSONAL_MEMBER.id, annotation: A_PERSONAL_MEMBER }
    ]
  },
  {
    id: "c-personal-own",
    workspaceId: "ws-1",
    paperId: "p-1",
    authorId: "u-author",
    body: "OWN PERSONAL BODY",
    annotationId: A_PERSONAL_AUTHOR.id,
    annotation: A_PERSONAL_AUTHOR,
    replies: [{ id: "r-6", annotationId: A_PERSONAL_AUTHOR.id, annotation: A_PERSONAL_AUTHOR }]
  },
  {
    // Visible to the annotation author, but authored by someone else: a legacy
    // reply in the author's PERSONAL thread. ADMIN must not moderate it.
    id: "c-personal-thread-by-member",
    workspaceId: "ws-1",
    paperId: "p-1",
    authorId: "u-member",
    body: "REPLY BY ANOTHER MEMBER IN AUTHOR PERSONAL THREAD",
    annotationId: A_PERSONAL_AUTHOR.id,
    annotation: A_PERSONAL_AUTHOR,
    replies: []
  },
  {
    id: "c-other-workspace",
    workspaceId: "ws-2",
    paperId: "p-1",
    authorId: "u-outsider",
    body: "OTHER WORKSPACE BODY",
    annotationId: A_WORKSPACE.id,
    annotation: A_WORKSPACE,
    replies: []
  }
];

type AnnotationWhere = { OR: Array<{ visibility?: string; authorId?: string }> };
type CommentWhere = { OR: Array<{ annotationId?: null; annotation?: AnnotationWhere }> };

/** Mirrors how Prisma evaluates the structural predicate passed in `where`. */
function visibleUnder(
  where: CommentWhere,
  comment: { annotationId: string | null; annotation: Annotation | null }
): boolean {
  return where.OR.some((clause) => {
    if (clause.annotationId === null && comment.annotationId === null) {
      return true;
    }
    if (clause.annotation && comment.annotation) {
      return clause.annotation.OR.some(
        (part) => part.visibility === comment.annotation!.visibility || part.authorId === comment.annotation!.authorId
      );
    }
    return false;
  });
}

beforeEach(() => {
  mocks.findFirst.mockReset();
  mocks.update.mockReset();
  mocks.delete.mockReset();
  mocks.findFirst.mockImplementation(async (args: { where: { id: string; workspaceId: string; paperId: string } & CommentWhere }) => {
    const { where } = args;
    const match = fixtures.find(
      (fixture) =>
        fixture.id === where.id &&
        fixture.workspaceId === where.workspaceId &&
        fixture.paperId === where.paperId &&
        visibleUnder(where, fixture)
    );
    if (!match) return null;
    return {
      ...match,
      _count: { replies: match.replies.filter((reply) => visibleUnder(where, reply)).length }
    };
  });
  mocks.update.mockImplementation(async (args: { where: { id: string }; data: { body: string } }) => ({
    ...fixtures.find((fixture) => fixture.id === args.where.id),
    body: args.data.body
  }));
  mocks.delete.mockResolvedValue(undefined);
  mocks.activityCreate.mockReset();
  mocks.activityCreate.mockResolvedValue({ id: "activity-1" });
  mocks.transaction.mockReset();
});

function viewer(id: string, role: Viewer["role"], workspaceId = "ws-1"): Viewer {
  return { id, email: `${id}@example.com`, name: id, workspaceId, role };
}

function patch(commentId: string) {
  return PATCH(
    new Request(`http://localhost/api/papers/p-1/comments/${commentId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: "UPDATED BODY" })
    }),
    { params: Promise.resolve({ paperId: "p-1", commentId }) }
  );
}

function del(commentId: string) {
  return DELETE(new Request(`http://localhost/api/papers/p-1/comments/${commentId}`, { method: "DELETE" }), {
    params: Promise.resolve({ paperId: "p-1", commentId })
  });
}

describe("P3-T02-R1 comment detail visibility enforcement", () => {
  it("passes the central comment predicate to the direct-id lookup, including the derived count", async () => {
    mocks.user = viewer("u-admin", "admin");
    await patch("c-workspace");
    expect(mocks.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "c-workspace",
          workspaceId: "ws-1",
          paperId: "p-1",
          OR: visibleCommentWhere("u-admin").OR
        }),
        include: expect.objectContaining({
          annotation: { select: { visibility: true } },
          _count: { select: { replies: { where: visibleCommentWhere("u-admin") } } }
        })
      })
    );
  });

  it("lets the author PATCH their own PERSONAL comment", async () => {
    mocks.user = viewer("u-author", "member");
    const response = await patch("c-personal-own");
    expect(response.status).toBe(200);
    expect((await response.json()).comment.body).toBe("UPDATED BODY");
    expect(mocks.update).toHaveBeenCalledTimes(1);
  });

  it("refuses an ADMIN who owns the thread but not the comment (P3-T03 narrowing)", async () => {
    // The lookup succeeds — the annotation is the admin's own PERSONAL one —
    // but the comment belongs to another member, so moderation must fail even
    // with an elevated role. Before T03 this returned 200 (admin override).
    mocks.user = viewer("u-author", "admin");
    expect((await patch("c-personal-thread-by-member")).status).toBe(403);
    expect((await del("c-personal-thread-by-member")).status).toBe(403);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.delete).not.toHaveBeenCalled();
  });

  it.each(["member", "admin", "owner"] as const)(
    "returns 404 for %s trying to read another member's PERSONAL comment via PATCH",
    async (role) => {
      mocks.user = viewer(`unauthorized-${role}`, role);
      const response = await patch("c-personal-member");
      expect(response.status).toBe(404);
      expect(await response.text()).not.toContain(SECRET);
      expect(mocks.update).not.toHaveBeenCalled();
    }
  );

  it.each(["member", "admin", "owner"] as const)(
    "returns 404 for %s trying to delete another member's PERSONAL comment",
    async (role) => {
      mocks.user = viewer(`unauthorized-${role}`, role);
      const response = await del("c-personal-member");
      expect(response.status).toBe(404);
      expect(await response.text()).not.toContain("deletedReplies");
      expect(mocks.delete).not.toHaveBeenCalled();
    }
  );

  it("still lets an ADMIN and an OWNER moderate a WORKSPACE comment", async () => {
    for (const role of ["admin", "owner"] as const) {
      mocks.user = viewer(`unauthorized-${role}`, role);
      expect((await patch("c-workspace")).status).toBe(200);
      expect((await del("c-workspace")).status).toBe(200);
    }
    expect(mocks.update).toHaveBeenCalledTimes(2);
    expect(mocks.delete).toHaveBeenCalledTimes(2);
  });

  it("keeps the legitimate author-only edit rule for a WORKSPACE comment", async () => {
    mocks.user = viewer("u-other-member", "member");
    const response = await patch("c-workspace");
    expect(response.status).toBe(403);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("returns a visibility-filtered deletedReplies count for a visible artifact", async () => {
    mocks.user = viewer("u-admin", "admin");
    const response = await del("c-workspace");
    expect(response.status).toBe(200);
    expect((await response.json()).deletedReplies).toBe(2);
  });

  it("conceals cross-workspace comments behind the same 404", async () => {
    mocks.user = viewer("u-author", "member", "ws-1");
    expect((await patch("c-other-workspace")).status).toBe(404);
    expect((await del("c-other-workspace")).status).toBe(404);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.delete).not.toHaveBeenCalled();
  });
});

describe("P3-T04 comment update/delete activity", () => {
  it("emits COMMENT_UPDATED for a WORKSPACE comment with ids only", async () => {
    mocks.user = viewer("u-admin", "admin");
    expect((await patch("c-workspace")).status).toBe(200);
    expect(mocks.activityCreate).toHaveBeenCalledTimes(1);
    const data = mocks.activityCreate.mock.calls[0]?.[0].data;
    expect(data).toMatchObject({
      type: "COMMENT_UPDATED",
      resourceType: "comment",
      resourceId: "c-workspace",
      metadata: { paperId: "p-1", annotationId: "a-workspace" }
    });
    expect(JSON.stringify(data)).not.toContain("UPDATED BODY");
    expect(JSON.stringify(data)).not.toMatch(/body|quotedText|path/);
  });

  it("emits COMMENT_DELETED for a WORKSPACE deletion", async () => {
    mocks.user = viewer("u-admin", "admin");
    expect((await del("c-workspace")).status).toBe(200);
    expect(mocks.activityCreate).toHaveBeenCalledTimes(1);
    expect(mocks.activityCreate.mock.calls[0]?.[0].data).toMatchObject({ type: "COMMENT_DELETED", resourceId: "c-workspace" });
  });

  it("emits nothing for a PERSONAL comment the author edits or deletes", async () => {
    mocks.user = viewer("u-author", "member");
    expect((await patch("c-personal-own")).status).toBe(200);
    expect((await del("c-personal-own")).status).toBe(200);
    expect(mocks.activityCreate).not.toHaveBeenCalled();
  });

  it("emits nothing when authorization fails", async () => {
    mocks.user = viewer("u-author", "admin");
    expect((await patch("c-personal-thread-by-member")).status).toBe(403);
    expect((await del("c-personal-thread-by-member")).status).toBe(403);
    expect(mocks.activityCreate).not.toHaveBeenCalled();
  });
});
