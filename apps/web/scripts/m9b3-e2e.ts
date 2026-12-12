/**
 * M9-B.3 — real end-to-end Agent client.
 *
 * Drives the deployed ResearchFlow HTTP surface exactly like the browser:
 * login → conversation → message → SSE events → run status → canonical message.
 * It does not import application internals, so it proves the public path.
 *
 *   M9B3_BASE=http://127.0.0.1:3000 \
 *   pnpm --filter @paper-viewer/db exec tsx ../../apps/web/scripts/m9b3-e2e.ts \
 *     --email a@example.test --password ... --workspace ws_... --question "..."
 */
import { writeFileSync } from "node:fs";

type Args = Record<string, string>;

function parseArgs(argv: string[]): Args {
  const args: Args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token || !token.startsWith("--")) continue;
    const key = token.slice(2);
    const value = argv[index + 1] ?? "";
    args[key] = value;
    index += 1;
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const base = (args.base ?? process.env.M9B3_BASE ?? "http://127.0.0.1:3000").replace(/\/+$/, "");
const email = args.email ?? "";
const password = args.password ?? "";
const workspaceId = args.workspace ?? "";
const question = args.question ?? "";
const timeoutMs = Number(args.timeout ?? "300000");
const outFile = args.out ?? "";
const paperId = args.paper ?? "";

if (!email || !password || !workspaceId || !question) {
  console.error("usage: --email --password --workspace --question [--out] [--timeout]");
  process.exit(2);
}

function cookieFrom(response: Response): string {
  const getSetCookie = (response.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  const values = getSetCookie ? getSetCookie.call(response.headers) : [];
  const raw = values.length > 0 ? values : [response.headers.get("set-cookie") ?? ""];
  return raw
    .filter(Boolean)
    .map((entry) => entry.split(";")[0]!)
    .join("; ");
}

async function login(): Promise<string> {
  const body = new URLSearchParams({ email, password });
  const response = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    redirect: "manual"
  });
  const cookie = cookieFrom(response);
  if (!cookie) throw new Error(`login failed: HTTP ${response.status}`);
  return cookie;
}

async function api(path: string, cookie: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${base}${path}`, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      cookie,
      ...(init.body ? { "Content-Type": "application/json" } : {})
    }
  });
}

async function main() {
  const startedAt = Date.now();
  const cookie = await login();

  const conversationResponse = await api(`/api/w/${workspaceId}/agent/conversations`, cookie, {
    method: "POST",
    body: JSON.stringify({
      title: `M9B3 ${new Date().toISOString()}`,
      context: paperId ? { paperId } : {}
    })
  });
  const conversationBody = (await conversationResponse.json()) as {
    conversation?: { id: string; hermesSessionId: string };
    error?: unknown;
  };
  if (!conversationResponse.ok || !conversationBody.conversation) {
    throw new Error(`conversation failed: ${JSON.stringify(conversationBody)}`);
  }
  const conversation = conversationBody.conversation;

  const messageResponse = await api(
    `/api/w/${workspaceId}/agent/conversations/${conversation.id}/messages`,
    cookie,
    { method: "POST", body: JSON.stringify({ content: question }) }
  );
  const messageBody = (await messageResponse.json()) as {
    run?: { id: string };
    error?: unknown;
  };
  if (!messageResponse.ok || !messageBody.run) {
    throw new Error(`message failed: ${JSON.stringify(messageBody)}`);
  }
  const runId = messageBody.run.id;

  const eventTypes: Record<string, number> = {};
  let eventCount = 0;
  let lastSeq = -1;
  let terminal = false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const stream = await api(`/api/w/${workspaceId}/agent/runs/${runId}/events`, cookie, {
      headers: { Accept: "text/event-stream" },
      signal: controller.signal
    });
    if (!stream.ok || !stream.body) throw new Error(`events failed: HTTP ${stream.status}`);
    const reader = stream.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (!terminal) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf("\n\n");
      while (boundary >= 0) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const dataLine = frame
          .split("\n")
          .filter((line) => line.startsWith("data: "))
          .map((line) => line.slice(6))
          .join("");
        if (dataLine) {
          try {
            const parsed = JSON.parse(dataLine) as { seq: number; eventType: string };
            eventCount += 1;
            lastSeq = Math.max(lastSeq, parsed.seq);
            eventTypes[parsed.eventType] = (eventTypes[parsed.eventType] ?? 0) + 1;
            if (
              parsed.eventType === "run.completed" ||
              parsed.eventType === "run.failed" ||
              parsed.eventType === "run.cancelled" ||
              parsed.eventType === "run.interrupted" ||
              parsed.eventType === "run.status"
            ) {
              const payload = parsed as unknown as { payload?: { status?: string } };
              const status = payload.payload?.status;
              if (parsed.eventType !== "run.status" || ["SUCCEEDED", "FAILED", "CANCELLED", "PAUSED"].includes(String(status))) {
                terminal = true;
              }
            }
          } catch {
            // ignore non-JSON keepalive frames
          }
        }
        boundary = buffer.indexOf("\n\n");
      }
    }
    await reader.cancel().catch(() => undefined);
  } finally {
    clearTimeout(timer);
  }

  const statusResponse = await api(`/api/w/${workspaceId}/agent/runs/${runId}`, cookie);
  const statusBody = (await statusResponse.json()) as {
    run?: {
      status: string;
      usage?: unknown;
      errorCode?: string | null;
      startedAt?: string | null;
      finishedAt?: string | null;
    };
    steps?: unknown[];
    toolCalls?: Array<{ toolName: string; status: string; authorization?: string | null }>;
    eventCount?: number;
  };

  const messagesResponse = await api(
    `/api/w/${workspaceId}/agent/conversations/${conversation.id}`,
    cookie
  );
  const messagesBody = (await messagesResponse.json()) as {
    conversation?: { id: string };
    messages?: Array<{
      role: string;
      status: string;
      content: string;
      citations?: unknown;
    }>;
  };

  const assistant = messagesBody.messages?.filter((message) => message.role === "ASSISTANT") ?? [];
  const result = {
    ok: true,
    durationMs: Date.now() - startedAt,
    workspaceId,
    conversationId: conversation.id,
    hermesSessionId: conversation.hermesSessionId,
    runId,
    terminal,
    eventCount,
    lastSeq,
    eventTypes,
    run: statusBody.run ?? null,
    steps: statusBody.steps?.length ?? 0,
    toolCalls: statusBody.toolCalls ?? [],
    persistedEventCount: statusBody.eventCount ?? null,
    assistantMessages: assistant.map((message) => ({
      status: message.status,
      content: message.content,
      citationCount: Array.isArray(message.citations) ? message.citations.length : 0,
      citations: message.citations ?? null
    }))
  };
  const serialized = JSON.stringify(result, null, 2);
  if (outFile) writeFileSync(outFile, serialized);
  console.log(serialized);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
