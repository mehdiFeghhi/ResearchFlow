import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  isCronAuthorized: vi.fn(),
  getEnv: vi.fn(),
  getS3Config: vi.fn(),
  createTask: vi.fn(),
  workspaceFindMany: vi.fn(),
  backgroundFindFirst: vi.fn()
}));

vi.mock("@/lib/cron-auth", () => ({ isCronAuthorized: mocks.isCronAuthorized }));
vi.mock("@/lib/env", () => ({ getEnv: mocks.getEnv, getS3Config: mocks.getS3Config }));
vi.mock("@/lib/background/store", () => ({ createTask: mocks.createTask }));
vi.mock("@paper-viewer/db", () => ({
  prisma: {
    workspace: { findMany: mocks.workspaceFindMany },
    backgroundTask: { findFirst: mocks.backgroundFindFirst }
  }
}));

const { GET } = await import("./route");

const request = () => new Request("http://localhost/api/cron/document-backfill");

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getEnv.mockReturnValue({ CRON_SECRET: "test-secret-0000000000" });
  mocks.isCronAuthorized.mockReturnValue(true);
  mocks.getS3Config.mockReturnValue({ bucket: "test" });
  mocks.workspaceFindMany.mockResolvedValue([
    { id: "ws-1", memberships: [{ userId: "owner-1" }] }
  ]);
  mocks.backgroundFindFirst.mockResolvedValue(null);
  mocks.createTask.mockResolvedValue({ status: "PENDING" });
});

describe("GET /api/cron/document-backfill", () => {
  it("rejects an unauthorized request", async () => {
    mocks.isCronAuthorized.mockReturnValue(false);
    const response = await GET(request());
    expect(response.status).toBe(401);
    expect(mocks.workspaceFindMany).not.toHaveBeenCalled();
  });

  it("skips safely when S3-compatible storage is not configured", async () => {
    mocks.getS3Config.mockReturnValue(null);
    const response = await GET(request());
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ skipped: "s3-not-configured" });
    expect(mocks.createTask).not.toHaveBeenCalled();
  });

  it("enqueues one bounded backfill task per active workspace and skips an in-flight workspace", async () => {
    mocks.workspaceFindMany.mockResolvedValue([
      { id: "ws-1", memberships: [{ userId: "owner-1" }] },
      { id: "ws-2", memberships: [{ userId: "owner-2" }] },
      { id: "ws-3", memberships: [] }
    ]);
    mocks.backgroundFindFirst.mockImplementation(async ({ where }: { where: { workspaceId: string } }) =>
      where.workspaceId === "ws-2" ? { id: "active" } : null
    );

    const response = await GET(request());
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      workspaces: 3,
      queued: 1,
      skipped: 2,
      limit: 25
    });
    expect(mocks.createTask).toHaveBeenCalledTimes(1);
    expect(mocks.createTask).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        workspaceId: "ws-1",
        createdById: "owner-1",
        type: "document.backfill",
        payload: { limit: 25 }
      })
    );
  });
});
