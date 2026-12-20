import { prisma } from "@paper-viewer/db";
import type { Prisma } from "@prisma/client";

export const USAGE_RANGES = ["today", "7d", "30d", "90d", "all"] as const;
export const USAGE_ROW_LIMIT = 20_000;
export type UsageRange = (typeof USAGE_RANGES)[number];

export function parseUsageRange(value: string | undefined): UsageRange {
  return (USAGE_RANGES as readonly string[]).includes(value ?? "") ? (value as UsageRange) : "30d";
}

export function rangeStart(range: UsageRange, now = new Date()): Date | null {
  if (range === "all") return null;
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  if (range === "today") return start;
  const days = range === "7d" ? 7 : range === "30d" ? 30 : 90;
  start.setUTCDate(start.getUTCDate() - (days - 1));
  return start;
}

type UsageRow = Awaited<ReturnType<typeof fetchRows>>[number];

async function fetchRows(input: { userId?: string | undefined; workspaceId?: string | undefined; from: Date | null; limit?: number }) {
  const where: Prisma.LlmUsageRecordWhereInput = {
    ...(input.userId ? { userId: input.userId } : {}),
    ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
    ...(input.from ? { createdAt: { gte: input.from } } : {})
  };
  return prisma.llmUsageRecord.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: (input.limit ?? USAGE_ROW_LIMIT) + 1
  });
}

function num(value: unknown): number {
  if (value === null || value === undefined) return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export type UsageTotals = {
  requests: number;
  inputTokens: number;
  normalInputTokens: number;
  cachedInputTokens: number;
  cacheCreationInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  cacheHitRatio: number | null;
  cacheMeasuredRequests: number;
  cacheAvailableRequests: number;
  actualCostUsd: number;
  baselineCostUsd: number;
  savingsUsd: number;
  estimatedRows: number;
  providerCostRows: number;
  unavailableCostRows: number;
};

function aggregate(rows: UsageRow[]): UsageTotals {
  const totals: UsageTotals = {
    requests: rows.length,
    inputTokens: 0,
    normalInputTokens: 0,
    cachedInputTokens: 0,
    cacheCreationInputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    cacheHitRatio: null,
    cacheMeasuredRequests: 0,
    cacheAvailableRequests: 0,
    actualCostUsd: 0,
    baselineCostUsd: 0,
    savingsUsd: 0,
    estimatedRows: 0,
    providerCostRows: 0,
    unavailableCostRows: 0
  };
  let costedRows = 0;
  let baselineRows = 0;
  for (const row of rows) {
    totals.inputTokens += row.inputTokens ?? 0;
    totals.normalInputTokens += row.normalInputTokens ?? 0;
    totals.cachedInputTokens += row.cachedInputTokens ?? 0;
    totals.cacheCreationInputTokens += row.cacheCreationInputTokens ?? 0;
    totals.outputTokens += row.outputTokens ?? 0;
    totals.reasoningTokens += row.reasoningTokens ?? 0;
    if (row.cacheAvailable) {
      totals.cacheAvailableRequests += 1;
      if ((row.inputTokens ?? 0) > 0) totals.cacheMeasuredRequests += 1;
    }
    if (row.actualCostUsd !== null) {
      totals.actualCostUsd += num(row.actualCostUsd);
      costedRows += 1;
      if (row.costSource === "PROVIDER") totals.providerCostRows += 1;
      else if (row.costSource === "ESTIMATE") totals.estimatedRows += 1;
    } else {
      totals.unavailableCostRows += 1;
    }
    if (row.baselineCostUsd !== null) {
      totals.baselineCostUsd += num(row.baselineCostUsd);
      baselineRows += 1;
    }
    if (row.savingsUsd !== null) totals.savingsUsd += num(row.savingsUsd);
  }
  totals.cacheHitRatio = totals.inputTokens > 0 ? totals.cachedInputTokens / totals.inputTokens : null;
  totals.actualCostUsd = Math.round(totals.actualCostUsd * 1e8) / 1e8;
  totals.baselineCostUsd = Math.round(totals.baselineCostUsd * 1e8) / 1e8;
  totals.savingsUsd = Math.round(totals.savingsUsd * 1e8) / 1e8;
  if (baselineRows === 0 && costedRows > 0) totals.baselineCostUsd = 0;
  return totals;
}

function groupBy(
  rows: UsageRow[],
  keyOf: (row: UsageRow) => string,
  labelOf: (row: UsageRow) => string
): Array<{ key: string; label: string } & UsageTotals> {
  const groups = new Map<string, { label: string; rows: UsageRow[] }>();
  for (const row of rows) {
    const key = keyOf(row);
    const existing = groups.get(key);
    if (existing) existing.rows.push(row);
    else groups.set(key, { label: labelOf(row), rows: [row] });
  }
  return [...groups.entries()]
    .map(([key, group]) => ({ key, label: group.label, ...aggregate(group.rows) }))
    .sort((a, b) => b.requests - a.requests || b.inputTokens - a.inputTokens || a.key.localeCompare(b.key));
}

export async function getUsageDashboard(input: {
  userId?: string;
  workspaceId?: string;
  range: UsageRange;
  includeUsers?: boolean;
}) {
  const from = rangeStart(input.range);
  const fetchedRows = await fetchRows({
    userId: input.userId,
    workspaceId: input.workspaceId,
    from,
    limit: USAGE_ROW_LIMIT
  });
  const truncated = fetchedRows.length > USAGE_ROW_LIMIT;
  const rows = truncated ? fetchedRows.slice(0, USAGE_ROW_LIMIT) : fetchedRows;
  const userIds = [...new Set(rows.map((row) => row.userId))];
  const agentIds = [...new Set(rows.map((row) => row.agentId).filter((id): id is string => Boolean(id)))];
  const conversationIds = [...new Set(rows.map((row) => row.conversationId).filter((id): id is string => Boolean(id)))];
  const [users, agents, conversations] = await Promise.all([
    userIds.length > 0
      ? prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } })
      : [],
    agentIds.length > 0
      ? prisma.agent.findMany({ where: { id: { in: agentIds } }, select: { id: true, name: true } })
      : [],
    conversationIds.length > 0
      ? prisma.agentConversation.findMany({ where: { id: { in: conversationIds } }, select: { id: true, title: true } })
      : []
  ]);
  const userMap = new Map(users.map((user) => [user.id, user.name?.trim() || user.email]));
  const agentMap = new Map(agents.map((agent) => [agent.id, agent.name]));
  const conversationMap = new Map(conversations.map((conversation) => [conversation.id, conversation.title || conversation.id.slice(0, 10)]));

  return {
    range: input.range,
    from: from?.toISOString() ?? null,
    generatedAt: new Date().toISOString(),
    rowLimit: USAGE_ROW_LIMIT,
    includedRows: rows.length,
    truncated,
    totals: aggregate(rows),
    byProvider: groupBy(rows, (row) => row.provider, (row) => row.provider),
    byModel: groupBy(rows, (row) => `${row.provider}:${row.model}`, (row) => row.model),
    byAgent: groupBy(rows, (row) => row.agentId ?? "none", (row) => (row.agentId ? agentMap.get(row.agentId) ?? row.agentId : "—")),
    byConversation: groupBy(
      rows,
      (row) => row.conversationId ?? "none",
      (row) => (row.conversationId ? conversationMap.get(row.conversationId) ?? row.conversationId : "—")
    ),
    ...(input.includeUsers
      ? {
          byUser: groupBy(rows, (row) => row.userId, (row) => userMap.get(row.userId) ?? row.userId)
        }
      : {}),
    recent: rows.slice(0, 25).map((row) => ({
      id: row.id,
      createdAt: row.createdAt.toISOString(),
      provider: row.provider,
      model: row.model,
      providerRequestId: row.providerRequestId,
      streaming: row.streaming,
      inputTokens: row.inputTokens,
      normalInputTokens: row.normalInputTokens,
      cachedInputTokens: row.cachedInputTokens,
      cacheCreationInputTokens: row.cacheCreationInputTokens,
      outputTokens: row.outputTokens,
      cacheAvailable: row.cacheAvailable,
      actualCostUsd: row.actualCostUsd === null ? null : num(row.actualCostUsd),
      baselineCostUsd: row.baselineCostUsd === null ? null : num(row.baselineCostUsd),
      savingsUsd: row.savingsUsd === null ? null : num(row.savingsUsd),
      costSource: row.costSource,
      pricingVersion: row.pricingVersion,
      durationMs: row.durationMs
    }))
  };
}

export type UsageDashboard = Awaited<ReturnType<typeof getUsageDashboard>>;
