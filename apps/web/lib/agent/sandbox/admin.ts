/**
 * M9-C — native Hermes memory/skills administration over OCI.
 *
 * The helper runs in a one-shot, unprivileged container over the same pinned
 * Hermes rootfs and the same persistent per-user HOME as the live sandbox. It
 * is the only path ResearchFlow uses to list or apply Hermes' native pending
 * writes, so the native approval gate and native appliers remain authoritative.
 *
 * This module is server-only. It is never reachable from the model, the
 * sandbox gateway or the browser without the owning user's authenticated
 * ResearchFlow session.
 */
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import type { AgentConfig } from "../config";
import { AgentError } from "../errors";
import { ensureSandboxHome } from "./driver";
import { buildOciSpec } from "./oci-driver";

const execFileAsync = promisify(execFile);
const ADMIN_SCRIPT_DESTINATION = "/opt/researchflow-admin/admin_cli.py";
const BUNDLED_SKILLS_DESTINATION = "/opt/researchflow-skills";
const ADMIN_TIMEOUT_MS = 30_000;

export type AdminResult =
  | { ok: true; [key: string]: unknown }
  | { ok: false; error: { code: string; message: string } };

function adminScriptPath(config: AgentConfig): string {
  return resolve(join(config.hermesAdminPath, "admin_cli.py"));
}

function requireAdminConfig(config: AgentConfig): void {
  if (!config.enabled) throw new AgentError("UNAVAILABLE", "The Agent is not enabled");
  if (config.sandboxDriver !== "oci") {
    throw new AgentError("UNAVAILABLE", "Native memory and skills require the OCI sandbox driver");
  }
  const required: Array<[string, string]> = [
    ["AGENT_OCI_RUNTIME", config.ociRuntimePath],
    ["AGENT_OCI_ROOTFS", config.ociRootfsPath],
    ["AGENT_OCI_SECCOMP", config.ociSeccompPath],
    ["AGENT_BUNDLED_SKILLS_PATH", config.bundledSkillsPath]
  ];
  for (const [name, value] of required) {
    if (!value) throw new AgentError("UNAVAILABLE", `${name} is not configured`);
  }
  if (!existsSync(join(config.ociRootfsPath, "opt/hermes/.venv/bin/hermes"))) {
    throw new AgentError("UNAVAILABLE", "The Hermes runtime rootfs is missing");
  }
  if (!existsSync(config.ociRuntimePath) || !existsSync(config.ociSeccompPath)) {
    throw new AgentError("UNAVAILABLE", "The OCI runtime or seccomp profile is missing");
  }
  if (!existsSync(adminScriptPath(config))) {
    throw new AgentError("UNAVAILABLE", "The ResearchFlow Hermes admin helper is missing");
  }
  if (config.skillsEnabled && !existsSync(config.bundledSkillsPath)) {
    throw new AgentError("UNAVAILABLE", "The ResearchFlow bundled skills directory is missing");
  }
}

function parseAdminOutput(stdout: string): AdminResult {
  const lines = stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    try {
      const parsed = JSON.parse(lines[index]!) as AdminResult;
      if (typeof parsed === "object" && parsed !== null && "ok" in parsed) return parsed;
    } catch {
      // Keep scanning: import warnings may precede the JSON document.
    }
  }
  return { ok: false, error: { code: "ADMIN_INVALID_OUTPUT", message: "The admin helper returned no JSON" } };
}

/**
 * Run one admin command for an existing, verified user home.
 *
 * Fail-closed: a missing home, marker mismatch, missing runtime or missing
 * helper is an error. Nothing falls back to ephemeral storage.
 */
export async function runHermesAdmin(
  config: AgentConfig,
  userId: string,
  args: readonly string[]
): Promise<AdminResult> {
  if (!userId) throw new AgentError("UNAVAILABLE", "A user is required for Hermes administration");
  requireAdminConfig(config);
  const home = await ensureSandboxHome({ root: config.sandboxRoot, userId, create: false });

  const bundle = join(config.ociBundleRoot, `admin-${randomUUID()}`);
  const sockets = join(bundle, "sockets");
  const containerId = `rf-admin-${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  await mkdir(sockets, { recursive: true, mode: 0o700 });
  await mkdir(config.ociStateRoot, { recursive: true, mode: 0o700 });

  const extraMounts = [
    {
      source: adminScriptPath(config),
      destination: ADMIN_SCRIPT_DESTINATION
    },
    ...(config.skillsEnabled
      ? [
          {
            source: resolve(config.bundledSkillsPath),
            destination: BUNDLED_SKILLS_DESTINATION
          }
        ]
      : [])
  ];

  const spec = buildOciSpec({
    rootfs: resolve(config.ociRootfsPath),
    args: ["/opt/hermes/.venv/bin/python", ADMIN_SCRIPT_DESTINATION, ...args],
    env: {
      PATH: "/opt/hermes/.venv/bin:/usr/local/bin:/bin",
      HOME: "/home/hermes",
      HERMES_HOME: "/home/hermes",
      LANG: "C.UTF-8",
      LC_ALL: "C.UTF-8",
      PYTHONUNBUFFERED: "1",
      PYTHONDONTWRITEBYTECODE: "1",
      RESEARCHFLOW_ADMIN_HELPER: "1"
    },
    seccompPath: resolve(config.ociSeccompPath),
    homePath: home,
    socketsPath: sockets,
    uid: config.ociSandboxUid,
    setupCapabilities: false,
    hostname: "rf-admin",
    extraMounts
  });
  // The admin job is trusted server code, but it still runs with the hardened
  // process contract: non-root, no capabilities, read-only root, private
  // namespaces, seccomp and a small process/file-descriptor budget.
  spec.process = {
    ...(spec.process as Record<string, unknown>),
    rlimits: [
      { type: "RLIMIT_NOFILE", hard: 512, soft: 512 },
      { type: "RLIMIT_NPROC", hard: 128, soft: 128 },
      { type: "RLIMIT_CORE", hard: 0, soft: 0 }
    ]
  };

  const { writeFile } = await import("node:fs/promises");
  await writeFile(join(bundle, "config.json"), `${JSON.stringify(spec, null, 2)}\n`, {
    mode: 0o600
  });

  try {
    const { stdout } = await execFileAsync(
      config.ociUnsharePath || "unshare",
      [
        "-Ur",
        config.ociRuntimePath,
        "--root",
        config.ociStateRoot,
        "run",
        "--bundle",
        bundle,
        containerId
      ],
      { timeout: ADMIN_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 }
    );
    return parseAdminOutput(stdout);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { ok: false, error: { code: "ADMIN_FAILED", message: `Hermes admin helper failed: ${detail}` } };
  } finally {
    await execFileAsync(
      config.ociUnsharePath || "unshare",
      ["-Ur", config.ociRuntimePath, "--root", config.ociStateRoot, "delete", "--force", containerId],
      { timeout: 10_000 }
    ).catch(() => undefined);
    await rm(bundle, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** True when the user's persistent home exists with a valid ownership marker. */
export async function hasPersistentHome(config: AgentConfig, userId: string): Promise<boolean> {
  try {
    await ensureSandboxHome({ root: config.sandboxRoot, userId, create: false });
    return true;
  } catch {
    return false;
  }
}
