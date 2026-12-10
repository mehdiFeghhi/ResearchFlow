import { beforeEach, describe, expect, it, vi } from "vitest";
import type { safeFetchUrl } from "../safe-fetch-url";
import {
  clearEmbeddingServiceMetadataCache,
  fetchEmbeddingServiceHealth,
  mergeEmbeddingServiceIdentity,
  parseEmbeddingServiceMetadata,
  validateEmbeddingServiceMetadata,
  type EmbeddingServiceIdentity
} from "./service-metadata";
import type { EmbeddingServiceConfig } from "./service-config";

const IDENTITY: EmbeddingServiceIdentity = {
  model: "BAAI/bge-m3",
  modelRevision: "rev-1",
  dimensions: 1024,
  distanceMetric: "Cosine",
  normalization: "l2"
};

const CONFIG: EmbeddingServiceConfig = {
  rootUrl: "https://embed.example",
  apiBaseUrl: "https://embed.example/v1",
  apiKey: "service-key",
  timeoutMs: 5_000,
  apiVersion: "m5-v1",
  allowPrivateNetwork: false,
  trustedPrivateHosts: [],
  identity: {},
  batchSize: 32
};

function metadata(overrides: Record<string, unknown> = {}) {
  return {
    object: "list",
    data: [
      {
        id: "BAAI/bge-m3",
        object: "model",
        provider: "openai-compatible",
        engine: "bge-m3",
        model: "BAAI/bge-m3",
        revision: "rev-1",
        dimensions: 1024,
        max_sequence_length: 8192,
        encoding_modes: ["document", "query"],
        normalization: "l2",
        distance_metric: "Cosine",
        api_version: "m5-v1",
        ...overrides
      }
    ]
  };
}

function response(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" }
  });
}

function fetcher(payload: unknown, status = 200) {
  return vi.fn(async () => response(payload, status)) as unknown as typeof safeFetchUrl;
}

beforeEach(() => {
  clearEmbeddingServiceMetadataCache();
  vi.clearAllMocks();
});

describe("embedding service metadata parsing", () => {
  it("parses the model metadata contract", () => {
    expect(parseEmbeddingServiceMetadata(metadata())).toEqual({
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
    });
  });

  it("rejects malformed metadata", () => {
    for (const payload of [
      null,
      {},
      { data: [] },
      { data: [{}] },
      metadata({ dimensions: 0 }),
      metadata({ encoding_modes: "document" }),
      metadata({ model: "other-model" })
    ]) {
      expect(() => parseEmbeddingServiceMetadata(payload)).toThrowError(
        expect.objectContaining({ code: "invalid-response" })
      );
    }
  });
});

describe("embedding service compatibility", () => {
  it("accepts matching metadata", async () => {
    const fetch = fetcher(metadata());
    await expect(
      validateEmbeddingServiceMetadata(IDENTITY, CONFIG, { fetcher: fetch, cacheTtlMs: 0 })
    ).resolves.toMatchObject({ model: "BAAI/bge-m3", dimensions: 1024 });
    expect(fetch).toHaveBeenCalledWith(
      "https://embed.example/v1/models",
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({ Authorization: "Bearer service-key" })
      }),
      expect.objectContaining({ redirect: "error", timeoutMs: 5_000 })
    );
  });

  it.each([
    ["model", { id: "other-model", model: "other-model" }],
    ["revision", { revision: "rev-2" }],
    ["dimensions", { dimensions: 768 }],
    ["distance metric", { distance_metric: "Dot" }],
    ["normalization", { normalization: "provider" }],
    ["API version", { api_version: "m4-v1" }],
    ["encoding modes", { encoding_modes: ["document"] }]
  ])("rejects an incompatible %s", async (_label, override) => {
    const fetch = fetcher(metadata(override));
    await expect(
      validateEmbeddingServiceMetadata(IDENTITY, CONFIG, { fetcher: fetch, cacheTtlMs: 0 })
    ).rejects.toMatchObject({ code: "service-incompatible" });
  });

  it("maps HTTP and transport failures", async () => {
    await expect(
      validateEmbeddingServiceMetadata(IDENTITY, CONFIG, {
        fetcher: fetcher({ error: "down" }, 500),
        cacheTtlMs: 0
      })
    ).rejects.toMatchObject({ code: "http-error", status: 500 });

    const invalidJson = vi.fn(
      async () => new Response("not-json", { status: 200 })
    ) as unknown as typeof safeFetchUrl;
    await expect(
      validateEmbeddingServiceMetadata(IDENTITY, CONFIG, {
        fetcher: invalidJson,
        cacheTtlMs: 0
      })
    ).rejects.toMatchObject({ code: "invalid-response" });

    const network = vi.fn(async () => {
      throw new Error("connection refused");
    }) as unknown as typeof safeFetchUrl;
    await expect(
      validateEmbeddingServiceMetadata(IDENTITY, CONFIG, {
        fetcher: network,
        cacheTtlMs: 0
      })
    ).rejects.toMatchObject({ code: "network-error" });
  });

  it("caches metadata for the configured TTL", async () => {
    const fetch = fetcher(metadata());
    let now = 1_000;
    await validateEmbeddingServiceMetadata(IDENTITY, CONFIG, {
      fetcher: fetch,
      cacheTtlMs: 1_000,
      now: () => now
    });
    await validateEmbeddingServiceMetadata(IDENTITY, CONFIG, {
      fetcher: fetch,
      cacheTtlMs: 1_000,
      now: () => now
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    now = 2_001;
    await validateEmbeddingServiceMetadata(IDENTITY, CONFIG, {
      fetcher: fetch,
      cacheTtlMs: 1_000,
      now: () => now
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe("embedding service health", () => {
  it("reads readiness", async () => {
    const fetch = fetcher({
      status: "ok",
      ready: true,
      model: "BAAI/bge-m3",
      revision: "rev-1",
      dimensions: 1024,
      api_version: "m5-v1"
    });
    await expect(
      fetchEmbeddingServiceHealth(CONFIG, { fetcher: fetch })
    ).resolves.toEqual({
      status: "ok",
      ready: true,
      model: "BAAI/bge-m3",
      revision: "rev-1",
      dimensions: 1024,
      apiVersion: "m5-v1"
    });
    expect(fetch).toHaveBeenCalledWith(
      "https://embed.example/health",
      expect.any(Object),
      expect.objectContaining({ redirect: "error" })
    );
  });
});

describe("identity merging", () => {
  it("uses the Workspace identity and accepts agreeing env values", () => {
    expect(
      mergeEmbeddingServiceIdentity(IDENTITY, {
        model: "BAAI/bge-m3",
        dimensions: 1024
      })
    ).toEqual(IDENTITY);
  });

  it("rejects an explicit disagreement", () => {
    expect(() =>
      mergeEmbeddingServiceIdentity(IDENTITY, { model: "other-model" })
    ).toThrowError(expect.objectContaining({ code: "service-incompatible" }));
  });

  it("requires an explicit identity when no Workspace row exists", () => {
    expect(() => mergeEmbeddingServiceIdentity(null, {})).toThrowError(
      expect.objectContaining({ code: "not-configured" })
    );
    expect(
      mergeEmbeddingServiceIdentity(null, {
        model: "BAAI/bge-m3",
        modelRevision: "rev-1",
        dimensions: 1024
      })
    ).toEqual({
      model: "BAAI/bge-m3",
      modelRevision: "rev-1",
      dimensions: 1024,
      distanceMetric: "Cosine",
      normalization: "l2"
    });
  });
});
