/**
 * M9-A — `agent.run` background task handler.
 *
 * The worker owns the durable execution: it claims the canonical run, ensures
 * the user's sandbox, creates the Hermes run with the run id as the idempotency
 * key, mirrors the SSE stream, and finalizes the run and assistant message.
 *
 * Uncertain outcomes are never replayed. A transport failure after creation is
 * paused for explicit reconciliation; a retry is a new canonical run.
 */
import type { AgentRun, PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "@paper-viewer/db";
import { recordAuditSafe } from "../audit";
import { sanitizeError } from "../background/sanitize";
import type { TaskHandler, TaskHandlerContext } from "../background/handlers";
import { getAgentConfig, type AgentConfig } from "./config";
import { buildRunInstructions } from "./context";
import { persistAssistantMessage, consumeRunEvents } from "./event-bridge";
import { groundAnswer } from "./answer";
import { AgentError } from "./errors";
import { HermesApiError, HermesClient } from "./hermes/client";
import { TERMINAL_HERMES_STATUSES } from "./hermes/types";
import { createSandboxSupervisor, type SandboxSupervisor } from "./sandbox/supervisor";
import { createSandboxDriver } from "./sandbox/factory";

type Db = PrismaClient;

export type AgentRunHandlerOptions = {
  db?: Db;
  config?: AgentConfig;
  supervisor?: SandboxSupervisor;
  clientFactory?: (endpoint: string, token: string) => HermesClient;
  /** Runtime heartbeat interval; tests shorten it. */
  monitorIntervalMs?: number;
  /** A RUNNING run with no heartbeat for this long requires explicit recovery. */
  staleRunMs?: number;
};

async function workspaceName(db: Db, workspaceId: string): Promise<string> {
  const workspace = await db.workspace.findUnique({
    where: { id: workspaceId },
    select: { name: true }
  });
  return workspace?.name ?? "ResearchFlow Agent";
}

export function createAgentRunHandler(options: AgentRunHandlerOptions = {}): TaskHandler {
  const db = options.db ?? defaultPrisma;
  const config = options.config ?? getAgentConfig();
  const supervisor =
    options.supervisor ?? createSandboxSupervisor({ db, config, driver: createSandboxDriver(config) });
  const clientFactory =
    options.clientFactory ??
    ((endpoint: string, token: string) => new HermesClient({ baseUrl: endpoint, token }));
  const monitorIntervalMs = options.monitorIntervalMs ?? 5_000;
  const staleRunMs = options.staleRunMs ?? 60_000;

  return async (context: TaskHandlerContext): Promise<Record<string, unknown>> => {
    const runId = typeof context.payload.runId === "string" ? context.payload.runId : "";
    if (!runId) throw new AgentError("INVALID_ARGUMENT", "agent.run payload is missing runId");

    const run = await db.agentRun.findFirst({
      where: { id: runId, workspaceId: context.workspaceId }
    });
    if (!run) throw new AgentError("NOT_FOUND", "Agent run not found");
    if (["SUCCEEDED", "FAILED", "CANCELLED", "PAUSED"].includes(run.status)) {
      return { status: run.status, skipped: true };
    }
    if (run.status === "CANCELLING") {
      await db.agentRun.updateMany({
        where: { id: run.id, status: "CANCELLING" },
        data: { status: "CANCELLED", finishedAt: new Date() }
      });
      return { status: "CANCELLED", skipped: true };
    }

    const claimed = await db.agentRun.updateMany({
      where: { id: run.id, status: "QUEUED" },
      data: {
        status: "RUNNING",
        startedAt: new Date(),
        lastHeartbeatAt: new Date(),
        attempt: { increment: 1 }
      }
    });
    if (claimed.count === 0) {
      // Another worker owns it, it was cancelled between read and claim, or a
      // previous worker died. A stale RUNNING run is never replayed: it is
      // paused for explicit recovery.
      const fresh = await db.agentRun.findUnique({ where: { id: run.id } });
      if (fresh?.status === "CANCELLING") {
        await db.agentRun.updateMany({
          where: { id: run.id, status: "CANCELLING" },
          data: { status: "CANCELLED", finishedAt: new Date() }
        });
        return { status: "CANCELLED" };
      }
      if (fresh?.status === "WAITING_APPROVAL") {
        // A worker restart while a run is awaiting approval requeues the task.
        // Resolve it once no pending approval remains (expired/cancelled/
        // decided), otherwise leave it active for the user's decision.
        const pending = await db.agentApproval.count({
          where: { runId: run.id, status: "PENDING", expiresAt: { gt: new Date() } }
        });
        if (pending === 0) {
          await db.agentRun.updateMany({
            where: { id: run.id, status: "WAITING_APPROVAL" },
            data: {
              status: "PAUSED",
              finishedAt: new Date(),
              errorCode: "approval_unavailable",
              errorMessage: "No pending approval remains for this run; explicit recovery is required."
            }
          });
          return { status: "PAUSED", errorCode: "approval_unavailable" };
        }
        return { status: "WAITING_APPROVAL", skipped: true };
      }
      if (fresh?.status === "RUNNING") {
        const last = fresh.lastHeartbeatAt?.getTime() ?? 0;
        if (last === 0 || Date.now() - last > staleRunMs) {
          await db.agentRun.updateMany({
            where: { id: run.id, status: "RUNNING" },
            data: {
              status: "PAUSED",
              finishedAt: new Date(),
              errorCode: "runtime_worker_lost",
              errorMessage: "The worker or runtime stopped without a terminal event; explicit recovery is required."
            }
          });
          return { status: "PAUSED", errorCode: "runtime_worker_lost" };
        }
      }
      return { status: fresh?.status ?? "UNKNOWN", skipped: true };
    }

    const name = await workspaceName(db, run.workspaceId);
    await recordAuditSafe({
      workspaceId: run.workspaceId,
      workspaceName: name,
      actor: { id: run.runAsUserId, name: null },
      action: "AGENT_RUN_STARTED",
      targetType: "AgentRun",
      targetId: run.id,
      metadata: { runtimeVersion: config.hermesVersion }
    });

    let monitor: NodeJS.Timeout | undefined;
    let client: HermesClient | undefined;
    let hermesRunId: string | undefined;
    const streamAbort = new AbortController();
    try {
      const sandbox = await supervisor.ensureSandbox({
        userId: run.runAsUserId,
        agentId: run.agentId
      });
      const activeClient = clientFactory(sandbox.descriptor.endpoint, sandbox.descriptor.token);
      client = activeClient;

      const message = run.inputMessageId
        ? await db.agentMessage.findUnique({ where: { id: run.inputMessageId } })
        : null;
      const contextCard =
        run.request && typeof run.request === "object"
          ? ((run.request as Record<string, unknown>).contextCard as string | undefined)
          : undefined;
      const userContent = message?.content ?? "";
      // Local models sometimes ignore a system-level language directive that is
      // appended after a long platform prompt; repeat it next to the question.
      const languageHint = /[\u0600-\u06FF]/.test(userContent)
        ? "[Language: answer in Persian.]"
        : "";
      const input = [contextCard, languageHint, userContent].filter(Boolean).join("\n\n");

      const created = await client.createRun(
        {
          input,
          sessionId: run.hermesSessionId,
          instructions: buildRunInstructions(message?.content ?? "")
        },
        { idempotencyKey: run.id }
      );
      hermesRunId = created.runId;
      await db.agentRun.update({
        where: { id: run.id },
        data: {
          hermesRunId: created.runId,
          runtimeVersion: config.hermesVersion,
          lastHeartbeatAt: new Date()
        }
      });

      monitor = setInterval(() => {
        void (async () => {
          const current = await db.agentRun.findUnique({
            where: { id: run.id },
            select: { status: true }
          });
          if (current?.status === "CANCELLING") {
            await activeClient.stopRun(created.runId).catch(() => undefined);
            return;
          }
          try {
            const runtime = await activeClient.getRun(created.runId);
            if (TERMINAL_HERMES_STATUSES.has(runtime.status)) {
              // Let the SSE stream persist its terminal frame; if it is already
              // gone, the consumer's reconciliation path handles it.
              return;
            }
            await db.agentRun
              .updateMany({
                where: { id: run.id, status: { in: ["QUEUED", "RUNNING", "WAITING_APPROVAL"] } },
                data: { lastHeartbeatAt: new Date() }
              })
              .catch(() => undefined);
          } catch {
            // The runtime is gone or unreachable. Abort the half-open SSE
            // socket so the worker can persist PAUSED instead of waiting for
            // the full run timeout.
            streamAbort.abort();
          }
        })().catch(() => undefined);
      }, monitorIntervalMs);

      const result = await consumeRunEvents({
        db,
        run,
        hermesRunId: created.runId,
        client: activeClient,
        signal: streamAbort.signal,
        timeoutMs: config.runTimeoutMs
      });

      let finalStatus = result.status;
      let finalOutput = result.output;
      if (finalStatus === "SUCCEEDED" && finalOutput.trim().length === 0) {
        // Defensive invariant: a successful run must have a final answer.
        await db.agentRun.updateMany({
          where: { id: run.id, status: "SUCCEEDED" },
          data: {
            status: "FAILED",
            finishedAt: new Date(),
            errorCode: "empty_final_answer",
            errorMessage: "The runtime completed without an assistant answer."
          }
        });
        finalStatus = "FAILED";
        finalOutput = "";
      }
      const messageStatus: "COMPLETE" | "PARTIAL" | "FAILED" =
        finalStatus === "SUCCEEDED" ? "COMPLETE" : finalOutput ? "PARTIAL" : "FAILED";
      const grounded =
        finalStatus === "SUCCEEDED" && finalOutput
          ? await groundAnswer({
              db,
              runId: run.id,
              workspaceId: run.workspaceId,
              userId: run.runAsUserId,
              output: finalOutput
            })
          : null;
      await persistAssistantMessage({
        db,
        run,
        content: grounded?.text ?? finalOutput,
        status: messageStatus,
        citations: grounded?.citations ?? [],
        contentJson: grounded?.contentJson ?? null
      });
      await context.reportProgress(100, finalStatus);
      await recordAuditSafe({
        workspaceId: run.workspaceId,
        workspaceName: name,
        actor: { id: run.runAsUserId, name: null },
        action:
          finalStatus === "SUCCEEDED"
            ? "AGENT_RUN_COMPLETED"
            : finalStatus === "CANCELLED"
              ? "AGENT_RUN_CANCELLED"
              : "AGENT_RUN_FAILED",
        targetType: "AgentRun",
        targetId: run.id,
        outcome: finalStatus === "SUCCEEDED" ? "SUCCESS" : "FAILURE",
        metadata: { status: finalStatus }
      });
      return { status: finalStatus, interrupted: result.interrupted };
    } catch (error) {
      if (hermesRunId && client) {
        // Stop an execution we can no longer observe. Its outcome is uncertain,
        // so the run is paused rather than retried/replayed.
        await client.stopRun(hermesRunId).catch(() => undefined);
      }
      const fresh = await db.agentRun.findUnique({ where: { id: run.id } });
      if (fresh?.status === "CANCELLING") {
        await db.agentRun.updateMany({
          where: { id: run.id, status: "CANCELLING" },
          data: { status: "CANCELLED", finishedAt: new Date(), lastHeartbeatAt: new Date() }
        });
        await persistAssistantMessage({
          db,
          run,
          content: "",
          status: "FAILED"
        }).catch(() => undefined);
        await recordAuditSafe({
          workspaceId: run.workspaceId,
          workspaceName: name,
          actor: { id: run.runAsUserId, name: null },
          action: "AGENT_RUN_CANCELLED",
          targetType: "AgentRun",
          targetId: run.id,
          outcome: "SUCCESS",
          metadata: { status: "CANCELLED" }
        });
        return { status: "CANCELLED" };
      }
      const unknown =
        hermesRunId !== undefined ||
        (!fresh?.hermesRunId && !(error instanceof HermesApiError) && !(error instanceof AgentError));
      const status = unknown ? "PAUSED" : "FAILED";
      const code =
        error instanceof HermesApiError
          ? error.status === 409
            ? "runtime_session_conflict"
            : "runtime_api_error"
          : error instanceof AgentError
            ? error.code.toLowerCase()
            : unknown
              ? "runtime_unknown"
              : "runtime_failed";
      const message = sanitizeError(error);
      await db.agentRun
        .updateMany({
          where: { id: run.id, status: { in: ["QUEUED", "RUNNING"] } },
          data: {
            status,
            finishedAt: new Date(),
            errorCode: code,
            errorMessage: message
          }
        })
        .catch(() => undefined);
      await persistAssistantMessage({
        db,
        run,
        content: "",
        status: "FAILED"
      }).catch(() => undefined);
      await recordAuditSafe({
        workspaceId: run.workspaceId,
        workspaceName: name,
        actor: { id: run.runAsUserId, name: null },
        action: "AGENT_RUN_FAILED",
        targetType: "AgentRun",
        targetId: run.id,
        outcome: "FAILURE",
        errorCode: code,
        metadata: { status }
      });
      // The run's terminal state is canonical; do not let the worker retry and
      // replay an uncertain Hermes execution.
      return { status, errorCode: code };
    } finally {
      if (monitor) clearInterval(monitor);
    }
  };
}

export const AGENT_HANDLERS: Readonly<Record<string, TaskHandler>> = {
  "agent.run": createAgentRunHandler()
};

export type { AgentRun };
