/**
 * M9-B.3 — runtime failure and recovery.
 *
 * Starts a real run, kills the sandbox process while it is RUNNING, and checks
 * that the canonical run is never marked SUCCEEDED. Then starts a second run and
 * verifies the supervisor re-provisions a new sandbox process and the canonical
 * conversation history survives.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { prisma } from "@paper-viewer/db";

const BASE = (process.env.M9B3_BASE ?? "http://127.0.0.1:3000").replace(/\/+$/, "");
const password = process.env.M9B3_PASSWORD ?? "M9B3-test-password!";
const seed = JSON.parse(readFileSync("/tmp/opencode/m9b3-seed.json", "utf8")) as {
  a: { email: string; workspaceId: string; userId: string };
};
const WS = seed.a.workspaceId;

async function login(): Promise<string> {
  const response = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ email: seed.a.email, password }),
    redirect: "manual"
  });
  const getSetCookie = (response.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  const values = getSetCookie ? getSetCookie.call(response.headers) : [response.headers.get("set-cookie") ?? ""];
  return values.filter(Boolean).map((v) => v.split(";")[0]!).join("; ");
}

async function api(cookie: string, path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${BASE}/api/w/${WS}/agent${path}`, {
    ...init,
    headers: { ...(init.headers ?? {}), Cookie: cookie, ...(init.body ? { "Content-Type": "application/json" } : {}) }
  });
}

async function send(cookie: string, content: string): Promise<{ conversationId: string; runId: string }> {
  const conversation = (await (
    await api(cookie, "/conversations", { method: "POST", body: JSON.stringify({ title: "M9B3 recovery", context: {} }) })
  ).json()) as { conversation: { id: string } };
  const message = (await (
    await api(cookie, `/conversations/${conversation.conversation.id}/messages`, {
      method: "POST",
      body: JSON.stringify({ content })
    })
  ).json()) as { run: { id: string } };
  return { conversationId: conversation.conversation.id, runId: message.run.id };
}

async function statusOf(cookie: string, runId: string): Promise<string> {
  const detail = (await (await api(cookie, `/runs/${runId}`)).json()) as { run: { status: string } };
  return detail.run.status;
}

async function waitFor(
  cookie: string,
  runId: string,
  statuses: string[],
  timeoutMs: number
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  let last = "UNKNOWN";
  while (Date.now() < deadline) {
    last = await statusOf(cookie, runId);
    if (statuses.includes(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  return last;
}

async function main() {
  const cookie = await login();
  const before = await prisma.agentSandbox.findUnique({ where: { userId: seed.a.userId } });
  if (!before?.pid) throw new Error("sandbox pid missing before the test");

  // --- failure ---
  const first = await send(
    cookie,
    "Produce a very long, detailed survey of every retrieval method in this workspace, one section per method."
  );
  const running = await waitFor(cookie, first.runId, ["RUNNING", "SUCCEEDED", "FAILED", "CANCELLED"], 90_000);
  let killed = false;
  if (running === "RUNNING") {
    try {
      process.kill(before.pid, "SIGKILL");
      killed = true;
    } catch {
      killed = false;
    }
  }
  const failureStatus = killed
    ? await waitFor(cookie, first.runId, ["PAUSED", "FAILED", "CANCELLED", "SUCCEEDED"], 150_000)
    : running;
  const failure = {
    runId: first.runId,
    sawRunning: running === "RUNNING",
    killed,
    finalStatus: failureStatus,
    notFalselySucceeded: failureStatus !== "SUCCEEDED",
    pass: killed && failureStatus !== "SUCCEEDED"
  };

  // --- recovery: a new run re-provisions a fresh sandbox ---
  const second = await send(cookie, "What does the Transformer use instead of recurrence?");
  const recoveredStatus = await waitFor(
    cookie,
    second.runId,
    ["SUCCEEDED", "FAILED", "CANCELLED", "PAUSED"],
    300_000
  );
  const after = await prisma.agentSandbox.findUnique({ where: { userId: seed.a.userId } });
  const history = await prisma.agentMessage.count({ where: { conversationId: first.conversationId } });
  const recovery = {
    runId: second.runId,
    finalStatus: recoveredStatus,
    newPid: after?.pid ?? null,
    newEndpoint: after?.endpoint ?? null,
    pidChanged: Boolean(after?.pid && after.pid !== before.pid),
    firstConversationMessages: history,
    pass: recoveredStatus === "SUCCEEDED" && Boolean(after?.pid && after.pid !== before.pid) && history >= 2
  };

  const result = { before: { pid: before.pid, endpoint: before.endpoint }, failure, recovery };
  writeFileSync("/tmp/opencode/m9b3-recovery.json", JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
  if (!failure.pass || !recovery.pass) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
