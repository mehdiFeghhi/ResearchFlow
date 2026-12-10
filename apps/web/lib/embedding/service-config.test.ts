import { describe, expect, it } from "vitest";
import { resolveEmbeddingServiceConfig, splitEmbeddingServiceUrl } from "./service-config";

function env(overrides: Record<string, string | undefined>): NodeJS.ProcessEnv {
  return overrides as NodeJS.ProcessEnv;
}

describe("embedding service URL", () => {
  it("returns null when EMBEDDING_SERVICE_URL is unset", () => {
    expect(resolveEmbeddingServiceConfig(env({}))).toBeNull();
    expect(resolveEmbeddingServiceConfig(env({ EMBEDDING_SERVICE_URL: "  " }))).toBeNull();
  });

  it("accepts a service root and derives the /v1 API base", () => {
    const config = resolveEmbeddingServiceConfig(
      env({
        EMBEDDING_SERVICE_URL: "http://127.0.0.1:8001",
        EMBEDDING_SERVICE_ALLOW_PRIVATE_NETWORK: "true",
        EMBEDDING_SERVICE_TRUSTED_HOSTS: "127.0.0.1"
      })
    );
    expect(config).toMatchObject({
      rootUrl: "http://127.0.0.1:8001",
      apiBaseUrl: "http://127.0.0.1:8001/v1",
      timeoutMs: 30_000,
      apiVersion: "m5-v1",
      allowPrivateNetwork: true,
      trustedPrivateHosts: ["127.0.0.1"],
      batchSize: 32
    });
  });

  it("accepts a URL that already includes /v1", () => {
    expect(splitEmbeddingServiceUrl("https://embed.example/v1")).toEqual({
      rootUrl: "https://embed.example",
      apiBaseUrl: "https://embed.example/v1"
    });
    expect(splitEmbeddingServiceUrl("https://embed.example/api/v1/")).toEqual({
      rootUrl: "https://embed.example/api",
      apiBaseUrl: "https://embed.example/api/v1"
    });
  });

  it("preserves a base path and appends /v1", () => {
    expect(splitEmbeddingServiceUrl("https://embed.example/embedding")).toEqual({
      rootUrl: "https://embed.example/embedding",
      apiBaseUrl: "https://embed.example/embedding/v1"
    });
  });

  it("rejects plain HTTP unless the exact host is explicitly trusted", () => {
    expect(() =>
      resolveEmbeddingServiceConfig(
        env({ EMBEDDING_SERVICE_URL: "http://127.0.0.1:8001" })
      )
    ).toThrowError(expect.objectContaining({ code: "destination-mismatch" }));
    expect(() =>
      resolveEmbeddingServiceConfig(
        env({
          EMBEDDING_SERVICE_URL: "http://127.0.0.1:8001",
          EMBEDDING_SERVICE_ALLOW_PRIVATE_NETWORK: "true",
          EMBEDDING_SERVICE_TRUSTED_HOSTS: "localhost"
        })
      )
    ).toThrowError(expect.objectContaining({ code: "destination-mismatch" }));
  });

  it("rejects credentials, malformed URLs and unsupported schemes", () => {
    for (const value of [
      "https://user:pass@embed.example/v1",
      "ftp://embed.example/v1",
      "not a url"
    ]) {
      expect(() =>
        resolveEmbeddingServiceConfig(env({ EMBEDDING_SERVICE_URL: value }))
      ).toThrowError(expect.objectContaining({ code: "destination-mismatch" }));
    }
  });

  it("reads connection and identity overrides", () => {
    const config = resolveEmbeddingServiceConfig(
      env({
        EMBEDDING_SERVICE_URL: "https://embed.example/v1",
        EMBEDDING_SERVICE_API_KEY: "service-key",
        EMBEDDING_SERVICE_TIMEOUT_MS: "45000",
        EMBEDDING_SERVICE_BATCH_SIZE: "16",
        EMBEDDING_SERVICE_API_VERSION: "m5-v1",
        EMBEDDING_SERVICE_MODEL: "BAAI/bge-m3",
        EMBEDDING_SERVICE_MODEL_REVISION: "rev-1",
        EMBEDDING_SERVICE_DIMENSIONS: "1024",
        EMBEDDING_SERVICE_DISTANCE_METRIC: "Cosine",
        EMBEDDING_SERVICE_NORMALIZATION: "l2"
      })
    );
    expect(config).toMatchObject({
      apiKey: "service-key",
      timeoutMs: 45_000,
      batchSize: 16,
      identity: {
        model: "BAAI/bge-m3",
        modelRevision: "rev-1",
        dimensions: 1024,
        distanceMetric: "Cosine",
        normalization: "l2"
      }
    });
  });

  it("clamps timeout and batch values", () => {
    const low = resolveEmbeddingServiceConfig(
      env({
        EMBEDDING_SERVICE_URL: "https://embed.example/v1",
        EMBEDDING_SERVICE_TIMEOUT_MS: "1",
        EMBEDDING_SERVICE_BATCH_SIZE: "0"
      })
    );
    expect(low).toMatchObject({ timeoutMs: 1_000, batchSize: 1 });
    const high = resolveEmbeddingServiceConfig(
      env({
        EMBEDDING_SERVICE_URL: "https://embed.example/v1",
        EMBEDDING_SERVICE_TIMEOUT_MS: "999999",
        EMBEDDING_SERVICE_BATCH_SIZE: "9999"
      })
    );
    expect(high).toMatchObject({ timeoutMs: 120_000, batchSize: 256 });
  });

  it("rejects invalid dimensions", () => {
    expect(() =>
      resolveEmbeddingServiceConfig(
        env({
          EMBEDDING_SERVICE_URL: "https://embed.example/v1",
          EMBEDDING_SERVICE_DIMENSIONS: "0"
        })
      )
    ).toThrowError(expect.objectContaining({ code: "destination-mismatch" }));
  });
});
