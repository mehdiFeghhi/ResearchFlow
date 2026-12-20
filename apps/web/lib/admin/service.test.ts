import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  prismaMock,
  getUsageDashboard,
  probePrivateStorageHealth,
  resolveQdrantConfig,
  createQdrantClient,
  getAgentConfig,
  readWorkerConfig
} = vi.hoisted(() => ({
  prismaMock: {
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(),
    auditEvent: { findMany: vi.fn(), count: vi.fn(), create: vi.fn() },
    providerConnection: { findMany: vi.fn(), count: vi.fn(), groupBy: vi.fn() },
    user: { findUnique: vi.fn(), update: vi.fn(), count: vi.fn() },
    session: { updateMany: vi.fn() },
    invitation: { findUnique: vi.fn(), updateMany: vi.fn() },
    backgroundTask: { groupBy: vi.fn(), count: vi.fn(), findFirst: vi.fn() },
    agentRun: { groupBy: vi.fn() },
    agentSandbox: { groupBy: vi.fn() }
  },
  getUsageDashboard: vi.fn(),
  probePrivateStorageHealth: vi.fn(),
  resolveQdrantConfig: vi.fn(),
  createQdrantClient: vi.fn(),
  getAgentConfig: vi.fn(),
  readWorkerConfig: vi.fn()
}));
vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));
vi.mock("@/lib/usage/service", () => ({ getUsageDashboard }));
vi.mock("@/lib/private-storage", () => ({ probePrivateStorageHealth }));
vi.mock("@/lib/qdrant/config", () => ({ resolveQdrantConfig }));
vi.mock("@/lib/qdrant/client", () => ({ createQdrantClient }));
vi.mock("@/lib/agent/config", () => ({ getAgentConfig }));
vi.mock("@/lib/background/config", () => ({ readWorkerConfig }));

const {
  getAdminHealth,
  getAdminProviderOperations,
  isAuditAction,
  isAuditOutcome,
  listAdminAudit,
  setUserSuspended
} = await import("./service");

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.$transaction.mockImplementation((fn: (tx: typeof prismaMock) => Promise<unknown>) => fn(prismaMock));
  prismaMock.auditEvent.create.mockResolvedValue({ id: "audit-1" });
  prismaMock.$queryRaw.mockResolvedValue([{ ok: 1 }]);
  prismaMock.backgroundTask.groupBy.mockResolvedValue([]);
  prismaMock.backgroundTask.count.mockResolvedValue(0);
  prismaMock.backgroundTask.findFirst.mockResolvedValue(null);
  prismaMock.agentRun.groupBy.mockResolvedValue([]);
  prismaMock.agentSandbox.groupBy.mockResolvedValue([]);
  prismaMock.providerConnection.groupBy.mockResolvedValue([]);
  probePrivateStorageHealth.mockResolvedValue({ configured: false, backend: "none", reachable: null, latencyMs: null });
  resolveQdrantConfig.mockReturnValue(null);
  createQdrantClient.mockReturnValue({ health: vi.fn().mockResolvedValue(false) });
  getAgentConfig.mockReturnValue({ enabled: false });
  readWorkerConfig.mockReturnValue({ staleAfterMs: 120_000 });
  getUsageDashboard.mockResolvedValue({
    range: "30d",
    from: null,
    generatedAt: new Date().toISOString(),
    rowLimit: 20_000,
    includedRows: 0,
    truncated: false,
    totals: {},
    byProvider: [],
    byModel: [],
    byAgent: [],
    byConversation: [],
    recent: []
  });
});

describe("admin audit filter validation", () => {
  it("recognises enum values without casting arbitrary strings", () => {
    expect(isAuditAction("USER_SUSPENDED")).toBe(true);
    expect(isAuditAction("NOT_A_REAL_ACTION")).toBe(false);
    expect(isAuditOutcome("DENIED")).toBe(true);
    expect(isAuditOutcome("NOPE")).toBe(false);
  });

  it("never passes invalid filters into the PostgreSQL query", async () => {
    prismaMock.auditEvent.findMany.mockResolvedValue([]);
    prismaMock.auditEvent.count.mockResolvedValue(0);
    await listAdminAudit({ action: "NOT_A_REAL_ACTION", outcome: "NOPE", page: 1, pageSize: 25 });
    const where = prismaMock.auditEvent.findMany.mock.calls[0]?.[0]?.where;
    expect(where).not.toHaveProperty("action");
    expect(where).not.toHaveProperty("outcome");
  });

  it("preserves valid filters", async () => {
    prismaMock.auditEvent.findMany.mockResolvedValue([]);
    prismaMock.auditEvent.count.mockResolvedValue(0);
    await listAdminAudit({ action: "USER_SUSPENDED", outcome: "SUCCESS", page: 1, pageSize: 25 });
    expect(prismaMock.auditEvent.findMany.mock.calls[0]?.[0]?.where).toMatchObject({
      action: "USER_SUSPENDED",
      outcome: "SUCCESS"
    });
  });
});

describe("admin provider operations pagination and metadata minimization", () => {
  it("paginates connections, aggregates all statuses in the database, and redacts personal metadata", async () => {
    prismaMock.providerConnection.findMany.mockResolvedValue([
      {
        id: "personal-1",
        ownerType: "USER",
        provider: "OPENAI_COMPATIBLE",
        name: "Personal private endpoint",
        baseUrl: "https://private.example.test/v1",
        defaultModel: "model-a",
        isDefault: true,
        status: "HEALTHY",
        lastTestedAt: null,
        lastTestError: null,
        revokedAt: null,
        createdAt: new Date("2026-12-01T00:00:00Z"),
        workspace: null
      },
      {
        id: "workspace-1",
        ownerType: "WORKSPACE",
        provider: "OLLAMA",
        name: "Team endpoint",
        baseUrl: "http://127.0.0.1:11434",
        defaultModel: "llama",
        isDefault: false,
        status: "FAILED",
        lastTestedAt: null,
        lastTestError: "Provider returned HTTP 401",
        revokedAt: null,
        createdAt: new Date("2026-12-01T00:00:00Z"),
        workspace: { name: "Canary Workspace" }
      }
    ]);
    prismaMock.providerConnection.count.mockResolvedValue(260);
    prismaMock.providerConnection.groupBy
      .mockResolvedValueOnce([
        { provider: "OPENAI_COMPATIBLE", status: "HEALTHY", _count: { _all: 120 } },
        { provider: "OPENAI_COMPATIBLE", status: "UNTESTED", _count: { _all: 30 } },
        { provider: "OLLAMA", status: "FAILED", _count: { _all: 60 } }
      ])
      .mockResolvedValueOnce([{ provider: "OPENAI_COMPATIBLE", _count: { _all: 50 } }]);

    const data = await getAdminProviderOperations({ page: 2, pageSize: 25 });
    expect(prismaMock.providerConnection.findMany.mock.calls[0]?.[0]).toMatchObject({ skip: 25, take: 25 });
    expect(data.connectionsTotal).toBe(260);
    expect(data.connectionsPage).toBe(2);
    expect(data.connectionsTotalPages).toBe(11);
    expect(data.connections[0]).toMatchObject({ ownerLabel: "Personal", baseUrl: null });
    expect(data.connections[1]).toMatchObject({ ownerLabel: "Canary Workspace", baseUrl: "http://127.0.0.1:11434" });
    const openai = data.summary.find((row) => row.provider === "OPENAI_COMPATIBLE");
    expect(openai).toMatchObject({ total: 200, healthy: 120, untested: 30, revoked: 50, failed: 0 });
    const ollama = data.summary.find((row) => row.provider === "OLLAMA");
    expect(ollama).toMatchObject({ total: 60, failed: 60 });
  });

  const invalidPages: Array<[string, number | undefined, number]> = [
    ["undefined", undefined, 1],
    ["NaN", Number.NaN, 1],
    ["negative", -5, 1],
    ["zero", 0, 1],
    ["fractional", 2.5, 1],
    ["infinite", Number.POSITIVE_INFINITY, 1]
  ];
  it.each(invalidPages)("normalizes %s page input to page 1", async (_label, page, expected) => {
    prismaMock.providerConnection.findMany.mockResolvedValue([]);
    prismaMock.providerConnection.count.mockResolvedValue(260);
    const data = await getAdminProviderOperations({ ...(page === undefined ? {} : { page }), pageSize: 25 });
    expect(data.connectionsTotal).toBe(260);
    expect(data.connectionsTotalPages).toBe(11);
    expect(data.connectionsPage).toBe(expected);
    expect(prismaMock.providerConnection.findMany.mock.calls.at(-1)?.[0]).toMatchObject({ skip: 0, take: 25 });
  });

  it("clamps out-of-range and extremely large pages to the last page", async () => {
    prismaMock.providerConnection.findMany.mockResolvedValue([]);
    prismaMock.providerConnection.count.mockResolvedValue(260);
    for (const page of [11, 12, 999999, 2147483648, 9007199254740991]) {
      const data = await getAdminProviderOperations({ page, pageSize: 25 });
      expect(data.connectionsTotal).toBe(260);
      expect(data.connectionsTotalPages).toBe(11);
      expect(data.connectionsPage).toBe(11);
      expect(prismaMock.providerConnection.findMany.mock.calls.at(-1)?.[0]).toMatchObject({ skip: 250, take: 25 });
    }
  });

  it("clamps a huge page to page 1 when the total fits on one page", async () => {
    prismaMock.providerConnection.findMany.mockResolvedValue([]);
    prismaMock.providerConnection.count.mockResolvedValue(3);
    const data = await getAdminProviderOperations({ page: 2147483648, pageSize: 25 });
    expect(data.connectionsTotal).toBe(3);
    expect(data.connectionsTotalPages).toBe(1);
    expect(data.connectionsPage).toBe(1);
    expect(prismaMock.providerConnection.findMany.mock.calls.at(-1)?.[0]).toMatchObject({ skip: 0, take: 25 });
  });

  it("keeps pageSize clamped while clamping huge pages to the last valid page", async () => {
    prismaMock.providerConnection.findMany.mockResolvedValue([]);
    prismaMock.providerConnection.count.mockResolvedValue(260);
    const data = await getAdminProviderOperations({ page: 2147483648, pageSize: 999999 });
    expect(data.connectionsPageSize).toBe(100);
    expect(data.connectionsTotalPages).toBe(3);
    expect(data.connectionsPage).toBe(3);
    expect(prismaMock.providerConnection.findMany.mock.calls.at(-1)?.[0]).toMatchObject({ skip: 200, take: 100 });
  });
});

describe("transactional admin account mutations", () => {
  it("records a DENIED audit row inside the transaction for self-suspension", async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: "admin-1",
      email: "admin@example.test",
      name: "Admin",
      disabledAt: null,
      platformRole: "PLATFORM_ADMIN"
    });
    const result = await setUserSuspended({
      actor: { id: "admin-1", name: "Admin" },
      targetUserId: "admin-1",
      suspended: true
    });
    expect(result).toMatchObject({ ok: false, status: 400 });
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(prismaMock.auditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "USER_SUSPENDED",
          outcome: "DENIED",
          errorCode: "SELF_SUSPEND",
          targetId: "admin-1"
        })
      })
    );
  });

  it("is idempotent and does not emit duplicate audit events for an unchanged state", async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: "user-1",
      email: "user@example.test",
      name: "User",
      disabledAt: new Date(),
      platformRole: "USER"
    });
    const result = await setUserSuspended({
      actor: { id: "admin-1", name: "Admin" },
      targetUserId: "user-1",
      suspended: true
    });
    expect(result).toMatchObject({ ok: true, suspended: true });
    expect(prismaMock.user.update).not.toHaveBeenCalled();
    expect(prismaMock.session.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.auditEvent.create).not.toHaveBeenCalled();
  });

  it("commits state change and audit event in the same transaction", async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: "user-1",
      email: "user@example.test",
      name: "User",
      disabledAt: null,
      platformRole: "USER"
    });
    prismaMock.session.updateMany.mockResolvedValue({ count: 2 });
    const result = await setUserSuspended({
      actor: { id: "admin-1", name: "Admin" },
      targetUserId: "user-1",
      suspended: true,
      reason: "incident 7"
    });
    expect(result).toMatchObject({ ok: true, suspended: true });
    expect(prismaMock.user.update).toHaveBeenCalled();
    expect(prismaMock.session.updateMany).toHaveBeenCalled();
    expect(prismaMock.auditEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "USER_SUSPENDED",
          outcome: "SUCCESS",
          targetId: "user-1",
          metadata: { reason: "incident 7" }
        })
      })
    );
  });
});


describe("operational health measurements", () => {
  it("reports configured-but-unreachable storage as error, not healthy", async () => {
    probePrivateStorageHealth.mockResolvedValue({
      configured: true,
      backend: "s3",
      reachable: false,
      latencyMs: 12
    });
    const health = await getAdminHealth();
    expect(health.checks.storage).toMatchObject({ status: "error", configured: true, backend: "s3" });
  });

  it("probes configured Qdrant and never exposes endpoint/key in health output", async () => {
    resolveQdrantConfig.mockReturnValue({
      url: "https://secret-qdrant.example.test",
      apiKey: "super-secret-qdrant-key",
      timeoutMs: 5_000,
      allowPrivateNetwork: false,
      trustedHosts: []
    });
    const health = await getAdminHealth();
    expect(health.checks.qdrant).toMatchObject({ status: "error" });
    expect(JSON.stringify(health)).not.toContain("secret-qdrant");
    expect(JSON.stringify(health)).not.toContain("super-secret-qdrant-key");
  });

  it("marks background processing/workers/queue degraded on stale leases and overdue tasks", async () => {
    prismaMock.backgroundTask.groupBy.mockResolvedValue([
      { status: "RUNNING", _count: { _all: 1 } },
      { status: "PENDING", _count: { _all: 2 } }
    ]);
    prismaMock.backgroundTask.count.mockImplementation(async (args: { where?: { status?: string } }) =>
      args?.where?.status === "RUNNING" ? 1 : 2
    );
    prismaMock.backgroundTask.findFirst.mockResolvedValue({
      createdAt: new Date(Date.now() - 10 * 60 * 1000)
    });
    const health = await getAdminHealth();
    expect(health.checks.backgroundProcessing).toMatchObject({
      status: "degraded",
      staleRunningLeases: 1,
      pendingDue: 2
    });
    expect(health.checks.workers).toMatchObject({ status: "degraded", staleLeases: 1 });
    expect(health.checks.queue).toMatchObject({ status: "degraded" });
    expect(health.checks.redis).toMatchObject({ status: "not-used" });
  });
});
