import { describe, expect, it } from "vitest";
import { resolveOcrConfig } from "./config";
import type { OcrBackendConfig } from "./types";

/**
 * T3-4a Docling extension — OCR backend configuration and trusted internal
 * endpoint policy. No network call is made by configuration resolution.
 */
const base = {
  OCR_ENABLED: "false" as const,
  OCR_SERVICE_URL: undefined,
  OCR_API_KEY: undefined,
  OCR_TIMEOUT_MS: 120_000,
  OCR_MAX_RETRIES: 1,
  OCR_PROVIDER: "vllm",
  OCR_PRESET: "granite_docling",
  OCR_MODEL: "ibm-granite/granite-docling-258M",
  OCR_MODEL_REVISION: undefined,
  OCR_ALLOW_PRIVATE_NETWORK: "false" as const,
  OCR_TRUSTED_HOSTS: undefined
};

const enabled = {
  ...base,
  OCR_ENABLED: "true" as const,
  OCR_SERVICE_URL: "https://ocr.example.com/v1/chat/completions"
};

describe("resolveOcrConfig", () => {
  it("returns null when OCR is disabled", () => {
    expect(resolveOcrConfig({ ...base, OCR_SERVICE_URL: "https://ocr.example.com" })).toBeNull();
  });

  it("returns null when enabled without a service URL", () => {
    expect(resolveOcrConfig({ ...base, OCR_ENABLED: "true" })).toBeNull();
  });

  it("returns null when no model is named", () => {
    expect(resolveOcrConfig({ ...enabled, OCR_MODEL: "" })).toBeNull();
  });

  it("returns null for an invalid URL", () => {
    expect(resolveOcrConfig({ ...enabled, OCR_SERVICE_URL: "not a url" })).toBeNull();
  });

  it("requires HTTPS for a public endpoint", () => {
    expect(
      resolveOcrConfig({ ...enabled, OCR_SERVICE_URL: "http://ocr.example.com/v1/chat/completions" })
    ).toBeNull();
  });

  it("rejects credentials embedded in the URL", () => {
    expect(
      resolveOcrConfig({
        ...enabled,
        OCR_SERVICE_URL: "https://user:pass@ocr.example.com/v1/chat/completions"
      })
    ).toBeNull();
  });

  it("rejects an arbitrary private endpoint", () => {
    expect(
      resolveOcrConfig({ ...enabled, OCR_SERVICE_URL: "http://127.0.0.1:8000/v1/chat/completions" })
    ).toBeNull();
  });

  it("accepts an explicitly trusted internal endpoint over HTTP", () => {
    const config = resolveOcrConfig({
      ...enabled,
      OCR_SERVICE_URL: "http://vllm:8000",
      OCR_ALLOW_PRIVATE_NETWORK: "true",
      OCR_TRUSTED_HOSTS: "vllm, docling"
    });
    expect(config).not.toBeNull();
    expect(config!.serviceUrl).toBe("http://vllm:8000/v1/chat/completions");
    expect(config!.allowPrivateNetwork).toBe(true);
    expect(config!.trustedHosts).toContain("vllm");
  });

  it("does not duplicate /v1 when the endpoint already includes it", () => {
    const config = resolveOcrConfig({
      ...enabled,
      OCR_SERVICE_URL: "https://ocr.example.com/v1"
    });
    expect(config!.serviceUrl).toBe("https://ocr.example.com/v1/chat/completions");
  });

  it("does not trust private hosts unless both the switch and the host match", () => {
    expect(
      resolveOcrConfig({
        ...enabled,
        OCR_SERVICE_URL: "http://vllm:8000",
        OCR_ALLOW_PRIVATE_NETWORK: "true",
        OCR_TRUSTED_HOSTS: "docling"
      })
    ).toBeNull();
    expect(
      resolveOcrConfig({
        ...enabled,
        OCR_SERVICE_URL: "http://vllm:8000",
        OCR_ALLOW_PRIVATE_NETWORK: "false",
        OCR_TRUSTED_HOSTS: "vllm"
      })
    ).toBeNull();
  });

  it("returns a server-side config for a valid HTTPS endpoint", () => {
    const config = resolveOcrConfig({
      ...enabled,
      OCR_API_KEY: "secret",
      OCR_TIMEOUT_MS: 45_000,
      OCR_MAX_RETRIES: 2
    });
    expect(config).not.toBeNull();
    expect(config).toMatchObject<Partial<OcrBackendConfig>>({
      serviceUrl: "https://ocr.example.com/v1/chat/completions",
      apiKey: "secret",
      provider: "vllm",
      model: "ibm-granite/granite-docling-258M",
      preset: "granite_docling",
      timeoutMs: 45_000,
      maxRetries: 2,
      allowPrivateNetwork: false
    });
    expect(config!.fingerprint).toMatch(/^[0-9a-f]{64}$/);
  });

  it("produces a stable fingerprint without exposing the URL or key", () => {
    const first = resolveOcrConfig({ ...enabled, OCR_API_KEY: "secret" })!;
    const second = resolveOcrConfig({
      ...enabled,
      OCR_API_KEY: "different",
      OCR_MODEL: "other/model"
    })!;
    expect(first.fingerprint).not.toBe(second.fingerprint);
    expect(first.fingerprint).not.toContain("secret");
    expect(first.fingerprint).not.toContain("ocr.example.com");
  });
});
