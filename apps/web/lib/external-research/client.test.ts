import { afterEach, describe, expect, it } from "vitest";
import { createExternalSearchClient } from "./client";
import { resolveExternalSearchClientConfig, type ExternalSearchClientConfig } from "./config";
import { createExternalSearchServer, type ExternalSearchServer } from "./server";
import type { ExternalSearchServiceDependencies } from "./service";
import {
  publicDns,
  searchBody,
  serviceConfig,
  startFakeServer,
  TEST_TOKEN,
  type FakeServer
} from "./test-support";

const servers: FakeServer[] = [];
const instances: ExternalSearchServer[] = [];

afterEach(async () => {
  await Promise.all(instances.splice(0).map((instance) => instance.close({ force: true })));
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

async function start(
  dependencies?: ExternalSearchServiceDependencies
): Promise<{ client: ReturnType<typeof createExternalSearchClient>; base: string }> {
  const fake = await startFakeServer((req, res) => {
    if (req.url?.startsWith("/healthz")) {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("ok");
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(searchBody([{ title: "A", url: "https://example.org/a", engine: "duckduckgo" }]));
  });
  servers.push(fake);
  const instance = createExternalSearchServer(
    serviceConfig({ searxngUrl: fake.url, port: 0 }),
    dependencies ? { dependencies } : {}
  );
  instances.push(instance);
  const address = await instance.listen();
  const base = `http://127.0.0.1:${address.port}`;
  const config: ExternalSearchClientConfig = {
    baseUrl: base,
    internalToken: TEST_TOKEN,
    timeoutMs: 3_000,
    requireHttps: false,
    allowPrivateNetwork: true,
    trustedPrivateHosts: ["127.0.0.1"],
    maxResponseBytes: 256 * 1024
  };
  return { client: createExternalSearchClient(config), base };
}

describe("external search client", () => {
  it("calls health, readiness, search, metrics and fetch with the internal credential", async () => {
    const { client } = await start();
    await expect(client.health()).resolves.toMatchObject({ status: "ok", service: "external-search" });
    await expect(client.readiness()).resolves.toEqual({
      status: "ready",
      provider: "searxng",
      providerOk: true
    });
    const search = await client.search({ query: "external research" });
    expect(search.untrusted).toBe(true);
    expect(search.results[0]).toMatchObject({ title: "A", unverified: true });
    const metrics = await client.metrics();
    expect(metrics.counters.search_total).toBe(1);
  });

  it("fetches a bounded page through the service", async () => {
    const { client } = await start({
      pageOverrides: {
        dnsLookup: publicDns(),
        requestImpl: async (_target, _ip, _init, _opts, _signal, onSettled) => {
          onSettled();
          return new Response("hello", { status: 200, headers: { "content-type": "text/plain" } });
        }
      }
    });
    const result = await client.fetchPage({ url: "https://example.org/a" });
    expect(result.untrusted).toBe(true);
    expect(result.snapshot).toMatchObject({ text: "hello", documentKind: "TEXT" });
  });

  it("maps a wrong credential to unauthorized", async () => {
    const fake = await startFakeServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(searchBody([]));
    });
    servers.push(fake);
    const instance = createExternalSearchServer(serviceConfig({ searxngUrl: fake.url, port: 0 }));
    instances.push(instance);
    const address = await instance.listen();
    const client = createExternalSearchClient({
      baseUrl: `http://127.0.0.1:${address.port}`,
      internalToken: "wrong-token".padEnd(48, "x"),
      timeoutMs: 2_000,
      requireHttps: false,
      allowPrivateNetwork: true,
      trustedPrivateHosts: ["127.0.0.1"],
      maxResponseBytes: 64 * 1024
    });
    await expect(client.search({ query: "x" })).rejects.toMatchObject({ code: "unauthorized" });
  });

  it("maps an unreachable service to provider_unavailable", async () => {
    const fake = await startFakeServer((_req, res) => res.end("unused"));
    const port = Number(new URL(fake.url).port);
    await fake.close();
    const client = createExternalSearchClient({
      baseUrl: `http://127.0.0.1:${port}`,
      internalToken: TEST_TOKEN,
      timeoutMs: 1_000,
      requireHttps: false,
      allowPrivateNetwork: true,
      trustedPrivateHosts: ["127.0.0.1"],
      maxResponseBytes: 64 * 1024
    });
    await expect(client.search({ query: "x" })).rejects.toMatchObject({ code: "provider_unavailable" });
  });

  it("propagates caller cancellation", async () => {
    const { client } = await start();
    const controller = new AbortController();
    const pending = client.search({ query: "x" }, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "cancelled" });
  });
});

describe("external search client configuration", () => {
  it("is disabled by default", () => {
    expect(resolveExternalSearchClientConfig({})).toBeNull();
    expect(resolveExternalSearchClientConfig({ EXTERNAL_SEARCH_ENABLED: "false" })).toBeNull();
  });

  it("fails closed when enabled without a base URL or token", () => {
    expect(() => resolveExternalSearchClientConfig({ EXTERNAL_SEARCH_ENABLED: "true" })).toThrow(
      "EXTERNAL_SEARCH_BASE_URL is required"
    );
    expect(() =>
      resolveExternalSearchClientConfig({
        EXTERNAL_SEARCH_ENABLED: "true",
        EXTERNAL_SEARCH_BASE_URL: "http://127.0.0.1:8090",
        EXTERNAL_SEARCH_ALLOW_PRIVATE_NETWORK: "true",
        EXTERNAL_SEARCH_TRUSTED_HOSTS: "127.0.0.1"
      })
    ).toThrow("EXTERNAL_SEARCH_INTERNAL_TOKEN is required");
  });

  it("refuses an untrusted private endpoint and accepts an explicitly trusted one", () => {
    expect(() =>
      resolveExternalSearchClientConfig({
        EXTERNAL_SEARCH_ENABLED: "true",
        EXTERNAL_SEARCH_BASE_URL: "http://127.0.0.1:8090",
        EXTERNAL_SEARCH_INTERNAL_TOKEN: TEST_TOKEN
      })
    ).toThrow("not a permitted internal endpoint");

    const config = resolveExternalSearchClientConfig({
      EXTERNAL_SEARCH_ENABLED: "true",
      EXTERNAL_SEARCH_BASE_URL: "http://127.0.0.1:8090",
      EXTERNAL_SEARCH_INTERNAL_TOKEN: TEST_TOKEN,
      EXTERNAL_SEARCH_ALLOW_PRIVATE_NETWORK: "true",
      EXTERNAL_SEARCH_TRUSTED_HOSTS: "127.0.0.1"
    });
    expect(config).toMatchObject({
      baseUrl: "http://127.0.0.1:8090",
      requireHttps: false,
      allowPrivateNetwork: true,
      trustedPrivateHosts: ["127.0.0.1"]
    });
  });
});
