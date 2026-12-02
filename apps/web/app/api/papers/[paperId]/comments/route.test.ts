import { beforeEach, describe, expect, it, vi } from "vitest";
import { visibleAnnotationWhere, visibleCommentWhere } from "@paper-viewer/core/visibility";

type Viewer = {
  id: string;
  email: string;
  name: string;
  workspaceId: string;
  role: "member" | "admin" | "owner";
};

const mocks = vi.hoisted(() => ({
  user: undefined as unknown as Viewer,
  workspacePaper: vi.fn(),
  parentFindFirst: vi.fn(),
  annotationFindFirst: vi.fn(),
  create: vi.fn(),
  activityCreate: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/auth", () => ({
  requireCurrentUser: async () => mocks.user
}));

vi.mock("@/lib/paper-access", () => ({ canMutatePaperForUser: async () => true }));

vi.mock("@paper-viewer/db", () => {
  const prisma: Record<string, unknown> = {
    workspacePaper: { findUnique: mocks.workspacePaper },
    comment: { findFirst: mocks.parentFindFirst, create: mocks.create },
    annotation: { findFirst: mocks.annotationFindFirst },
    activity: { create: mocks.activityCreate }
  };
  prisma.$transaction = async (callback: (tx: unknown) => Promise<unknown>) => callback(prisma);
  return { prisma };
});

const { POST } = await import("./route");

type Annotation = { id: string; workspaceId: string; paperId: string; visibility: "PERSONAL" | "WORKSPACE"; authorId: string };
type Parent = { id: string; workspaceId: string; paperId: string; annotationId: string | null; annotation: Annotation | null };

const A_WORKSPACE: Annotation = { id: "a-workspace", workspaceId: "ws-1", paperId: "p-1", visibility: "WORKSPACE", authorId: "u-member" };
const A_PERSONAL_MEMBER: Annotation = { id: "a-personal-member", workspaceId: "ws-1", paperId: "p-1", visibility: "PERSONAL", authorId: "u-member" };
const A_PERSONAL_AUTHOR: Annotation = { id: "a-personal-own", workspaceId: "ws-1", paperId: "p-1", visibility: "PERSONAL", authorId: "u-author" };
const A_OTHER_WORKSPACE: Annotation = { id: "a-other-workspace", workspaceId: "ws-2", paperId: "p-1", visibility: "WORKSPACE", authorId: "u-outsider" };

const parents: Parent[] = [
  { id: "c-workspace", workspaceId: "ws-1", paperId: "p-1", annotationId: A_WORKSPACE.id, annotation: A_WORKSPACE },
  { id: "c-paper-level", workspaceId: "ws-1", paperId: "p-1", annotationId: null, annotation: null },
  { id: "c-personal-member", workspaceId: "ws-1", paperId: "p-1", annotationId: A_PERSONAL_MEMBER.id, annotation: A_PERSONAL_MEMBER },
  { id: "c-personal-own", workspaceId: "ws-1", paperId: "p-1", annotationId: A_PERSONAL_AUTHOR.id, annotation: A_PERSONAL_AUTHOR },
  { id: "c-other-workspace", workspaceId: "ws-2", paperId: "p-1", annotationId: A_OTHER_WORKSPACE.id, annotation: A_OTHER_WORKSPACE }
];

const annotations = [A_WORKSPACE, A_PERSONAL_MEMBER, A_PERSONAL_AUTHOR, A_OTHER_WORKSPACE];

type AnnotationWhere = { OR: Array<{ visibility?: string; authorId?: string }> };
type CommentWhere = { OR: Array<{ annotationId?: null; annotation?: AnnotationWhere }> };

function commentVisible(where: CommentWhere, parent: Parent): boolean {
  return where.OR.some((clause) => {
    if (clause.annotationId === null && parent.annotationId === null) return true;
    if (clause.annotation && parent.annotation) {
      return clause.annotation.OR.some(
        (part) => part.visibility === parent.annotation!.visibility || part.authorId === parent.annotation!.authorId
      );
    }
    return false;
  });
}

function annotationVisible(where: AnnotationWhere, item: Annotation): boolean {
  return where.OR.some(
    (part) => part.visibility === item.visibility || part.authorId === item.authorId
  );
}

beforeEach(() => {
  mocks.workspacePaper.mockReset();
  mocks.parentFindFirst.mockReset();
  mocks.annotationFindFirst.mockReset();
  mocks.create.mockReset();

  mocks.workspacePaper.mockResolvedValue({ id: "wp-1" });
  mocks.parentFindFirst.mockImplementation(async (args: { where: { id: string; workspaceId: string; paperId: string } & CommentWhere }) => {
    const { where } = args;
    return (
      parents.find(
        (parent) =>
          parent.id === where.id &&
          parent.workspaceId === where.workspaceId &&
          parent.paperId === where.paperId &&
          commentVisible(where, parent)
      ) ?? null
    );
  });
  mocks.annotationFindFirst.mockImplementation(async (args: { where: { id: string; workspaceId: string; paperId: string } & AnnotationWhere }) => {
    const { where } = args;
    return (
      annotations.find(
        (item) =>
          item.id === where.id &&
          item.workspaceId === where.workspaceId &&
          item.paperId === where.paperId &&
          annotationVisible(where, item)
      ) ?? null
    );
  });
  mocks.create.mockImplementation(async (args: { data: Record<string, unknown> }) => ({
    id: "new-comment",
    ...args.data,
    author: { id: mocks.user.id, email: mocks.user.email, name: mocks.user.name }
  }));
  mocks.activityCreate.mockReset();
  mocks.activityCreate.mockResolvedValue({ id: "activity-1" });
  mocks.transaction.mockReset();
});

function viewer(id: string, role: Viewer["role"], workspaceId = "ws-1"): Viewer {
  return { id, email: `${id}@example.com`, name: id, workspaceId, role };
}

function post(body: Record<string, unknown>) {
  return POST(
    new Request("http://localhost/api/papers/p-1/comments", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    }),
    { params: Promise.resolve({ paperId: "p-1" }) }
  );
}

describe("P3-T02-R1 comment creation visibility enforcement", () => {
  it("passes both central predicates to the parent and annotation validation reads", async () => {
    mocks.user = viewer("u-member", "member");
    await post({ body: "reply", parentId: "c-workspace" });
    expect(mocks.parentFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "c-workspace",
          workspaceId: "ws-1",
          paperId: "p-1",
          OR: visibleCommentWhere("u-member").OR
        })
      })
    );
    mocks.parentFindFirst.mockClear();
    await post({ body: "new", annotationId: "a-workspace" });
    expect(mocks.annotationFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "a-workspace",
          workspaceId: "ws-1",
          paperId: "p-1",
          OR: visibleAnnotationWhere("u-member").OR
        })
      })
    );
  });

  it("preserves a legitimate WORKSPACE reply and paper-level comment", async () => {
    mocks.user = viewer("u-member", "member");
    expect((await post({ body: "reply", parentId: "c-workspace" })).status).toBe(201);
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ annotationId: A_WORKSPACE.id, parentId: "c-workspace" }) })
    );
    expect((await post({ body: "paper level" })).status).toBe(201);
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ annotationId: null }) })
    );
  });

  it("preserves a reply to the author's own PERSONAL annotation", async () => {
    mocks.user = viewer("u-author", "member");
    expect((await post({ body: "own reply", parentId: "c-personal-own" })).status).toBe(201);
    expect((await post({ body: "new", annotationId: "a-personal-own" })).status).toBe(201);
  });

  it.each(["member", "admin", "owner"] as const)(
    "refuses %s a reply into another member's PERSONAL thread",
    async (role) => {
      mocks.user = viewer(`unauthorized-${role}`, role);
      const response = await post({ body: "intrusion", parentId: "c-personal-member" });
      expect(response.status).toBe(400);
      expect((await response.json()).error).toBe("Invalid parent comment");
      expect(mocks.create).not.toHaveBeenCalled();
    }
  );

  it.each(["member", "admin", "owner"] as const)(
    "refuses %s a comment on another member's PERSONAL annotation",
    async (role) => {
      mocks.user = viewer(`unauthorized-${role}`, role);
      const response = await post({ body: "intrusion", annotationId: "a-personal-member" });
      expect(response.status).toBe(400);
      expect((await response.json()).error).toBe("Invalid annotation");
      expect(mocks.create).not.toHaveBeenCalled();
    }
  );

  it("does not distinguish a hidden id from a missing id", async () => {
    mocks.user = viewer("u-admin", "admin");
    const hiddenParent = await post({ body: "x", parentId: "c-personal-member" });
    const missingParent = await post({ body: "x", parentId: "does-not-exist" });
    expect(hiddenParent.status).toBe(missingParent.status);
    expect(await hiddenParent.json()).toEqual(await missingParent.json());

    const hiddenAnnotation = await post({ body: "x", annotationId: "a-personal-member" });
    const missingAnnotation = await post({ body: "x", annotationId: "does-not-exist" });
    expect(hiddenAnnotation.status).toBe(missingAnnotation.status);
    expect(await hiddenAnnotation.json()).toEqual(await missingAnnotation.json());
  });

  it("conceals cross-workspace parents and annotations with the same response", async () => {
    mocks.user = viewer("u-author", "member", "ws-1");
    const parent = await post({ body: "x", parentId: "c-other-workspace" });
    const annotation = await post({ body: "x", annotationId: "a-other-workspace" });
    expect(parent.status).toBe(400);
    expect(annotation.status).toBe(400);
    expect((await parent.json()).error).toBe("Invalid parent comment");
    expect((await annotation.json()).error).toBe("Invalid annotation");
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("keeps a reply inside its parent's thread", async () => {
    mocks.user = viewer("u-author", "member");
    const response = await post({ body: "x", parentId: "c-workspace", annotationId: "a-personal-own" });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe("Reply must stay in its parent's thread");
    expect(mocks.create).not.toHaveBeenCalled();
  });
});

describe("P3-T04 comment creation activity", () => {
  it("emits COMMENT_CREATED for a paper-level comment with ids only", async () => {
    mocks.user = viewer("u-author", "member");
    expect((await post({ body: "SECRET COMMENT BODY" })).status).toBe(201);
    expect(mocks.activityCreate).toHaveBeenCalledTimes(1);
    const data = mocks.activityCreate.mock.calls[0]?.[0].data;
    expect(data).toMatchObject({
      type: "COMMENT_CREATED",
      resourceType: "comment",
      resourceId: "new-comment",
      workspaceId: "ws-1",
      actorId: "u-author",
      metadata: { paperId: "p-1" }
    });
    expect(JSON.stringify(data)).not.toContain("SECRET COMMENT BODY");
  });

  it("emits COMMENT_CREATED for a reply in a WORKSPACE annotation thread", async () => {
    mocks.user = viewer("u-author", "member");
    expect((await post({ body: "reply", parentId: "c-workspace" })).status).toBe(201);
    const data = mocks.activityCreate.mock.calls[0]?.[0].data;
    expect(data).toMatchObject({ type: "COMMENT_CREATED", metadata: { paperId: "p-1", annotationId: "a-workspace", parentId: "c-workspace" } });
  });

  it("emits nothing for a comment written into the author's own PERSONAL thread", async () => {
    mocks.user = viewer("u-author", "member");
    expect((await post({ body: "private", annotationId: "a-personal-own" })).status).toBe(201);
    expect(mocks.activityCreate).not.toHaveBeenCalled();
  });

  it("emits nothing when validation rejects the write", async () => {
    mocks.user = viewer("u-admin", "admin");
    expect((await post({ body: "x", annotationId: "a-personal-member" })).status).toBe(400);
    expect(mocks.activityCreate).not.toHaveBeenCalled();
  });
});
