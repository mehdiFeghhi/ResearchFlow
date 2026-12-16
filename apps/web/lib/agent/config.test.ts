import { describe, expect, it } from "vitest";
import { HERMES_PINNED_COMMIT, HERMES_PINNED_VERSION, assertOciProxyUrl, readAgentConfig } from "./config";

const base = {
  NODE_ENV: "production",
  AUTH_SECRET: "a".repeat(48),
  AGENT_INTERNAL_SECRET: "b".repeat(48)
};

describe("readAgentConfig sandbox driver default", () => {
  it("defaults to the isolated OCI driver in production", () => {
    const config = readAgentConfig(base);
    expect(config.sandboxDriver).toBe("oci");
  });

  it("keeps external as the non-production default", () => {
    const config = readAgentConfig({ ...base, NODE_ENV: "development" });
    expect(config.sandboxDriver).toBe("external");
  });

  it("honors an explicit production driver, including explicit external", () => {
    expect(readAgentConfig({ ...base, AGENT_SANDBOX_DRIVER: "external" }).sandboxDriver).toBe(
      "external"
    );
    expect(readAgentConfig({ ...base, AGENT_SANDBOX_DRIVER: "oci" }).sandboxDriver).toBe("oci");
  });

  it("rejects unknown drivers", () => {
    expect(() => readAgentConfig({ ...base, AGENT_SANDBOX_DRIVER: "bogus" })).toThrow(
      /AGENT_SANDBOX_DRIVER/
    );
  });

  it("derives OCI proxy URLs from the sandbox loopback origin, not public APP_URL", () => {
    const config = readAgentConfig({
      ...base,
      AGENT_SANDBOX_DRIVER: "oci",
      APP_URL: "https://researchflow.example.org"
    });
    expect(config.llmProxyBaseUrl).toBe("http://127.0.0.1:3000/api/internal/agent/llm/v1");
    expect(config.toolGatewayBaseUrl).toBe("http://127.0.0.1:3000/api/internal/agent/tools");
    expect(HERMES_PINNED_VERSION).toBe("1.0.0");
    expect(HERMES_PINNED_COMMIT).toBe("2e0157dd930767521e3f9ed1a7f61a7b59a0576d");
  });

  it("fails closed when an explicit OCI proxy URL does not target the loopback relay", () => {
    expect(() => assertOciProxyUrl("http://127.0.0.1:3000/api/internal/agent/llm/v1", "LLM")).not.toThrow();
    expect(() => assertOciProxyUrl("https://researchflow.example.org/api/internal/agent/llm/v1", "LLM")).toThrow(
      /must use http:\/\/127\.0\.0\.1:3000/
    );
    expect(() => assertOciProxyUrl("http://127.0.0.1:3001/api/internal/agent/llm/v1", "LLM")).toThrow(
      /must use http:\/\/127\.0\.0\.1:3000/
    );
    expect(() => assertOciProxyUrl("http://127.0.0.1:3000/api/internal/agent/llm/v1", "LLM")).not.toThrow();
  });
});
