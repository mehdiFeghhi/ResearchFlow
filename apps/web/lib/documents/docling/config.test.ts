import { describe, expect, it } from "vitest";
import { resolveDoclingConfig } from "./config";
import type { DoclingRuntimeConfig } from "./types";

const base = {
  DOCLING_SERVICE_URL: "https://docling.example.com/convert",
  DOCLING_API_KEY: undefined,
  DOCLING_TIMEOUT_MS: 120_000,
  DOCLING_MAX_RETRIES: 1,
  DOCLING_ALLOW_PRIVATE_NETWORK: "false" as const,
  DOCLING_TRUSTED_HOSTS: undefined
};

describe("resolveDoclingConfig", () => {
  it("returns null without a URL", () => {
    expect(resolveDoclingConfig({ ...base, DOCLING_SERVICE_URL: undefined })).toBeNull();
  });

  it("rejects invalid and credential-bearing URLs", () => {
    expect(resolveDoclingConfig({ ...base, DOCLING_SERVICE_URL: "nope" })).toBeNull();
    expect(
      resolveDoclingConfig({ ...base, DOCLING_SERVICE_URL: "https://u:p@docling.example.com/x" })
    ).toBeNull();
  });

  it("requires HTTPS for a public host", () => {
    expect(
      resolveDoclingConfig({ ...base, DOCLING_SERVICE_URL: "http://docling.example.com/x" })
    ).toBeNull();
  });

  it("permits an explicitly trusted internal host", () => {
    const config = resolveDoclingConfig({
      ...base,
      DOCLING_SERVICE_URL: "http://docling:8080/convert",
      DOCLING_ALLOW_PRIVATE_NETWORK: "true",
      DOCLING_TRUSTED_HOSTS: "docling"
    });
    expect(config).not.toBeNull();
    expect(config).toMatchObject<Partial<DoclingRuntimeConfig>>({
      serviceUrl: "http://docling:8080/convert",
      allowPrivateNetwork: true,
      trustedPrivateHosts: ["docling"]
    });
  });

  it("does not trust a private host that is not allowlisted", () => {
    expect(
      resolveDoclingConfig({
        ...base,
        DOCLING_SERVICE_URL: "http://docling:8080/convert",
        DOCLING_ALLOW_PRIVATE_NETWORK: "true",
        DOCLING_TRUSTED_HOSTS: "vllm"
      })
    ).toBeNull();
  });

  it("returns a stable fingerprint without URL or key", () => {
    const config = resolveDoclingConfig({ ...base, DOCLING_API_KEY: "secret" })!;
    expect(config.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(config.fingerprint).not.toContain("secret");
    expect(config.fingerprint).not.toContain("docling.example.com");
  });
});
