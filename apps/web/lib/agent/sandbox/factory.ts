/**
 * M9-B.4 — sandbox driver factory.
 *
 * Kept separate from the driver implementations so the OCI driver can import
 * the shared process helpers without a circular module dependency.
 */
import type { AgentConfig } from "../config";
import { ExternalSandboxDriver, ProcessSandboxDriver, type SandboxDriver } from "./driver";
import { OciSandboxDriver } from "./oci-driver";

export type { SandboxDriver };

export function createSandboxDriver(config: AgentConfig): SandboxDriver {
  switch (config.sandboxDriver) {
    case "process":
      return new ProcessSandboxDriver(config);
    case "oci":
      return new OciSandboxDriver(config);
    default:
      return new ExternalSandboxDriver(config);
  }
}
