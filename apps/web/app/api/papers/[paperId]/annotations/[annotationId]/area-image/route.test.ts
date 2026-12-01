import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findFirst: vi.fn() }));

vi.mock("@/lib/auth", () => ({
  requireCurrentUser: async () => ({
    id: "u-author",
    email: "author@example.com",
    name: "Author",
    workspaceId: "ws-1",
    role: "member" as const
  })
}));

vi.mock("@paper-viewer/db", () => ({
  prisma: { annotation: { findFirst: mocks.findFirst } }
}));

const { GET } = await import("./route");

const IMAGE = "data:image/png;base64,QUJD";

type Row = {
  id: string;
  workspaceId: string;
  paperId: string;
  authorId: string;
  visibility: "PERSONAL" | "WORKSPACE";
  areaImage: string | null;
};

const fixtures: Row[] = [
  { id: "a-other-personal", workspaceId: "ws-1", paperId: "p-1", authorId: "u-member", visibility: "PERSONAL", areaImage: IMAGE },
  { id: "a-own-personal", workspaceId: "ws-1", paperId: "p-1", authorId: "u-author", visibility: "PERSONAL", areaImage: IMAGE },
  { id: "a-workspace", workspaceId: "ws-1", paperId: "p-1", authorId: "u-member", visibility: "WORKSPACE", areaImage: IMAGE }
];

beforeEach(() => {
  mocks.findFirst.mockReset();
  mocks.findFirst.mockImplementation(async (args: { where: { id: string; workspaceId: string; paperId: string; OR: Array<{ visibility?: string; authorId?: string }> } }) => {
    const { where } = args;
    return (
      fixtures.find(
        (fixture) =>
          fixture.id === where.id &&
          fixture.workspaceId === where.workspaceId &&
          fixture.paperId === where.paperId &&
          where.OR.some((clause) => clause.visibility === fixture.visibility || clause.authorId === fixture.authorId)
      ) ?? null
    );
  });
});

async function get(annotationId: string): Promise<Response> {
  return GET(new Request(`http://localhost/api/papers/p-1/annotations/${annotationId}/area-image`), {
    params: Promise.resolve({ paperId: "p-1", annotationId })
  });
}

describe("P3-T02 area-image read enforcement", () => {
  it("applies the same SQL-level predicate as the annotation list", async () => {
    await get("a-workspace");
    expect(mocks.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "a-workspace",
          workspaceId: "ws-1",
          paperId: "p-1",
          OR: [{ visibility: "WORKSPACE" }, { authorId: "u-author" }]
        }),
        select: { areaImage: true }
      })
    );
  });

  it("returns 404 for another member's PERSONAL screenshot", async () => {
    const response = await get("a-other-personal");
    expect(response.status).toBe(404);
  });

  it("still serves WORKSPACE and the author's own PERSONAL screenshot", async () => {
    expect((await get("a-workspace")).status).toBe(200);
    expect((await get("a-own-personal")).status).toBe(200);
  });
});
