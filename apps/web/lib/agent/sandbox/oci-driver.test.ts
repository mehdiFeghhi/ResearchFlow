import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readAgentConfig } from "../config";
import { createSandboxDriver } from "./factory";
import { OciSandboxDriver } from "./oci-driver";
import { buildOciSpec, egressPathAllowed } from "./oci-driver";

function seccompFile(): string {
  const dir = mkdtempSync(join(tmpdir(), "m9b4-seccomp-"));
  const path = join(dir, "seccomp.json");
  writeFileSync(
    path,
    JSON.stringify({
      defaultAction: "SCMP_ACT_ERRNO",
      defaultErrnoRet: 38,
      architectures: ["SCMP_ARCH_X86_64"],
      syscalls: [
        { names: ["mount", "ptrace", "unshare"], action: "SCMP_ACT_ERRNO", errnoRet: 1 },
        { names: ["read", "write", "exit_group"], action: "SCMP_ACT_ALLOW" }
      ]
    })
  );
  return path;
}

describe("M9-B.4 OCI runtime spec", () => {
  it("runs as UID 10001 with no capabilities and a read-only root", () => {
    const spec = buildOciSpec({
      rootfs: "/var/lib/researchflow/hermes-rootfs",
      args: ["/usr/local/bin/hermes-entrypoint.sh"],
      env: { HOME: "/home/hermes" },
      seccompPath: seccompFile(),
      homePath: "/var/lib/researchflow/sandboxes/u1",
      socketsPath: "/var/lib/researchflow/bundles/s1/sockets",
      uid: 10001,
      setupCapabilities: false,
      hostname: "rf-hermes-s1"
    }) as {
      process: {
        user: { uid: number; gid: number };
        capabilities: Record<string, string[]>;
        noNewPrivileges: boolean;
        rlimits: Array<{ type: string }>;
      };
      root: { readonly: boolean };
      linux: {
        namespaces: Array<{ type: string }>;
        uidMappings: Array<{ containerID: number; hostID: number; size: number }>;
        seccomp: { defaultAction: string; syscalls: Array<{ names: string[]; action: string }> };
      };
      mounts: Array<{ destination: string; type: string; options?: string[] }>;
    };

    expect(spec.process.user).toEqual({ uid: 10001, gid: 10001 });
    expect(spec.process.noNewPrivileges).toBe(true);
    expect(spec.root.readonly).toBe(true);
    for (const set of Object.values(spec.process.capabilities)) {
      expect(set).toEqual([]);
    }
    expect(spec.linux.namespaces.map((namespace) => namespace.type)).toEqual(
      expect.arrayContaining(["user", "pid", "ipc", "uts", "mount", "network"])
    );
    expect(spec.linux.uidMappings).toEqual([{ containerID: 10001, hostID: 0, size: 1 }]);
    expect(spec.linux.seccomp.defaultAction).toBe("SCMP_ACT_ERRNO");
    const denied = spec.linux.seccomp.syscalls.find((rule) => rule.action === "SCMP_ACT_ERRNO");
    expect(denied?.names).toEqual(expect.arrayContaining(["mount", "ptrace", "unshare"]));
    expect(spec.mounts.map((mount) => mount.destination)).toEqual(
      expect.arrayContaining(["/proc", "/dev", "/tmp", "/sys", "/home/hermes", "/run/rf"])
    );
    expect(spec.mounts.find((mount) => mount.destination === "/home/hermes")?.options).toContain("rw");
    expect(spec.process.rlimits.map((limit) => limit.type)).toEqual(
      expect.arrayContaining(["RLIMIT_NOFILE", "RLIMIT_NPROC", "RLIMIT_CORE"])
    );
  });

  it("grants only the setup capabilities when the entrypoint needs them", () => {
    const spec = buildOciSpec({
      rootfs: "/rootfs",
      args: ["/usr/local/bin/hermes-entrypoint.sh"],
      env: {},
      seccompPath: seccompFile(),
      homePath: "/home",
      socketsPath: "/sockets",
      uid: 10001,
      setupCapabilities: true,
      hostname: "rf"
    }) as { process: { capabilities: Record<string, string[]> } };
    expect(spec.process.capabilities.effective).toEqual(["CAP_NET_ADMIN", "CAP_SETPCAP"]);
    // Ambient capabilities require the inheritable set; otherwise the shell
    // cannot pass them to netup after exec.
    expect(spec.process.capabilities.inheritable).toEqual(["CAP_NET_ADMIN", "CAP_SETPCAP"]);
    expect(spec.process.capabilities.ambient).toEqual(["CAP_NET_ADMIN", "CAP_SETPCAP"]);
  });
});

describe("M9-B.4 egress allowlist", () => {
  const prefixes = ["/api/internal/agent/llm/v1/", "/api/internal/agent/tools/"];

  it("allows only the LLM Proxy and Tool Gateway paths", () => {
    expect(egressPathAllowed("/api/internal/agent/llm/v1/chat/completions", prefixes)).toBe(true);
    expect(egressPathAllowed("/api/internal/agent/tools/research.search_evidence", prefixes)).toBe(true);
    expect(egressPathAllowed("/api/internal/agent/tools/x?y=1", prefixes)).toBe(true);
  });

  it("denies every other path, traversal and absolute URL", () => {
    expect(egressPathAllowed("/login", prefixes)).toBe(false);
    // The bare proxy base is inside the approved prefix (Hermes calls it).
    expect(egressPathAllowed("/api/internal/agent/llm/v1", prefixes)).toBe(true);
    expect(egressPathAllowed("/api/internal/agent/tools/../../login", prefixes)).toBe(false);
    expect(egressPathAllowed("http://evil.example/api/internal/agent/tools/x", prefixes)).toBe(false);
    expect(egressPathAllowed(undefined, prefixes)).toBe(false);
  });
});

describe("M9-B.4 OCI fail-closed configuration", () => {
  it("refuses to provision without a runtime, image digest or seccomp profile", async () => {
    const config = readAgentConfig({
      AGENT_ENABLED: "true",
      AGENT_INTERNAL_SECRET: "m9b4-test-secret-0123456789abcdef0123456789abcdef",
      AGENT_SANDBOX_DRIVER: "oci",
      AGENT_EGRESS_ALLOWLIST: "127.0.0.1,localhost",
      APP_URL: "http://127.0.0.1:3000",
      AGENT_SANDBOX_ROOT: "/tmp/m9b4-test-sandboxes"
    });
    expect(config.sandboxDriver).toBe("oci");
    const driver = new OciSandboxDriver(config);
    await expect(
      driver.provision({
        sandboxId: "s1",
        agentId: "a1",
        userId: "u1",
        token: "t".repeat(40)
      })
    ).rejects.toThrow(/not fully configured/i);
  });

  it("the factory selects the OCI driver without falling back to process", () => {
    const config = readAgentConfig({
      AGENT_ENABLED: "true",
      AGENT_INTERNAL_SECRET: "m9b4-test-secret-0123456789abcdef0123456789abcdef",
      AGENT_SANDBOX_DRIVER: "oci",
      AGENT_EGRESS_ALLOWLIST: "127.0.0.1"
    });
    expect(createSandboxDriver(config).name).toBe("oci");
  });
});
