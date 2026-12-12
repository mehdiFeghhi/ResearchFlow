import { describe, expect, it } from "vitest";
import { readAgentConfig } from "../config";
import { assertSandboxDescriptor, type SandboxDescriptor } from "./policy";
import { renderHermesConfig, sandboxEnvironment } from "./driver";

function config(overrides: Record<string, string> = {}) {
  return readAgentConfig({
    AGENT_ENABLED: "true",
    AGENT_INTERNAL_SECRET: "sandbox-policy-secret-".padEnd(40, "x"),
    AGENT_SANDBOX_DRIVER: "process",
    AGENT_ALLOW_INSECURE_LOCAL_SANDBOX: "true",
    AGENT_SANDBOX_ROOT: "/tmp/researchflow-agent-test",
    AGENT_EGRESS_ALLOWLIST: "llm.internal,tools.internal",
    ...overrides
  });
}

function descriptor(overrides: Partial<SandboxDescriptor> = {}): SandboxDescriptor {
  return {
    id: "sandbox-1",
    agentId: "agent-1",
    userId: "user-1",
    driver: "process",
    endpoint: "http://127.0.0.1:20000",
    homePath: "/tmp/researchflow-agent-test/user-1",
    runtimeVersion: "1.0.0",
    token: "t".repeat(40),
    ...overrides
  };
}

describe("sandbox isolation policy", () => {
  it("accepts a scoped loopback sandbox", () => {
    expect(() => assertSandboxDescriptor(descriptor(), config())).not.toThrow();
  });

  it("refuses the process driver without an explicit development opt-in", () => {
    expect(() =>
      assertSandboxDescriptor(
        descriptor(),
        config({ AGENT_ALLOW_INSECURE_LOCAL_SANDBOX: "false" })
      )
    ).toThrow(/not an isolation boundary/i);
  });

  it("refuses a home outside the configured sandbox root", () => {
    expect(() =>
      assertSandboxDescriptor(descriptor({ homePath: "/tmp/other/user-1" }), config())
    ).toThrow(/outside AGENT_SANDBOX_ROOT/i);
  });

  it("refuses a home that overlaps the repository", () => {
    const inside = `${process.cwd()}/.agent-home`;
    expect(() =>
      assertSandboxDescriptor(descriptor({ homePath: inside }), config({ AGENT_SANDBOX_ROOT: process.cwd() }))
    ).toThrow(/must not overlap/i);
  });

  it("refuses cleartext non-loopback endpoints", () => {
    expect(() =>
      assertSandboxDescriptor(descriptor({ endpoint: "http://hermes.internal:9000" }), config())
    ).toThrow(/https/i);
  });

  it("requires an egress allowlist for the process driver", () => {
    expect(() =>
      assertSandboxDescriptor(descriptor(), config({ AGENT_EGRESS_ALLOWLIST: "" }))
    ).toThrow(/AGENT_EGRESS_ALLOWLIST/i);
  });
});

describe("Hermes config baseline", () => {
  it("disables every dangerous toolset and enables only researchflow", () => {
    const yaml = renderHermesConfig({ maxTurns: 12, llmProxyBaseUrl: "https://app.internal/llm/v1" });
    for (const toolset of [
      "terminal",
      "file",
      "browser",
      "web",
      "code_execution",
      "delegation",
      "cronjob",
      "memory",
      "skills",
      "kanban",
      "computer_use",
      "vision",
      "image_generate",
      "tts",
      "connectors",
      "mcp"
    ]) {
      expect(yaml).toContain(`- ${toolset}`);
    }
    expect(yaml).toContain("api_server:");
    // M9-B.3: the 13 read-only tools must stay eager; the deferral bridge makes
    // a local model call a meta-tool with the wrong arguments.
    expect(yaml).toContain("tools:");
    expect(yaml).toContain("tool_search:");
    expect(yaml).toContain("enabled: off");
    expect(yaml).toContain("- researchflow");
    expect(yaml).toContain("plugins:");
    expect(yaml).toContain("enabled:");
    expect(yaml).toContain("researchflow_hermes");
    expect(yaml).toContain("memory_enabled: false");
    expect(yaml).toContain("user_profile_enabled: false");
    expect(yaml).toContain("max_turns: 12");
  });

  it("never forwards host secrets into the sandbox environment", () => {
    const env = sandboxEnvironment({
      home: "/tmp/researchflow-agent-test/user-1",
      token: "t".repeat(40),
      config: config()
    });
    expect(env.DATABASE_URL).toBeUndefined();
    expect(env.AUTH_SECRET).toBeUndefined();
    expect(env.LLM_API_KEY).toBeUndefined();
    expect(env.S3_SECRET_ACCESS_KEY).toBeUndefined();
    expect(env.API_SERVER_KEY).toBe("t".repeat(40));
    expect(env.RESEARCHFLOW_TOOL_GATEWAY_TOKEN).toBe("t".repeat(40));
  });
});
