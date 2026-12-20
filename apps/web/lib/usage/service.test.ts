import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    llmUsageRecord: { findMany: vi.fn() },
    user: { findMany: vi.fn() },
    agent: { findMany: vi.fn() },
    agentConversation: { findMany: vi.fn() }
  }
}));
vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));

const { getUsageDashboard, USAGE_ROW_LIMIT } = await import("./service");

function row(index: number) {
  return {
    id: `row-${index}`,
    workspaceId: "ws-1",
    userId: "user-1",
    agentId: null,
    runId: null,
    conversationId: null,
    connectionId: null,
    provider: "openai-compatible",
    model: "model-a",
    providerRequestId: null,
    source: "agent",
    streaming: false,
    inputTokens: 10,
    normalInputTokens: 10,
    cachedInputTokens: 0,
    cacheCreationInputTokens: 0,
    outputTokens: 5,
    reasoningTokens: 0,
    totalTokens: 15,
    durationMs: 1,
    actualCostUsd: null,
    baselineCostUsd: null,
    savingsUsd: null,
    costSource: "UNAVAILABLE",
    pricingVersion: null,
    cacheAvailable: false,
    rawUsage: null,
    createdAt: new Date(Date.now() - index)
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.user.findMany.mockResolvedValue([]);
  prismaMock.agent.findMany.mockResolvedValue([]);
  prismaMock.agentConversation.findMany.mockResolvedValue([]);
});

describe("usage dashboard truncation metadata", () => {
  it("marks results truncated when more than the row limit exists", async () => {
    prismaMock.llmUsageRecord.findMany.mockResolvedValue(
      Array.from({ length: USAGE_ROW_LIMIT + 1 }, (_, index) => row(index))
    );
    const dashboard = await getUsageDashboard({ range: "30d" });
    expect(prismaMock.llmUsageRecord.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: USAGE_ROW_LIMIT + 1 })
    );
    expect(dashboard.truncated).toBe(true);
    expect(dashboard.rowLimit).toBe(USAGE_ROW_LIMIT);
    expect(dashboard.includedRows).toBe(USAGE_ROW_LIMIT);
    expect(dashboard.totals.requests).toBe(USAGE_ROW_LIMIT);
  });

  it("reports complete results when row count is within the limit", async () => {
    prismaMock.llmUsageRecord.findMany.mockResolvedValue(
      Array.from({ length: USAGE_ROW_LIMIT }, (_, index) => row(index))
    );
    const dashboard = await getUsageDashboard({ range: "30d" });
    expect(dashboard.truncated).toBe(false);
    expect(dashboard.includedRows).toBe(USAGE_ROW_LIMIT);
    expect(dashboard.totals.requests).toBe(USAGE_ROW_LIMIT);
  });
});
