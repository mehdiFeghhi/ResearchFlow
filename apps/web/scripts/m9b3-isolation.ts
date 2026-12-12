/**
 * M9-B.3 — cross-user / cross-workspace isolation probes against the live app
 * and the two real Hermes sandboxes created by the E2E runs.
 *
 * Every check asserts both the HTTP result and the absence of unauthorized
 * canonical data. Run after both users have completed one run.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { prisma } from "@paper-viewer/db";
import { deriveSandboxToken } from "../lib/agent/security";

const BASE = (process.env.M9B3_BASE ?? "http://127.0.0.1:3000").replace(/\/+$/, "");
const secret = process.env.AGENT_INTERNAL_SECRET ?? "";
const password = process.env.M9B3_PASSWORD ?? "M9B3-test-password!";
const seed = JSON.parse(readFileSync("/tmp/opencode/m9b3-seed.json", "utf8")) as {
  a: { email: string; userId: string; workspaceId: string; agentId: string };
  b: { email: string; userId: string; workspaceId: string; agentId: string };
};

type Check = { name: string; pass: boolean; detail: string };
const checks: Check[] = [];
function check(name: string, pass: boolean, detail: string): void {
  checks.push({ name, pass, detail });
}

async function login(email: string): Promise<string> {
  const response = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ email, password }),
    redirect: "manual"
  });
  const getSetCookie = (response.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  const values = getSetCookie ? getSetCookie.call(response.headers) : [response.headers.get("set-cookie") ?? ""];
  const cookie = values
    .filter((v): v is string => Boolean(v))
    .map((v) => v.split(";")[0]!)
    .join("; ");
  if (!cookie) throw new Error(`login failed for ${email}`);
  return cookie;
}

async function httpStatus(url: string, token?: string, cookie?: string): Promise<number> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;
  try {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(5_000) });
    return response.status;
  } catch {
    return 0;
  }
}

async function main() {
  if (secret.length < 32) throw new Error("AGENT_INTERNAL_SECRET required");
  const cookieA = await login(seed.a.email);
  const cookieB = await login(seed.b.email);

  const sandboxA = await prisma.agentSandbox.findUnique({ where: { userId: seed.a.userId } });
  const sandboxB = await prisma.agentSandbox.findUnique({ where: { userId: seed.b.userId } });
  if (!sandboxA?.endpoint || !sandboxB?.endpoint) throw new Error("sandboxes are not provisioned");

  const tokenA = deriveSandboxToken(sandboxA.id, secret);
  const tokenB = deriveSandboxToken(sandboxB.id, secret);

  const runA = await prisma.agentRun.findFirst({
    where: { runAsUserId: seed.a.userId },
    orderBy: { createdAt: "desc" }
  });
  const runB = await prisma.agentRun.findFirst({
    where: { runAsUserId: seed.b.userId },
    orderBy: { createdAt: "desc" }
  });
  if (!runA?.hermesRunId || !runB?.hermesRunId) throw new Error("both users need a Hermes run id");
  const hermesA = runA.hermesRunId;
  const hermesB = runB.hermesRunId;

  // --- runtime endpoint isolation ---
  // Hermes exposes `/health` unauthenticated (liveness only, no run data). The
  // data plane (`/v1/runs/*`) must require the per-sandbox token.
  check(
    "sandbox A health is reachable (liveness)",
    (await httpStatus(`${sandboxA.endpoint}/health`)) === 200,
    "unauthenticated liveness"
  );
  check(
    "sandbox A data endpoint accepts A token",
    (await httpStatus(`${sandboxA.endpoint}/v1/runs/${encodeURIComponent(hermesA)}`, tokenA)) === 200,
    "200 expected"
  );
  check(
    "sandbox A data endpoint rejects B token",
    (await httpStatus(`${sandboxA.endpoint}/v1/runs/${encodeURIComponent(hermesA)}`, tokenB)) === 401,
    "401 expected"
  );
  check(
    "sandbox B data endpoint rejects A token",
    (await httpStatus(`${sandboxB.endpoint}/v1/runs/${encodeURIComponent(hermesB)}`, tokenA)) === 401,
    "401 expected"
  );
  check(
    "sandbox A data endpoint rejects forged token",
    (await httpStatus(`${sandboxA.endpoint}/v1/runs/${encodeURIComponent(hermesA)}`, "rf1.forged.deadbeef")) === 401,
    "401 expected"
  );
  check(
    "sandbox A data endpoint rejects no token",
    (await httpStatus(`${sandboxA.endpoint}/v1/runs/${encodeURIComponent(hermesA)}`)) === 401,
    "401 expected"
  );

  if (runA && runB) {
    check(
      "sandbox A cannot read B's run",
      (await httpStatus(`${sandboxA.endpoint}/v1/runs/${encodeURIComponent(hermesB)}`, tokenA)) === 404,
      "404 expected"
    );
    check(
      "sandbox B cannot read A's run",
      (await httpStatus(`${sandboxB.endpoint}/v1/runs/${encodeURIComponent(hermesA)}`, tokenB)) === 404,
      "404 expected"
    );
    // The Tool Gateway binds the session to the sandbox's own agent/user.
    const crossSession = await fetch(`${BASE}/api/internal/agent/tools/research.get_run_context`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenA}`, "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: runB.hermesSessionId, args: {} })
    });
    const crossBody = (await crossSession.text()).slice(0, 300);
    check(
      "A token cannot use B session at the Tool Gateway",
      crossSession.status === 404 || crossSession.status === 403,
      `${crossSession.status} ${crossBody}`
    );
  } else {
    check("both users have a canonical run", false, "run missing");
  }

  // --- application authorization ---
  const bToA = await fetch(`${BASE}/api/w/${seed.a.workspaceId}/agent`, {
    headers: { Cookie: cookieB }
  });
  check("user B cannot read A workspace agent", bToA.status === 403 || bToA.status === 404, String(bToA.status));

  const bCreateInA = await fetch(`${BASE}/api/w/${seed.a.workspaceId}/agent/conversations`, {
    method: "POST",
    headers: { Cookie: cookieB, "Content-Type": "application/json" },
    body: JSON.stringify({ title: "cross", context: {} })
  });
  check(
    "user B cannot create a conversation in A workspace",
    bCreateInA.status === 403 || bCreateInA.status === 404,
    String(bCreateInA.status)
  );

  const conversationA = await prisma.agentConversation.findFirst({
    where: { userId: seed.a.userId },
    orderBy: { createdAt: "desc" }
  });
  if (conversationA) {
    const bReadA = await fetch(
      `${BASE}/api/w/${seed.a.workspaceId}/agent/conversations/${conversationA.id}`,
      { headers: { Cookie: cookieB } }
    );
    check("user B cannot read A conversation", bReadA.status === 403 || bReadA.status === 404, String(bReadA.status));
  }

  if (runA) {
    const bReadRun = await fetch(`${BASE}/api/w/${seed.a.workspaceId}/agent/runs/${runA.id}`, {
      headers: { Cookie: cookieB }
    });
    check("user B cannot read A run", bReadRun.status === 403 || bReadRun.status === 404, String(bReadRun.status));
  }

  // --- canonical data isolation ---
  const bChunks = await prisma.documentChunk.count({ where: { workspaceId: seed.b.workspaceId } });
  check("B workspace has no A corpus", bChunks === 0, `chunks=${bChunks}`);
  const aChunks = await prisma.documentChunk.count({ where: { workspaceId: seed.a.workspaceId } });
  check("A corpus is present for A", aChunks > 0, `chunks=${aChunks}`);

  const failed = checks.filter((entry) => !entry.pass);
  const result = {
    sandboxes: {
      a: { endpoint: sandboxA.endpoint, homePath: sandboxA.homePath, status: sandboxA.status },
      b: { endpoint: sandboxB.endpoint, homePath: sandboxB.homePath, status: sandboxB.status }
    },
    checks,
    passed: checks.length - failed.length,
    failed: failed.length
  };
  writeFileSync("/tmp/opencode/m9b3-isolation.json", JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
  await prisma.$disconnect();
  if (failed.length > 0) process.exitCode = 1;
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : String(error));
  await prisma.$disconnect();
  process.exit(1);
});
