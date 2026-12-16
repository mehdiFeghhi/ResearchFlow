/**
 * M9-B.4 — OCI sandbox driver.
 *
 * Runs the pinned Hermes image under a real OCI runtime (`crun`) in a user
 * namespace, with the hardened seccomp profile, no capabilities for the final
 * process, a read-only root filesystem and a private network namespace.
 *
 * The container has no IP route. Two per-sandbox UNIX sockets are its only
 * network paths:
 *
 *   host  ── TCP :published ──▶ api.sock ──▶ container relay ──▶ Hermes :port
 *   Hermes ──▶ 127.0.0.1:3000 ──▶ container relay ──▶ egress.sock ──▶ host relay
 *
 * The host egress relay only forwards the exact LLM Proxy and Tool Gateway
 * path prefixes, so a compromised sandbox cannot reach the internet, a
 * provider directly, PostgreSQL, Qdrant, Ollama, or any other host service.
 *
 * Fail-closed: a missing runtime, image, seccomp profile or egress allowlist
 * raises UNAVAILABLE. There is no fallback to the process driver.
 */
import { execFile, spawn } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync } from "node:fs";
import { cp, mkdir, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { createServer as createHttpServer, request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { connect as netConnect, createServer as createTcpServer } from "node:net";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { AgentError } from "../errors";
import { assertOciProxyUrl, type AgentConfig } from "../config";
import { HermesClient } from "../hermes/client";
import { assertSandboxDescriptor, type SandboxDescriptor } from "./policy";
import {
  ensureSandboxHome,
  freePort,
  renderHermesConfig,
  renderProviderPlugin,
  type ProvisionInput,
  type ProvisionResult,
  type SandboxDriver
} from "./driver";

const execFileAsync = promisify(execFile);

const CONTAINER_UID = 10001;
const CONTAINER_PATH = "/opt/hermes/.venv/bin:/usr/local/bin:/bin";
const PROVIDER_PLUGIN_YAML = [
  "name: researchflow",
  "kind: model-provider",
  "version: 1.0.0",
  'description: "ResearchFlow workspace-scoped LLM proxy"',
  "author: ResearchFlow",
  ""
].join("\n");

export type OciSpecInput = {
  rootfs: string;
  args: string[];
  env: Record<string, string>;
  seccompPath: string;
  homePath: string;
  socketsPath: string;
  uid: number;
  setupCapabilities: boolean;
  hostname: string;
  /** M9-C — additional read-only bind mounts (bundled skills, admin helper). */
  extraMounts?: ReadonlyArray<{ source: string; destination: string }>;
};

/** Build the OCI runtime spec. Exported so the security posture is unit-tested. */
export function buildOciSpec(input: OciSpecInput): Record<string, unknown> {
  const seccomp = JSON.parse(readFileSync(input.seccompPath, "utf8")) as Record<string, unknown>;
  const caps = input.setupCapabilities ? ["CAP_NET_ADMIN", "CAP_SETPCAP"] : [];
  return {
    ociVersion: "1.0.2",
    process: {
      terminal: false,
      user: { uid: input.uid, gid: input.uid },
      args: input.args,
      env: Object.entries(input.env).map(([key, value]) => `${key}=${value}`),
      cwd: "/opt/hermes",
      capabilities: {
        bounding: caps,
        effective: caps,
        inheritable: caps,
        permitted: caps,
        ambient: caps
      },
      rlimits: [
        { type: "RLIMIT_NOFILE", hard: 4096, soft: 4096 },
        { type: "RLIMIT_NPROC", hard: 512, soft: 512 },
        { type: "RLIMIT_CORE", hard: 0, soft: 0 }
      ],
      noNewPrivileges: true
    },
    root: { path: input.rootfs, readonly: true },
    hostname: input.hostname,
    mounts: [
      { destination: "/proc", type: "proc", source: "proc", options: ["nosuid", "noexec", "nodev"] },
      { destination: "/dev", type: "bind", source: "/dev", options: ["rbind", "ro", "nosuid", "noexec"] },
      {
        destination: "/tmp",
        type: "tmpfs",
        source: "tmpfs",
        options: ["nosuid", "nodev", "mode=1777", "size=64m"]
      },
      { destination: "/sys", type: "bind", source: "/sys", options: ["rbind", "ro", "nosuid", "noexec", "nodev"] },
      {
        destination: "/home/hermes",
        type: "bind",
        source: input.homePath,
        options: ["rbind", "rw", "nosuid", "nodev"]
      },
      {
        destination: "/run/rf",
        type: "bind",
        source: input.socketsPath,
        options: ["rbind", "rw", "nosuid", "nodev"]
      },
      ...(input.extraMounts ?? []).map((mount) => ({
        destination: mount.destination,
        type: "bind",
        source: mount.source,
        options: ["rbind", "ro", "nosuid", "nodev", "noexec"]
      }))
    ],
    linux: {
      namespaces: [
        { type: "user" },
        { type: "pid" },
        { type: "ipc" },
        { type: "uts" },
        { type: "mount" },
        { type: "network" }
      ],
      uidMappings: [{ containerID: input.uid, hostID: 0, size: 1 }],
      gidMappings: [{ containerID: input.uid, hostID: 0, size: 1 }],
      cgroupsPath: "",
      resources: {},
      seccomp,
      maskedPaths: [
        "/proc/kcore",
        "/proc/acpi",
        "/proc/interrupts",
        "/proc/keys",
        "/proc/timer_list",
        "/proc/sched_debug",
        "/sys/firmware"
      ],
      readonlyPaths: ["/proc/sys", "/proc/sysrq-trigger"]
    },
    annotations: {
      "com.researchflow.sandbox.uid": String(input.uid),
      "com.researchflow.mac": "landlock",
      "com.researchflow.cpu.governor": "affinity+optional-cgroup-quota"
    }
  };
}

/** True when the request path is inside one of the approved prefixes. */
export function egressPathAllowed(rawUrl: string | undefined, prefixes: readonly string[]): boolean {
  // Only origin-form request targets are accepted. An absolute-form target
  // (proxy style) or an empty target is not a request Hermes makes, and must
  // not be able to point the broker at another origin.
  if (!rawUrl || !rawUrl.startsWith("/")) return false;
  let pathname: string;
  try {
    pathname = new URL(rawUrl, "http://sandbox.invalid").pathname;
  } catch {
    return false;
  }
  return prefixes.some((prefix) => pathname === prefix.replace(/\/$/, "") || pathname.startsWith(prefix));
}

function pathPrefix(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  const path = parsed.pathname.endsWith("/") ? parsed.pathname : `${parsed.pathname}/`;
  return path;
}

/** Self-attestation written by landlock-confine inside the sandbox. */
export type RuntimeFacts = {
  uid: number;
  gid: number;
  landlockAbi: number;
  landlockEnforced: boolean;
  cpuCores: number;
  apiPort: number;
  cpusAllowed: string;
  cgroup: string;
  memoryMax: string;
  pidsMax: string;
  cpuMax: string;
  seccomp: string;
  seccompFilters: string;
};

export type RuntimeExpectation = {
  uid: number;
  cpuCores: number;
  memoryMaxBytes: number;
  pidsMax: number;
  apiPort: number;
  requireLandlock: boolean;
};

/** Count CPUs in a kernel "0-2,5" style list. */
export function countCpuList(list: string): number {
  let total = 0;
  for (const part of list.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const dash = trimmed.indexOf("-");
    if (dash === -1) {
      if (Number.isFinite(Number(trimmed))) total += 1;
      continue;
    }
    const start = Number(trimmed.slice(0, dash));
    const end = Number(trimmed.slice(dash + 1));
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue;
    total += end - start + 1;
  }
  return total;
}

/**
 * Validate the posture the sandbox reports about itself. Returns the list of
 * violated expectations; an empty list means the sandbox is confined.
 */
export function validateRuntimeFacts(
  facts: Partial<RuntimeFacts>,
  expected: RuntimeExpectation
): string[] {
  const problems: string[] = [];
  if (facts.uid !== expected.uid) problems.push(`uid ${facts.uid} != ${expected.uid}`);
  const abi = Number(facts.landlockAbi ?? 0);
  if (expected.requireLandlock) {
    if (facts.landlockEnforced !== true) problems.push("Landlock domain is not enforced");
    if (abi < 4) problems.push(`Landlock ABI ${abi} does not mediate TCP ports`);
  } else if (!Number.isFinite(abi)) {
    problems.push("Landlock ABI is not reported");
  }
  if (facts.memoryMax !== String(expected.memoryMaxBytes)) {
    problems.push(`memory.max ${facts.memoryMax} != ${expected.memoryMaxBytes}`);
  }
  if (facts.pidsMax !== String(expected.pidsMax)) {
    problems.push(`pids.max ${facts.pidsMax} != ${expected.pidsMax}`);
  }
  const allowed = countCpuList(String(facts.cpusAllowed ?? ""));
  if (allowed < 1) problems.push("no CPU is allowed");
  if (allowed > expected.cpuCores) {
    problems.push(`affinity allows ${allowed} CPUs, ceiling is ${expected.cpuCores}`);
  }
  if (Number(facts.apiPort) !== expected.apiPort) {
    problems.push(`apiPort ${facts.apiPort} != ${expected.apiPort}`);
  }
  if (Number(facts.seccomp) !== 2) problems.push("seccomp filter mode is not 2");
  return problems;
}

/** Parse the kernel status file into a field map. */
function parseStatus(status: string): Map<string, string> {
  const fields = new Map<string, string>();
  for (const line of status.split("\n")) {
    const index = line.indexOf(":");
    if (index > 0) fields.set(line.slice(0, index), line.slice(index + 1).trim());
  }
  return fields;
}

/** Verify from the host that the container process has the intended posture. */
export async function verifyHostPosture(pid: number, cpuCores: number): Promise<string[]> {
  const problems: string[] = [];
  const status = parseStatus(await readFile(`/proc/${pid}/status`, "utf8"));
  for (const field of ["CapInh", "CapPrm", "CapEff", "CapBnd", "CapAmb"]) {
    const value = status.get(field) ?? "";
    if (!/^0+$/.test(value)) problems.push(`${field} is ${value}, expected 0`);
  }
  if (status.get("NoNewPrivs") !== "1") problems.push("NoNewPrivs is not 1");
  if (status.get("Seccomp") !== "2") problems.push("seccomp filter mode is not 2");
  const allowed = countCpuList(status.get("Cpus_allowed_list") ?? "");
  if (allowed > cpuCores) {
    problems.push(`host affinity allows ${allowed} CPUs, ceiling is ${cpuCores}`);
  }
  const uid = status.get("Uid") ?? "";
  if (uid.split(/\s+/)[0] === "0") problems.push("container process runs as host uid 0");
  return problems;
}

export type CpuGovernance = {
  controllerAvailable: boolean;
  quotaApplied: boolean;
  detail: string;
};

/**
 * Apply a cgroup CPU quota when the cpu controller is delegated to the user
 * slice. When it is not, the affinity ceiling (enforced inside the sandbox and
 * verified above) remains the effective limit; this is reported honestly.
 */
export async function applyCpuQuota(
  pid: number,
  quotaMicros: number,
  periodMicros = 100_000
): Promise<CpuGovernance> {
  try {
    const cgroup = await readFile(`/proc/${pid}/cgroup`, "utf8");
    const line = cgroup.split("\n").find((entry) => entry.startsWith("0::"));
    const relative = line ? line.slice(3) : "";
    if (!relative) {
      return { controllerAvailable: false, quotaApplied: false, detail: "no cgroup v2 path" };
    }
    const cpuMaxPath = `/sys/fs/cgroup${relative}/cpu.max`;
    try {
      await writeFile(cpuMaxPath, `${quotaMicros} ${periodMicros}\n`);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? "unknown";
      return {
        controllerAvailable: false,
        quotaApplied: false,
        detail: `cpu.max is not writable (${code}); cpu controller not delegated`
      };
    }
    const applied = (await readFile(cpuMaxPath, "utf8")).trim();
    const expected = `${quotaMicros} ${periodMicros}`;
    if (applied !== expected) {
      return {
        controllerAvailable: true,
        quotaApplied: false,
        detail: `cpu.max is "${applied}", expected "${expected}"`
      };
    }
    return { controllerAvailable: true, quotaApplied: true, detail: applied };
  } catch (error) {
    return {
      controllerAvailable: false,
      quotaApplied: false,
      detail: error instanceof Error ? error.message : String(error)
    };
  }
}

type Relay = { close: () => Promise<void> };

async function startEgressRelay(
  socketPath: string,
  target: URL,
  prefixes: readonly string[]
): Promise<Relay> {
  await unlink(socketPath).catch(() => undefined);
  const server = createHttpServer((request, response) => {
    if (!egressPathAllowed(request.url, prefixes)) {
      response.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
      response.end("egress denied\n");
      return;
    }
    const send = target.protocol === "https:" ? httpsRequest : httpRequest;
    const upstream = send(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || (target.protocol === "https:" ? 443 : 80),
        path: request.url,
        method: request.method,
        headers: { ...request.headers, host: target.host }
      },
      (upstreamResponse) => {
        response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers);
        upstreamResponse.pipe(response);
      }
    );
    upstream.on("error", () => {
      if (!response.headersSent) response.writeHead(502);
      response.end();
    });
    request.pipe(upstream);
  });
  server.requestTimeout = 0;
  server.headersTimeout = 0;
  server.timeout = 0;
  await new Promise<void>((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen(socketPath, () => resolvePromise());
  });
  return {
    close: () =>
      new Promise<void>((resolvePromise) => {
        server.close(() => resolvePromise());
        server.closeAllConnections?.();
      })
  };
}

async function startApiRelay(publishedPort: number, socketPath: string): Promise<Relay> {
  const server = createTcpServer((client) => {
    const upstream = netConnect(socketPath);
    upstream.on("error", () => client.destroy());
    client.on("error", () => upstream.destroy());
    client.pipe(upstream).pipe(client);
  });
  await new Promise<void>((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen(publishedPort, "127.0.0.1", () => resolvePromise());
  });
  return {
    close: () =>
      new Promise<void>((resolvePromise) => {
        server.close(() => resolvePromise());
      })
  };
}

function unitName(sandboxId: string): string {
  return `rf-hermes-${sandboxId}`;
}

function containerId(sandboxId: string): string {
  return `rf-${sandboxId}`;
}

export class OciSandboxDriver implements SandboxDriver {
  readonly name = "oci" as const;
  private readonly relays = new Map<string, Relay[]>();

  constructor(private readonly config: AgentConfig) {}

  private requireConfig(): void {
    const missing: string[] = [];
    if (!this.config.ociRuntimePath || !existsSync(this.config.ociRuntimePath)) {
      missing.push("AGENT_OCI_RUNTIME");
    }
    if (!this.config.ociRootfsPath || !existsSync(join(this.config.ociRootfsPath, "opt/hermes/.venv/bin/hermes"))) {
      missing.push("AGENT_OCI_ROOTFS");
    }
    if (!this.config.ociSeccompPath || !existsSync(this.config.ociSeccompPath)) {
      missing.push("AGENT_OCI_SECCOMP");
    }
    if (!this.config.ociImageDigest) {
      missing.push("AGENT_OCI_IMAGE_DIGEST");
    }
    if (this.config.egressAllowlist.length === 0) {
      missing.push("AGENT_EGRESS_ALLOWLIST");
    }
    if (missing.length > 0) {
      throw new AgentError(
        "UNAVAILABLE",
        `The OCI sandbox runtime is not fully configured (${missing.join(", ")}); refusing to start Hermes`
      );
    }
    const llm = new URL(this.config.llmProxyBaseUrl);
    const tools = new URL(this.config.toolGatewayBaseUrl);
    if (llm.origin !== tools.origin) {
      throw new AgentError(
        "UNAVAILABLE",
        "The LLM Proxy and Tool Gateway must share one origin for the sandbox egress broker"
      );
    }
    if (llm.protocol !== "http:" && llm.protocol !== "https:") {
      throw new AgentError("UNAVAILABLE", "The sandbox egress origin must be http or https");
    }
    try {
      // The entrypoint's in-container bridge and Landlock policy hardcode the
      // 127.0.0.1:3000 loopback relay. Reject any origin that cannot reach it
      // before provisioning so a public APP_URL cannot silently break runs.
      assertOciProxyUrl(this.config.llmProxyBaseUrl, "AGENT_LLM_PROXY_BASE_URL");
      assertOciProxyUrl(this.config.toolGatewayBaseUrl, "AGENT_TOOL_GATEWAY_BASE_URL");
    } catch (error) {
      throw new AgentError(
        "UNAVAILABLE",
        error instanceof Error ? error.message : "Invalid OCI proxy configuration"
      );
    }
  }

  private async teardown(sandboxId: string): Promise<void> {
    const unit = unitName(sandboxId);
    await execFileAsync("systemctl", ["--user", "stop", `${unit}.scope`]).catch(() => undefined);
    await execFileAsync("systemctl", ["--user", "reset-failed", `${unit}.scope`]).catch(() => undefined);
    if (this.config.ociRuntimePath) {
      await execFileAsync(this.config.ociUnsharePath, [
        "-Ur",
        this.config.ociRuntimePath,
        "--root",
        this.config.ociStateRoot,
        "delete",
        "--force",
        containerId(sandboxId)
      ]).catch(() => undefined);
    }
    for (const relay of this.relays.get(sandboxId) ?? []) {
      await relay.close().catch(() => undefined);
    }
    this.relays.delete(sandboxId);
  }

  private async containerPid(sandboxId: string): Promise<number | null> {
    try {
      const { stdout } = await execFileAsync(this.config.ociUnsharePath, [
        "-Ur",
        this.config.ociRuntimePath,
        "--root",
        this.config.ociStateRoot,
        "state",
        containerId(sandboxId)
      ]);
      const state = JSON.parse(stdout) as { pid?: number };
      return typeof state.pid === "number" && state.pid > 0 ? state.pid : null;
    } catch {
      return null;
    }
  }

  async provision(input: ProvisionInput): Promise<ProvisionResult> {
    this.requireConfig();
    await this.teardown(input.sandboxId);

    // The persistent home is bound to the server-resolved ResearchFlow user,
    // never to a model-supplied id or a Workspace id. A missing marker, a
    // symlink, a wrong owner or a different user's marker fails closed.
    const home = await ensureSandboxHome({ root: this.config.sandboxRoot, userId: input.userId });
    const bundle = join(this.config.ociBundleRoot, input.sandboxId);
    const sockets = join(bundle, "sockets");
    await mkdir(sockets, { recursive: true, mode: 0o700 });
    await mkdir(this.config.ociStateRoot, { recursive: true, mode: 0o700 });

    if (this.config.skillsEnabled) {
      if (!this.config.bundledSkillsPath || !existsSync(this.config.bundledSkillsPath)) {
        throw new AgentError(
          "UNAVAILABLE",
          "The ResearchFlow bundled skills directory is missing; set AGENT_BUNDLED_SKILLS_PATH"
        );
      }
    }

    await mkdir(join(home, "plugins", "model-providers", "researchflow"), {
      recursive: true,
      mode: 0o700
    });
    try {
      await cp(this.config.hermesPluginPath, join(home, "plugins", "researchflow_hermes"), {
        recursive: true,
        force: true
      });
    } catch {
      throw new AgentError(
        "UNAVAILABLE",
        "The ResearchFlow Hermes plugin source is missing; set AGENT_HERMES_PLUGIN_PATH"
      );
    }
    await writeFile(
      join(home, "config.yaml"),
      renderHermesConfig({
        maxTurns: this.config.maxTurns,
        llmProxyBaseUrl: this.config.llmProxyBaseUrl,
        memoryEnabled: this.config.memoryEnabled,
        userProfileEnabled: this.config.memoryEnabled,
        memoryWriteApproval: this.config.memoryWriteApproval,
        skillsEnabled: this.config.skillsEnabled,
        skillsWriteApproval: this.config.skillsWriteApproval,
        bundledSkillsDir: this.config.skillsEnabled ? "/opt/researchflow-skills" : undefined
      }),
      { mode: 0o600 }
    );
    await writeFile(
      join(home, "plugins", "model-providers", "researchflow", "__init__.py"),
      renderProviderPlugin(),
      { mode: 0o600 }
    );
    await writeFile(
      join(home, "plugins", "model-providers", "researchflow", "plugin.yaml"),
      PROVIDER_PLUGIN_YAML,
      { mode: 0o600 }
    );

    const port = await freePort();
    const endpoint = `http://127.0.0.1:${port}`;
    const descriptor: SandboxDescriptor = {
      id: input.sandboxId,
      agentId: input.agentId,
      userId: input.userId,
      driver: "oci",
      endpoint,
      homePath: home,
      runtimeVersion: this.config.hermesVersion,
      token: input.token
    };
    assertSandboxDescriptor(descriptor, this.config);

    const env: Record<string, string> = {
      PATH: CONTAINER_PATH,
      HOME: "/home/hermes",
      HERMES_HOME: "/home/hermes",
      VIRTUAL_ENV: "/opt/hermes/.venv",
      LANG: "C.UTF-8",
      LC_ALL: "C.UTF-8",
      TZ: "UTC",
      PYTHONUNBUFFERED: "1",
      PYTHONDONTWRITEBYTECODE: "1",
      API_SERVER_ENABLED: "true",
      API_SERVER_HOST: "127.0.0.1",
      API_SERVER_PORT: String(port),
      API_SERVER_KEY: input.token,
      RESEARCHFLOW_SANDBOX_ID: input.sandboxId,
      RESEARCHFLOW_LLM_BASE_URL: this.config.llmProxyBaseUrl,
      RESEARCHFLOW_LLM_TOKEN: input.token,
      RESEARCHFLOW_TOOL_GATEWAY_URL: this.config.toolGatewayBaseUrl,
      RESEARCHFLOW_TOOL_GATEWAY_TOKEN: input.token,
      RESEARCHFLOW_EGRESS_ALLOWLIST: this.config.egressAllowlist.join(","),
      RESEARCHFLOW_CPU_CORES: String(this.config.ociCpuCores),
      ...(process.env.RESEARCHFLOW_SECURITY_PROBE === "1"
        ? { RESEARCHFLOW_SECURITY_PROBE: "1" }
        : {})
    };

    const spec = buildOciSpec({
      rootfs: resolve(this.config.ociRootfsPath),
      args: ["/usr/local/bin/hermes-entrypoint.sh"],
      env,
      seccompPath: resolve(this.config.ociSeccompPath),
      homePath: home,
      socketsPath: sockets,
      uid: this.config.ociSandboxUid,
      setupCapabilities: true,
      hostname: `rf-hermes-${input.sandboxId}`.slice(0, 63),
      extraMounts: this.config.skillsEnabled
        ? [
            {
              source: resolve(this.config.bundledSkillsPath),
              destination: "/opt/researchflow-skills"
            }
          ]
        : []
    });
    await writeFile(join(bundle, "config.json"), `${JSON.stringify(spec, null, 2)}\n`, { mode: 0o600 });

    const target = new URL(this.config.llmProxyBaseUrl);
    const prefixes = [pathPrefix(this.config.llmProxyBaseUrl), pathPrefix(this.config.toolGatewayBaseUrl)];
    const egress = await startEgressRelay(join(sockets, "egress.sock"), target, prefixes);
    const api = await startApiRelay(port, join(sockets, "api.sock"));
    this.relays.set(input.sandboxId, [egress, api]);

    const unit = unitName(input.sandboxId);
    const logPath = join(home, "container.log");
    const logFd = openSync(logPath, "a");
    const child = spawn(
      this.config.ociSystemdRunPath,
      [
        "--user",
        "--scope",
        "--quiet",
        "--collect",
        `--unit=${unit}`,
        "-p",
        `MemoryMax=${this.config.ociMemoryMaxBytes}`,
        "-p",
        `TasksMax=${this.config.ociTasksMax}`,
        // Declarative quota: effective only when the cpu controller is
        // delegated. The effective result is verified after start; the
        // affinity ceiling is enforced unconditionally inside the sandbox.
        "-p",
        `CPUQuota=${this.config.ociCpuQuotaMicros / 1000}%`,
        this.config.ociUnsharePath,
        "-Ur",
        this.config.ociRuntimePath,
        "--root",
        this.config.ociStateRoot,
        "run",
        "--bundle",
        bundle,
        containerId(input.sandboxId)
      ],
      { detached: true, stdio: ["ignore", logFd, logFd] }
    );
    child.on("error", () => undefined);
    child.unref();
    closeSync(logFd);

    const healthy = await waitForHealth(descriptor, this.config.sandboxReadyTimeoutMs);
    if (!healthy) {
      await this.teardown(input.sandboxId);
      throw new AgentError("UNAVAILABLE", "The OCI Hermes sandbox did not become healthy");
    }
    const pid = await this.containerPid(input.sandboxId);
    if (!pid) {
      await this.teardown(input.sandboxId);
      throw new AgentError("UNAVAILABLE", "The OCI sandbox did not report a container process");
    }

    // Fail closed unless the live sandbox actually reports the intended
    // posture and the host independently confirms it.
    let facts: RuntimeFacts;
    try {
      facts = JSON.parse(await readFile(join(home, "runtime-facts.json"), "utf8")) as RuntimeFacts;
    } catch {
      await this.teardown(input.sandboxId);
      throw new AgentError("UNAVAILABLE", "The OCI sandbox did not publish its runtime facts");
    }
    const problems = validateRuntimeFacts(facts, {
      uid: this.config.ociSandboxUid,
      cpuCores: this.config.ociCpuCores,
      memoryMaxBytes: this.config.ociMemoryMaxBytes,
      pidsMax: this.config.ociTasksMax,
      apiPort: port,
      requireLandlock: this.config.ociRequireLandlock
    });
    try {
      problems.push(...(await verifyHostPosture(pid, this.config.ociCpuCores)));
    } catch (error) {
      problems.push(
        `host posture could not be read: ${error instanceof Error ? error.message : String(error)}`
      );
    }
    const cpu = await applyCpuQuota(pid, this.config.ociCpuQuotaMicros);
    if (cpu.controllerAvailable && !cpu.quotaApplied) {
      problems.push(`CPU quota was applied but is not effective: ${cpu.detail}`);
    }
    await writeFile(
      join(home, "runtime-verification.json"),
      `${JSON.stringify(
        { sandboxId: input.sandboxId, pid, facts, cpu, problems, verifiedAt: new Date().toISOString() },
        null,
        2
      )}\n`,
      { mode: 0o600 }
    );
    if (problems.length > 0) {
      await this.teardown(input.sandboxId);
      throw new AgentError(
        "UNAVAILABLE",
        `The OCI sandbox posture is invalid: ${problems.join("; ")}`
      );
    }
    return {
      endpoint,
      homePath: home,
      pid,
      runtimeVersion: `${this.config.hermesVersion}@${this.config.ociImageDigest
        .replace(/^sha256:/, "")
        .slice(0, 19)}+ll${facts.landlockAbi}`
    };
  }

  async stop(descriptor: SandboxDescriptor, _graceMs: number): Promise<void> {
    await this.teardown(descriptor.id);
    if (descriptor.homePath) {
      // The runtime home is per user and reused by the next provisioning; the
      // sockets and bundle are transient. Do not delete the home.
      await rm(join(this.config.ociBundleRoot, descriptor.id), { recursive: true, force: true }).catch(
        () => undefined
      );
    }
  }

  async health(descriptor: SandboxDescriptor): Promise<boolean> {
    return new HermesClient({
      baseUrl: descriptor.endpoint,
      token: descriptor.token,
      timeoutMs: 3_000
    }).health();
  }
}

async function waitForHealth(descriptor: SandboxDescriptor, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  const client = new HermesClient({
    baseUrl: descriptor.endpoint,
    token: descriptor.token,
    timeoutMs: 2_000
  });
  while (Date.now() < deadline) {
    if (await client.health()) return true;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
  }
  return false;
}
