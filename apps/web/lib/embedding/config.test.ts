import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertEmbeddingDestination,
  normalizeEmbeddingDestination,
  readEmbeddingApiKey,
  resolveEmbeddingConfig,
  resolveEmbeddingConfigMetadata,
  resolveEmbeddingContract,
  type EmbeddingConfigDb,
  type EmbeddingConfigRow
} from "./config";
import type { EmbeddingServiceConfig } from "./service-config";

const { decryptApiKey } = vi.hoisted(() => ({ decryptApiKey: vi.fn(() => "sk-decrypted") }));

vi.mock("@paper-viewer/db", () => ({ prisma: {} }));
vi.mock("../llm-key-store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../llm-key-store")>();
  return { ...actual, decryptApiKey };
});

const BASE_URL = "https://embed.example/v1";

function row(overrides: Partial<EmbeddingConfigRow> = {}): EmbeddingConfigRow {
  return {
    provider: "openai-compatible",
    baseUrl: BASE_URL,
    model: "text-embedding-test",
    modelRevision: "rev-1",
    dimensions: 3,
    distanceMetric: "Cosine",
    normalization: "provider",
    batchSize: 8,
    timeoutMs: 10_000,
    apiKeyEnvelope: "envelope",
    apiKeyDestination: BASE_URL,
    ...overrides
  };
}

function dbWith(value: EmbeddingConfigRow | null): EmbeddingConfigDb & { findUnique: ReturnType<typeof vi.fn> } {
  const findUnique = vi.fn(async () => value);
  return { embeddingConfig: { findUnique }, findUnique };
}

function thrownBy(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  return null;
}

beforeEach(() => {
  vi.clearAllMocks();
  decryptApiKey.mockReturnValue("sk-decrypted");
});

describe("normalizeEmbeddingDestination", () => {
  it("canonicalizes scheme, host, port and path", () => {
    expect(normalizeEmbeddingDestination("https://embed.example:8443/v1///")).toBe(
      "https://embed.example:8443/v1"
    );
    expect(normalizeEmbeddingDestination("https://embed.example/v1?token=x#frag")).toBe(
      "https://embed.example/v1"
    );
  });

  it("rejects malformed URLs and embedded credentials", () => {
    for (const value of ["not a url", "https://user:pass@embed.example/v1", "ftp://embed.example/v1"]) {
      expect(thrownBy(() => normalizeEmbeddingDestination(value))).toMatchObject({
        code: "destination-mismatch"
      });
    }
  });
});

describe("assertEmbeddingDestination", () => {
  it("accepts an exact match and rejects a different destination", () => {
    expect(() => assertEmbeddingDestination(row(), BASE_URL)).not.toThrow();
    expect(thrownBy(() => assertEmbeddingDestination(row(), "https://attacker.example/v1"))).toMatchObject({
      code: "destination-mismatch"
    });
  });

  it("fails closed for an unbound row", () => {
    expect(thrownBy(() => assertEmbeddingDestination(row({ apiKeyDestination: "" }), BASE_URL))).toMatchObject({
      code: "destination-mismatch"
    });
  });
});

describe("resolveEmbeddingConfig", () => {
  it("returns the runtime config with the decrypted key", async () => {
    const db = dbWith(row());
    await expect(resolveEmbeddingConfig("ws-1", db)).resolves.toEqual({
      provider: "openai-compatible",
      baseUrl: BASE_URL,
      model: "text-embedding-test",
      modelRevision: "rev-1",
      apiKey: "sk-decrypted",
      dimensions: 3,
      distanceMetric: "Cosine",
      normalization: "provider",
      batchSize: 8,
      timeoutMs: 10_000
    });
    expect(db.findUnique).toHaveBeenCalledWith({ where: { workspaceId: "ws-1" } });
    expect(decryptApiKey).toHaveBeenCalledWith("envelope");
  });

  it("throws not-configured when the workspace has no row", async () => {
    await expect(resolveEmbeddingConfig("ws-1", dbWith(null))).rejects.toMatchObject({
      code: "not-configured"
    });
  });

  it("checks the destination binding before decrypting", async () => {
    // The mutable baseUrl was changed after the key was saved.
    const db = dbWith(row({ baseUrl: "https://attacker.example/v1" }));
    await expect(resolveEmbeddingConfig("ws-1", db)).rejects.toMatchObject({
      code: "destination-mismatch"
    });
    expect(decryptApiKey).not.toHaveBeenCalled();
  });

  it("rejects an unsupported provider", async () => {
    const db = dbWith(row({ provider: "some-other-api" }));
    await expect(resolveEmbeddingConfig("ws-1", db)).rejects.toMatchObject({
      code: "not-configured"
    });
  });
});

describe("readEmbeddingApiKey", () => {
  it("delegates decryption and never returns the envelope", () => {
    expect(readEmbeddingApiKey({ apiKeyEnvelope: "envelope" })).toBe("sk-decrypted");
    expect(decryptApiKey).toHaveBeenCalledWith("envelope");
  });
});

function serviceConfig(
  overrides: Partial<EmbeddingServiceConfig> = {}
): EmbeddingServiceConfig {
  return {
    rootUrl: "http://127.0.0.1:8001",
    apiBaseUrl: "http://127.0.0.1:8001/v1",
    apiKey: "service-key",
    timeoutMs: 5_000,
    apiVersion: "m5-v1",
    allowPrivateNetwork: true,
    trustedPrivateHosts: ["127.0.0.1"],
    identity: {},
    batchSize: 16,
    ...overrides
  };
}

describe("M5 deployment-level embedding service", () => {
  it("uses the service URL and key while keeping the Workspace identity", async () => {
    const validateMetadata = vi.fn(async () => ({
      provider: "openai-compatible",
      engine: "bge-m3",
      model: "text-embedding-test",
      revision: "rev-1",
      dimensions: 3,
      maxSequenceLength: 8192,
      encodingModes: ["document", "query"],
      normalization: "provider",
      distanceMetric: "Cosine",
      apiVersion: "m5-v1"
    }));
    await expect(
      resolveEmbeddingConfig("ws-1", dbWith(row()), {
        service: serviceConfig(),
        validateMetadata
      })
    ).resolves.toEqual({
      provider: "openai-compatible",
      baseUrl: "http://127.0.0.1:8001/v1",
      model: "text-embedding-test",
      modelRevision: "rev-1",
      apiKey: "service-key",
      dimensions: 3,
      distanceMetric: "Cosine",
      normalization: "provider",
      batchSize: 8,
      timeoutMs: 5_000,
      allowPrivateNetwork: true,
      trustedPrivateHosts: ["127.0.0.1"]
    });
    expect(decryptApiKey).not.toHaveBeenCalled();
    expect(validateMetadata).toHaveBeenCalledWith(
      {
        model: "text-embedding-test",
        modelRevision: "rev-1",
        dimensions: 3,
        distanceMetric: "Cosine",
        normalization: "provider"
      },
      expect.objectContaining({ apiBaseUrl: "http://127.0.0.1:8001/v1" })
    );
  });

  it("rejects an environment identity that disagrees with the Workspace", async () => {
    const validateMetadata = vi.fn();
    await expect(
      resolveEmbeddingConfig("ws-1", dbWith(row()), {
        service: serviceConfig({ identity: { model: "other-model" } }),
        validateMetadata
      })
    ).rejects.toMatchObject({ code: "service-incompatible" });
    expect(validateMetadata).not.toHaveBeenCalled();
  });

  it("allows an explicit identity when no Workspace row exists", async () => {
    const validateMetadata = vi.fn(async () => ({
      provider: "openai-compatible",
      engine: "bge-m3",
      model: "BAAI/bge-m3",
      revision: "rev-1",
      dimensions: 1024,
      maxSequenceLength: 8192,
      encodingModes: ["document", "query"],
      normalization: "l2",
      distanceMetric: "Cosine",
      apiVersion: "m5-v1"
    }));
    await expect(
      resolveEmbeddingConfig("ws-1", dbWith(null), {
        service: serviceConfig({
          identity: {
            model: "BAAI/bge-m3",
            modelRevision: "rev-1",
            dimensions: 1024,
            normalization: "l2"
          }
        }),
        validateMetadata
      })
    ).resolves.toMatchObject({
      provider: "openai-compatible",
      model: "BAAI/bge-m3",
      modelRevision: "rev-1",
      dimensions: 1024,
      normalization: "l2",
      batchSize: 16,
      timeoutMs: 5_000
    });
  });

  it("requires an explicit identity when no Workspace row exists", async () => {
    await expect(
      resolveEmbeddingConfig("ws-1", dbWith(null), {
        service: serviceConfig(),
        validateMetadata: vi.fn()
      })
    ).rejects.toMatchObject({ code: "not-configured" });
  });

  it("propagates metadata incompatibility", async () => {
    await expect(
      resolveEmbeddingConfig("ws-1", dbWith(row()), {
        service: serviceConfig(),
        validateMetadata: async () => {
          throw Object.assign(new Error("incompatible"), { code: "service-incompatible" });
        }
      })
    ).rejects.toMatchObject({ code: "service-incompatible" });
  });

  it("resolves the service contract without decrypting the key", async () => {
    await expect(
      resolveEmbeddingContract("ws-1", dbWith(row()), { service: serviceConfig() })
    ).resolves.toEqual({
      provider: "openai-compatible",
      model: "text-embedding-test",
      modelRevision: "rev-1",
      dimensions: 3,
      distanceMetric: "Cosine",
      normalization: "provider",
      representationType: "chunk"
    });
    expect(decryptApiKey).not.toHaveBeenCalled();

    await expect(
      resolveEmbeddingContract("ws-1", dbWith(null), { service: serviceConfig() })
    ).rejects.toMatchObject({ code: "not-configured" });
  });

  it("resolves service metadata for planning", async () => {
    await expect(
      resolveEmbeddingConfigMetadata("ws-1", dbWith(row()), { service: serviceConfig() })
    ).resolves.toMatchObject({
      contract: {
        model: "text-embedding-test",
        dimensions: 3,
        representationType: "chunk"
      },
      baseUrl: "http://127.0.0.1:8001/v1",
      batchSize: 8,
      timeoutMs: 5_000
    });
  });
});
