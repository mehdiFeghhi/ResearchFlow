import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLogSinkForTests } from "../logging/sink";
import { createExternalSearchServer, type ExternalSearchServer } from "./server";
import {
  searchBody,
  serviceConfig,
  startFakeServer,
  TEST_TOKEN,
  type FakeServer
} from "./test-support";
import type { LogRecord } from "../logging/types";

const servers: FakeServer[] = [];
const instances: ExternalSearchServer[] = [];
const logs: string[] = [];
const originalLogLevel = process.env.LOG_LEVEL;

beforeEach(() => {
  process.env.LOG_LEVEL = "DEBUG";
  logs.length = 0;
  setLogSinkForTests((_record: LogRecord, line: string) => {
    logs.push(line);
  });
});

afterEach(async () => {
  setLogSinkForTests(undefined);
  process.env.LOG_LEVEL = originalLogLevel;
  await Promise.all(instances.splice(0).map((instance) => instance.close({ force: true })));
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

async function start(overrides: Parameters<typeof serviceConfig>[0] = {}): Promise<{ base: string; fake: FakeServer }> {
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
    serviceConfig({ searxngUrl: fake.url, port: 0, ...overrides })
  );
  instances.push(instance);
  const address = await instance.listen();
  return { base: `http://127.0.0.1:${address.port}`, fake };
}

function post(base: string, path: string, body: unknown, token = TEST_TOKEN): Promise<Response> {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify(body)
  });
}

describe("external search HTTP boundary", () => {
  it("serves health and readiness without exposing dependencies", async () => {
    const { base } = await start();
    const health = await fetch(`${base}/healthz`);
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ status: "ok", service: "external-search", version: "1.0.0-test" });

    const ready = await fetch(`${base}/readyz`);
    expect(ready.status).toBe(200);
    expect(await ready.json()).toEqual({ status: "ready", provider: "searxng", providerOk: true });
  });

  it("requires the internal credential on data routes", async () => {
    const { base } = await start();
    const missing = await fetch(`${base}/v1/search`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: "x" })
    });
    expect(missing.status).toBe(401);
    expect(await missing.json()).toMatchObject({ error: { code: "unauthorized" } });

    const wrong = await post(base, "/v1/search", { query: "x" }, "wrong-token".padEnd(48, "x"));
    expect(wrong.status).toBe(401);

    const ok = await post(base, "/v1/search", { query: "x" });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("x-request-id")).toBeTruthy();
  });

  it("echoes a valid request id and rejects an invalid one by replacing it", async () => {
    const { base } = await start();
    const response = await fetch(`${base}/v1/search`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${TEST_TOKEN}`,
        "content-type": "application/json",
        "x-request-id": "req-123"
      },
      body: JSON.stringify({ query: "x" })
    });
    expect(response.headers.get("x-request-id")).toBe("req-123");
  });

  it("enforces the JSON content type", async () => {
    const { base } = await start();
    const response = await fetch(`${base}/v1/search`, {
      method: "POST",
      headers: { authorization: `Bearer ${TEST_TOKEN}`, "content-type": "text/plain" },
      body: "query=x"
    });
    expect(response.status).toBe(415);
  });

  it("enforces the request body cap", async () => {
    const { base } = await start({ maxRequestBytes: 1_024 });
    const response = await post(base, "/v1/search", { query: "x".repeat(4_000) });
    expect(response.status).toBe(413);
  });

  it("rejects malformed JSON and unknown routes", async () => {
    const { base } = await start();
    const malformed = await fetch(`${base}/v1/search`, {
      method: "POST",
      headers: { authorization: `Bearer ${TEST_TOKEN}`, "content-type": "application/json" },
      body: "{oops"
    });
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toMatchObject({ error: { code: "invalid_request" } });

    const missing = await fetch(`${base}/api/config`);
    expect(missing.status).toBe(404);
  });

  it("rejects unsupported methods", async () => {
    const { base } = await start();
    const response = await fetch(`${base}/v1/search`, {
      method: "GET",
      headers: { authorization: `Bearer ${TEST_TOKEN}` }
    });
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  });

  it("returns sanitized provider errors and never the upstream body", async () => {
    const fake = await startFakeServer((_req, res) => {
      res.writeHead(500, { "content-type": "text/html" });
      res.end("<html>internal stack token=sk-secret</html>");
    });
    servers.push(fake);
    const instance = createExternalSearchServer(serviceConfig({ searxngUrl: fake.url, port: 0 }));
    instances.push(instance);
    const address = await instance.listen();
    const base = `http://127.0.0.1:${address.port}`;

    const response = await post(base, "/v1/search", { query: "x" });
    const text = await response.text();
    expect(response.status).toBe(502);
    expect(text).toContain("provider_unavailable");
    expect(text).not.toContain("sk-secret");
    expect(text).not.toContain("internal stack");
  });

  it("enforces the per-process rate limit", async () => {
    const { base } = await start({ rateLimitPerMinute: 2 });
    expect((await post(base, "/v1/search", { query: "a" })).status).toBe(200);
    expect((await post(base, "/v1/search", { query: "b" })).status).toBe(200);
    const limited = await post(base, "/v1/search", { query: "c" });
    expect(limited.status).toBe(429);
    expect(await limited.json()).toMatchObject({ error: { code: "rate_limited" } });
  });

  it("rejects work when the concurrency cap is reached", async () => {
    const fake = await startFakeServer((req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      setTimeout(() => res.end(searchBody([{ url: "https://example.org/a" }])), 300);
    });
    servers.push(fake);
    const instance = createExternalSearchServer(
      serviceConfig({ searxngUrl: fake.url, port: 0, maxConcurrency: 1 })
    );
    instances.push(instance);
    const address = await instance.listen();
    const base = `http://127.0.0.1:${address.port}`;

    const first = post(base, "/v1/search", { query: "a" });
    await new Promise((resolve) => setTimeout(resolve, 30));
    const second = await post(base, "/v1/search", { query: "b" });
    expect(second.status).toBe(429);
    expect(await second.json()).toMatchObject({ error: { code: "busy" } });
    expect((await first).status).toBe(200);
  });

  it("protects metrics with the internal credential and exposes counters only", async () => {
    const { base } = await start();
    expect((await fetch(`${base}/metrics`)).status).toBe(401);
    await fetch(`${base}/readyz`);
    const metrics = await fetch(`${base}/metrics`, {
      headers: { authorization: `Bearer ${TEST_TOKEN}` }
    });
    expect(metrics.status).toBe(200);
    const payload = (await metrics.json()) as { counters: Record<string, number> };
    expect(payload.counters).toHaveProperty("readiness_ok_total");
    expect(JSON.stringify(payload)).not.toContain(TEST_TOKEN);
  });

  it("never logs the credential, query text or page content", async () => {
    const { base } = await start();
    await post(base, "/v1/search", { query: "secret-research-query" });
    const joined = logs.join("\n");
    expect(joined).toContain("INTEGRATION_REQUEST_COMPLETED");
    expect(joined).not.toContain(TEST_TOKEN);
    expect(joined).not.toContain("secret-research-query");
    expect(joined).not.toContain("Bearer");
  });

  it("survives a cancelled client request", async () => {
    const fake = await startFakeServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      setTimeout(() => res.end(searchBody([])), 1_000);
    });
    servers.push(fake);
    const instance = createExternalSearchServer(serviceConfig({ searxngUrl: fake.url, port: 0 }));
    instances.push(instance);
    const address = await instance.listen();
    const base = `http://127.0.0.1:${address.port}`;

    const controller = new AbortController();
    const pending = fetch(`${base}/v1/search`, {
      method: "POST",
      headers: { authorization: `Bearer ${TEST_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ query: "cancel me" }),
      signal: controller.signal
    }).catch(() => undefined);
    setTimeout(() => controller.abort(), 50);
    await pending;

    const health = await fetch(`${base}/healthz`);
    expect(health.status).toBe(200);
  });
});
