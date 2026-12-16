import { describe, expect, it } from "vitest";
import { readAgentConfig } from "./config";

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
});
