import type { AgentRun, Prisma, PrismaClient } from "@prisma/client";
import {
  calculateUsageCost,
  normalizeProviderUsage
} from "@paper-viewer/core/llm-pricing";
import { boundedPreview } from "@/lib/agent/security";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import type { ResolvedProviderCandidate } from "./runtime";

const log = createLogger({ category: "AI_AND_LLM", subsystem: "LLM" });

export type UsageRecordingInput = {
  db: PrismaClient;
  run: Pick<AgentRun, "id" | "workspaceId" | "runAsUserId" | "agentId" | "conversationId" | "hermesSessionId">;
  candidate: ResolvedProviderCandidate;
  rawUsage: unknown;
  streaming: boolean;
  startedAt: number;
  providerRequestId?: string | null;
};

/**
 * Persist actual provider usage and cost accounting. Streaming and non-stream
 * responses share this path. If the provider did not expose cache metadata,
 * cached counts stay NULL and cacheAvailable=false rather than being inferred.
 */
export async function recordProviderUsage(input: UsageRecordingInput): Promise<void> {
  if (!input.rawUsage || typeof input.rawUsage !== "object" || Array.isArray(input.rawUsage)) {
    return;
  }
  const usage = normalizeProviderUsage(input.candidate.provider, input.rawUsage);
  const cost = calculateUsageCost({
    provider: input.candidate.provider,
    model: input.candidate.model,
    usage
  });
  const durationMs = Math.max(0, Math.round(Date.now() - input.startedAt));
  const raw = boundedPreview(input.rawUsage, { maxBytes: 4_096 }) as Prisma.InputJsonValue | undefined;

  try {
    await input.db.llmUsageRecord.create({
      data: {
        workspaceId: input.run.workspaceId,
        userId: input.run.runAsUserId,
        agentId: input.run.agentId,
        runId: input.run.id,
        conversationId: input.run.conversationId,
        connectionId: input.candidate.connectionId,
        provider: input.candidate.provider,
        model: input.candidate.model,
        providerRequestId: input.providerRequestId?.slice(0, 200) ?? null,
        source: "agent",
        streaming: input.streaming,
        inputTokens: usage.inputTokens,
        normalInputTokens: usage.normalInputTokens,
        cachedInputTokens: usage.cachedInputTokens,
        cacheCreationInputTokens: usage.cacheCreationInputTokens,
        outputTokens: usage.outputTokens,
        reasoningTokens: usage.reasoningTokens,
        totalTokens: usage.totalTokens,
        durationMs,
        actualCostUsd: cost.actualCostUsd,
        baselineCostUsd: cost.baselineCostUsd,
        savingsUsd: cost.savingsUsd,
        costSource: cost.costSource,
        pricingVersion: cost.pricingVersion,
        cacheAvailable: usage.cacheAvailable,
        rawUsage: raw ?? {}
      }
    });
    await input.db.agentRun
      .update({ where: { id: input.run.id }, data: { usage: raw ?? {} } })
      .catch(() => undefined);
    log.info(LOG_EVENTS.LLM_USAGE_RECORDED, {
      message: "Provider usage recorded",
      userId: input.run.runAsUserId,
      workspaceId: input.run.workspaceId,
      resourceType: "AgentRun",
      resourceId: input.run.id,
      metadata: {
        provider: input.candidate.provider,
        model: input.candidate.model,
        source: input.candidate.source,
        streaming: input.streaming,
        inputTokens: usage.inputTokens,
        cachedInputTokens: usage.cachedInputTokens,
        cacheCreationInputTokens: usage.cacheCreationInputTokens,
        outputTokens: usage.outputTokens,
        cacheAvailable: usage.cacheAvailable,
        costSource: cost.costSource,
        durationMs
      }
    });
    if (!usage.cacheAvailable) {
      log.debug(LOG_EVENTS.LLM_CACHE_USAGE_UNAVAILABLE, {
        message: "Provider did not report cache usage metadata",
        userId: input.run.runAsUserId,
        workspaceId: input.run.workspaceId,
        resourceType: "AgentRun",
        resourceId: input.run.id,
        metadata: { provider: input.candidate.provider, model: input.candidate.model }
      });
    }
  } catch (error) {
    // Accounting must never break the user's model response.
    log.error(LOG_EVENTS.LLM_USAGE_RECORDED, {
      message: "Failed to persist provider usage record",
      error,
      userId: input.run.runAsUserId,
      workspaceId: input.run.workspaceId,
      resourceType: "AgentRun",
      resourceId: input.run.id
    });
  }
}

/**
 * Tee an OpenAI-compatible SSE stream, forwarding bytes immediately while
 * extracting the last usage object from `data:` frames for the final flush.
 */
export function captureStreamUsage(
  source: ReadableStream<Uint8Array>,
  onUsage: (usage: unknown) => Promise<void> | void
): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  let buffer = "";
  let usage: unknown = undefined;
  let finished = false;

  const consumeLine = (line: string): void => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === "[DONE]") return;
    try {
      const parsed = JSON.parse(payload) as { usage?: unknown };
      if (parsed && typeof parsed === "object" && parsed.usage && typeof parsed.usage === "object") {
        usage = parsed.usage;
      }
    } catch {
      // A non-JSON data frame is ignored; raw bytes are still forwarded.
    }
  };

  return source.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        controller.enqueue(chunk);
        buffer += decoder.decode(chunk, { stream: true });
        let newline = buffer.indexOf("\n");
        while (newline >= 0) {
          consumeLine(buffer.slice(0, newline));
          buffer = buffer.slice(newline + 1);
          newline = buffer.indexOf("\n");
        }
      },
      async flush() {
        buffer += decoder.decode();
        if (buffer.length > 0) consumeLine(buffer);
        if (!finished) {
          finished = true;
          if (usage !== undefined) {
            try {
              await onUsage(usage);
            } catch {
              // Errors are already logged by the recorder.
            }
          } else {
            log.debug(LOG_EVENTS.LLM_CACHE_USAGE_UNAVAILABLE, {
              message: "Streaming response completed without a usage frame"
            });
          }
        }
      },
    })
  );
}

export function providerRequestIdFromHeaders(headers: Headers): string | null {
  return (
    headers.get("x-request-id") ??
    headers.get("request-id") ??
    headers.get("openai-request-id") ??
    headers.get("x-openrouter-generation-id") ??
    null
  );
}
