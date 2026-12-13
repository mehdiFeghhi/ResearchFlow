/**
 * M9-A — ResearchFlow LLM Proxy (OpenAI-compatible).
 *
 * Hermes reaches models only through this endpoint. The proxy authenticates the
 * sandbox service token, resolves the sandbox's single active run, resolves the
 * run Workspace's `LlmConfig`, decrypts the provider key server-side and
 * forwards the request. The workspace key never enters the sandbox, Hermes
 * config, logs or responses.
 */
import type { AgentRun, PrismaClient } from "@prisma/client";
import { resolveLlmConfig } from "../llm-config";
import { safeFetchUrl } from "../safe-fetch-url";
import { AgentError } from "./errors";
import type { AgentConfig } from "./config";
import { redactText, boundedPreview } from "./security";
import { authenticateSandboxRequest, type SandboxIdentity } from "./tool-gateway";
import { createLogger } from "../logging/logger";
import { LOG_EVENTS } from "../logging/types";

const log = createLogger({ category: "AI_AND_LLM", subsystem: "LLM" });

type Db = PrismaClient;

const MAX_MESSAGES = 200;
const MAX_BODY_BYTES = 1_048_576;
const MAX_OUTPUT_TOKENS = 32_000;
const REQUEST_TIMEOUT_MS = 300_000;
const FORBIDDEN_BODY_KEYS = new Set([
  "base_url",
  "baseURL",
  "api_key",
  "apiKey",
  "provider",
  "endpoint",
  "headers",
  "authorization"
]);

const rateBuckets = new Map<string, number[]>();

function checkRateLimit(runId: string, limitPerMinute: number): void {
  const now = Date.now();
  const windowStart = now - 60_000;
  const bucket = (rateBuckets.get(runId) ?? []).filter((at) => at > windowStart);
  if (bucket.length >= limitPerMinute) {
    throw new AgentError("BUDGET_EXCEEDED", "Model request budget exceeded");
  }
  bucket.push(now);
  rateBuckets.set(runId, bucket);
}

export async function resolveActiveRun(input: {
  db: Db;
  identity: SandboxIdentity;
}): Promise<AgentRun> {
  const run = await input.db.agentRun.findFirst({
    where: { agentId: input.identity.agent.id, status: "RUNNING" },
    orderBy: { createdAt: "desc" }
  });
  if (!run || run.runAsUserId !== input.identity.user.id) {
    throw new AgentError("FORBIDDEN", "No active run for this sandbox");
  }
  // A model call is a billable, external side effect. Re-check the canonical
  // Workspace and membership here as well as at the Tool Gateway, so an
  // ARCHIVED workspace or a removed member cannot keep consuming provider
  // budget through an already-created run.
  const [workspace, membership] = await Promise.all([
    input.db.workspace.findUnique({
      where: { id: run.workspaceId },
      select: { status: true, deletedAt: true }
    }),
    input.db.workspaceMembership.findUnique({
      where: {
        workspaceId_userId: { workspaceId: run.workspaceId, userId: run.runAsUserId }
      },
      select: { status: true }
    })
  ]);
  if (!workspace || workspace.status !== "ACTIVE" || workspace.deletedAt !== null) {
    throw new AgentError("FORBIDDEN", "Workspace is not available");
  }
  if (!membership || membership.status !== "ACTIVE") {
    throw new AgentError("FORBIDDEN", "Workspace membership is no longer active");
  }
  return run;
}

function parseBody(raw: unknown): {
  messages: Array<{ role: string; content: unknown }>;
  stream: boolean;
  maxTokens: number | undefined;
  passthrough: Record<string, unknown>;
} {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new AgentError("INVALID_ARGUMENT", "Invalid request body");
  }
  const body = raw as Record<string, unknown>;
  for (const key of Object.keys(body)) {
    if (FORBIDDEN_BODY_KEYS.has(key)) {
      throw new AgentError("INVALID_ARGUMENT", "Provider overrides are not accepted");
    }
  }
  const messages = body.messages;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) {
    throw new AgentError("INVALID_ARGUMENT", "messages must be a non-empty array");
  }
  const normalized: Array<{ role: string; content: unknown }> = [];
  for (const message of messages) {
    if (!message || typeof message !== "object") {
      throw new AgentError("INVALID_ARGUMENT", "Invalid message");
    }
    const record = message as Record<string, unknown>;
    if (typeof record.role !== "string" || record.role.length === 0 || record.role.length > 32) {
      throw new AgentError("INVALID_ARGUMENT", "Invalid message role");
    }
    normalized.push({ role: record.role, content: record.content ?? "" });
  }
  const stream = body.stream === true;
  const maxTokensRaw = body.max_tokens;
  const maxTokens =
    typeof maxTokensRaw === "number" && Number.isFinite(maxTokensRaw)
      ? Math.min(Math.max(1, Math.floor(maxTokensRaw)), MAX_OUTPUT_TOKENS)
      : undefined;
  const passthrough: Record<string, unknown> = {};
  for (const key of ["tools", "tool_choice", "temperature", "top_p", "stop", "response_format", "parallel_tool_calls"]) {
    if (body[key] !== undefined) passthrough[key] = body[key];
  }
  return { messages: normalized, stream, maxTokens, passthrough };
}

export async function handleChatCompletions(input: {
  request: Request;
  db: Db;
  config: AgentConfig;
}): Promise<Response> {
  const authorization = input.request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  if (!match?.[1]) {
    throw new AgentError("UNAUTHENTICATED", "Missing sandbox credential");
  }
  const identity = await authenticateSandboxRequest({
    token: match[1],
    db: input.db,
    config: input.config
  });
  const run = await resolveActiveRun({ db: input.db, identity });
  checkRateLimit(run.id, input.config.llmRequestsPerMinute);

  const contentLength = Number(input.request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    throw new AgentError("INVALID_ARGUMENT", "Request body is too large");
  }
  const raw = await input.request.json().catch(() => null);
  const parsed = parseBody(raw);

  // Tool names (never arguments or content) make model-side tool exposure
  // diagnosable without logging prompts. This is how M9-C verifies that the
  // approved memory/skills toolsets actually reach the model.
  const tools = Array.isArray(parsed.passthrough.tools) ? parsed.passthrough.tools : [];
  const toolNames = tools
    .map((tool) =>
      tool && typeof tool === "object" && "function" in tool
        ? String((tool as { function?: { name?: unknown } }).function?.name ?? "")
        : ""
    )
    .filter((name) => name.length > 0)
    .sort();
  log.debug(LOG_EVENTS.LLM_REQUEST_STARTED, {
    message: "Model request tool exposure",
    userId: run.runAsUserId,
    workspaceId: run.workspaceId,
    resourceType: "AgentRun",
    resourceId: run.id,
    metadata: { toolCount: toolNames.length, toolNames }
  });

  const llm = await resolveLlmConfig(run.workspaceId);
  const body: Record<string, unknown> = {
    ...parsed.passthrough,
    model: llm.model,
    messages: parsed.messages,
    stream: parsed.stream
  };
  if (parsed.maxTokens !== undefined) body.max_tokens = parsed.maxTokens;

  let upstream: Response;
  try {
    const providerUrl = new URL(llm.baseUrl);
    const loopback = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]).has(providerUrl.hostname);
    upstream = await safeFetchUrl(
      `${llm.baseUrl.replace(/\/+$/, "")}/chat/completions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${llm.apiKey}`
        },
        body: JSON.stringify(body)
      },
      {
        redirect: "error",
        timeoutMs: REQUEST_TIMEOUT_MS,
        // HTTPS is mandatory except for an explicitly loopback provider (local
        // test/self-hosted). The destination was approved by
        // `assertLlmDestination` when the key was saved.
        requireHttps: !loopback,
        allowPrivateNetwork: loopback,
        trustedPrivateHosts: loopback ? [providerUrl.hostname] : []
      }
    );
  } catch {
    throw new AgentError("UNAVAILABLE", "Model provider is unreachable");
  }

  if (!upstream.ok) {
    // Drain a bounded amount so the socket can be reused, but never return the
    // provider body: it may contain credentials or prompt fragments.
    await upstream.text().catch(() => "");
    throw new AgentError("UNAVAILABLE", "Model provider rejected the request");
  }

  if (parsed.stream) {
    if (!upstream.body) {
      throw new AgentError("UNAVAILABLE", "Model provider returned no stream");
    }
    return new Response(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no"
      }
    });
  }

  const text = await upstream.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new AgentError("UNAVAILABLE", "Model provider returned an invalid response");
  }
  const usage = (json as { usage?: unknown }).usage;
  if (usage && typeof usage === "object") {
    await input.db.agentRun
      .update({ where: { id: run.id }, data: { usage: boundedPreview(usage, { maxBytes: 4_096 }) ?? {} } })
      .catch(() => undefined);
  }
  return Response.json(json);
}

/** Error text safe to log: never the provider body or the workspace key. */
export function safeProxyError(error: unknown): string {
  if (error instanceof AgentError) return error.message;
  const message = error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : "unknown error";
  return redactText(message, 200);
}
