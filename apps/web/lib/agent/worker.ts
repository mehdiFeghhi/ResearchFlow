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
import { AgentError } from "./errors";
import { HermesApiError, HermesClient } from "./hermes/client";
import { createSandboxSupervisor, type SandboxSupervisor } from "./sandbox/supervisor";
import { createSandboxDriver } from "./sandbox/driver";

type Db = PrismaClient;

export type AgentRunHandlerOptions = {
  db?: Db;
  config?: AgentConfig;
  supervisor?: SandboxSupervisor;
  clientFactory?: (endpoint: string, token: string) => HermesClient;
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
      // Another worker owns it, or it was cancelled between read and claim.
      const fresh = await db.agentRun.findUnique({ where: { id: run.id } });
      if (fresh?.status === "CANCELLING") {
        await db.agentRun.updateMany({
          where: { id: run.id, status: "CANCELLING" },
          data: { status: "CANCELLED", finishedAt: new Date() }
        });
        return { status: "CANCELLED" };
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
    try {
      const sandbox = await supervisor.ensureSandbox({
        userId: run.runAsUserId,
        agentId: run.agentId
      });
      const client = clientFactory(sandbox.descriptor.endpoint, sandbox.descriptor.token);

      const message = run.inputMessageId
        ? await db.agentMessage.findUnique({ where: { id: run.inputMessageId } })
        : null;
      const contextCard =
        run.request && typeof run.request === "object"
          ? ((run.request as Record<string, unknown>).contextCard as string | undefined)
          : undefined;
      const input = [contextCard, message?.content ?? ""].filter(Boolean).join("\n\n");

      const created = await client.createRun(
        {
          input,
          sessionId: run.hermesSessionId,
          instructions: buildRunInstructions()
        },
        { idempotencyKey: run.id }
      );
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
            await client.stopRun(created.runId).catch(() => undefined);
          }
        })();
      }, 2_000);

      const result = await consumeRunEvents({
        db,
        run,
        hermesRunId: created.runId,
        client,
        timeoutMs: config.runTimeoutMs
      });

      const messageStatus: "COMPLETE" | "PARTIAL" | "FAILED" =
        result.status === "SUCCEEDED" ? "COMPLETE" : result.output ? "PARTIAL" : "FAILED";
      await persistAssistantMessage({
        db,
        run,
        content: result.output,
        status: messageStatus
      });
      await context.reportProgress(100, result.status);
      await recordAuditSafe({
        workspaceId: run.workspaceId,
        workspaceName: name,
        actor: { id: run.runAsUserId, name: null },
        action:
          result.status === "SUCCEEDED"
            ? "AGENT_RUN_COMPLETED"
            : result.status === "CANCELLED"
              ? "AGENT_RUN_CANCELLED"
              : "AGENT_RUN_FAILED",
        targetType: "AgentRun",
        targetId: run.id,
        outcome: result.status === "SUCCEEDED" ? "SUCCESS" : "FAILURE",
        metadata: { status: result.status }
      });
      return { status: result.status, interrupted: result.interrupted };
    } catch (error) {
      const fresh = await db.agentRun.findUnique({ where: { id: run.id } });
      const unknown =
        !fresh?.hermesRunId &&
        !(error instanceof HermesApiError) &&
        !(error instanceof AgentError);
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
          where: { id: run.id, status: { in: ["QUEUED", "RUNNING", "CANCELLING"] } },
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
