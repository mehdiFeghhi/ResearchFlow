/**
 * M9-B.3 — SSE replay and run cancellation against the live app.
 *
 *  1. Replay: read a completed run's events, reconnect with Last-Event-ID and
 *     assert the second stream continues after that seq with no duplicates.
 *  2. Cancellation: start a real run, cancel it through the public API and
 *     assert the canonical status becomes CANCELLED (never SUCCEEDED).
 */
import { readFileSync, writeFileSync } from "node:fs";

const BASE = (process.env.M9B3_BASE ?? "http://127.0.0.1:3000").replace(/\/+$/, "");
const password = process.env.M9B3_PASSWORD ?? "M9B3-test-password!";
const seed = JSON.parse(readFileSync("/tmp/opencode/m9b3-seed.json", "utf8")) as {
  a: { email: string; workspaceId: string };
};

type Frame = { seq: number; eventType: string };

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

async function readFrames(
  cookie: string,
  runId: string,
  options: { lastEventId?: number; maxFrames?: number; timeoutMs?: number } = {}
): Promise<Frame[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 20_000);
  const frames: Frame[] = [];
  try {
    const response = await fetch(
      `${BASE}/api/w/${seed.a.workspaceId}/agent/runs/${runId}/events`,
      {
        headers: {
          Cookie: cookie,
          Accept: "text/event-stream",
          ...(options.lastEventId !== undefined ? { "Last-Event-ID": String(options.lastEventId) } : {})
        },
        signal: controller.signal
      }
    );
    if (!response.body) return frames;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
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
          const parsed = JSON.parse(dataLine) as Frame;
          // The terminal `done` frame carries only a status and no seq.
          if (typeof parsed.seq === "number") frames.push(parsed);
          if (options.maxFrames && frames.length >= options.maxFrames) {
            await reader.cancel().catch(() => undefined);
            return frames;
          }
        }
        boundary = buffer.indexOf("\n\n");
      }
    }
  } catch {
    // abort/timeout: return what was read
  } finally {
    clearTimeout(timer);
  }
  return frames;
}

async function api(cookie: string, path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${BASE}/api/w/${seed.a.workspaceId}/agent${path}`, {
    ...init,
    headers: { ...(init.headers ?? {}), Cookie: cookie, ...(init.body ? { "Content-Type": "application/json" } : {}) }
  });
}

async function main() {
  const cookie = await login();

  // --- replay on the latest completed run ---
  const conversations = (await (await api(cookie, "/conversations")).json()) as {
    conversations: Array<{ id: string }>;
  };
  let replayRun: { id: string; status: string } | undefined;
  for (const conversation of conversations.conversations) {
    const detail = (await (await api(cookie, `/conversations/${conversation.id}`)).json()) as {
      runs?: Array<{ id: string; status: string }>;
    };
    const complete = (detail.runs ?? []).find((run) => run.status === "SUCCEEDED");
    if (complete) {
      replayRun = complete;
      break;
    }
  }
  if (!replayRun) throw new Error("no completed run to replay");

  const full = await readFrames(cookie, replayRun.id, { timeoutMs: 20_000 });
  const mid = full[Math.min(5, full.length - 1)]?.seq ?? 0;
  const resumed = await readFrames(cookie, replayRun.id, { lastEventId: mid, timeoutMs: 20_000 });
  const duplicateSeq = resumed.filter((frame) => frame.seq <= mid).length;
  const contiguous = resumed.every((frame, index) =>
    index === 0 ? frame.seq === mid + 1 : frame.seq === resumed[index - 1]!.seq + 1
  );
  const replay = {
    runId: replayRun.id,
    totalEvents: full.length,
    resumedFrom: mid,
    resumedEvents: resumed.length,
    duplicateSeq,
    contiguous,
    pass: full.length > 0 && duplicateSeq === 0 && contiguous && resumed.length === full.length - (mid + 1)
  };

  if (process.env.M9B3_SKIP_CANCEL === "1") {
    const result = { replay, cancellation: null };
    writeFileSync("/tmp/opencode/m9b3-lifecycle.json", JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
    if (!replay.pass) process.exitCode = 1;
    return;
  }

  // --- cancellation ---
  const conversation = (await (
    await api(cookie, "/conversations", { method: "POST", body: JSON.stringify({ title: "M9B3 cancel", context: {} }) })
  ).json()) as { conversation: { id: string } };
  const message = (await (
    await api(cookie, `/conversations/${conversation.conversation.id}/messages`, {
      method: "POST",
      body: JSON.stringify({
        content:
          "Write a very long detailed report about retrieval methods in this workspace, one paragraph per method, and keep going until you have covered every method you can find."
      })
    })
  ).json()) as { run: { id: string } };
  const runId = message.run.id;

  // Wait until the run is actually RUNNING (Hermes started).
  let status = "QUEUED";
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    const detail = (await (await api(cookie, `/runs/${runId}`)).json()) as { run: { status: string } };
    status = detail.run.status;
    if (status === "RUNNING") break;
    if (["SUCCEEDED", "FAILED", "CANCELLED"].includes(status)) break;
  }
  const cancelResponse = await api(cookie, `/runs/${runId}/cancel`, { method: "POST" });
  let finalStatus = status;
  for (let attempt = 0; attempt < 90; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    const detail = (await (await api(cookie, `/runs/${runId}`)).json()) as { run: { status: string } };
    finalStatus = detail.run.status;
    if (["SUCCEEDED", "FAILED", "CANCELLED"].includes(finalStatus)) break;
  }
  const cancellation = {
    runId,
    sawRunning: status === "RUNNING",
    cancelHttpStatus: cancelResponse.status,
    finalStatus,
    pass: cancelResponse.ok && finalStatus === "CANCELLED"
  };

  const result = { replay, cancellation };
  writeFileSync("/tmp/opencode/m9b3-lifecycle.json", JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
  if (!replay.pass || !cancellation.pass) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
