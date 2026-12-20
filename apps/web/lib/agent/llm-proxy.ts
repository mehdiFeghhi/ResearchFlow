/**
 * ResearchFlow LLM Proxy (OpenAI-compatible).
 *
 * Hermes reaches models only through this endpoint. The proxy authenticates
 * the sandbox service token, resolves the sandbox's single active run, selects
 * a provider connection according to the user's explicit inference policy,
 * decrypts the credential server-side and forwards the request. Keys never
 * enter the sandbox, Hermes config, logs or responses.
 */
import type { AgentRun, PrismaClient } from "@prisma/client";
import { safeFetchUrl } from "../safe-fetch-url";
import { AgentError } from "./errors";
import { readJsonBody } from "../http/request-body";
import { AGENT_LLM_MAX_BYTES } from "../http/body-limits";
import type { AgentConfig } from "./config";
import { redactText, boundedPreview } from "./security";
import { authenticateSandboxRequest, type SandboxIdentity } from "./tool-gateway";
import { createLogger } from "../logging/logger";
import { LOG_EVENTS } from "../logging/types";
import {
  ProviderSelectionError,
  resolveAgentProviderCandidates,
  type ResolvedProviderCandidate
} from "../providers/runtime";
import {
  buildUpstreamHttpRequest,
  normalizeProviderNonStreamResponse,
  transformProviderStream
} from "../providers/adapters";
import {
  captureStreamUsage,
  providerRequestIdFromHeaders,
  recordProviderUsage
} from "../providers/usage";

const log = createLogger({ category: "AI_AND_LLM", subsystem: "LLM" });

type Db = PrismaClient;

const MAX_MESSAGES = 200;
const MAX_OUTPUT_TOKENS = 32_000;
const REQUEST_TIMEOUT_MS = 300_000;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const SUPPORTED_PASSTHROUGH_KEYS = [
  "tools",
  "tool_choice",
  "temperature",
  "top_p",
  "stop",
  "response_format",
  "parallel_tool_calls"
] as const;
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
    where: { agentId: input.identity.agent.id, status: { in: ["RUNNING", "WAITING_APPROVAL"] } },
    orderBy: { createdAt: "desc" }
  });
  if (!run || run.runAsUserId !== input.identity.user.id) {
    throw new AgentError("FORBIDDEN", "No active run for this sandbox");
  }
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

export function parseChatBody(raw: unknown): {
  messages: Array<{
    role: string;
    content: unknown;
    name?: string;
    tool_calls?: unknown[];
    tool_call_id?: string;
  }>;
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
  const normalized: Array<{
    role: string;
    content: unknown;
    name?: string;
    tool_calls?: unknown[];
    tool_call_id?: string;
  }> = [];
  for (const message of messages) {
    if (!message || typeof message !== "object") {
      throw new AgentError("INVALID_ARGUMENT", "Invalid message");
    }
    const record = message as Record<string, unknown>;
    if (typeof record.role !== "string" || record.role.length === 0 || record.role.length > 32) {
      throw new AgentError("INVALID_ARGUMENT", "Invalid message role");
    }
    // Preserve the fields a multi-turn tool conversation needs. Dropping them
    // broke tool calls and changed the cacheable conversation prefix.
    const entry: {
      role: string;
      content: unknown;
      name?: string;
      tool_calls?: unknown[];
      tool_call_id?: string;
    } = { role: record.role, content: record.content ?? "" };
    if (typeof record.name === "string") entry.name = record.name.slice(0, 128);
    if (Array.isArray(record.tool_calls)) entry.tool_calls = record.tool_calls.slice(0, 64);
    if (typeof record.tool_call_id === "string") entry.tool_call_id = record.tool_call_id.slice(0, 128);
    normalized.push(entry);
  }
  const stream = body.stream === true;
  const maxTokensRaw = body.max_tokens;
  const maxTokens =
    typeof maxTokensRaw === "number" && Number.isFinite(maxTokensRaw)
      ? Math.min(Math.max(1, Math.floor(maxTokensRaw)), MAX_OUTPUT_TOKENS)
      : undefined;
  const passthrough: Record<string, unknown> = {};
  for (const key of SUPPORTED_PASSTHROUGH_KEYS) {
    if (body[key] !== undefined) passthrough[key] = body[key];
  }
  return { messages: normalized, stream, maxTokens, passthrough };
}

function loopbackBaseUrl(baseUrl: string): { loopback: boolean; hostname: string } {
  try {
    const parsed = new URL(baseUrl);
    const hostname = parsed.hostname.toLowerCase();
    return { loopback: LOOPBACK_HOSTS.has(hostname), hostname: parsed.hostname };
  } catch {
    return { loopback: false, hostname: "" };
  }
}

async function callProvider(input: {
  candidate: ResolvedProviderCandidate;
  baseBody: Record<string, unknown>;
  sessionKey: string;
  stream: boolean;
}): Promise<Response> {
  const request = buildUpstreamHttpRequest(input);
  const { loopback, hostname } = loopbackBaseUrl(input.candidate.baseUrl);
  const url = new URL(request.url);
  const httpLoopback = loopback && url.protocol === "http:";
  return safeFetchUrl(
    request.url,
    {
      method: "POST",
      headers: request.headers,
      body: JSON.stringify(request.body)
    },
    {
      redirect: "error",
      timeoutMs: REQUEST_TIMEOUT_MS,
      requireHttps: !httpLoopback,
      allowPrivateNetwork: loopback,
      trustedPrivateHosts: loopback && hostname ? [hostname] : []
    }
  );
}

async function selectCandidates(input: {
  db: Db;
  run: AgentRun;
}): Promise<{ candidates: ResolvedProviderCandidate[]; sessionKey: string; policy: string }> {
  try {
    return await resolveAgentProviderCandidates({
      db: input.db,
      workspaceId: input.run.workspaceId,
      userId: input.run.runAsUserId,
      conversationId: input.run.conversationId,
      runId: input.run.id,
      agentId: input.run.agentId,
      sessionSeed: input.run.hermesSessionId || input.run.conversationId
    });
  } catch (error) {
    if (error instanceof ProviderSelectionError) {
      log.warn(LOG_EVENTS.LLM_FALLBACK_BLOCKED, {
        message: "No eligible provider for the selected inference policy",
        userId: input.run.runAsUserId,
        workspaceId: input.run.workspaceId,
        metadata: { code: error.code }
      });
      throw new AgentError("UNAVAILABLE", error.message);
    }
    throw error;
  }
}

export async function handleChatCompletions(input: {
  request: Request;
  db: Db;
  config: AgentConfig;
}): Promise<Response> {
  const startedAt = Date.now();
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

  const body = await readJsonBody(input.request, { maxBytes: AGENT_LLM_MAX_BYTES });
  if (!body.ok) {
    if (body.status === 413) {
      throw new AgentError("PAYLOAD_TOO_LARGE", "Request body is too large");
    }
    throw new AgentError("INVALID_ARGUMENT", "Invalid request body");
  }
  const parsed = parseChatBody(body.value);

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

  const selection = await selectCandidates({ db: input.db, run });
  let lastError: AgentError | null = null;
  for (let index = 0; index < selection.candidates.length; index += 1) {
    const candidate = selection.candidates[index]!;
    if (index > 0) {
      log.warn(LOG_EVENTS.LLM_FALLBACK_USED, {
        message: "Explicit provider fallback selected after primary failure",
        userId: run.runAsUserId,
        workspaceId: run.workspaceId,
        resourceType: "AgentRun",
        resourceId: run.id,
        metadata: {
          policy: selection.policy,
          provider: candidate.provider,
          source: candidate.source
        }
      });
    }
    log.debug(LOG_EVENTS.LLM_PROVIDER_SELECTED, {
      message: "Agent provider selected",
      userId: run.runAsUserId,
      workspaceId: run.workspaceId,
      resourceType: "AgentRun",
      resourceId: run.id,
      metadata: {
        policy: selection.policy,
        provider: candidate.provider,
        source: candidate.source,
        providerHost: loopbackBaseUrl(candidate.baseUrl).hostname || "invalid-endpoint"
      }
    });

    const baseBody: Record<string, unknown> = {
      ...parsed.passthrough,
      model: candidate.model,
      messages: parsed.messages,
      stream: parsed.stream
    };
    if (parsed.maxTokens !== undefined) baseBody.max_tokens = parsed.maxTokens;

    let upstream: Response;
    try {
      upstream = await callProvider({
        candidate,
        baseBody,
        sessionKey: selection.sessionKey,
        stream: parsed.stream
      });
    } catch (error) {
      const unavailable = new AgentError("UNAVAILABLE", "Model provider is unreachable");
      log.warn(LOG_EVENTS.LLM_REQUEST_FAILED, {
        message: "Model provider request failed",
        userId: run.runAsUserId,
        workspaceId: run.workspaceId,
        resourceType: "AgentRun",
        resourceId: run.id,
        metadata: { provider: candidate.provider, source: candidate.source, reason: "unreachable" }
      });
      lastError = unavailable;
      if (index < selection.candidates.length - 1) continue;
      throw unavailable;
    }

    if (!upstream.ok) {
      // Drain a bounded amount so the socket can be reused, but never return
      // the provider body: it may contain credentials or prompt fragments.
      await upstream.text().catch(() => "");
      log.warn(LOG_EVENTS.LLM_REQUEST_FAILED, {
        message: "Model provider rejected the request",
        userId: run.runAsUserId,
        workspaceId: run.workspaceId,
        resourceType: "AgentRun",
        resourceId: run.id,
        metadata: { provider: candidate.provider, source: candidate.source, status: upstream.status }
      });
      lastError = new AgentError("UNAVAILABLE", "Model provider rejected the request");
      if (index < selection.candidates.length - 1) continue;
      throw lastError;
    }

    const providerRequestId = providerRequestIdFromHeaders(upstream.headers);

    if (parsed.stream) {
      if (!upstream.body) {
        throw new AgentError("UNAVAILABLE", "Model provider returned no stream");
      }
      const recordedRun = run;
      const onUsage = async (usage: unknown) => {
        await recordProviderUsage({
          db: input.db,
          run: recordedRun,
          candidate,
          rawUsage: usage,
          streaming: true,
          startedAt,
          providerRequestId
        });
      };
      const body =
        transformProviderStream({ candidate, source: upstream.body, onUsage }) ??
        captureStreamUsage(upstream.body, onUsage);
      return new Response(body, {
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
    const normalizedResponse = normalizeProviderNonStreamResponse({ candidate, json });
    const usage = normalizedResponse.usage;
    if (usage && typeof usage === "object") {
      await recordProviderUsage({
        db: input.db,
        run,
        candidate,
        rawUsage: usage,
        streaming: false,
        startedAt,
        providerRequestId
      });
      await input.db.agentRun
        .update({ where: { id: run.id }, data: { usage: boundedPreview(usage, { maxBytes: 4_096 }) ?? {} } })
        .catch(() => undefined);
    }
    return Response.json(normalizedResponse.json);
  }
  throw lastError ?? new AgentError("UNAVAILABLE", "No model provider is available");
}

/** Error text safe to log: never the provider body or the provider key. */
export function safeProxyError(error: unknown): string {
  if (error instanceof AgentError) return error.message;
  const message = error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : "unknown error";
  return redactText(message, 200);
}
