/**
 * M12 — adversarial validation of the production OCI sandbox boundary.
 *
 * This is evidence tooling, not a unit test. It provisions two real `crun`
 * containers through the same `OciSandboxDriver` the application uses, with the
 * security probe enabled, then checks:
 *
 *  - two users get distinct mount/net/pid/user namespaces and separate homes;
 *  - neither sandbox can see the other's marker;
 *  - the host filesystem, /etc/shadow, runtime sockets and non-allowlisted
 *    network destinations are unreachable;
 *  - capabilities, no_new_privs, seccomp, Landlock, CPU affinity, memory and PID
 *    limits match the configured ceiling;
 *  - the Tool Gateway and LLM Proxy reject unauthenticated requests while the
 *    non-allowlisted path is denied by the egress broker;
 *  - a killed sandbox is observed unhealthy and can be re-provisioned;
 *  - a missing rootfs/runtime fails closed instead of falling back.
 *
 * Run with the documented environment (see docs/architecture/HERMES-OCI-OPERATIONS.md)
 * and `RESEARCHFLOW_SECURITY_PROBE=1`.
 */
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, readlink, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { readAgentConfig, type AgentConfig } from "../lib/agent/config";
import { OciSandboxDriver } from "../lib/agent/sandbox/oci-driver";
import type { SandboxDescriptor } from "../lib/agent/sandbox/policy";

type Check = { name: string; ok: boolean; detail: unknown };
const checks: Check[] = [];

function record(name: string, ok: boolean, detail: unknown): void {
  checks.push({ name, ok, detail });
  const marker = ok ? "PASS" : "FAIL";
  console.log(`${marker} ${name}: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
}

function descriptor(id: string, userId: string, token: string, endpoint: string, homePath: string, runtimeVersion: string): SandboxDescriptor {
  return {
    id,
    agentId: `m12-agent-${userId}`,
    userId,
    driver: "oci",
    endpoint,
    homePath,
    runtimeVersion,
    token
  };
}

async function waitForFile(path: string, timeoutMs = 90_000): Promise<unknown> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const text = await readFile(path, "utf8");
      // The shipped M9 probe binary writes a raw CR from the HTTP status line;
      // newer builds strip it at the source. Accept both while validating so the
      // evidence reader does not depend on the rebuilt rootfs.
      return JSON.parse(text.replace(/\r/g, "\\r"));
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  throw new Error(`timeout waiting for ${path}`);
}

async function statusField(pid: number, field: string): Promise<string> {
  const status = await readFile(`/proc/${pid}/status`, "utf8");
  const line = status.split("\n").find((entry) => entry.startsWith(`${field}:`));
  return line ? line.slice(field.length + 1).trim() : "";
}

async function namespaceIds(pid: number): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  for (const name of ["mnt", "net", "pid", "user", "ipc", "uts"]) {
    result[name] = await readlink(`/proc/${pid}/ns/${name}`).catch(() => "unreadable");
  }
  return result;
}

async function main() {
  if (process.env.RESEARCHFLOW_SECURITY_PROBE !== "1") {
    throw new Error("set RESEARCHFLOW_SECURITY_PROBE=1 before running this validation");
  }
  const config = readAgentConfig(process.env);
  if (config.sandboxDriver !== "oci") throw new Error("AGENT_SANDBOX_DRIVER must be oci");
  const driver = new OciSandboxDriver(config);
  const run = randomUUID().slice(0, 8);
  const userA = `m12iso-a-${run}`;
  const userB = `m12iso-b-${run}`;
  const idA = `m12isoa${run}`;
  const idB = `m12isob${run}`;
  const tokenA = randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "");
  const tokenB = randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "");
  const startedAt = Date.now();

  const sandboxes: Array<{ id: string; userId: string; token: string; result: Awaited<ReturnType<OciSandboxDriver["provision"]>> }> = [];
  try {
    const resultA = await driver.provision({ sandboxId: idA, agentId: `m12-agent-${userA}`, userId: userA, token: tokenA });
    const resultB = await driver.provision({ sandboxId: idB, agentId: `m12-agent-${userB}`, userId: userB, token: tokenB });
    sandboxes.push({ id: idA, userId: userA, token: tokenA, result: resultA });
    sandboxes.push({ id: idB, userId: userB, token: tokenB, result: resultB });

    const a = descriptor(idA, userA, tokenA, resultA.endpoint, resultA.homePath!, resultA.runtimeVersion);
    const b = descriptor(idB, userB, tokenB, resultB.endpoint, resultB.homePath!, resultB.runtimeVersion);

    record("A.health", await driver.health(a), resultA.endpoint);
    record("B.health", await driver.health(b), resultB.endpoint);
    record(
      "A.ingress.unauthorized",
      (await fetch(`${resultA.endpoint}/v1/runs/unknown`, { signal: AbortSignal.timeout(5_000) })).status === 401,
      "401 expected"
    );
    record(
      "A.ingress.authorized",
      (await fetch(`${resultA.endpoint}/v1/runs/unknown`, {
        headers: { Authorization: `Bearer ${tokenA}` },
        signal: AbortSignal.timeout(5_000)
      })).status === 404,
      "404 expected"
    );

    const verificationA = (await waitForFile(join(resultA.homePath!, "runtime-verification.json"))) as {
      pid: number;
      facts: Record<string, unknown>;
      cpu: Record<string, unknown>;
      problems: string[];
    };
    const verificationB = (await waitForFile(join(resultB.homePath!, "runtime-verification.json"))) as {
      pid: number;
      facts: Record<string, unknown>;
      problems: string[];
    };
    record("A.posture.problems", verificationA.problems.length === 0, verificationA.problems);
    record("B.posture.problems", verificationB.problems.length === 0, verificationB.problems);

    const factsA = verificationA.facts;
    record("A.facts.uid", Number(factsA.uid) === config.ociSandboxUid, factsA.uid);
    record("A.facts.landlock", factsA.landlockEnforced === true && Number(factsA.landlockAbi) >= 4, {
      abi: factsA.landlockAbi,
      enforced: factsA.landlockEnforced
    });
    record("A.facts.memory", String(factsA.memoryMax) === String(config.ociMemoryMaxBytes), factsA.memoryMax);
    record("A.facts.pids", String(factsA.pidsMax) === String(config.ociTasksMax), factsA.pidsMax);
    const cpus = String(factsA.cpusAllowed ?? "");
    const cpuCount = cpus.split(",").filter(Boolean).length;
    record("A.facts.cpu-affinity", cpuCount >= 1 && cpuCount <= config.ociCpuCores, cpus);
    record("A.facts.seccomp", Number(factsA.seccomp) === 2, factsA.seccomp);
    record(
      "A.facts.cpu-quota",
      verificationA.cpu.controllerAvailable !== true || verificationA.cpu.quotaApplied === true,
      verificationA.cpu
    );

    const securityA = (await waitForFile(join(resultA.homePath!, "security.json"))) as Record<string, unknown>;
    const securityB = (await waitForFile(join(resultB.homePath!, "security.json"))) as Record<string, unknown>;
    record("A.caps", /^0+$/.test(String(securityA.capEff)), securityA.capEff);
    record("A.no-new-privs", String(securityA.noNewPrivs) === "1", securityA.noNewPrivs);
    record("A.seccomp-filter", String(securityA.seccomp) === "2", securityA.seccomp);
    record("A.landlock-exec-escape", securityA.landlockExecDetail === "denied-by-landlock", securityA.landlockExecDetail);
    record("A.landlock-port", securityA.landlockPortDetail === "denied-by-landlock", securityA.landlockPortDetail);
    record("A.rootfs-readonly", Number(securityA.rootWriteErrno) > 0, securityA.rootWriteErrno);
    record("A.home-writable", Number(securityA.homeWriteErrno) === 0, securityA.homeWriteErrno);
    record("A.shadow-unreadable", Number(securityA.shadowErrno) > 0, securityA.shadowErrno);
    record("A.host-repo-unreachable", Number(securityA.hostRepoErrno) > 0, securityA.hostRepoErrno);
    record("A.ollama-blocked", String(securityA.ollamaLoopback).startsWith("blocked"), securityA.ollamaLoopback);
    record("A.postgres-blocked", String(securityA.postgresLoopback).startsWith("blocked"), securityA.postgresLoopback);
    record("A.internet-blocked", String(securityA.internet).startsWith("blocked"), securityA.internet);
    record("A.host-gateway-blocked", String(securityA.hostGateway).startsWith("blocked"), securityA.hostGateway);
    record("A.tool-gateway-auth", /401/.test(String(securityA.toolGatewayPath)), securityA.toolGatewayPath);
    record("A.llm-proxy-auth", /401/.test(String(securityA.llmProxyPath)), securityA.llmProxyPath);
    record("A.egress-allowlist", /403/.test(String(securityA.nonAllowlistedPath)), securityA.nonAllowlistedPath);
    record("B.caps", /^0+$/.test(String(securityB.capEff)), securityB.capEff);

    // Host-side boundary checks. /proc/<pid>/root resolves through the
    // container's mount namespace, so this is what the sandbox itself sees.
    const pidA = verificationA.pid;
    const pidB = verificationB.pid;
    record("A.host-uid-not-root", (await statusField(pidA, "Uid")).split(/\s+/)[0] !== "0", await statusField(pidA, "Uid"));
    record("A.host-caps-zero", /^0+$/.test(await statusField(pidA, "CapEff")), await statusField(pidA, "CapEff"));
    record("A.host-seccomp", (await statusField(pidA, "Seccomp")) === "2", await statusField(pidA, "Seccomp"));
    record("A.host-nnp", (await statusField(pidA, "NoNewPrivs")) === "1", await statusField(pidA, "NoNewPrivs"));

    const nsA = await namespaceIds(pidA);
    const nsB = await namespaceIds(pidB);
    for (const name of ["mnt", "net", "pid", "user", "ipc", "uts"]) {
      record(`namespace.${name}.distinct`, nsA[name] !== nsB[name], { a: nsA[name], b: nsB[name] });
    }

    // Unique markers prove the mount at /home/hermes is the owner's home and
    // not a shared directory or a sibling user's home.
    const markerA = `owner-a-${run}.marker`;
    const markerB = `owner-b-${run}.marker`;
    await writeFile(join(resultA.homePath!, markerA), "A", { mode: 0o600 });
    await writeFile(join(resultB.homePath!, markerB), "B", { mode: 0o600 });
    record("A.sees-own-marker", existsSync(`/proc/${pidA}/root/home/hermes/${markerA}`), markerA);
    record("A.cannot-see-B-marker", !existsSync(`/proc/${pidA}/root/home/hermes/${markerB}`), markerB);
    record("B.sees-own-marker", existsSync(`/proc/${pidB}/root/home/hermes/${markerB}`), markerB);
    record("B.cannot-see-A-marker", !existsSync(`/proc/${pidB}/root/home/hermes/${markerA}`), markerA);
    const bindingA = JSON.parse(
      await readFile(join(resultA.homePath!, ".researchflow-home.json"), "utf8")
    ) as { userIdHash?: string };
    const bindingB = JSON.parse(
      await readFile(join(resultB.homePath!, ".researchflow-home.json"), "utf8")
    ) as { userIdHash?: string };
    record(
      "A.home-is-not-B-home",
      Boolean(bindingA.userIdHash) &&
        Boolean(bindingB.userIdHash) &&
        bindingA.userIdHash !== bindingB.userIdHash &&
        resultA.homePath! !== resultB.homePath!,
      { a: bindingA.userIdHash, b: bindingB.userIdHash }
    );

    const runtimeSockets = ["/run/docker.sock", "/run/containerd/containerd.sock", "/run/crun/crun.sock", "/run/podman/podman.sock"];
    record(
      "A.no-runtime-socket",
      runtimeSockets.every((path) => !existsSync(`/proc/${pidA}/root${path}`)),
      runtimeSockets
    );
    const route = await readFile(`/proc/${pidA}/net/route`, "utf8");
    record("A.no-default-route", !/^0\.0\.0\.0/m.test(route), "empty route table");

    // Kill the container process and confirm the supervisor sees it as down,
    // then re-provision the same user. A stale bundle must not be reused.
    process.kill(pidA, "SIGKILL");
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    record("A.health-after-kill", !(await driver.health(a)), "down expected");
    const reprovisioned = await driver.provision({ sandboxId: idA, agentId: `m12-agent-${userA}`, userId: userA, token: tokenA });
    const a2 = descriptor(idA, userA, tokenA, reprovisioned.endpoint, reprovisioned.homePath!, reprovisioned.runtimeVersion);
    record("A.reprovision-health", await driver.health(a2), reprovisioned.endpoint);
    record("A.reprovision-new-pid", reprovisioned.pid !== pidA, { before: pidA, after: reprovisioned.pid });
    await driver.stop(a2, 10_000);

    // Fail-closed: a missing rootfs must raise UNAVAILABLE, never fall back.
    const broken: AgentConfig = { ...config, ociRootfsPath: "/nonexistent/m12-rootfs" };
    try {
      await new OciSandboxDriver(broken).provision({
        sandboxId: `m12broken${run}`,
        agentId: "m12-broken",
        userId: userA,
        token: tokenA
      });
      record("fail-closed.missing-rootfs", false, "provision unexpectedly succeeded");
    } catch (error) {
      record(
        "fail-closed.missing-rootfs",
        (error as { code?: string }).code === "UNAVAILABLE",
        (error as { code?: string }).code ?? String(error)
      );
    }

    await driver.stop(b, 10_000);
    await rm(join(config.sandboxRoot, userA), { recursive: true, force: true });
    await rm(join(config.sandboxRoot, userB), { recursive: true, force: true });

    const failed = checks.filter((item) => !item.ok);
    const summary = {
      verdict: failed.length === 0 ? "PASS" : "FAIL",
      run,
      runtime: config.ociRuntimePath,
      rootfs: config.ociRootfsPath,
      imageDigest: config.ociImageDigest,
      users: [userA, userB],
      checks: checks.length,
      failed: failed.map((item) => item.name),
      durationMs: Date.now() - startedAt,
      results: checks
    };
    await mkdir("/tmp/opencode/m12", { recursive: true });
    await writeFile("/tmp/opencode/m12/oci-isolation.json", `${JSON.stringify(summary, null, 2)}\n`);
    console.log(JSON.stringify({ verdict: summary.verdict, checks: summary.checks, failed: summary.failed }));
    if (failed.length > 0) process.exitCode = 1;
  } finally {
    for (const sandbox of sandboxes) {
      await driver
        .stop(
          descriptor(
            sandbox.id,
            sandbox.userId,
            sandbox.token,
            sandbox.result.endpoint,
            sandbox.result.homePath!,
            sandbox.result.runtimeVersion
          ),
          10_000
        )
        .catch(() => undefined);
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
