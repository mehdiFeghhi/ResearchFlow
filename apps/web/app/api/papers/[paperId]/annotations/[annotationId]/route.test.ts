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
  findFirst: vi.fn(),
  findFirstOrThrow: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  labelCount: vi.fn(),
  deleteManyLabels: vi.fn(),
  createManyLabels: vi.fn(),
  transaction: vi.fn(),
  activityCreate: vi.fn()
}));

vi.mock("@/lib/auth", () => ({
  requireCurrentUser: async () => mocks.user
}));

vi.mock("@/lib/paper-access", () => ({ canMutatePaperForUser: async () => true }));

vi.mock("@paper-viewer/db", () => ({
  prisma: {
    annotation: {
      findFirst: mocks.findFirst,
      findFirstOrThrow: mocks.findFirstOrThrow,
      update: mocks.update,
      delete: mocks.delete
    },
    annotationLabel: {
      deleteMany: mocks.deleteManyLabels,
      createMany: mocks.createManyLabels
    },
    label: { count: mocks.labelCount },
    activity: { create: mocks.activityCreate },
    $transaction: mocks.transaction
  }
}));

const { PATCH, DELETE } = await import("./route");

type AnnotationFixture = {
  id: string;
  workspaceId: string;
  paperId: string;
  authorId: string;
  visibility: "PERSONAL" | "WORKSPACE";
  type: "highlight";
  pageNumber: number;
  position: object;
  quotedText: string | null;
  areaImage: string | null;
  createdAt: Date;
  author: { id: string; email: string; name: string };
  labels: [];
  comments: [];
  commentCount: number;
};

function annotation(
  id: string,
  workspaceId: string,
  authorId: string,
  visibility: "PERSONAL" | "WORKSPACE",
  commentCount: number
): AnnotationFixture {
  return {
    id,
    workspaceId,
    paperId: "p-1",
    authorId,
    visibility,
    type: "highlight",
    pageNumber: 1,
    position: {},
    quotedText: id,
    areaImage: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    author: { id: authorId, email: `${authorId}@example.com`, name: authorId },
    labels: [],
    comments: [],
    commentCount
  };
}

const fixtures: AnnotationFixture[] = [
  annotation("a-workspace", "ws-1", "u-member", "WORKSPACE", 2),
  annotation("a-personal-member", "ws-1", "u-member", "PERSONAL", 3),
  annotation("a-personal-own", "ws-1", "u-author", "PERSONAL", 1),
  annotation("a-other-workspace", "ws-2", "u-outsider", "WORKSPACE", 7)
];

type VisibilityWhere = { OR: Array<{ visibility?: string; authorId?: string }> };

/** Mirrors Prisma's evaluation of the structural annotation predicate. */
function visibleUnder(where: VisibilityWhere, fixture: AnnotationFixture): boolean {
  return where.OR.some(
    (part) => part.visibility === fixture.visibility || part.authorId === fixture.authorId
  );
}

beforeEach(() => {
  mocks.findFirst.mockReset();
  mocks.findFirstOrThrow.mockReset();
  mocks.update.mockReset();
  mocks.delete.mockReset();
  mocks.labelCount.mockReset();
  mocks.deleteManyLabels.mockReset();
  mocks.createManyLabels.mockReset();
  mocks.transaction.mockReset();

  mocks.findFirst.mockImplementation(async (args: { where: { id: string; workspaceId: string; paperId: string } & VisibilityWhere }) => {
    const { where } = args;
    const match = fixtures.find(
      (fixture) =>
        fixture.id === where.id &&
        fixture.workspaceId === where.workspaceId &&
        fixture.paperId === where.paperId &&
        visibleUnder(where, fixture)
    );
    if (!match) return null;
    // The route asks for a visibility-filtered comment count; mirror it here.
    const { commentCount, ...row } = match;
    void commentCount;
    return { ...row, _count: { comments: commentCount } };
  });
  mocks.findFirstOrThrow.mockImplementation(async () => ({
    ...fixtures[2],
    _count: { comments: 1 }
  }));
  mocks.labelCount.mockResolvedValue(1);
  mocks.deleteManyLabels.mockResolvedValue(undefined);
  mocks.createManyLabels.mockResolvedValue(undefined);
  mocks.update.mockResolvedValue(undefined);
  mocks.delete.mockResolvedValue(undefined);
  mocks.activityCreate.mockReset();
  mocks.activityCreate.mockResolvedValue({ id: "activity-1" });
  mocks.transaction.mockReset();
  mocks.transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) =>
    callback({
      annotationLabel: { deleteMany: mocks.deleteManyLabels, createMany: mocks.createManyLabels },
      annotation: { update: mocks.update, delete: mocks.delete },
      activity: { create: mocks.activityCreate }
    })
  );
});

function viewer(id: string, role: Viewer["role"], workspaceId = "ws-1"): Viewer {
  return { id, email: `${id}@example.com`, name: id, workspaceId, role };
}

function patch(annotationId: string) {
  return PATCH(
    new Request(`http://localhost/api/papers/p-1/annotations/${annotationId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ labelIds: [] })
    }),
    { params: Promise.resolve({ paperId: "p-1", annotationId }) }
  );
}

function del(annotationId: string) {
  return DELETE(new Request(`http://localhost/api/papers/p-1/annotations/${annotationId}`, { method: "DELETE" }), {
    params: Promise.resolve({ paperId: "p-1", annotationId })
  });
}

describe("P3-T02-R1 annotation detail visibility enforcement", () => {
  it("passes the central annotation predicate to the direct-id lookup and filters the derived count", async () => {
    mocks.user = viewer("u-admin", "admin");
    await del("a-workspace");
    expect(mocks.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "a-workspace",
          workspaceId: "ws-1",
          paperId: "p-1",
          OR: visibleAnnotationWhere("u-admin").OR
        }),
        include: { _count: { select: { comments: { where: visibleCommentWhere("u-admin") } } } }
      })
    );
  });

  it("lets the author PATCH their own PERSONAL annotation and re-reads it through the predicate", async () => {
    mocks.user = viewer("u-author", "member");
    const response = await patch("a-personal-own");
    expect(response.status).toBe(200);
    expect(mocks.findFirstOrThrow).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "a-personal-own",
          workspaceId: "ws-1",
          paperId: "p-1",
          OR: visibleAnnotationWhere("u-author").OR
        })
      })
    );
  });

  it("lets the author DELETE their own PERSONAL annotation", async () => {
    mocks.user = viewer("u-author", "member");
    const response = await del("a-personal-own");
    expect(response.status).toBe(200);
    expect((await response.json()).deletedComments).toBe(1);
    expect(mocks.delete).toHaveBeenCalledTimes(1);
  });

  it.each(["member", "admin", "owner"] as const)(
    "returns 404 for %s trying to PATCH another member's PERSONAL annotation",
    async (role) => {
      mocks.user = viewer(`unauthorized-${role}`, role);
      const response = await patch("a-personal-member");
      expect(response.status).toBe(404);
      expect(mocks.update).not.toHaveBeenCalled();
      expect(mocks.findFirstOrThrow).not.toHaveBeenCalled();
    }
  );

  it.each(["member", "admin", "owner"] as const)(
    "returns 404 for %s trying to DELETE another member's PERSONAL annotation",
    async (role) => {
      mocks.user = viewer(`unauthorized-${role}`, role);
      const response = await del("a-personal-member");
      expect(response.status).toBe(404);
      expect(await response.text()).not.toContain("deletedComments");
      expect(mocks.delete).not.toHaveBeenCalled();
    }
  );

  it("still lets an ADMIN and an OWNER delete a WORKSPACE annotation with the filtered count", async () => {
    for (const role of ["admin", "owner"] as const) {
      mocks.user = viewer(`unauthorized-${role}`, role);
      const response = await del("a-workspace");
      expect(response.status).toBe(200);
      expect((await response.json()).deletedComments).toBe(2);
    }
    expect(mocks.delete).toHaveBeenCalledTimes(2);
  });

  it("returns 403 for a non-author editing a visible WORKSPACE annotation (legitimate permission rule)", async () => {
    mocks.user = viewer("u-other-member", "member");
    const response = await patch("a-workspace");
    expect(response.status).toBe(403);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("conceals cross-workspace annotations behind the same 404", async () => {
    mocks.user = viewer("u-author", "member", "ws-1");
    expect((await patch("a-other-workspace")).status).toBe(404);
    expect((await del("a-other-workspace")).status).toBe(404);
    expect(mocks.delete).not.toHaveBeenCalled();
  });
});

describe("P3-T04 annotation update/delete activity", () => {
  it("emits ANNOTATION_UPDATED for a WORKSPACE edit when the author's edit succeeds", async () => {
    mocks.user = viewer("u-member", "member");
    expect((await patch("a-workspace")).status).toBe(200);
    expect(mocks.activityCreate).toHaveBeenCalledTimes(1);
    const data = mocks.activityCreate.mock.calls[0]?.[0].data;
    expect(data).toMatchObject({
      type: "ANNOTATION_UPDATED",
      resourceType: "annotation",
      resourceId: "a-workspace",
      workspaceId: "ws-1",
      actorId: "u-member"
    });
  });

  it("emits ANNOTATION_DELETED for a WORKSPACE deletion", async () => {
    mocks.user = viewer("u-admin", "admin");
    expect((await del("a-workspace")).status).toBe(200);
    expect(mocks.activityCreate).toHaveBeenCalledTimes(1);
    expect(mocks.activityCreate.mock.calls[0]?.[0].data).toMatchObject({ type: "ANNOTATION_DELETED", resourceId: "a-workspace" });
  });

  it("emits nothing for a PERSONAL annotation the author deletes", async () => {
    mocks.user = viewer("u-author", "member");
    expect((await del("a-personal-own")).status).toBe(200);
    expect(mocks.activityCreate).not.toHaveBeenCalled();
  });

  it("emits nothing when authorization fails", async () => {
    mocks.user = viewer("u-other-member", "member");
    expect((await patch("a-workspace")).status).toBe(403);
    expect((await del("a-workspace")).status).toBe(403);
    expect(mocks.activityCreate).not.toHaveBeenCalled();
  });
});
