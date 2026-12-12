/**
 * M9-B.4 — OCI sandbox driver smoke test.
 *
 * Provisions a real OCI Hermes sandbox through the production driver, checks
 * health and data-plane auth through the host ingress broker, then tears it
 * down unless --keep is passed.
 *
 *   source /tmp/opencode/m9b4-env.sh
 *   pnpm --filter @paper-viewer/db exec tsx ../../apps/web/scripts/m9b4-oci-smoke.ts
 */
import { randomUUID } from "node:crypto";
import { readAgentConfig } from "../lib/agent/config";
import { OciSandboxDriver } from "../lib/agent/sandbox/oci-driver";

const keep = process.argv.includes("--keep");

async function main() {
  const config = readAgentConfig(process.env);
  if (config.sandboxDriver !== "oci") {
    throw new Error("AGENT_SANDBOX_DRIVER must be oci for this smoke test");
  }
  const driver = new OciSandboxDriver(config);
  const sandboxId = `m9b4smoke${Date.now().toString(36)}`;
  const token = randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "");
  const started = Date.now();
  const result = await driver.provision({
    sandboxId,
    agentId: "m9b4-smoke-agent",
    userId: "m9b4-smoke-user",
    token
  });
  const health = await driver.health({
    id: sandboxId,
    agentId: "m9b4-smoke-agent",
    userId: "m9b4-smoke-user",
    driver: "oci",
    endpoint: result.endpoint,
    homePath: result.homePath,
    runtimeVersion: result.runtimeVersion,
    token
  });
  const unauthorized = await fetch(`${result.endpoint}/v1/runs/unknown`, {
    signal: AbortSignal.timeout(5_000)
  }).then((response) => response.status);
  const authorized = await fetch(`${result.endpoint}/v1/runs/unknown`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(5_000)
  }).then((response) => response.status);

  const summary = {
    sandboxId,
    endpoint: result.endpoint,
    homePath: result.homePath,
    pid: result.pid,
    runtimeVersion: result.runtimeVersion,
    health,
    unauthorizedStatus: unauthorized,
    authorizedStatus: authorized,
    durationMs: Date.now() - started
  };
  console.log(JSON.stringify(summary, null, 2));

  if (!keep) {
    await driver.stop(
      {
        id: sandboxId,
        agentId: "m9b4-smoke-agent",
        userId: "m9b4-smoke-user",
        driver: "oci",
        endpoint: result.endpoint,
        homePath: result.homePath,
        runtimeVersion: result.runtimeVersion,
        token
      },
      10_000
    );
    console.log("stopped");
  }
  if (!health || unauthorized !== 401) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
