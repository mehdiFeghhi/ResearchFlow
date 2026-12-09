import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, getCurrentUser, filterVisibleJourneyActivities } = vi.hoisted(() => ({
  prismaMock: { activity: { findMany: vi.fn() }, libraryResource: { findMany: vi.fn() } },
  getCurrentUser: vi.fn(),
  filterVisibleJourneyActivities: vi.fn()
}));
vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));
vi.mock("@/lib/auth", () => ({ getCurrentUser }));
vi.mock("@/lib/journey", () => ({ filterVisibleJourneyActivities }));

const { GET } = await import("./route");

describe("GET /api/activities", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCurrentUser.mockResolvedValue({ id: "u1", workspaceId: "ws-1", role: "member", email: "u@x.test" });
    prismaMock.libraryResource.findMany.mockResolvedValue([{ paperId: "p-visible" }]);
    prismaMock.activity.findMany.mockResolvedValue([{
      id: "a1", type: "TASK_CREATED", resourceType: "task", resourceId: "t1",
      metadata: { type: "infrastructure.noop" }, createdAt: new Date(0)
    }]);
    filterVisibleJourneyActivities.mockImplementation(async ({ activities }) => activities);
  });

  it("requires authentication", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect((await GET(new Request("http://localhost/api/activities"))).status).toBe(401);
  });

  it("returns workspace-scoped activities with safe filters", async () => {
    const response = await GET(new Request(
      "http://localhost/api/activities?type=TASK_CREATED&resourceType=task&resourceId=t1&limit=5"
    ));
    expect(response.status).toBe(200);
    expect((await response.json()).activities).toHaveLength(1);
    expect(prismaMock.activity.findMany.mock.calls[0]?.[0]).toMatchObject({
      where: { workspaceId: "ws-1", type: "TASK_CREATED", resourceType: "task", resourceId: "t1" },
      take: 6,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }]
    });
  });

  it("returns a cursor when more rows exist and rejects a tampered cursor", async () => {
    prismaMock.activity.findMany.mockResolvedValue([
      { id: "a2", type: "RESEARCH_TASK_CREATED", createdAt: new Date("2026-01-01T00:00:00Z") },
      { id: "a1", type: "RESEARCH_TASK_CREATED", createdAt: new Date("2025-01-01T00:00:00Z") }
    ]);
    const first = await GET(new Request("http://localhost/api/activities?limit=1"));
    const page = (await first.json()) as { activities: unknown[]; nextCursor: string | null };
    expect(page.activities).toHaveLength(1);
    expect(page.nextCursor).not.toBeNull();

    const invalid = await GET(new Request("http://localhost/api/activities?cursor=not-a-cursor"));
    expect(invalid.status).toBe(400);
  });

  it("accepts the P5-T04 research-output activity types", async () => {
    const response = await GET(
      new Request("http://localhost/api/activities?type=READING_REPORT_CREATED&limit=5")
    );
    expect(response.status).toBe(200);
    expect(prismaMock.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ workspaceId: "ws-1", type: "READING_REPORT_CREATED" })
      })
    );
  });

  it("filters activity rows whose paper reference is not Library-readable", async () => {
    prismaMock.activity.findMany.mockResolvedValue([
      {
        id: "visible",
        type: "ANNOTATION_CREATED",
        resourceType: "annotation",
        resourceId: "a-visible",
        metadata: { paperId: "p-visible" },
        createdAt: new Date("2026-01-01T00:00:00Z")
      },
      {
        id: "private",
        type: "ANNOTATION_CREATED",
        resourceType: "annotation",
        resourceId: "a-private",
        metadata: { paperId: "p-private" },
        createdAt: new Date("2026-01-01T00:00:00Z")
      }
    ]);

    const response = await GET(new Request("http://localhost/api/activities"));
    expect(response.status).toBe(200);
    const page = (await response.json()) as { activities: Array<{ id: string }> };
    expect(page.activities.map((row) => row.id)).toEqual(["visible"]);
  });

  it("accepts explicit Journey activity type filters", async () => {
    await GET(new Request("http://localhost/api/activities?type=JOURNEY_NODE_ADDED&limit=5"));
    expect(prismaMock.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ workspaceId: "ws-1", type: "JOURNEY_NODE_ADDED" })
      })
    );
  });

  it("applies the Journey visibility helper after paper filtering", async () => {
    prismaMock.activity.findMany.mockResolvedValue([
      { id: "j1", type: "JOURNEY_NODE_ADDED", resourceType: "journey_path_node", resourceId: "n1", metadata: {}, createdAt: new Date(0) }
    ]);
    filterVisibleJourneyActivities.mockResolvedValue([]);
    const response = await GET(new Request("http://localhost/api/activities"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ activities: [] });
    expect(filterVisibleJourneyActivities).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      viewerId: "u1",
      activities: expect.arrayContaining([
        expect.objectContaining({ type: "JOURNEY_NODE_ADDED", resourceId: "n1" })
      ])
    });
  });

  it("rejects invalid filters", async () => {
    const response = await GET(new Request("http://localhost/api/activities?type=DROP_TABLE"));
    expect(response.status).toBe(400);
    expect(prismaMock.activity.findMany).not.toHaveBeenCalled();
  });
});
