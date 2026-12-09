import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertEmbeddingDestination,
  normalizeEmbeddingDestination,
  readEmbeddingApiKey,
  resolveEmbeddingConfig,
  type EmbeddingConfigDb,
  type EmbeddingConfigRow
} from "./config";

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
