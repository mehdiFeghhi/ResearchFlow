import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, getEnv } = vi.hoisted(() => ({
  prismaMock: { $queryRaw: vi.fn() },
  getEnv: vi.fn()
}));
vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));
vi.mock("@/lib/env", () => ({ getEnv }));
vi.mock("@/lib/logging/sink", () => ({
  getLogSinkStatus: () => ({ stdout: "ok", file: "disabled", directoryConfigured: false })
}));
vi.mock("@/lib/logging/audit-spool", () => ({ getAuditSpoolBacklog: () => 0 }));

const { GET } = await import("./route");

describe("GET /api/health", () => {
  beforeEach(() => {
    getEnv.mockReturnValue({});
    prismaMock.$queryRaw.mockResolvedValue([{ "?column?": 1 }]);
  });

  afterEach(() => vi.clearAllMocks());

  it("reports healthy when configuration and database are reachable", async () => {
    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      status: "ok",
      checks: {
        env: "ok",
        database: "ok",
        logSink: "disabled",
        auditSpoolPending: 0
      }
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("reports unhealthy when environment validation fails", async () => {
    getEnv.mockImplementation(() => {
      throw new Error("Invalid environment: secret-value-should-never-leak");
    });

    const response = await GET();

    expect(response.status).toBe(503);
    const body = await response.text();
    expect(body).not.toContain("secret-value-should-never-leak");
    expect(JSON.parse(body)).toMatchObject({ status: "error", checks: { env: "error" } });
  });

  it("reports unhealthy when the database query fails", async () => {
    prismaMock.$queryRaw.mockRejectedValue(new Error("connection string with password"));

    const response = await GET();

    expect(response.status).toBe(503);
    const body = await response.text();
    expect(body).not.toContain("connection string with password");
    expect(JSON.parse(body)).toMatchObject({ status: "error", checks: { database: "error" } });
  });
});
