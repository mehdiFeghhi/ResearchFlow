/**
 * M10-C — server-side reservation and budget accounting for external research.
 *
 * The Tool Gateway creates the canonical `AgentToolCall` before a tool runs.
 * For external calls we make that creation a short PostgreSQL transaction that:
 *   1. checks Workspace consent;
 *   2. serializes per run with a transaction-scoped advisory lock;
 *   3. reserves a conservative byte amount in `resultBytes`;
 *   4. enforces search/fetch/concurrency/total-content ceilings.
 *
 * The reservation is replaced by the actual byte count after execution and is
 * released to zero on failure. Holding the lock for the network operation is
 * deliberately avoided; in-flight rows already carry their reservation.
 */

import type { AgentToolCall, Prisma, PrismaClient } from "@prisma/client";
import { AgentError } from "../errors";

export const EXTERNAL_SEARCH_TOOL = "research.external_search";
export const EXTERNAL_FETCH_TOOL = "research.external_fetch";
export const EXTERNAL_TOOL_NAMES = [EXTERNAL_SEARCH_TOOL, EXTERNAL_FETCH_TOOL] as const;

export function isExternalResearchTool(
  name: string
): name is typeof EXTERNAL_SEARCH_TOOL | typeof EXTERNAL_FETCH_TOOL {
  return name === EXTERNAL_SEARCH_TOOL || name === EXTERNAL_FETCH_TOOL;
}

export async function readExternalResearchConsent(
  db: PrismaClient,
  workspaceId: string
): Promise<boolean> {
  const row = await db.workspaceAgentSettings.findUnique({
    where: { workspaceId },
    select: { externalResearchEnabled: true }
  });
  return row?.externalResearchEnabled === true;
}

export type ExternalReservationInput = {
  db: PrismaClient;
  runId: string;
  workspaceId: string;
  toolName: typeof EXTERNAL_SEARCH_TOOL | typeof EXTERNAL_FETCH_TOOL;
  toolVersion: string;
  idempotencyKey: string;
  inputHash: string;
  hermesToolCallId: string | null;
  gatewayRequestId: string | null;
  inputPreview: Prisma.InputJsonValue | null;
  /** Conservative byte reservation for this call. */
  maxResultBytes: number;
  limits: {
    maxSearchCalls: number;
    maxFetchCalls: number;
    maxTotalBytes: number;
    maxConcurrency: number;
    /** Global tool-call ceiling, rechecked inside the reservation lock. */
    maxToolCalls: number;
  };
};

export async function reserveExternalResearchCall(
  input: ExternalReservationInput
): Promise<AgentToolCall> {
  return input.db.$transaction(async (tx) => {
    // Race-safe across concurrent gateway requests and app replicas. The lock
    // is held only for counting and the row write, never for the network call.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.runId}))`;

    const consent = await tx.workspaceAgentSettings.findUnique({
      where: { workspaceId: input.workspaceId },
      select: { externalResearchEnabled: true }
    });
    if (consent?.externalResearchEnabled !== true) {
      throw new AgentError("FORBIDDEN", "External research is not enabled for this Workspace");
    }

    const existing = await tx.agentToolCall.findFirst({
      where: {
        runId: input.runId,
        OR: [
          { idempotencyKey: input.idempotencyKey },
          ...(input.hermesToolCallId ? [{ hermesToolCallId: input.hermesToolCallId }] : [])
        ]
      }
    });

    const rows = await tx.agentToolCall.findMany({
      where: {
        runId: input.runId,
        toolName: { in: [...EXTERNAL_TOOL_NAMES] },
        status: { in: ["RUNNING", "SUCCEEDED"] }
      },
      select: { id: true, toolName: true, status: true, resultBytes: true }
    });
    if (!existing) {
      const totalCalls = await tx.agentToolCall.count({ where: { runId: input.runId } });
      if (totalCalls >= input.limits.maxToolCalls) {
        throw new AgentError("BUDGET_EXCEEDED", "Tool-call budget exceeded");
      }
    }

    const others = rows.filter((row) => row.id !== existing?.id);
    const searches = others.filter((row) => row.toolName === EXTERNAL_SEARCH_TOOL).length;
    const fetches = others.filter((row) => row.toolName === EXTERNAL_FETCH_TOOL).length;
    const running = others.filter((row) => row.status === "RUNNING").length;
    const reservedBytes = others.reduce((sum, row) => sum + (row.resultBytes ?? 0), 0);

    if (input.toolName === EXTERNAL_SEARCH_TOOL && searches >= input.limits.maxSearchCalls) {
      throw new AgentError("BUDGET_EXCEEDED", "External search budget for this run is exhausted");
    }
    if (input.toolName === EXTERNAL_FETCH_TOOL && fetches >= input.limits.maxFetchCalls) {
      throw new AgentError("BUDGET_EXCEEDED", "External fetch budget for this run is exhausted");
    }
    if (running >= input.limits.maxConcurrency) {
      throw new AgentError("CONFLICT", "External research concurrency limit reached");
    }
    if (reservedBytes + input.maxResultBytes > input.limits.maxTotalBytes) {
      throw new AgentError("BUDGET_EXCEEDED", "External content budget for this run is exhausted");
    }

    const fields = {
      toolName: input.toolName,
      toolVersion: input.toolVersion,
      status: "RUNNING" as const,
      authorization: "ALLOWED" as const,
      inputHash: input.inputHash,
      idempotencyKey: input.idempotencyKey,
      resultBytes: input.maxResultBytes,
      ...(input.inputPreview !== null ? { inputPreview: input.inputPreview } : {}),
      ...(input.hermesToolCallId ? { hermesToolCallId: input.hermesToolCallId } : {}),
      ...(input.gatewayRequestId ? { gatewayRequestId: input.gatewayRequestId } : {})
    };

    if (existing) {
      return tx.agentToolCall.update({ where: { id: existing.id }, data: fields });
    }
    return tx.agentToolCall.create({
      data: {
        runId: input.runId,
        ...fields
      }
    });
  });
}
