/**
 * M9-A — ResearchFlow Tool Gateway.
 *
 * The only path from a Hermes sandbox to ResearchFlow data. It authenticates
 * the sandbox service token, resolves the Hermes `session_id` to an active
 * canonical run, revalidates Workspace membership, rejects model-supplied
 * identity, enforces the tool allowlist and bounds, and records both the
 * tool-call trace and an audit event.
 */
import type { Agent, AgentConversation, AgentRun, AgentSandbox, Prisma, PrismaClient, WorkspaceMembership } from "@prisma/client";
import { recordAuditSafe } from "../audit";
import { sanitizeError } from "../background/sanitize";
import type { AgentConfig } from "./config";
import { AgentError } from "./errors";
import {
  assertNoIdentityFields,
  boundToolResult,
  boundedPreview,
  hashPayload,
  redactText,
  verifySandboxToken
} from "./security";
import { getAgentTool } from "./tools/registry";
import {
  isExternalResearchTool,
  reserveExternalResearchCall
} from "./tools/external-budget";
import {
  actionPermissionAllows,
  getAgentActionPolicy,
  mayExecuteAutomatically,
  requiresApproval
} from "./actions/policy";
import { stageApproval } from "./actions/approvals";

const ACTIVE_RUN_STATUSES = ["QUEUED", "RUNNING", "CANCELLING", "WAITING_APPROVAL"] as const;

type Db = PrismaClient;

export type SandboxIdentity = {
  sandbox: AgentSandbox;
  agent: Agent;
  user: { id: string; name: string | null };
};

export async function authenticateSandboxRequest(input: {
  token: string;
  db: Db;
  config: AgentConfig;
}): Promise<SandboxIdentity> {
  const sandboxId = verifySandboxToken(input.token, input.config.internalSecret);
  if (!sandboxId) {
    throw new AgentError("UNAUTHENTICATED", "Invalid sandbox credential");
  }
  const sandbox = await input.db.agentSandbox.findUnique({
    where: { id: sandboxId },
    include: { agent: true, user: { select: { id: true, name: true } } }
  });
  if (!sandbox) {
    throw new AgentError("UNAUTHENTICATED", "Unknown sandbox");
  }
  if (sandbox.status !== "READY") {
    throw new AgentError("FORBIDDEN", "Sandbox is not ready");
  }
  return { sandbox, agent: sandbox.agent, user: sandbox.user };
}

export type ResolvedToolContext = {
  identity: SandboxIdentity;
  run: AgentRun;
  conversation: AgentConversation;
  workspace: { id: string; name: string; status: string; deletedAt: Date | null };
  membership: WorkspaceMembership;
};

export async function resolveRunForSession(input: {
  db: Db;
  identity: SandboxIdentity;
  sessionId: string;
}): Promise<ResolvedToolContext> {
  if (!input.sessionId || input.sessionId.length > 128) {
    throw new AgentError("INVALID_ARGUMENT", "Invalid session");
  }
  const conversation = await input.db.agentConversation.findUnique({
    where: { hermesSessionId: input.sessionId }
  });
  if (
    !conversation ||
    conversation.agentId !== input.identity.agent.id ||
    conversation.userId !== input.identity.user.id ||
    conversation.status !== "ACTIVE"
  ) {
    throw new AgentError("NOT_FOUND", "Session not found");
  }
  const run = await input.db.agentRun.findFirst({
    where: {
      conversationId: conversation.id,
      agentId: input.identity.agent.id,
      runAsUserId: input.identity.user.id,
      status: { in: [...ACTIVE_RUN_STATUSES] }
    },
    orderBy: { createdAt: "desc" }
  });
  if (!run) {
    throw new AgentError("NOT_FOUND", "No active run for this session");
  }
  const workspace = await input.db.workspace.findUnique({
    where: { id: run.workspaceId },
    select: { id: true, name: true, status: true, deletedAt: true }
  });
  if (!workspace || workspace.status !== "ACTIVE" || workspace.deletedAt !== null) {
    throw new AgentError("FORBIDDEN", "Workspace is not available");
  }
  const membership = await input.db.workspaceMembership.findUnique({
    where: { workspaceId_userId: { workspaceId: run.workspaceId, userId: run.runAsUserId } }
  });
  if (!membership || membership.status !== "ACTIVE") {
    throw new AgentError("FORBIDDEN", "Workspace membership is no longer active");
  }
  return { identity: input.identity, run, conversation, workspace, membership };
}

async function deny(input: {
  db: Db;
  identity: SandboxIdentity;
  toolName: string;
  reason: string;
  run?: AgentRun | undefined;
  workspaceId?: string | undefined;
  workspaceName?: string | undefined;
}): Promise<void> {
  if (input.run) {
    await input.db.agentToolCall
      .create({
        data: {
          runId: input.run.id,
          toolName: input.toolName.slice(0, 100),
          status: "DENIED",
          authorization: "DENIED",
          errorCode: input.reason.slice(0, 80)
        }
      })
      .catch(() => undefined);
  }
  await recordAuditSafe({
    workspaceId: input.workspaceId ?? null,
    workspaceName: input.workspaceName ?? "ResearchFlow Agent",
    actor: { id: input.identity.user.id, name: input.identity.user.name },
    action: "AGENT_TOOL_DENIED",
    targetType: "AgentTool",
    targetId: input.run?.id ?? input.toolName,
    outcome: "DENIED",
    errorCode: input.reason.slice(0, 80),
    metadata: { tool: input.toolName.slice(0, 100), reason: input.reason.slice(0, 120) }
  });
}

function errorCodeOf(error: unknown, fallback: string): string {
  return error instanceof AgentError ? error.code : fallback;
}

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  message: string,
  controller: AbortController
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<T>((_resolve, reject) => {
    timer = setTimeout(() => {
      // Abort the actual operation, not only the wrapper promise. External
      // clients forward this signal to the service and then to SearXNG/fetch.
      controller.abort();
      reject(new AgentError("UNAVAILABLE", message));
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export type ToolGatewayResult = {
  ok: true;
  data: unknown;
  truncated: boolean;
  replayed: boolean;
  toolCallId: string;
  usage: { resultBytes: number };
};

export async function executeToolCall(input: {
  db: Db;
  config: AgentConfig;
  identity: SandboxIdentity;
  sessionId: string;
  toolName: string;
  args: Record<string, unknown>;
  requestId?: string | undefined;
  hermesToolCallId?: string | undefined;
  /** Aborted when the sandbox HTTP client disconnects. */
  signal?: AbortSignal | undefined;
}): Promise<ToolGatewayResult> {
  const manifest = getAgentTool(input.toolName);
  if (!manifest) {
    await deny({
      db: input.db,
      identity: input.identity,
      toolName: input.toolName,
      reason: "unknown_tool"
    });
    throw new AgentError("NOT_FOUND", "Unknown tool");
  }

  const context = await resolveRunForSession({
    db: input.db,
    identity: input.identity,
    sessionId: input.sessionId
  }).catch(async (error: unknown) => {
    await deny({
      db: input.db,
      identity: input.identity,
      toolName: input.toolName,
      reason: errorCodeOf(error, "context_denied")
    });
    throw error;
  });

  if (context.run.status === "CANCELLING") {
    await deny({
      db: input.db,
      identity: input.identity,
      toolName: input.toolName,
      reason: "run_cancelling",
      run: context.run,
      workspaceId: context.workspace.id,
      workspaceName: context.workspace.name
    });
    throw new AgentError("CONFLICT", "Run is cancelling");
  }

  try {
    assertNoIdentityFields(input.args);
  } catch (error) {
    await deny({
      db: input.db,
      identity: input.identity,
      toolName: input.toolName,
      reason: "identity_field",
      run: context.run,
      workspaceId: context.workspace.id,
      workspaceName: context.workspace.name
    });
    throw new AgentError("INVALID_ARGUMENT", error instanceof Error ? error.message : "Invalid arguments");
  }

  const parsed = manifest.inputSchema.safeParse(input.args);
  if (!parsed.success) {
    await deny({
      db: input.db,
      identity: input.identity,
      toolName: input.toolName,
      reason: "invalid_arguments",
      run: context.run,
      workspaceId: context.workspace.id,
      workspaceName: context.workspace.name
    });
    throw new AgentError("INVALID_ARGUMENT", "Tool arguments are invalid");
  }

  const policy = getAgentActionPolicy(manifest.name);
  if (!policy) {
    await deny({
      db: input.db,
      identity: input.identity,
      toolName: input.toolName,
      reason: "unsupported_action",
      run: context.run,
      workspaceId: context.workspace.id,
      workspaceName: context.workspace.name
    });
    throw new AgentError("FORBIDDEN", "This action is not supported");
  }
  if (manifest.sideEffect === "READ" && policy.category !== "READ") {
    await deny({
      db: input.db,
      identity: input.identity,
      toolName: input.toolName,
      reason: "policy_mismatch",
      run: context.run,
      workspaceId: context.workspace.id,
      workspaceName: context.workspace.name
    });
    throw new AgentError("FORBIDDEN", "Tool policy is not consistent");
  }
  if (manifest.sideEffect !== "READ") {
    if (!actionPermissionAllows(policy.permission, context.membership.role as "owner" | "admin" | "member")) {
      await deny({
        db: input.db,
        identity: input.identity,
        toolName: input.toolName,
        reason: "permission_denied",
        run: context.run,
        workspaceId: context.workspace.id,
        workspaceName: context.workspace.name
      });
      throw new AgentError("FORBIDDEN", "You are not allowed to perform this action");
    }
    if (
      (requiresApproval(policy) && manifest.sideEffect !== "SENSITIVE") ||
      (mayExecuteAutomatically(policy) && manifest.sideEffect !== "WRITE")
    ) {
      await deny({
        db: input.db,
        identity: input.identity,
        toolName: input.toolName,
        reason: "policy_mismatch",
        run: context.run,
        workspaceId: context.workspace.id,
        workspaceName: context.workspace.name
      });
      throw new AgentError("FORBIDDEN", "Tool policy is not consistent");
    }
    if (!requiresApproval(policy) && !mayExecuteAutomatically(policy)) {
      await deny({
        db: input.db,
        identity: input.identity,
        toolName: input.toolName,
        reason: "mutation_not_authorized",
        run: context.run,
        workspaceId: context.workspace.id,
        workspaceName: context.workspace.name
      });
      throw new AgentError("FORBIDDEN", "This mutation is not authorized");
    }
  }

  const used = await input.db.agentToolCall.count({ where: { runId: context.run.id } });
  if (used >= input.config.maxToolCalls) {
    await deny({
      db: input.db,
      identity: input.identity,
      toolName: input.toolName,
      reason: "tool_budget_exceeded",
      run: context.run,
      workspaceId: context.workspace.id,
      workspaceName: context.workspace.name
    });
    throw new AgentError("BUDGET_EXCEEDED", "Tool-call budget exceeded");
  }

  const inputHash = hashPayload(parsed.data);
  const idempotencyKey = (input.requestId ?? `${input.toolName}:${inputHash}`).slice(0, 200);
  const hermesToolCallId = input.hermesToolCallId?.slice(0, 200) ?? null;

  // Hermes emits tool.started before the plugin executes, so the event bridge
  // may have already created the projection row. Adopt it instead of creating a
  // second AgentToolCall for the same Hermes tool call.
  const normalized = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, "");
  const projected = hermesToolCallId
    ? await input.db.agentToolCall.findFirst({
        where: { runId: context.run.id, hermesToolCallId }
      })
    : null;
  // If the plugin did not receive Hermes' tool_call_id, adopt the event
  // projection row instead of creating a second record for the same call.
  const unattributed = projected
    ? null
    : (
        await input.db.agentToolCall.findMany({
          where: {
            runId: context.run.id,
            authorization: null,
            hermesToolCallId: { not: null },
            status: { in: ["RUNNING", "SUCCEEDED"] }
          },
          orderBy: { createdAt: "desc" },
          take: 10
        })
      ).find((row) => normalized(row.toolName) === normalized(manifest.name)) ?? null;
  const existing =
    projected ??
    unattributed ??
    (await input.db.agentToolCall.findFirst({
      where: { runId: context.run.id, idempotencyKey }
    }));
  if (existing && existing.status === "SUCCEEDED" && existing.authorization === "ALLOWED") {
    return {
      ok: true,
      data: existing.outputPreview,
      truncated: false,
      replayed: true,
      toolCallId: existing.id,
      usage: { resultBytes: existing.resultBytes ?? 0 }
    };
  }

  const external = isExternalResearchTool(manifest.name);
  let toolCall = existing;
  if (external) {
    const preview = boundedPreview(parsed.data);
    const maxResultBytes = Math.min(manifest.maxResultBytes, input.config.toolMaxResultBytes);
    try {
      toolCall = await reserveExternalResearchCall({
        db: input.db,
        runId: context.run.id,
        workspaceId: context.workspace.id,
        toolName: manifest.name as "research.external_search" | "research.external_fetch",
        toolVersion: manifest.version,
        idempotencyKey,
        inputHash,
        hermesToolCallId,
        gatewayRequestId: input.requestId ? input.requestId.slice(0, 200) : null,
        inputPreview: preview,
        maxResultBytes,
        limits: {
          maxSearchCalls: input.config.externalSearchMaxPerRun,
          maxFetchCalls: input.config.externalFetchMaxPerRun,
          maxTotalBytes: input.config.externalMaxTotalBytes,
          maxConcurrency: input.config.externalMaxConcurrency,
          maxToolCalls: input.config.maxToolCalls
        }
      });
    } catch (error) {
      await deny({
        db: input.db,
        identity: input.identity,
        toolName: input.toolName,
        reason:
          error instanceof AgentError && error.code === "FORBIDDEN"
            ? "consent_required"
            : errorCodeOf(error, "external_budget"),
        run: context.run,
        workspaceId: context.workspace.id,
        workspaceName: context.workspace.name
      });
      throw error instanceof AgentError
        ? error
        : new AgentError("UNAVAILABLE", "External research budget could not be reserved");
    }
  } else if (toolCall) {
    const preview = boundedPreview(parsed.data);
    toolCall = await input.db.agentToolCall.update({
      where: { id: toolCall.id },
      data: {
        toolName: manifest.name,
        toolVersion: manifest.version,
        status: "RUNNING",
        authorization: "ALLOWED",
        inputHash,
        idempotencyKey,
        ...(preview !== null ? { inputPreview: preview } : {}),
        ...(hermesToolCallId ? { hermesToolCallId } : {}),
        ...(input.requestId ? { gatewayRequestId: input.requestId.slice(0, 200) } : {})
      }
    });
  } else {
    const create: Prisma.AgentToolCallUncheckedCreateInput = {
      runId: context.run.id,
      toolName: manifest.name,
      toolVersion: manifest.version,
      status: "RUNNING",
      authorization: "ALLOWED",
      inputHash,
      idempotencyKey
    };
    if (hermesToolCallId) create.hermesToolCallId = hermesToolCallId;
    const preview = boundedPreview(parsed.data);
    if (preview !== null) create.inputPreview = preview;
    if (input.requestId) create.gatewayRequestId = input.requestId.slice(0, 200);
    try {
      toolCall = await input.db.agentToolCall.create({ data: create });
    } catch (error) {
      if (typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002") {
        toolCall = await input.db.agentToolCall.findFirst({
          where: { runId: context.run.id, idempotencyKey }
        });
      }
      if (!toolCall) throw error;
    }
  }

  if (!toolCall) throw new Error("Tool call was not recorded");

  if (requiresApproval(policy)) {
    const startedAt = Date.now();
    try {
      const staged = await stageApproval({
        db: input.db,
        config: input.config,
        run: context.run,
        conversation: context.conversation,
        workspace: context.workspace,
        membership: context.membership,
        toolCallId: toolCall.id,
        manifest,
        args: parsed.data
      });
      const data = {
        status: "approval_required",
        approvalId: staged.approval.id,
        artifactId: staged.artifact.id,
        tool: manifest.name,
        target: staged.payload.target,
        consequences: staged.payload.consequences,
        expiresAt: staged.approval.expiresAt.toISOString(),
        replayed: staged.replayed,
        message:
          "The action was staged for explicit user approval. It has not been executed. Tell the user what is waiting for approval and do not claim it succeeded."
      };
      const maxBytes = Math.min(manifest.maxResultBytes, input.config.toolMaxResultBytes);
      const bounded = boundToolResult(data, maxBytes);
      await input.db.agentToolCall.update({
        where: { id: toolCall.id },
        data: {
          status: "SUCCEEDED",
          outputPreview: bounded.value,
          resultBytes: bounded.bytes,
          latencyMs: Date.now() - startedAt
        }
      });
      return {
        ok: true,
        data: bounded.value,
        truncated: false,
        replayed: staged.replayed,
        toolCallId: toolCall.id,
        usage: { resultBytes: bounded.bytes }
      };
    } catch (error) {
      const message = error instanceof AgentError ? error.message : sanitizeError(error);
      await input.db.agentToolCall
        .update({
          where: { id: toolCall.id },
          data: {
            status: "FAILED",
            errorCode: errorCodeOf(error, "APPROVAL_FAILED"),
            latencyMs: Date.now() - startedAt
          }
        })
        .catch(() => undefined);
      await recordAuditSafe({
        workspaceId: context.workspace.id,
        workspaceName: context.workspace.name,
        actor: { id: context.identity.user.id, name: context.identity.user.name },
        action: "AGENT_TOOL_CALLED",
        targetType: "AgentToolCall",
        targetId: toolCall.id,
        outcome: "FAILURE",
        errorCode: errorCodeOf(error, "APPROVAL_FAILED"),
        metadata: { tool: manifest.name, runId: context.run.id, error: redactText(message, 160) }
      });
      throw error instanceof AgentError
        ? error
        : new AgentError("UNAVAILABLE", "The approval could not be staged");
    }
  }

  const executionController = new AbortController();
  const forwardAbort = (): void => executionController.abort();
  if (input.signal) {
    if (input.signal.aborted) executionController.abort();
    else input.signal.addEventListener("abort", forwardAbort, { once: true });
  }

  // External operations can outlive a Hermes step if the runtime is cancelled
  // or a Workspace admin revokes consent. Poll the canonical run/consent state
  // and abort the actual client call. Other tools keep their existing timeout
  // behaviour and do not pay this query cost.
  let externalWatcher: NodeJS.Timeout | undefined;
  if (external) {
    let checking = false;
    externalWatcher = setInterval(() => {
      if (checking) return;
      checking = true;
      void (async () => {
        const [current, settings] = await Promise.all([
          input.db.agentRun.findUnique({
            where: { id: context.run.id },
            select: { status: true }
          }),
          input.db.workspaceAgentSettings.findUnique({
            where: { workspaceId: context.workspace.id },
            select: { externalResearchEnabled: true }
          })
        ]);
        if (
          current?.status === "CANCELLING" ||
          current?.status === "CANCELLED" ||
          settings?.externalResearchEnabled !== true
        ) {
          executionController.abort();
        }
      })()
        .catch(() => undefined)
        .finally(() => {
          checking = false;
        });
    }, 500);
    externalWatcher.unref?.();
  }

  const startedAt = Date.now();
  try {
    if (executionController.signal.aborted) {
      throw new AgentError("CONFLICT", "The external research operation was cancelled");
    }
    const result = await withTimeout(
      manifest.execute(
        {
          run: context.run,
          conversation: context.conversation,
          db: input.db,
          workspaceId: context.workspace.id,
          workspaceName: context.workspace.name,
          userId: context.identity.user.id,
          userRole: context.membership.role as "owner" | "admin" | "member",
          membershipId: context.membership.id,
          remainingToolCalls: Math.max(0, input.config.maxToolCalls - used),
          research: {
            maxEvidence: input.config.maxEvidence,
            maxEvidencePerSearch: input.config.maxEvidencePerSearch,
            maxContextChunks: input.config.maxContextChunks,
            excerptChars: input.config.evidenceExcerptChars,
            maxRetrievalOps: input.config.maxRetrievalOps
          },
          externalResearch: {
            maxSearchCalls: input.config.externalSearchMaxPerRun,
            maxFetchCalls: input.config.externalFetchMaxPerRun,
            maxResultsPerSearch: input.config.externalMaxResultsPerSearch,
            maxTotalBytes: input.config.externalMaxTotalBytes,
            pageMaxBytes: input.config.externalPageMaxBytes,
            maxFetchTextChars: input.config.externalMaxFetchTextChars,
            searchTimeoutMs: input.config.externalSearchTimeoutMs,
            fetchTimeoutMs: input.config.externalFetchTimeoutMs,
            totalTimeoutMs: input.config.externalTotalTimeoutMs,
            maxConcurrency: input.config.externalMaxConcurrency
          },
          signal: executionController.signal
        },
        parsed.data
      ),
      Math.min(manifest.timeoutMs, input.config.toolTimeoutMs),
      "Tool execution timed out",
      executionController
    );
    const maxBytes = Math.min(manifest.maxResultBytes, input.config.toolMaxResultBytes);
    const originalBytes = Buffer.byteLength(JSON.stringify(result ?? null), "utf8");
    const bounded = boundToolResult(result, maxBytes);
    await input.db.agentToolCall.update({
      where: { id: toolCall.id },
      data: {
        status: "SUCCEEDED",
        outputPreview: bounded.value,
        resultBytes: bounded.bytes,
        latencyMs: Date.now() - startedAt
      }
    });
    await recordAuditSafe({
      workspaceId: context.workspace.id,
      workspaceName: context.workspace.name,
      actor: { id: context.identity.user.id, name: context.identity.user.name },
      action: "AGENT_TOOL_CALLED",
      targetType: "AgentToolCall",
      targetId: toolCall.id,
      metadata: {
        tool: manifest.name,
        runId: context.run.id,
        resultBytes: bounded.bytes,
        latencyMs: Date.now() - startedAt
      }
    });
    return {
      ok: true,
      data: bounded.value,
      truncated: originalBytes > maxBytes,
      replayed: false,
      toolCallId: toolCall.id,
      usage: { resultBytes: bounded.bytes }
    };
  } catch (error) {
    const message = error instanceof AgentError ? error.message : sanitizeError(error);
    await input.db.agentToolCall
      .update({
        where: { id: toolCall.id },
        data: {
          status: "FAILED",
          errorCode: errorCodeOf(error, "TOOL_FAILED"),
          latencyMs: Date.now() - startedAt,
          // Release the conservative external byte reservation on failure.
          ...(external ? { resultBytes: 0 } : {})
        }
      })
      .catch(() => undefined);
    await recordAuditSafe({
      workspaceId: context.workspace.id,
      workspaceName: context.workspace.name,
      actor: { id: context.identity.user.id, name: context.identity.user.name },
      action: "AGENT_TOOL_CALLED",
      targetType: "AgentToolCall",
      targetId: toolCall.id,
      outcome: "FAILURE",
      errorCode: errorCodeOf(error, "TOOL_FAILED"),
      metadata: { tool: manifest.name, runId: context.run.id, error: redactText(message, 160) }
    });
    throw error instanceof AgentError
      ? error
      : new AgentError("UNAVAILABLE", "Tool execution failed");
  } finally {
    if (externalWatcher) clearInterval(externalWatcher);
    input.signal?.removeEventListener("abort", forwardAbort);
  }
}
