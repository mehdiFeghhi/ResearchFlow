import { describe, expect, it } from "vitest";
import { declaredBodyTooLarge, formBodyTooLarge, readJsonBody } from "./request-body";

function jsonRequest(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/test", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body)
  });
}

describe("readJsonBody", () => {
  it("parses a normal JSON object", async () => {
    const result = await readJsonBody(jsonRequest({ hello: "world" }));
    expect(result).toEqual({ ok: true, value: { hello: "world" } });
  });

  it("rejects an oversized declared body before reading it", async () => {
    const request = jsonRequest({ hello: "world" }, { "content-length": "2048" });
    const result = await readJsonBody(request, { maxBytes: 1024 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(413);
  });

  it("rejects a chunked body that grows past the cap", async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('{"a":"'));
        controller.enqueue(encoder.encode("x".repeat(2000)));
        controller.enqueue(encoder.encode('"}'));
        controller.close();
      }
    });
    const request = new Request("http://localhost/api/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: stream,
      // Required by undici for a streaming request body.
      duplex: "half"
    } as RequestInit);
    const result = await readJsonBody(request, { maxBytes: 512 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(413);
  });

  it("returns 400 for malformed JSON", async () => {
    const request = new Request("http://localhost/api/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not-json"
    });
    const result = await readJsonBody(request);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(400);
  });

  it("rejects an empty body", async () => {
    const request = new Request("http://localhost/api/test", { method: "POST" });
    const result = await readJsonBody(request);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(400);
  });
});

describe("declared body guards", () => {
  it("detects a large declared content-length", () => {
    const request = new Request("http://localhost/api/test", {
      method: "POST",
      headers: { "content-length": "999999" }
    });
    expect(declaredBodyTooLarge(request, 1024)).toBe(true);
    expect(formBodyTooLarge(request, 1024)).toBe(true);
  });

  it("ignores a missing content-length", () => {
    const request = new Request("http://localhost/api/test", { method: "POST" });
    expect(declaredBodyTooLarge(request, 1024)).toBe(false);
  });
});
