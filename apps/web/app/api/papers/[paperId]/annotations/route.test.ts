import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cookie: undefined as string | undefined,
  findMany: vi.fn(),
  create: vi.fn(),
  activityCreate: vi.fn(),
  transaction: vi.fn(),
  createdVisibility: "WORKSPACE" as "PERSONAL" | "WORKSPACE"
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => (mocks.cookie ? { name: "paper_viewer_view", value: mocks.cookie } : undefined)
  })
}));

vi.mock("@/lib/auth", () => ({
  requireCurrentUser: async () => ({
    id: "u-author",
    email: "author@example.com",
    name: "Author",
    workspaceId: "ws-1",
    role: "member" as const
  })
}));

vi.mock("@/lib/paper-access", () => ({ canMutatePaperForUser: async () => true }));

vi.mock("@paper-viewer/db", () => {
  const prisma: Record<string, unknown> = {
    workspacePaper: { findUnique: async () => ({ id: "wp-1" }) },
    label: { count: async () => 1 },
    annotation: { findMany: mocks.findMany, create: mocks.create },
    activity: { create: mocks.activityCreate }
  };
  // Interactive transactions run the callback against the same mock client.
  prisma.$transaction = async (callback: (tx: unknown) => Promise<unknown>) => callback(prisma);
  return { prisma };
});

const { GET, POST } = await import("./route");

/**
 * A small fake that applies the very predicate the route passes to Prisma.
 * If the route stops passing it, the other member's PERSONAL row leaks into the
 * response and these tests fail — regardless of the cookie lens.
 */
type Row = {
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
  comments: Array<{ id: string; body: string; parentId: string | null; createdAt: Date; author: { id: string; email: string; name: string } }>;
};

function row(id: string, authorId: string, visibility: "PERSONAL" | "WORKSPACE"): Row {
  return {
    id,
    workspaceId: "ws-1",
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
    // The other member's personal annotation carries the caller's reply: the
    // old "mine" lens would have surfaced it without SQL-level scoping.
    comments:
      id === "a-other-personal"
        ? [{ id: "c-1", body: "hi", parentId: null, createdAt: new Date("2026-01-01T00:00:00.000Z"), author: { id: "u-author", email: "author@example.com", name: "Author" } }]
        : []
  };
}

const fixtures: Row[] = [
  row("a-other-personal", "u-member", "PERSONAL"),
  row("a-own-personal", "u-author", "PERSONAL"),
  row("a-workspace", "u-member", "WORKSPACE")
];

beforeEach(() => {
  mocks.cookie = undefined;
  mocks.findMany.mockReset();
  mocks.findMany.mockImplementation(async (args: { where: { workspaceId: string; paperId: string; OR: Array<{ visibility?: string; authorId?: string }> } }) => {
    const { where } = args;
    return fixtures.filter(
      (fixture) =>
        fixture.workspaceId === where.workspaceId &&
        fixture.paperId === where.paperId &&
        where.OR.some((clause) => clause.visibility === fixture.visibility || clause.authorId === fixture.authorId)
    );
  });
  mocks.createdVisibility = "WORKSPACE";
  mocks.create.mockReset();
  mocks.create.mockImplementation(async (args: { data: { authorId: string; type: "highlight"; quotedText?: string | null } }) => {
    const base = row("a-new", args.data.authorId, mocks.createdVisibility);
    return {
      ...base,
      visibility: mocks.createdVisibility,
      quotedText: args.data.quotedText ?? null,
      labels: [],
      comments: []
    };
  });
  mocks.activityCreate.mockReset();
  mocks.activityCreate.mockResolvedValue({ id: "activity-1" });
  mocks.transaction.mockReset();
});

async function get(): Promise<{ annotations: Array<{ id: string }> }> {
  const response = await GET(new Request("http://localhost/api/papers/p-1/annotations"), {
    params: Promise.resolve({ paperId: "p-1" })
  });
  return (await response.json()) as { annotations: Array<{ id: string }> };
}

describe("P3-T02 annotation list read enforcement", () => {
  it("passes the central visibility predicate to Prisma", async () => {
    await get();
    expect(mocks.findMany).toHaveBeenCalledTimes(1);
    const where = mocks.findMany.mock.calls[0]?.[0].where;
    expect(where).toMatchObject({
      workspaceId: "ws-1",
      paperId: "p-1",
      OR: [{ visibility: "WORKSPACE" }, { authorId: "u-author" }]
    });
  });

  it("returns WORKSPACE rows, the author's own PERSONAL row, and no other member's PERSONAL row", async () => {
    const body = await get();
    expect(body.annotations.map((a) => a.id).sort()).toEqual(["a-own-personal", "a-workspace"]);
  });

  it("the 'mine' cookie cannot reveal another member's PERSONAL annotation even when they replied to it", async () => {
    mocks.cookie = "mine";
    const body = await get();
    expect(body.annotations.map((a) => a.id).sort()).toEqual(["a-own-personal"]);
  });
});

async function post() {
  return POST(
    new Request("http://localhost/api/papers/p-1/annotations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "highlight",
        pageNumber: 1,
        position: {
          boundingRect: { x1: 0, y1: 0, x2: 1, y2: 1, width: 1, height: 1 },
          rects: [{ x1: 0, y1: 0, x2: 1, y2: 1, width: 1, height: 1 }],
          pageNumber: 1
        },
        quotedText: "SECRET QUOTED PASSAGE",
        labelIds: []
      })
    }),
    { params: Promise.resolve({ paperId: "p-1" }) }
  );
}

describe("P3-T04 annotation creation activity", () => {
  it("emits one ANNOTATION_CREATED event for a WORKSPACE annotation with allowlisted metadata only", async () => {
    expect((await post()).status).toBe(201);
    expect(mocks.activityCreate).toHaveBeenCalledTimes(1);
    const data = mocks.activityCreate.mock.calls[0]?.[0].data;
    expect(data).toMatchObject({
      workspaceId: "ws-1",
      actorId: "u-author",
      type: "ANNOTATION_CREATED",
      resourceType: "annotation",
      resourceId: "a-new"
    });
    expect(data.metadata).toEqual({ paperId: "p-1", annotationType: "highlight", labelCount: 0 });
    expect(JSON.stringify(data)).not.toContain("SECRET QUOTED PASSAGE");
    expect(JSON.stringify(data)).not.toMatch(/quotedText|body|path/);
  });

  it("emits nothing for a PERSONAL annotation", async () => {
    mocks.createdVisibility = "PERSONAL";
    expect((await post()).status).toBe(201);
    expect(mocks.activityCreate).not.toHaveBeenCalled();
  });
});
