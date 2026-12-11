import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { HermesClient, HermesApiError } from "./client";

let server: Server;
let baseUrl: string;
const seen: Array<{ method: string; url: string; headers: IncomingMessage["headers"]; body: string }> = [];

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let data = "";
    request.on("data", (chunk) => (data += String(chunk)));
    request.on("end", () => resolve(data));
  });
}

function json(response: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  response.writeHead(status, { "Content-Type": "application/json", "Content-Length": String(payload.length) });
  response.end(payload);
}

beforeAll(async () => {
  server = createServer(async (request, response) => {
    const body = await readBody(request);
    seen.push({ method: request.method ?? "", url: request.url ?? "", headers: request.headers, body });
    const url = request.url ?? "";
    if (url === "/health") {
      json(response, 200, { ok: true });
      return;
    }
    if (url === "/v1/runs" && request.method === "POST") {
      json(response, 200, { run_id: "run-1", status: "started" });
      return;
    }
    if (url === "/v1/runs/run-1" && request.method === "GET") {
      json(response, 200, {
        object: "hermes.run",
        run_id: "run-1",
        status: "completed",
        output: "done",
        usage: { total_tokens: 5 },
        runtime: { provider: "researchflow" }
      });
      return;
    }
    if (url === "/v1/runs/run-1/stop" && request.method === "POST") {
      json(response, 200, { status: "stopping" });
      return;
    }
    if (url === "/v1/runs/run-1/resolve-unknown" && request.method === "POST") {
      json(response, 200, { outcome: "interrupted", run_id: "run-1" });
      return;
    }
    if (url === "/v1/runs/run-1/events" && request.method === "GET") {
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      response.write(": open\n\n");
      response.write('id: 0\nevent: run.started\ndata: {"seq":0,"run_id":"run-1"}\n\n');
      response.write('id: 1\nevent: tool.started\ndata: {"seq":1,"tool":"research_get_run_context"}\n\n');
      response.write('id: 2\nevent: run.completed\ndata: {"seq":2,"output":"hi","usage":{"total_tokens":1}}\n\n');
      response.end(": stream closed\n\n");
      return;
    }
    json(response, 404, { error: { code: "not_found", message: "not found" } });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (typeof address !== "object" || !address) throw new Error("no address");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("HermesClient", () => {
  it("rejects cleartext non-loopback base URLs", () => {
    expect(() => new HermesClient({ baseUrl: "http://example.com", token: "x".repeat(20) })).toThrow();
    expect(() => new HermesClient({ baseUrl: "https://example.com", token: "x".repeat(20) })).not.toThrow();
  });

  it("creates a run with the idempotency key and bearer token", async () => {
    const client = new HermesClient({ baseUrl, token: "test-token-value" });
    const created = await client.createRun(
      { input: "hello", sessionId: "session-1", instructions: "be nice" },
      { idempotencyKey: "run-key-1" }
    );
    expect(created.runId).toBe("run-1");
    const request = seen.find((entry) => entry.url === "/v1/runs");
    expect(request?.headers["idempotency-key"]).toBe("run-key-1");
    expect(request?.headers.authorization).toBe("Bearer test-token-value");
    expect(JSON.parse(request?.body ?? "{}")).toMatchObject({
      input: "hello",
      session_id: "session-1",
      instructions: "be nice"
    });
  });

  it("maps run status and usage", async () => {
    const client = new HermesClient({ baseUrl, token: "test-token-value" });
    const run = await client.getRun("run-1");
    expect(run.status).toBe("completed");
    expect(run.output).toBe("done");
    expect(run.usage?.total_tokens).toBe(5);
  });

  it("stops a run and resolves unknown outcomes", async () => {
    const client = new HermesClient({ baseUrl, token: "test-token-value" });
    await expect(client.stopRun("run-1")).resolves.toEqual({ status: "stopping" });
    await expect(
      client.resolveUnknown("run-1", { admissionId: "adm-1", executionGeneration: 2 })
    ).resolves.toEqual({ status: "interrupted" });
    const resolve = seen.find((entry) => entry.url.endsWith("/resolve-unknown"));
    expect(JSON.parse(resolve?.body ?? "{}")).toEqual({
      admission_id: "adm-1",
      execution_generation: 2
    });
  });

  it("streams SSE events with sequence numbers and stops at the terminal event", async () => {
    const client = new HermesClient({ baseUrl, token: "test-token-value" });
    const events = [];
    for await (const event of client.streamEvents("run-1", { lastSeq: 4 })) {
      events.push(event);
    }
    expect(events.map((event) => event.type)).toEqual(["run.started", "tool.started", "run.completed"]);
    expect(events.map((event) => event.seq)).toEqual([0, 1, 2]);
    const streamRequest = seen.find((entry) => entry.url === "/v1/runs/run-1/events");
    expect(streamRequest?.headers["last-event-id"]).toBe("4");
  });

  it("surfaces a structured API error", async () => {
    const client = new HermesClient({ baseUrl, token: "test-token-value" });
    await expect(client.getRun("missing")).rejects.toBeInstanceOf(HermesApiError);
  });
});
