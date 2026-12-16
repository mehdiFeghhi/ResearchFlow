/**
 * M9-A — Hermes Agent configuration.
 *
 * Read directly from `process.env` rather than the global `getEnv()` schema so
 * the Agent foundation stays disabled (and harmless) unless an operator
 * explicitly turns it on. Nothing here falls back to an insecure shared
 * runtime: an enabled deployment must name a driver and a secret.
 */
import { join } from "node:path";
import runtimeManifest from "../../../../services/hermes/runtime-manifest.json";

export type AgentSandboxDriverName = "external" | "process" | "oci";

export type AgentConfig = {
  readonly enabled: boolean;
  readonly sandboxDriver: AgentSandboxDriverName;
  readonly sandboxRoot: string;
  readonly hermesCommand: string;
  /** Source directory for the ResearchFlow Hermes plugin in the dev driver. */
  readonly hermesPluginPath: string;
  readonly hermesVersion: string;
  readonly hermesCommit: string;
  /** Single-sandbox development endpoint; production uses the AgentSandbox row. */
  readonly hermesExternalBaseUrl: string | null;
  /** HMAC secret for sandbox service tokens. Never sent to the browser. */
  readonly internalSecret: string;
  /** Explicit opt-in required for the non-container process driver. */
  readonly allowInsecureLocalSandbox: boolean;
  /** Hosts the sandbox may reach (LLM proxy + tool gateway). */
  readonly egressAllowlist: readonly string[];
  readonly maxTurns: number;
  readonly maxToolCalls: number;
  readonly runTimeoutMs: number;
  readonly toolTimeoutMs: number;
  readonly toolMaxResultBytes: number;
  /** M9-B — evidence grounding bounds. */
  readonly maxEvidence: number;
  readonly maxEvidencePerSearch: number;
  readonly maxContextChunks: number;
  readonly evidenceExcerptChars: number;
  readonly maxRetrievalOps: number;
  readonly llmProxyBaseUrl: string;
  readonly toolGatewayBaseUrl: string;
  readonly sandboxReadyTimeoutMs: number;
  readonly sandboxStopGraceMs: number;
  readonly llmRequestsPerMinute: number;
  /** M9-D — lifetime of a pending exact-payload domain approval. */
  readonly approvalTtlMs: number;
  /** M10-C — explicit external-research budgets. All are server-enforced. */
  readonly externalSearchMaxPerRun: number;
  readonly externalFetchMaxPerRun: number;
  readonly externalMaxResultsPerSearch: number;
  readonly externalMaxTotalBytes: number;
  readonly externalPageMaxBytes: number;
  readonly externalMaxFetchTextChars: number;
  readonly externalSearchTimeoutMs: number;
  readonly externalFetchTimeoutMs: number;
  readonly externalTotalTimeoutMs: number;
  readonly externalMaxConcurrency: number;
  /** M9-B.4 — OCI runtime (crun) integration. Empty values fail closed. */
  readonly ociRuntimePath: string;
  readonly ociUnsharePath: string;
  readonly ociSystemdRunPath: string;
  readonly ociRootfsPath: string;
  readonly ociStateRoot: string;
  readonly ociBundleRoot: string;
  readonly ociSeccompPath: string;
  readonly ociImageDigest: string;
  readonly ociMemoryMaxBytes: number;
  readonly ociTasksMax: number;
  readonly ociSandboxUid: number;
  /** M9-B.5 — CPU ceiling per sandbox (hard core limit via affinity). */
  readonly ociCpuCores: number;
  /** Cgroup CPU quota in microseconds per 100 ms period, when delegated. */
  readonly ociCpuQuotaMicros: number;
  /** Refuse to run if the kernel did not report an active Landlock domain. */
  readonly ociRequireLandlock: boolean;
  /** M9-C — native Hermes personal memory (MEMORY.md / USER.md). */
  readonly memoryEnabled: boolean;
  /** Stage native memory writes for ResearchFlow approval instead of writing directly. */
  readonly memoryWriteApproval: boolean;
  /** M9-C — native Hermes skills subsystem. */
  readonly skillsEnabled: boolean;
  /** Stage native skill writes for ResearchFlow approval instead of writing directly. */
  readonly skillsWriteApproval: boolean;
  /** Read-only, version-controlled ResearchFlow skill directory mounted into each sandbox. */
  readonly bundledSkillsPath: string;
  /** Trusted native memory/skills admin helper directory. */
  readonly hermesAdminPath: string;
};

// Canonical runtime pin: services/hermes/runtime-manifest.json is the single
// source for Hermes upstream version/commit, image identity and the OCI
// sandbox loopback proxy origin. The Python build/test scripts validate the
// same manifest before producing an image.
export const HERMES_PINNED_COMMIT = runtimeManifest.upstream.commit;
export const HERMES_PINNED_VERSION = runtimeManifest.upstream.version;
export const HERMES_IMAGE_REPOSITORY = runtimeManifest.image.repository;
export const HERMES_IMAGE_TAG = runtimeManifest.image.tag;
export const HERMES_SANDBOX_PROXY_ORIGIN = runtimeManifest.runtime.sandboxProxyUrl;
export const AGENT_RUN_TASK_TYPE = "agent.run";

/** Validate an OCI proxy/tool-gateway URL against the in-sandbox relay origin. */
export function assertOciProxyUrl(rawUrl: string, label: string): void {
  const expected = new URL(HERMES_SANDBOX_PROXY_ORIGIN);
  let actual: URL;
  try {
    actual = new URL(rawUrl);
  } catch {
    throw new Error(`${label} is not a valid URL`);
  }
  if (
    actual.protocol !== "http:" ||
    actual.hostname !== expected.hostname ||
    actual.port !== expected.port
  ) {
    throw new Error(
      `${label} must use ${expected.origin} inside the OCI sandbox egress relay (got ${actual.origin})`
    );
  }
}

function intFromEnv(
  env: Record<string, string | undefined>,
  name: string,
  fallback: number,
  min: number,
  max: number
): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function boolFromEnv(env: Record<string, string | undefined>, name: string, fallback = false): boolean {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new Error(`${name} must be "true" or "false"`);
}

function listFromEnv(env: Record<string, string | undefined>, name: string): readonly string[] {
  const raw = env[name];
  if (!raw) return [];
  return raw
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
}

function stripTrailingSlash(value: string): string {
  return value.endsWith("/") ? value.slice(0, -1) : value;
}

export function readAgentConfig(env: Record<string, string | undefined> = process.env): AgentConfig {
  const enabled = boolFromEnv(env, "AGENT_ENABLED", false);
  // Fail safe in production: the OCI driver is the supported isolated runtime.
  // External mode remains available only when an operator configures it
  // explicitly, and it is never selected implicitly by production defaults.
  const production = env.NODE_ENV === "production" || env.RESEARCHFLOW_DEPLOYMENT_MODE === "production";
  const defaultDriver = production ? "oci" : "external";
  const driverRaw = (env.AGENT_SANDBOX_DRIVER ?? defaultDriver).trim();
  if (driverRaw !== "external" && driverRaw !== "process" && driverRaw !== "oci") {
    throw new Error('AGENT_SANDBOX_DRIVER must be "external", "process" or "oci"');
  }
  const sandboxRoot = env.AGENT_SANDBOX_ROOT ?? "/tmp/researchflow-agent";
  const appUrl = stripTrailingSlash(env.APP_URL ?? "http://localhost:3000");
  // The sandbox reaches ResearchFlow through these internal URLs. They are
  // configuration, not model input, and are never returned to the browser.
  // In OCI mode the default MUST be the in-sandbox loopback relay origin, not
  // the public APP_URL: the sandbox has no DNS/route to the public origin.
  const defaultInternalOrigin = driverRaw === "oci" ? HERMES_SANDBOX_PROXY_ORIGIN : appUrl;
  const llmProxyBaseUrl = stripTrailingSlash(
    env.AGENT_LLM_PROXY_BASE_URL ?? `${defaultInternalOrigin}/api/internal/agent/llm/v1`
  );
  const toolGatewayBaseUrl = stripTrailingSlash(
    env.AGENT_TOOL_GATEWAY_BASE_URL ?? `${defaultInternalOrigin}/api/internal/agent/tools`
  );

  const internalSecret = env.AGENT_INTERNAL_SECRET ?? env.AUTH_SECRET ?? "";
  if (enabled && internalSecret.length < 32) {
    throw new Error("AGENT_INTERNAL_SECRET (or AUTH_SECRET) must be at least 32 characters when the Agent is enabled");
  }
  if (enabled && env.NODE_ENV === "production" && !env.AGENT_INTERNAL_SECRET) {
    // Never derive sandbox service tokens from the session-signing secret in
    // production: a leaked sandbox token must not be able to forge sessions.
    throw new Error("AGENT_INTERNAL_SECRET must be set explicitly in production");
  }

  const hermesExternalBaseUrlRaw = env.AGENT_HERMES_BASE_URL?.trim();
  const hermesExternalBaseUrl = hermesExternalBaseUrlRaw
    ? stripTrailingSlash(hermesExternalBaseUrlRaw)
    : null;

  return {
    enabled,
    sandboxDriver: driverRaw,
    sandboxRoot,
    hermesCommand: env.AGENT_HERMES_COMMAND ?? "hermes",
    hermesPluginPath:
      env.AGENT_HERMES_PLUGIN_PATH ?? join(process.cwd(), "services/hermes-plugin/researchflow_hermes"),
    hermesVersion: env.AGENT_HERMES_VERSION ?? HERMES_PINNED_VERSION,
    hermesCommit: env.AGENT_HERMES_COMMIT ?? HERMES_PINNED_COMMIT,
    hermesExternalBaseUrl,
    internalSecret,
    allowInsecureLocalSandbox: boolFromEnv(env, "AGENT_ALLOW_INSECURE_LOCAL_SANDBOX", false),
    egressAllowlist: listFromEnv(env, "AGENT_EGRESS_ALLOWLIST"),
    maxTurns: intFromEnv(env, "AGENT_MAX_TURNS", 12, 1, 100),
    maxToolCalls: intFromEnv(env, "AGENT_MAX_TOOL_CALLS", 24, 1, 200),
    runTimeoutMs: intFromEnv(env, "AGENT_RUN_TIMEOUT_MS", 300_000, 10_000, 1_800_000),
    toolTimeoutMs: intFromEnv(env, "AGENT_TOOL_TIMEOUT_MS", 30_000, 1_000, 300_000),
    toolMaxResultBytes: intFromEnv(env, "AGENT_TOOL_MAX_RESULT_BYTES", 65_536, 1_024, 1_048_576),
    maxEvidence: intFromEnv(env, "AGENT_MAX_EVIDENCE", 40, 5, 200),
    maxEvidencePerSearch: intFromEnv(env, "AGENT_MAX_EVIDENCE_PER_SEARCH", 12, 1, 12),
    maxContextChunks: intFromEnv(env, "AGENT_MAX_CONTEXT_CHUNKS", 2, 0, 3),
    evidenceExcerptChars: intFromEnv(env, "AGENT_EVIDENCE_EXCERPT_CHARS", 1_200, 200, 4_000),
    maxRetrievalOps: intFromEnv(env, "AGENT_MAX_RETRIEVAL_OPS", 8, 1, 50),
    llmProxyBaseUrl,
    toolGatewayBaseUrl,
    sandboxReadyTimeoutMs: intFromEnv(env, "AGENT_SANDBOX_READY_TIMEOUT_MS", 60_000, 5_000, 600_000),
    sandboxStopGraceMs: intFromEnv(env, "AGENT_SANDBOX_STOP_GRACE_MS", 10_000, 1_000, 120_000),
    llmRequestsPerMinute: intFromEnv(env, "AGENT_LLM_REQUESTS_PER_MINUTE", 120, 1, 10_000),
    approvalTtlMs: intFromEnv(env, "AGENT_APPROVAL_TTL_MS", 1_800_000, 60_000, 86_400_000),
    // M10-C — external research is opt-in per Workspace; these ceilings bound
    // what an enabled Workspace can ask the Agent to do in one run.
    externalSearchMaxPerRun: intFromEnv(env, "AGENT_EXTERNAL_SEARCH_MAX_PER_RUN", 6, 1, 30),
    externalFetchMaxPerRun: intFromEnv(env, "AGENT_EXTERNAL_FETCH_MAX_PER_RUN", 4, 1, 20),
    externalMaxResultsPerSearch: intFromEnv(env, "AGENT_EXTERNAL_MAX_RESULTS_PER_SEARCH", 6, 1, 10),
    externalMaxTotalBytes: intFromEnv(env, "AGENT_EXTERNAL_MAX_TOTAL_BYTES", 262_144, 16_384, 4_194_304),
    externalPageMaxBytes: intFromEnv(env, "AGENT_EXTERNAL_PAGE_MAX_BYTES", 262_144, 16_384, 2_097_152),
    externalMaxFetchTextChars: intFromEnv(env, "AGENT_EXTERNAL_MAX_FETCH_TEXT_CHARS", 12_000, 1_000, 100_000),
    externalSearchTimeoutMs: intFromEnv(env, "AGENT_EXTERNAL_SEARCH_TIMEOUT_MS", 15_000, 1_000, 60_000),
    externalFetchTimeoutMs: intFromEnv(env, "AGENT_EXTERNAL_FETCH_TIMEOUT_MS", 20_000, 1_000, 60_000),
    externalTotalTimeoutMs: intFromEnv(env, "AGENT_EXTERNAL_TOTAL_TIMEOUT_MS", 60_000, 5_000, 300_000),
    externalMaxConcurrency: intFromEnv(env, "AGENT_EXTERNAL_MAX_CONCURRENCY", 2, 1, 8),
    ociRuntimePath: (env.AGENT_OCI_RUNTIME ?? "").trim(),
    ociUnsharePath: (env.AGENT_OCI_UNSHARE ?? "unshare").trim(),
    ociSystemdRunPath: (env.AGENT_OCI_SYSTEMD_RUN ?? "systemd-run").trim(),
    ociRootfsPath: (env.AGENT_OCI_ROOTFS ?? "").trim(),
    ociStateRoot: env.AGENT_OCI_STATE_ROOT ?? join(sandboxRoot, "oci-state"),
    ociBundleRoot: env.AGENT_OCI_BUNDLE_ROOT ?? join(sandboxRoot, "oci-bundles"),
    ociSeccompPath:
      env.AGENT_OCI_SECCOMP ?? join(process.cwd(), "services/hermes/seccomp.json"),
    ociImageDigest: (env.AGENT_OCI_IMAGE_DIGEST ?? "").trim(),
    ociMemoryMaxBytes: intFromEnv(env, "AGENT_OCI_MEMORY_MAX_BYTES", 1_073_741_824, 67_108_864, 8_589_934_592),
    ociTasksMax: intFromEnv(env, "AGENT_OCI_TASKS_MAX", 512, 32, 4096),
    ociSandboxUid: intFromEnv(env, "AGENT_OCI_SANDBOX_UID", 10001, 1000, 65535),
    ociCpuCores: intFromEnv(env, "AGENT_OCI_CPU_CORES", 1, 1, 64),
    ociCpuQuotaMicros: intFromEnv(env, "AGENT_OCI_CPU_QUOTA_MICROS", 100_000, 10_000, 6_400_000),
    ociRequireLandlock: boolFromEnv(env, "AGENT_OCI_REQUIRE_LANDLOCK", true),
    memoryEnabled: boolFromEnv(env, "AGENT_MEMORY_ENABLED", true),
    memoryWriteApproval: boolFromEnv(env, "AGENT_MEMORY_WRITE_APPROVAL", true),
    skillsEnabled: boolFromEnv(env, "AGENT_SKILLS_ENABLED", true),
    skillsWriteApproval: boolFromEnv(env, "AGENT_SKILLS_WRITE_APPROVAL", true),
    bundledSkillsPath:
      (env.AGENT_BUNDLED_SKILLS_PATH ?? "").trim() ||
      join(process.cwd(), "deploy/hermes-skills"),
    hermesAdminPath:
      (env.AGENT_HERMES_ADMIN_PATH ?? "").trim() ||
      join(process.cwd(), "deploy/hermes-admin")
  };
}

let cached: AgentConfig | undefined;

export function getAgentConfig(): AgentConfig {
  if (!cached) cached = readAgentConfig();
  return cached;
}

/** Test seam: forget the memoized config after changing process.env. */
export function resetAgentConfigForTests(): void {
  cached = undefined;
}
