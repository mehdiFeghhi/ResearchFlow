import { afterEach, describe, expect, it, vi } from "vitest";
import {
  setSafeFetchDnsLookupForTests,
  setSafeFetchTransportForTests,
  SafeFetchError
} from "../safe-fetch-url";
import { stubSafeFetch, unstubSafeFetch } from "../safe-fetch-testkit";
import { createEmbeddingClient, parseEmbeddingResponse, probeEmbeddingProvider } from "./client";
import { EmbeddingError, MAX_EMBEDDING_DIMENSIONS, type EmbeddingRuntimeConfig } from "./types";

const BASE_URL = "https://embed.example/v1";
const API_KEY = "sk-live-abcdefghijklmnop";

function config(overrides: Partial<EmbeddingRuntimeConfig> = {}): EmbeddingRuntimeConfig {
  return {
    provider: "openai-compatible",
    baseUrl: BASE_URL,
    model: "text-embedding-test",
    modelRevision: "rev-1",
    apiKey: API_KEY,
    dimensions: 3,
    distanceMetric: "Cosine",
    normalization: "provider",
    batchSize: 2,
    timeoutMs: 5_000,
    ...overrides
  };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" }
  });
}

function vectorsResponse(vectors: number[][], indices?: number[]): Response {
  return jsonResponse({
    object: "list",
    model: "text-embedding-test",
    data: vectors.map((embedding, position) => ({
      object: "embedding",
      index: indices?.[position] ?? position,
      embedding
    }))
  });
}

function bodyOf(init: RequestInit): { model: string; input: string[] } {
  return JSON.parse(String(init.body)) as { model: string; input: string[] };
}

afterEach(() => {
  vi.clearAllMocks();
  unstubSafeFetch();
});

describe("embedding client", () => {
  it("embeds a single text through safeFetchUrl with the Bearer header", async () => {
    const mock = stubSafeFetch(() => vectorsResponse([[0.1, 0.2, 0.3]]));
    const client = createEmbeddingClient(config(), { retryDelaysMs: [] });

    await expect(client.embed("hello world")).resolves.toEqual([0.1, 0.2, 0.3]);

    expect(mock).toHaveBeenCalledTimes(1);
    const [url, init] = mock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BASE_URL}/embeddings`);
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${API_KEY}`);
    expect(bodyOf(init)).toEqual({ model: "text-embedding-test", input: ["hello world"] });
  });

  it("chunks large batches by batchSize and preserves input order", async () => {
    const mock = stubSafeFetch((_url, init) => {
      const { input } = bodyOf(init);
      return vectorsResponse(input.map((_text, i) => [i, i + 1, i + 2]));
    });
    const client = createEmbeddingClient(config(), { retryDelaysMs: [] });

    const vectors = await client.embedBatch(["a", "b", "c"]);

    expect(mock).toHaveBeenCalledTimes(2);
    expect(bodyOf(mock.mock.calls[0]![1] as RequestInit).input).toEqual(["a", "b"]);
    expect(bodyOf(mock.mock.calls[1]![1] as RequestInit).input).toEqual(["c"]);
    expect(vectors).toEqual([
      [0, 1, 2],
      [1, 2, 3],
      [0, 1, 2]
    ]);
  });

  it("reports progress per batch", async () => {
    stubSafeFetch((_url, init) => {
      const { input } = bodyOf(init);
      return vectorsResponse(input.map(() => [0, 0, 0]));
    });
    const client = createEmbeddingClient(config({ batchSize: 2 }), { retryDelaysMs: [] });
    const progress: number[] = [];

    await client.embedBatch(["a", "b", "c"], { onProgress: (done) => progress.push(done) });
    expect(progress).toEqual([2, 3]);
  });

  it("orders vectors by the provider index", async () => {
    stubSafeFetch(() => vectorsResponse([[0, 0, 1], [0, 0, 0]], [1, 0]));
    const client = createEmbeddingClient(config({ batchSize: 2 }), { retryDelaysMs: [] });

    await expect(client.embedBatch(["a", "b"])).resolves.toEqual([
      [0, 0, 0],
      [0, 0, 1]
    ]);
  });

  it("rejects malformed responses, wrong counts and invalid components", async () => {
    const cases: Array<[string, () => Response, string]> = [
      ["no data array", () => jsonResponse({ object: "list" }), "invalid-response"],
      ["wrong count", () => vectorsResponse([[0, 0, 0]]), "invalid-response"],
      ["short vector", () => vectorsResponse([[0, 0], [0, 0]]), "dimension-mismatch"],
      ["non-numeric", () => vectorsResponse([[0, 0, "x" as unknown as number]]), "invalid-response"],
      ["NaN", () => vectorsResponse([[0, 0, Number.NaN]]), "invalid-response"],
      ["duplicate indices", () => vectorsResponse([[0, 0, 0], [1, 1, 1]], [0, 0]), "invalid-response"]
    ];

    for (const [, respond, code] of cases) {
      stubSafeFetch(respond);
      const client = createEmbeddingClient(config(), { retryDelaysMs: [] });
      await expect(client.embedBatch(["a", "b"])).rejects.toMatchObject({ code });
    }
  });

  it("surfaces HTTP errors without leaking the key or provider secrets", async () => {
    stubSafeFetch(() =>
      jsonResponse({ error: { message: `Incorrect key ${API_KEY}; Authorization: Bearer ${API_KEY}` } }, 401)
    );
    const client = createEmbeddingClient(config(), { retryDelaysMs: [] });

    const error = await client.embed("hello").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(EmbeddingError);
    expect(error).toMatchObject({ code: "http-error", status: 401 });
    expect((error as Error).message).not.toContain(API_KEY);
    expect((error as Error).message).toContain("[redacted]");
  });

  it("retries transient statuses and then succeeds", async () => {
    let calls = 0;
    const mock = stubSafeFetch(() => {
      calls += 1;
      return calls === 1 ? jsonResponse({ error: "busy" }, 503) : vectorsResponse([[1, 2, 3]]);
    });
    const client = createEmbeddingClient(config(), { retryDelaysMs: [0] });

    await expect(client.embed("hello")).resolves.toEqual([1, 2, 3]);
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it("redacts the exact nonstandard credential echoed by a provider", async () => {
    const key = "plain-key-without-a-known-prefix-998877";
    stubSafeFetch(() =>
      jsonResponse(
        { error: { message: `denied for ${key} and ${encodeURIComponent(key)}` } },
        401
      )
    );
    const client = createEmbeddingClient(config({ apiKey: key }), { retryDelaysMs: [] });

    const error = await client.embed("hello").catch((caught: unknown) => caught);

    expect(error).toMatchObject({ code: "http-error", status: 401 });
    expect((error as Error).message).not.toContain(key);
    expect((error as Error).message).not.toContain(encodeURIComponent(key));
    expect((error as Error).message).toContain("[redacted]");
  });

  it("does not retry non-transient errors", async () => {
    const mock = stubSafeFetch(() => jsonResponse({ error: "bad request" }, 400));
    const client = createEmbeddingClient(config(), { retryDelaysMs: [0, 0] });

    await expect(client.embed("hello")).rejects.toMatchObject({ code: "http-error", status: 400 });
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it("maps transport timeouts and blocks redirects", async () => {
    stubSafeFetch(() => {
      throw new SafeFetchError("timeout");
    });
    await expect(createEmbeddingClient(config()).embed("hello")).rejects.toMatchObject({ code: "timeout" });

    stubSafeFetch(
      () => new Response(null, { status: 302, headers: { location: "https://attacker.example/steal" } })
    );
    await expect(createEmbeddingClient(config()).embed("hello")).rejects.toMatchObject({
      code: "network-error"
    });
  });

  it("rejects private-address destinations before any socket is opened (SSRF)", async () => {
    const transport = vi.fn();
    setSafeFetchTransportForTests(transport);
    setSafeFetchDnsLookupForTests(async () => [{ address: "10.0.0.5", family: 4 }]);

    await expect(createEmbeddingClient(config()).embed("hello")).rejects.toMatchObject({
      code: "network-error"
    });
    expect(transport).not.toHaveBeenCalled();
  });

  it("rejects empty input without a request", async () => {
    const mock = stubSafeFetch(() => vectorsResponse([[0, 0, 0]]));
    const client = createEmbeddingClient(config());

    await expect(client.embed("   ")).rejects.toMatchObject({ code: "invalid-input" });
    expect(mock).not.toHaveBeenCalled();
  });

  it("exposes model metadata without the API key", () => {
    const info = createEmbeddingClient(config()).getModelInfo();
    expect(info).toEqual({
      provider: "openai-compatible",
      model: "text-embedding-test",
      modelRevision: "rev-1",
      dimensions: 3,
      distanceMetric: "Cosine",
      normalization: "provider",
      batchSize: 2,
      timeoutMs: 5_000
    });
    expect(JSON.stringify(info)).not.toContain(API_KEY);
  });
});

describe("parseEmbeddingResponse", () => {
  it("accepts a well-formed payload", () => {
    const payload = { data: [{ index: 0, embedding: [1, 2] }] };
    expect(parseEmbeddingResponse(payload, 1, 2)).toEqual([[1, 2]]);
  });

  it("rejects non-object payloads", () => {
    expect(() => parseEmbeddingResponse("nope", 1, 2)).toThrow(EmbeddingError);
  });
});

describe("probeEmbeddingProvider", () => {
  it("reports the detected dimension and provider model", async () => {
    const mock = stubSafeFetch(() =>
      jsonResponse({ model: "reported-model", data: [{ index: 0, embedding: [0, 0, 0, 0] }] })
    );

    await expect(
      probeEmbeddingProvider({ baseUrl: BASE_URL, model: "requested-model", apiKey: API_KEY, timeoutMs: 1_000 })
    ).resolves.toEqual({ model: "reported-model", dimensions: 4 });

    const [url, init] = mock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BASE_URL}/embeddings`);
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${API_KEY}`);
  });

  it("rejects an empty vector", async () => {
    stubSafeFetch(() => jsonResponse({ data: [{ index: 0, embedding: [] }] }));
    await expect(
      probeEmbeddingProvider({ baseUrl: BASE_URL, model: "m", apiKey: API_KEY, timeoutMs: 1_000 })
    ).rejects.toMatchObject({ code: "invalid-response" });
  });

  it("accepts the maximum permitted dimensions", async () => {
    const vector = Array<number>(MAX_EMBEDDING_DIMENSIONS).fill(0.5);
    stubSafeFetch(() => jsonResponse({ data: [{ index: 0, embedding: vector }] }));
    await expect(
      probeEmbeddingProvider({ baseUrl: BASE_URL, model: "m", apiKey: API_KEY, timeoutMs: 1_000 })
    ).resolves.toEqual({ model: "m", dimensions: MAX_EMBEDDING_DIMENSIONS });
  });

  it("rejects dimensions above the maximum", async () => {
    const vector = Array<number>(MAX_EMBEDDING_DIMENSIONS + 1).fill(0.5);
    stubSafeFetch(() => jsonResponse({ data: [{ index: 0, embedding: vector }] }));
    await expect(
      probeEmbeddingProvider({ baseUrl: BASE_URL, model: "m", apiKey: API_KEY, timeoutMs: 1_000 })
    ).rejects.toMatchObject({ code: "dimension-mismatch" });
  });

  it("rejects non-finite vector components", async () => {
    stubSafeFetch(() => jsonResponse({ data: [{ index: 0, embedding: [0, Number.POSITIVE_INFINITY] }] }));
    await expect(
      probeEmbeddingProvider({ baseUrl: BASE_URL, model: "m", apiKey: API_KEY, timeoutMs: 1_000 })
    ).rejects.toMatchObject({ code: "invalid-response" });
  });
});
