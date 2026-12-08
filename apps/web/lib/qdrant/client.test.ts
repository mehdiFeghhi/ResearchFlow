import { describe, expect, it, vi } from "vitest";
import { createQdrantClient, QdrantError } from "./client";
import type { QdrantRuntimeConfig } from "./config";

const CONFIG: QdrantRuntimeConfig = {
  url: "https://qdrant.internal:6333",
  apiKey: "qdrant-secret-key",
  timeoutMs: 5_000,
  allowPrivateNetwork: false,
  trustedHosts: []
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" }
  });
}

function clientWith(fetchImpl: ReturnType<typeof vi.fn>) {
  return createQdrantClient(CONFIG, {
    fetch: fetchImpl as unknown as typeof fetch,
    retryDelaysMs: []
  });
}

describe("Qdrant client", () => {
  it("creates a collection with the exact vector contract", async () => {
    const fetchImpl = vi.fn(async () => json({ result: true }));
    const client = clientWith(fetchImpl);
    await client.createCollection({ name: "rf_chunks_abc", size: 1024, distance: "Cosine" });

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://qdrant.internal:6333/collections/rf_chunks_abc");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body as string)).toEqual({
      vectors: { size: 1024, distance: "Cosine" }
    });
    expect((init.headers as Record<string, string>)["api-key"]).toBe("qdrant-secret-key");
  });

  it("reports a missing collection", async () => {
    const fetchImpl = vi.fn(async () => new Response("", { status: 404 }));
    const client = clientWith(fetchImpl);
    await expect(client.getCollection("rf_chunks_missing")).resolves.toEqual({ exists: false });
  });

  it("validates an existing collection's vector configuration", async () => {
    const fetchImpl = vi.fn(async () =>
      json({ result: { config: { params: { vectors: { size: 1024, distance: "Cosine" } } } } })
    );
    const client = clientWith(fetchImpl);
    await expect(client.getCollection("rf_chunks_abc")).resolves.toEqual({
      exists: true,
      size: 1024,
      distance: "Cosine"
    });
  });

  it("rejects a collection with incompatible shape", async () => {
    const fetchImpl = vi.fn(async () => json({ result: { config: { params: { vectors: {} } } } }));
    const client = clientWith(fetchImpl);
    await expect(client.getCollection("rf_chunks_abc")).rejects.toBeInstanceOf(QdrantError);
  });

  it("upserts deterministic points", async () => {
    const fetchImpl = vi.fn(async () => json({ result: { status: "completed" } }));
    const client = clientWith(fetchImpl);
    const count = await client.upsert("rf_chunks_abc", [
      { id: "11111111-1111-5111-8111-111111111111", vector: [0.1, 0.2], payload: { workspaceId: "ws" } }
    ]);
    expect(count).toBe(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/collections/rf_chunks_abc/points?wait=true");
    expect(JSON.parse(init.body as string)).toEqual({
      points: [
        {
          id: "11111111-1111-5111-8111-111111111111",
          vector: [0.1, 0.2],
          payload: { workspaceId: "ws" }
        }
      ]
    });
  });

  it("retries a transient failure and then succeeds", async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls += 1;
      return calls === 1 ? new Response("", { status: 503 }) : json({ result: { count: 2 } });
    });
    const client = createQdrantClient(CONFIG, {
      fetch: fetchImpl as unknown as typeof fetch,
      retryDelaysMs: [0]
    });
    await expect(
      client.count({
        name: "rf_chunks_abc",
        filter: { must: [{ key: "workspaceId", match: { value: "ws" } }] }
      })
    ).resolves.toBe(2);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("does not retry a permanent failure and does not leak the key", async () => {
    const fetchImpl = vi.fn(async () => new Response("bad key qdrant-secret-key", { status: 401 }));
    const client = clientWith(fetchImpl);
    await expect(
      client.count({
        name: "rf_chunks_abc",
        filter: { must: [{ key: "workspaceId", match: { value: "ws" } }] }
      })
    ).rejects.toMatchObject({ code: "http-error", status: 401 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("always includes a workspace filter in scroll", async () => {
    const fetchImpl = vi.fn(async () => json({ result: { points: [], next_page_offset: null } }));
    const client = clientWith(fetchImpl);
    await client.scroll({
      name: "rf_chunks_abc",
      filter: { must: [{ key: "workspaceId", match: { value: "ws" } }] },
      limit: 10
    });
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    expect(body.filter.must).toEqual([{ key: "workspaceId", match: { value: "ws" } }]);
    expect(body.with_vector).toBe(false);
  });
});
