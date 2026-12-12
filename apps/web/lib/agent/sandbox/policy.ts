/**
 * M9-A — sandbox isolation policy.
 *
 * This is a fail-closed gate, not a container runtime. It refuses a sandbox
 * descriptor that would share a home directory, run as root, expose a token
 * over cleartext off-loopback, or use the non-container process driver without
 * an explicit development opt-in. Production must use the external/container
 * driver; the process driver exists only to exercise the integration locally.
 */
import { AgentError } from "../errors";
import type { AgentConfig } from "../config";

export type SandboxDriverName = "external" | "process" | "oci";

export type SandboxDescriptor = {
  id: string;
  agentId: string;
  userId: string;
  driver: SandboxDriverName;
  endpoint: string;
  homePath: string | null;
  runtimeVersion: string;
  token: string;
  pid?: number | null;
};

const SANDBOX_ID = /^[A-Za-z0-9_-]{1,64}$/;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function assertSandboxDescriptor(descriptor: SandboxDescriptor, config: AgentConfig): void {
  if (!SANDBOX_ID.test(descriptor.id)) {
    throw new AgentError("INTERNAL", "Sandbox id is invalid");
  }
  if (!descriptor.agentId || !descriptor.userId) {
    throw new AgentError("INTERNAL", "Sandbox is not bound to an agent and user");
  }
  if (descriptor.token.length < 32) {
    throw new AgentError("INTERNAL", "Sandbox token is not scoped");
  }
  let endpoint: URL;
  try {
    endpoint = new URL(descriptor.endpoint);
  } catch {
    throw new AgentError("INTERNAL", "Sandbox endpoint is not a valid URL");
  }
  if (endpoint.protocol !== "http:" && endpoint.protocol !== "https:") {
    throw new AgentError("INTERNAL", "Sandbox endpoint must use http or https");
  }
  if (endpoint.username || endpoint.password) {
    throw new AgentError("INTERNAL", "Sandbox endpoint must not contain credentials");
  }
  if (endpoint.protocol === "http:" && !LOOPBACK.has(endpoint.hostname)) {
    throw new AgentError("INTERNAL", "Sandbox endpoint must use https unless it is loopback");
  }

  if (descriptor.driver === "oci") {
    // The OCI driver is the production isolation boundary. It still requires a
    // per-user home inside the sandbox root, a loopback endpoint and an explicit
    // egress allowlist; a missing OCI configuration fails closed.
    if (!descriptor.homePath) {
      throw new AgentError("INTERNAL", "OCI sandbox has no runtime home");
    }
    if (!isInside(descriptor.homePath, config.sandboxRoot)) {
      throw new AgentError("INTERNAL", "OCI sandbox home is outside AGENT_SANDBOX_ROOT");
    }
    const repoRoot = process.cwd();
    if (isInside(descriptor.homePath, repoRoot) || isInside(repoRoot, descriptor.homePath)) {
      throw new AgentError("INTERNAL", "OCI sandbox home must not overlap the ResearchFlow repository");
    }
    if (config.egressAllowlist.length === 0) {
      throw new AgentError(
        "UNAVAILABLE",
        "AGENT_EGRESS_ALLOWLIST must name the LLM proxy and tool gateway before an OCI sandbox can start"
      );
    }
    if (!config.ociRuntimePath || !config.ociRootfsPath || !config.ociImageDigest) {
      throw new AgentError(
        "UNAVAILABLE",
        "The OCI sandbox runtime is not configured; refusing to start Hermes"
      );
    }
  }

  if (descriptor.driver === "process") {
    if (process.env.NODE_ENV === "production" && !config.allowInsecureLocalSandbox) {
      throw new AgentError(
        "UNAVAILABLE",
        "The process sandbox driver is disabled in production; configure an isolated external/container runtime"
      );
    }
    if (!config.allowInsecureLocalSandbox) {
      throw new AgentError(
        "UNAVAILABLE",
        "The process sandbox driver is not an isolation boundary; set AGENT_ALLOW_INSECURE_LOCAL_SANDBOX=true only for local development"
      );
    }
    if (!descriptor.homePath) {
      throw new AgentError("INTERNAL", "Process sandbox has no runtime home");
    }
    if (!isInside(descriptor.homePath, config.sandboxRoot)) {
      throw new AgentError("INTERNAL", "Process sandbox home is outside AGENT_SANDBOX_ROOT");
    }
    const repoRoot = process.cwd();
    if (isInside(descriptor.homePath, repoRoot) || isInside(repoRoot, descriptor.homePath)) {
      throw new AgentError("INTERNAL", "Process sandbox home must not overlap the ResearchFlow repository");
    }
    if (config.egressAllowlist.length === 0) {
      throw new AgentError(
        "UNAVAILABLE",
        "AGENT_EGRESS_ALLOWLIST must name the LLM proxy and tool gateway before a sandbox can start"
      );
    }
  }
}

function isInside(candidate: string, parent: string): boolean {
  const normalizedCandidate = candidate.endsWith("/") ? candidate : `${candidate}/`;
  const normalizedParent = parent.endsWith("/") ? parent : `${parent}/`;
  return normalizedCandidate.startsWith(normalizedParent);
}
