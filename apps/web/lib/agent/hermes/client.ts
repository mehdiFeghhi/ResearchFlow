/**
 * M9-A — typed client for the internal Hermes Runs API.
 *
 * Only the documented v1.0.0 endpoints are used. The client never invents
 * request/response fields and never logs credentials or prompts.
 */
import { parseSseStream } from "./sse";
import {
  TERMINAL_HERMES_EVENTS,
  type CreateRunInput,
  type HermesRun,
  type HermesRunEvent,
  type HermesRunStatus,
  type HermesUsage
} from "./types";

export class HermesApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "HermesApiError";
    this.status = status;
    this.code = code;
  }
}

export type HermesClientOptions = {
  baseUrl: string;
  token: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

const DEFAULT_TIMEOUT_MS = 30_000;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function assertSafeBaseUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Hermes base URL is not a valid URL");
  }
  if (url.username || url.password) {
    throw new Error("Hermes base URL must not contain credentials");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Hermes base URL must use http or https");
  }
  if (url.protocol === "http:" && !LOOPBACK_HOSTS.has(url.hostname)) {
    // Private-network http is allowed only when explicitly loopback; anything
    // else must be TLS so a service token never crosses the network in clear.
    throw new Error("Hermes base URL must use https unless it is loopback");
  }
  const base = `${url.origin}${url.pathname}`.replace(/\/+$/, "");
  return base;
}

function numberOrUndefined(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function stringOrUndefined(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function mapRun(raw: Record<string, unknown>): HermesRun {
  const usageRaw = (raw.usage ?? {}) as Record<string, unknown>;
  const usage: HermesUsage = {};
  const input = numberOrUndefined(usageRaw.input_tokens);
  if (input !== undefined) usage.input_tokens = input;
  const output = numberOrUndefined(usageRaw.output_tokens);
  if (output !== undefined) usage.output_tokens = output;
  const total = numberOrUndefined(usageRaw.total_tokens);
  if (total !== undefined) usage.total_tokens = total;
  const cacheRead = numberOrUndefined(usageRaw.cache_read_tokens);
  if (cacheRead !== undefined) usage.cache_read_tokens = cacheRead;
  const cacheWrite = numberOrUndefined(usageRaw.cache_write_tokens);
  if (cacheWrite !== undefined) usage.cache_write_tokens = cacheWrite;

  const run: HermesRun = {
    runId: String(raw.run_id ?? ""),
    status: String(raw.status ?? "unknown") as HermesRunStatus,
    raw
  };
  const sessionId = stringOrUndefined(raw.session_id);
  if (sessionId) run.sessionId = sessionId;
  if (raw.output !== undefined && raw.output !== null) run.output = String(raw.output);
  if (raw.error !== undefined && raw.error !== null) run.error = String(raw.error);
  if (Object.keys(usage).length > 0) run.usage = usage;
  if (raw.runtime && typeof raw.runtime === "object") {
    run.runtime = raw.runtime as Record<string, unknown>;
  }
  if (raw.pending_controls !== undefined) run.pendingControls = raw.pending_controls;
  const shutdown = numberOrUndefined(raw.shutdown_requested_at);
  if (shutdown !== undefined) run.shutdownRequestedAt = shutdown;
  return run;
}

async function readError(response: Response): Promise<{ code: string; message: string }> {
  let text = "";
  try {
    text = (await response.text()).slice(0, 2_000);
  } catch {
    return { code: "http_error", message: `Hermes returned HTTP ${response.status}` };
  }
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const nested = parsed.error;
    if (nested && typeof nested === "object") {
      const record = nested as Record<string, unknown>;
      return {
        code: String(record.code ?? "http_error").slice(0, 80),
        message: String(record.message ?? `Hermes returned HTTP ${response.status}`).slice(0, 300)
      };
    }
    return {
      code: String(parsed.code ?? "http_error").slice(0, 80),
      message: String(parsed.error ?? parsed.message ?? `Hermes returned HTTP ${response.status}`).slice(0, 300)
    };
  } catch {
    return { code: "http_error", message: `Hermes returned HTTP ${response.status}` };
  }
}

export class HermesClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: HermesClientOptions) {
    this.baseUrl = assertSafeBaseUrl(options.baseUrl);
    if (!options.token || options.token.length < 16) {
      throw new Error("Hermes client requires a service token");
    }
    this.token = options.token;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${this.token}`);
    headers.set("Accept", "application/json");
    if (init.body !== undefined) headers.set("Content-Type", "application/json");
    const timeout = AbortSignal.timeout(this.timeoutMs);
    const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers,
      signal,
      redirect: "error"
    });
    if (!response.ok) {
      const error = await readError(response);
      throw new HermesApiError(response.status, error.code, error.message);
    }
    return response;
  }

  async health(): Promise<boolean> {
    try {
      const response = await this.request("/health", { method: "GET" });
      return response.ok;
    } catch {
      return false;
    }
  }

  async createRun(
    input: CreateRunInput,
    options: { idempotencyKey: string }
  ): Promise<{ runId: string; status: string }> {
    const body: Record<string, unknown> = {
      input: input.input,
      session_id: input.sessionId
    };
    if (input.instructions) body.instructions = input.instructions;
    if (input.conversationHistory?.length) body.conversation_history = input.conversationHistory;
    const response = await this.request("/v1/runs", {
      method: "POST",
      headers: { "Idempotency-Key": options.idempotencyKey },
      body: JSON.stringify(body)
    });
    const parsed = (await response.json()) as Record<string, unknown>;
    const runId = stringOrUndefined(parsed.run_id);
    if (!runId) {
      throw new HermesApiError(response.status, "invalid_response", "Hermes did not return a run id");
    }
    return { runId, status: String(parsed.status ?? "started") };
  }

  async getRun(runId: string): Promise<HermesRun> {
    const response = await this.request(`/v1/runs/${encodeURIComponent(runId)}`, { method: "GET" });
    return mapRun((await response.json()) as Record<string, unknown>);
  }

  async stopRun(runId: string): Promise<{ status: string }> {
    const response = await this.request(`/v1/runs/${encodeURIComponent(runId)}/stop`, {
      method: "POST",
      body: JSON.stringify({})
    });
    const parsed = (await response.json()) as Record<string, unknown>;
    return { status: String(parsed.status ?? "stopping") };
  }

  async resolveUnknown(
    runId: string,
    input: { admissionId: string; executionGeneration: number }
  ): Promise<{ status: string }> {
    const response = await this.request(`/v1/runs/${encodeURIComponent(runId)}/resolve-unknown`, {
      method: "POST",
      body: JSON.stringify({
        admission_id: input.admissionId,
        execution_generation: input.executionGeneration
      })
    });
    const parsed = (await response.json()) as Record<string, unknown>;
    return { status: String(parsed.status ?? parsed.outcome ?? "interrupted") };
  }

  /**
   * Stream a run's events. `lastSeq` enables Hermes' documented replay from the
   * last persisted sequence. The generator yields terminal events and then
   * stops; if the socket closes early the caller must reconcile via getRun().
   */
  async *streamEvents(
    runId: string,
    options: { lastSeq?: number; signal?: AbortSignal } = {}
  ): AsyncGenerator<HermesRunEvent> {
    const headers = new Headers({
      Authorization: `Bearer ${this.token}`,
      Accept: "text/event-stream"
    });
    if (options.lastSeq !== undefined && options.lastSeq >= 0) {
      headers.set("Last-Event-ID", String(options.lastSeq));
    }
    const response = await this.fetchImpl(
      `${this.baseUrl}/v1/runs/${encodeURIComponent(runId)}/events`,
      {
        method: "GET",
        headers,
        ...(options.signal ? { signal: options.signal } : {}),
        redirect: "error"
      }
    );
    if (!response.ok) {
      const error = await readError(response);
      throw new HermesApiError(response.status, error.code, error.message);
    }
    if (!response.body) {
      throw new HermesApiError(response.status, "invalid_response", "Hermes returned no event stream");
    }
    for await (const frame of parseSseStream(response.body, options.signal ? { signal: options.signal } : {})) {
      if (frame.event === undefined && frame.data.length === 0) continue;
      let data: Record<string, unknown> = {};
      try {
        const parsed = JSON.parse(frame.data) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          data = parsed as Record<string, unknown>;
        } else {
          data = { value: parsed };
        }
      } catch {
        yield {
          seq: null,
          type: "hermes.malformed",
          data: { preview: frame.data.slice(0, 500) }
        };
        continue;
      }
      const seqFromData = numberOrUndefined(data.seq);
      const seqFromId =
        frame.id !== undefined && /^\d+$/.test(frame.id) ? Number(frame.id) : undefined;
      const type =
        frame.event ??
        (typeof data.event === "string" && data.event.length > 0 ? data.event : "hermes.event");
      const event: HermesRunEvent = {
        seq: seqFromData ?? seqFromId ?? null,
        type,
        data
      };
      yield event;
      if (TERMINAL_HERMES_EVENTS.has(type)) return;
    }
  }
}
