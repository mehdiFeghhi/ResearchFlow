/**
 * M9-A — Hermes event bridge.
 *
 * Consumes the Runs API SSE stream, mirrors every event into append-only
 * `AgentRunEvent`, derives `AgentStep`/`AgentToolCall` projections and applies
 * canonical lifecycle transitions. Ingestion is idempotent on Hermes' stream
 * sequence; a reconnect replays from the last persisted sequence.
 *
 * The bridge never persists raw prompts, document text, secrets or reasoning.
 * Only bounded, redacted previews are stored.
 */
import type { AgentRun, AgentRunStatus, Prisma, PrismaClient } from "@prisma/client";
import { sanitizeError } from "../background/sanitize";
import { boundedPreview, redactText } from "./security";
import type { HermesClient } from "./hermes/client";
import type { HermesRunEvent } from "./hermes/types";

type Db = PrismaClient;

export const ACTIVE_RUN_STATUSES: readonly AgentRunStatus[] = [
  "QUEUED",
  "RUNNING",
  "CANCELLING",
  "WAITING_APPROVAL"
];

function json(value: unknown): Prisma.InputJsonValue | undefined {
  const bounded = boundedPreview(value);
  return bounded ?? undefined;
}

async function nextEventSeq(db: Db, runId: string): Promise<number> {
  const result = await db.agentRunEvent.aggregate({ where: { runId }, _max: { seq: true } });
  return (result._max.seq ?? -1) + 1;
}

async function nextStepSeq(db: Db, runId: string): Promise<number> {
  const result = await db.agentStep.aggregate({ where: { runId }, _max: { seq: true } });
  return (result._max.seq ?? -1) + 1;
}

export async function appendRunEvent(input: {
  db: Db;
  runId: string;
  source: "HERMES" | "RESEARCHFLOW";
  eventType: string;
  hermesEventSeq?: number | null;
  payload?: unknown;
}): Promise<void> {
  const { db, runId, source, eventType } = input;
  const hermesEventSeq = input.hermesEventSeq ?? null;
  if (hermesEventSeq !== null) {
    const existing = await db.agentRunEvent.findFirst({
      where: { runId, source, hermesEventSeq }
    });
    if (existing) return;
  }
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const seq = await nextEventSeq(db, runId);
    const data: Prisma.AgentRunEventUncheckedCreateInput = {
      runId,
      seq,
      source,
      eventType: eventType.slice(0, 80),
      hermesEventSeq
    };
    if (input.payload !== undefined) {
      const payload = json(input.payload);
      if (payload !== undefined) data.payload = payload;
    }
    try {
      await db.agentRunEvent.create({ data });
      return;
    } catch (error) {
      if (typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002") {
        if (hermesEventSeq !== null) {
          const existing = await db.agentRunEvent.findFirst({
            where: { runId, source, hermesEventSeq }
          });
          if (existing) return;
        }
        continue;
      }
      throw error;
    }
  }
  throw new Error("Could not append run event");
}

export type BridgeState = {
  assistantText: string;
  nextStepSeq: number;
  lastHermesSeq: number | null;
};

export async function loadBridgeState(db: Db, runId: string): Promise<BridgeState> {
  const [event, step] = await Promise.all([
    db.agentRunEvent.findFirst({
      where: { runId, source: "HERMES", hermesEventSeq: { not: null } },
      orderBy: { hermesEventSeq: "desc" }
    }),
    db.agentStep.aggregate({ where: { runId }, _max: { seq: true } })
  ]);
  return {
    assistantText: "",
    nextStepSeq: (step._max.seq ?? -1) + 1,
    lastHermesSeq: event?.hermesEventSeq ?? null
  };
}

async function setRunRunning(db: Db, run: AgentRun): Promise<void> {
  if (run.status === "CANCELLING" || run.status === "CANCELLED") return;
  await db.agentRun.updateMany({
    where: { id: run.id, status: { in: ["QUEUED", "RUNNING"] } },
    data: { status: "RUNNING", lastHeartbeatAt: new Date() }
  });
}

async function setRunTerminal(
  db: Db,
  run: AgentRun,
  status: AgentRunStatus,
  data: {
    errorCode?: string;
    errorMessage?: string;
    usage?: unknown;
    output?: string;
  } = {}
): Promise<void> {
  // A cancelled run must never be overwritten by a late success.
  const current = await db.agentRun.findUnique({ where: { id: run.id }, select: { status: true } });
  if (!current) return;
  const effective =
    current.status === "CANCELLED" || current.status === "CANCELLING" ? "CANCELLED" : status;
  await db.agentRun.update({
    where: { id: run.id },
    data: {
      status: effective,
      finishedAt: new Date(),
      lastHeartbeatAt: new Date(),
      ...(data.errorCode ? { errorCode: data.errorCode.slice(0, 80) } : {}),
      ...(data.errorMessage ? { errorMessage: redactText(data.errorMessage, 300) } : {}),
      ...(data.usage !== undefined ? { usage: json(data.usage) ?? {} } : {})
    }
  });
}

async function ensureToolCall(input: {
  db: Db;
  run: AgentRun;
  toolName: string;
  hermesToolCallId: string | null;
  preview?: string | null;
  status: "RUNNING" | "SUCCEEDED" | "FAILED";
  latencyMs?: number;
  error?: boolean;
  stepId: string | null;
}): Promise<void> {
  const { db, run, toolName, hermesToolCallId } = input;
  const existing = hermesToolCallId
    ? await db.agentToolCall.findFirst({ where: { runId: run.id, hermesToolCallId } })
    : null;
  const outputPreview =
    input.preview !== undefined && input.preview !== null
      ? { preview: redactText(input.preview, 500) }
      : undefined;
  if (existing) {
    const update: Prisma.AgentToolCallUncheckedUpdateInput = { status: input.status };
    if (input.stepId && !existing.stepId) update.stepId = input.stepId;
    if (input.latencyMs !== undefined) update.latencyMs = input.latencyMs;
    if (outputPreview) {
      const preview = json(outputPreview);
      if (preview !== undefined) update.outputPreview = preview;
    }
    if (input.error) update.errorCode = "TOOL_ERROR";
    await db.agentToolCall.update({ where: { id: existing.id }, data: update });
    return;
  }
  const create: Prisma.AgentToolCallUncheckedCreateInput = {
    runId: run.id,
    toolName: toolName.slice(0, 100),
    status: input.status
  };
  if (input.stepId) create.stepId = input.stepId;
  if (hermesToolCallId) create.hermesToolCallId = hermesToolCallId.slice(0, 200);
  if (input.latencyMs !== undefined) create.latencyMs = input.latencyMs;
  if (outputPreview) {
    const preview = json(outputPreview);
    if (preview !== undefined) create.outputPreview = preview;
  }
  if (input.error) create.errorCode = "TOOL_ERROR";
  await db.agentToolCall.create({ data: create });
}

export type ApplyResult = {
  terminal: boolean;
  status?: AgentRunStatus;
  needsReconcile?: boolean;
};

export async function applyHermesEvent(input: {
  db: Db;
  run: AgentRun;
  event: HermesRunEvent;
  state: BridgeState;
}): Promise<ApplyResult> {
  const { db, run, event, state } = input;
  const data = event.data;

  await appendRunEvent({
    db,
    runId: run.id,
    source: "HERMES",
    eventType: event.type,
    hermesEventSeq: event.seq,
    payload: data
  });

  switch (event.type) {
    case "run.queued":
    case "run.started":
    case "run.claimed":
      await setRunRunning(db, run);
      return { terminal: false };

    case "message.delta": {
      const delta = typeof data.delta === "string" ? data.delta : "";
      if (delta) state.assistantText += delta;
      await db.agentRun.update({
        where: { id: run.id },
        data: { lastHeartbeatAt: new Date() }
      });
      return { terminal: false };
    }

    case "tool.started": {
      const toolName = typeof data.tool === "string" ? data.tool : "unknown";
      const callId = typeof data.tool_call_id === "string" ? data.tool_call_id : null;
      const step = await db.agentStep.create({
        data: {
          runId: run.id,
          seq: state.nextStepSeq,
          kind: "TOOL",
          status: "RUNNING",
          title: toolName.slice(0, 120),
          startedAt: new Date()
        }
      });
      state.nextStepSeq += 1;
      await ensureToolCall({
        db,
        run,
        toolName,
        hermesToolCallId: callId,
        preview: typeof data.preview === "string" ? data.preview : null,
        status: "RUNNING",
        stepId: step.id
      });
      return { terminal: false };
    }

    case "tool.completed":
    case "tool.failed": {
      const toolName = typeof data.tool === "string" ? data.tool : "unknown";
      const callId = typeof data.tool_call_id === "string" ? data.tool_call_id : null;
      const isError = event.type === "tool.failed" || data.error === true;
      const duration = typeof data.duration === "number" ? Math.round(data.duration * 1000) : undefined;
      const preview = typeof data.preview === "string" ? data.preview : null;
      await ensureToolCall({
        db,
        run,
        toolName,
        hermesToolCallId: callId,
        preview,
        status: isError ? "FAILED" : "SUCCEEDED",
        ...(duration !== undefined ? { latencyMs: duration } : {}),
        error: isError,
        stepId: null
      });
      const completedCall = callId
        ? await db.agentToolCall.findFirst({ where: { runId: run.id, hermesToolCallId: callId } })
        : null;
      const step = completedCall?.stepId
        ? await db.agentStep.findUnique({ where: { id: completedCall.stepId } })
        : await db.agentStep.findFirst({
            where: { runId: run.id, kind: "TOOL", status: "RUNNING" },
            orderBy: { seq: "desc" }
          });
      if (step) {
        await db.agentStep.update({
          where: { id: step.id },
          data: {
            status: isError ? "FAILED" : "SUCCEEDED",
            finishedAt: new Date(),
            ...(duration !== undefined ? { latencyMs: duration } : {})
          }
        });
      }
      return { terminal: false };
    }

    case "approval.request":
    case "clarify.request":
      await db.agentRun.updateMany({
        where: { id: run.id, status: { in: ["QUEUED", "RUNNING"] } },
        data: { status: "WAITING_APPROVAL", lastHeartbeatAt: new Date() }
      });
      return { terminal: false };

    case "replay.truncated":
      await appendRunEvent({
        db,
        runId: run.id,
        source: "RESEARCHFLOW",
        eventType: "bridge.replay_truncated",
        payload: { oldestRetainedSeq: data.oldest_retained_seq ?? null }
      });
      return { terminal: false, needsReconcile: true };

    case "hermes.malformed":
      return { terminal: false };

    case "run.completed": {
      const output = typeof data.output === "string" ? data.output : "";
      if (output) state.assistantText = output;
      await setRunTerminal(db, run, "SUCCEEDED", {
        ...(data.usage !== undefined ? { usage: data.usage } : {}),
        output
      });
      return { terminal: true, status: "SUCCEEDED" };
    }

    case "run.failed": {
      const message = typeof data.error === "string" ? data.error : "Hermes run failed";
      await setRunTerminal(db, run, "FAILED", {
        errorCode: "runtime_failed",
        errorMessage: message,
        ...(data.usage !== undefined ? { usage: data.usage } : {})
      });
      return { terminal: true, status: "FAILED" };
    }

    case "run.cancelled":
      await setRunTerminal(db, run, "CANCELLED");
      return { terminal: true, status: "CANCELLED" };

    case "run.interrupted":
      await setRunTerminal(db, run, "FAILED", {
        errorCode: "runtime_interrupted",
        errorMessage: typeof data.error === "string" ? data.error : "Hermes gateway interrupted the run"
      });
      return { terminal: true, status: "FAILED" };

    default:
      await db.agentRun.update({
        where: { id: run.id },
        data: { lastHeartbeatAt: new Date() }
      });
      return { terminal: false };
  }
}

export type ConsumeResult = {
  status: AgentRunStatus;
  output: string;
  interrupted: boolean;
  needsReconcile: boolean;
};

/**
 * Consume a run's SSE stream to a terminal state. If the socket closes or the
 * timeout expires before a terminal event, reconcile through the supported
 * status endpoint; never guess and never replay.
 */
export async function consumeRunEvents(input: {
  db: Db;
  run: AgentRun;
  hermesRunId: string;
  client: HermesClient;
  signal?: AbortSignal;
  timeoutMs: number;
}): Promise<ConsumeResult> {
  const { db, run, hermesRunId, client } = input;
  const state = await loadBridgeState(db, run.id);
  let needsReconcile = false;
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), input.timeoutMs);
  const signal = input.signal
    ? AbortSignal.any([input.signal, timeout.signal])
    : timeout.signal;
  try {
    for await (const event of client.streamEvents(hermesRunId, {
      ...(state.lastHermesSeq !== null ? { lastSeq: state.lastHermesSeq } : {}),
      signal
    })) {
      const result = await applyHermesEvent({ db, run, event, state });
      if (result.needsReconcile) needsReconcile = true;
      if (result.terminal) {
        return {
          status: result.status ?? "SUCCEEDED",
          output: state.assistantText,
          interrupted: false,
          needsReconcile
        };
      }
    }
  } catch (error) {
    if (timeout.signal.aborted) {
      // Fall through to reconciliation.
    } else if (input.signal?.aborted) {
      throw error;
    } else {
      // A transport failure is an uncertain outcome: reconcile, never replay.
      needsReconcile = true;
    }
  } finally {
    clearTimeout(timer);
  }

  const reconciled = await client.getRun(hermesRunId);
  const mapped = mapHermesStatus(reconciled.status);
  if (mapped === "UNKNOWN") {
    await db.agentRun.updateMany({
      where: { id: run.id, status: { in: ["QUEUED", "RUNNING", "CANCELLING"] } },
      data: { status: "PAUSED", errorCode: "runtime_unknown", lastHeartbeatAt: new Date() }
    });
    return { status: "PAUSED", output: state.assistantText, interrupted: false, needsReconcile: true };
  }
  if (mapped !== "RUNNING") {
    const output = reconciled.output ?? state.assistantText;
    if (output) state.assistantText = output;
    await setRunTerminal(db, run, mapped, {
      ...(reconciled.usage ? { usage: reconciled.usage } : {}),
      ...(mapped === "FAILED" ? { errorCode: "runtime_failed", errorMessage: reconciled.error ?? "Hermes run failed" } : {})
    });
    return {
      status: mapped,
      output: state.assistantText,
      interrupted: mapped === "FAILED" && reconciled.status === "interrupted",
      needsReconcile
    };
  }

  // Still running but our stream is gone: pause for explicit reconciliation.
  await db.agentRun.updateMany({
    where: { id: run.id, status: { in: ["QUEUED", "RUNNING"] } },
    data: { status: "PAUSED", errorCode: "runtime_stream_closed", lastHeartbeatAt: new Date() }
  });
  return { status: "PAUSED", output: state.assistantText, interrupted: false, needsReconcile: true };
}

export function mapHermesStatus(status: string): AgentRunStatus | "UNKNOWN" {
  switch (status) {
    case "completed":
      return "SUCCEEDED";
    case "failed":
      return "FAILED";
    case "cancelled":
      return "CANCELLED";
    case "interrupted":
      return "FAILED";
    case "unknown":
      return "UNKNOWN";
    case "queued":
    case "claimed":
    case "started":
    case "running":
    case "stopping":
    case "waiting_for_approval":
      return "RUNNING";
    default:
      return "UNKNOWN";
  }
}

/** Persist the assistant message exactly once per run. */
export async function persistAssistantMessage(input: {
  db: Db;
  run: AgentRun;
  content: string;
  status: "COMPLETE" | "PARTIAL" | "FAILED";
}): Promise<void> {
  const existing = await input.db.agentMessage.findFirst({
    where: { runId: input.run.id, role: "ASSISTANT" }
  });
  const text = redactText(input.content, 200_000);
  if (existing) {
    await input.db.agentMessage.update({
      where: { id: existing.id },
      data: { content: text, status: input.status }
    });
    return;
  }
  const last = await input.db.agentMessage.aggregate({
    where: { conversationId: input.run.conversationId },
    _max: { seq: true }
  });
  const seq = (last._max.seq ?? -1) + 1;
  await input.db.agentMessage.create({
    data: {
      conversationId: input.run.conversationId,
      runId: input.run.id,
      role: "ASSISTANT",
      status: input.status,
      content: text,
      seq
    }
  });
}

export function safeBridgeError(error: unknown): string {
  return sanitizeError(error);
}
