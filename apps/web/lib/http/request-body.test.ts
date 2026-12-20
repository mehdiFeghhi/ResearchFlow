import { describe, expect, it } from "vitest";
import {
  declaredBodyTooLarge,
  formBodyTooLarge,
  parseContentLengthHeader,
  readFormDataBody,
  readJsonBody,
  readTextBody
} from "./request-body";
import { AUTH_FORM_MAX_BYTES, SMALL_FORM_MAX_BYTES } from "./body-limits";

const encoder = new TextEncoder();

function jsonRequest(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/test", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body)
  });
}

function streamingRequest(
  chunks: Uint8Array[],
  options: {
    headers?: Record<string, string>;
    onCancel?: () => void;
    onPull?: (index: number) => void;
    stalledCancel?: boolean;
  } = {}
): Request {
  let index = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index >= chunks.length) {
        controller.close();
        return;
      }
      options.onPull?.(index);
      controller.enqueue(chunks[index]!);
      index += 1;
    },
    cancel() {
      options.onCancel?.();
      if (options.stalledCancel) {
        return new Promise<void>(() => {
          // Intentionally never settles to exercise bounded cancellation.
        });
      }
      return undefined;
    }
  }, { highWaterMark: 0 });
  return new Request("http://localhost/api/test", {
    method: "POST",
    headers: options.headers ?? { "content-type": "application/json" },
    body: stream,
    // Required by undici for a streaming request body.
    duplex: "half"
  } as RequestInit);
}

function multipartChunks(
  boundary: string,
  fields: Record<string, string>,
  file?: { name: string; type: string; bytes: Uint8Array },
  chunkSize = 64
): Uint8Array[] {
  const parts: string[] = [];
  for (const [name, value] of Object.entries(fields)) {
    parts.push(
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`
    );
  }
  if (file) {
    parts.push(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`
    );
  }
  const prefix = encoder.encode(parts.join(""));
  const suffix = encoder.encode(
    (file ? "\r\n" : "") + `--${boundary}--\r\n`
  );
  const chunks: Uint8Array[] = [];
  for (let offset = 0; offset < prefix.byteLength; offset += chunkSize) {
    chunks.push(prefix.slice(offset, offset + chunkSize));
  }
  if (file) {
    for (let offset = 0; offset < file.bytes.byteLength; offset += chunkSize) {
      chunks.push(file.bytes.slice(offset, offset + chunkSize));
    }
  }
  for (let offset = 0; offset < suffix.byteLength; offset += chunkSize) {
    chunks.push(suffix.slice(offset, offset + chunkSize));
  }
  return chunks;
}

describe("readJsonBody", () => {
  it("parses a normal JSON object", async () => {
    const result = await readJsonBody(jsonRequest({ hello: "world" }));
    expect(result).toEqual({ ok: true, value: { hello: "world" } });
  });

  it("rejects an oversized declared body before reading the stream", async () => {
    let pulled = false;
    const request = streamingRequest([encoder.encode('{"hello":"world"}')], {
      headers: { "content-type": "application/json", "content-length": "2048" },
      onPull: () => {
        pulled = true;
      }
    });
    const result = await readJsonBody(request, { maxBytes: 1024 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(413);
    expect(pulled).toBe(false);
  });

  it("accepts a chunked body without Content-Length when within the limit", async () => {
    const request = streamingRequest([
      encoder.encode('{"he'),
      encoder.encode('llo":"world"}')
    ]);
    expect(request.headers.get("content-length")).toBeNull();
    const result = await readJsonBody(request, { maxBytes: 1024 });
    expect(result).toEqual({ ok: true, value: { hello: "world" } });
  });

  it("rejects a chunked body that exceeds the cap because of consumed bytes", async () => {
    let cancelled = false;
    let pulls = 0;
    const chunks = [
      encoder.encode('{"a":"'),
      encoder.encode("x".repeat(600)),
      encoder.encode("x".repeat(600)),
      encoder.encode('"}')
    ];
    const request = streamingRequest(chunks, {
      onCancel: () => {
        cancelled = true;
      },
      onPull: () => {
        pulls += 1;
      }
    });
    expect(request.headers.get("content-length")).toBeNull();
    const result = await readJsonBody(request, { maxBytes: 512 });
    expect(result).toMatchObject({ ok: false, status: 413 });
    // Reading stopped as soon as the second chunk crossed the limit; the rest
    // of the stream was never pulled and the source was cancelled.
    expect(pulls).toBe(2);
    expect(cancelled).toBe(true);
  });

  it("accepts a body exactly at the limit and rejects one byte above", async () => {
    const payload = encoder.encode('{"a":"1234567890"}');
    const exact = await readJsonBody(
      new Request("http://localhost/api/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: payload
      }),
      { maxBytes: payload.byteLength }
    );
    expect(exact).toEqual({ ok: true, value: { a: "1234567890" } });

    const over = await readJsonBody(
      new Request("http://localhost/api/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: payload
      }),
      { maxBytes: payload.byteLength - 1 }
    );
    expect(over).toMatchObject({ ok: false, status: 413 });
  });

  it("rejects malformed Content-Length headers safely", async () => {
    for (const value of ["abc", "-1", "1.5", "1, 2", ""]) {
      const result = parseContentLengthHeader(value);
      expect(result.ok).toBe(false);
    }
    expect(parseContentLengthHeader("0")).toEqual({ ok: true, value: 0 });
    expect(parseContentLengthHeader(null)).toEqual({ ok: true, value: null });

    const request = streamingRequest([encoder.encode("{}")], {
      headers: { "content-type": "application/json", "content-length": "abc" }
    });
    const result = await readJsonBody(request, { maxBytes: 1024 });
    expect(result).toMatchObject({ ok: false, status: 400 });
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

  it("rejects an empty body unless the route allows an optional body", async () => {
    const request = new Request("http://localhost/api/test", { method: "POST" });
    const result = await readJsonBody(request);
    expect(result).toMatchObject({ ok: false, status: 400 });

    const optional = await readJsonBody(
      new Request("http://localhost/api/test", { method: "POST" }),
      { allowEmpty: true }
    );
    expect(optional).toEqual({ ok: true, value: undefined });
  });

  it("returns 400 when the client stream aborts mid-body", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('{"a":'));
      },
      pull(controller) {
        controller.error(new Error("client aborted"));
      }
    });
    const request = new Request("http://localhost/api/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: stream,
      duplex: "half"
    } as RequestInit);
    const result = await readJsonBody(request, { maxBytes: 1024 });
    expect(result).toMatchObject({ ok: false, status: 400 });
  });

  it("returns 413 promptly when the underlying cancel() never settles", async () => {
    let cancelled = false;
    const request = streamingRequest([encoder.encode("x".repeat(600))], {
      onCancel: () => {
        cancelled = true;
      },
      stalledCancel: true
    });
    const startedAt = Date.now();
    const result = await readJsonBody(request, { maxBytes: 512 });
    expect(result).toMatchObject({ ok: false, status: 413 });
    expect(cancelled).toBe(true);
    expect(Date.now() - startedAt).toBeLessThan(1000);
  });
});

describe("readTextBody", () => {
  it("reads UTF-8 text and enforces the byte cap on chunked streams", async () => {
    const ok = await readTextBody(
      streamingRequest([encoder.encode("hel"), encoder.encode("lo")], {
        headers: { "content-type": "text/plain" }
      }),
      { maxBytes: 16 }
    );
    expect(ok).toEqual({ ok: true, value: "hello" });

    const over = await readTextBody(
      streamingRequest([encoder.encode("a".repeat(40))], {
        headers: { "content-type": "text/plain" }
      }),
      { maxBytes: 16 }
    );
    expect(over).toMatchObject({ ok: false, status: 413 });
  });
});

describe("readFormDataBody", () => {
  it("parses a normal multipart form within the limit", async () => {
    const body = new FormData();
    body.set("email", "user@example.com");
    body.set("password", "correct horse battery staple");
    const request = new Request("http://localhost/api/test", { method: "POST", body });
    const result = await readFormDataBody(request, { maxBytes: 4096 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.get("email")).toBe("user@example.com");
      expect(result.value.get("password")).toBe("correct horse battery staple");
    }
  });

  it("parses a chunked multipart upload without Content-Length", async () => {
    const boundary = "----rf-chunked-boundary";
    const pdf = encoder.encode("%PDF-1.7\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\n%%EOF");
    const chunks = multipartChunks(
      boundary,
      { paperId: "p1" },
      { name: "paper.pdf", type: "application/pdf", bytes: pdf }
    );
    const request = streamingRequest(chunks, {
      headers: { "content-type": `multipart/form-data; boundary=${boundary}` }
    });
    expect(request.headers.get("content-length")).toBeNull();
    const result = await readFormDataBody(request, { maxBytes: 64 * 1024 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.get("paperId")).toBe("p1");
      const file = result.value.get("file");
      expect(file).toBeInstanceOf(File);
      expect((file as File).name).toBe("paper.pdf");
      expect((file as File).size).toBe(pdf.byteLength);
    }
  });

  it("rejects a chunked multipart body that crosses the limit and cancels the source", async () => {
    let cancelled = false;
    const boundary = "----rf-oversize-boundary";
    const chunks = multipartChunks(
      boundary,
      { field: "x".repeat(5000) },
      undefined,
      128
    );
    const request = streamingRequest(chunks, {
      headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
      onCancel: () => {
        cancelled = true;
      }
    });
    const result = await readFormDataBody(request, { maxBytes: 512 });
    expect(result).toMatchObject({ ok: false, status: 413 });
    expect(cancelled).toBe(true);
  });

  it("returns 413 promptly when multipart source cancellation never settles", async () => {
    let cancelled = false;
    const boundary = "----rf-stalled-cancel-boundary";
    const chunks = multipartChunks(
      boundary,
      { field: "x".repeat(5000) },
      undefined,
      128
    );
    const request = streamingRequest(chunks, {
      headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
      onCancel: () => {
        cancelled = true;
      },
      stalledCancel: true
    });
    const startedAt = Date.now();
    const result = await readFormDataBody(request, { maxBytes: 512 });
    expect(result).toMatchObject({ ok: false, status: 413 });
    expect(cancelled).toBe(true);
    expect(Date.now() - startedAt).toBeLessThan(1000);
  });

  it("rejects a declared oversized multipart body before reading it", async () => {
    let pulled = false;
    const boundary = "----rf-declared-boundary";
    const request = streamingRequest(
      multipartChunks(boundary, { field: "small" }),
      {
        headers: {
          "content-type": `multipart/form-data; boundary=${boundary}`,
          "content-length": "999999"
        },
        onPull: () => {
          pulled = true;
        }
      }
    );
    const result = await readFormDataBody(request, { maxBytes: 1024 });
    expect(result).toMatchObject({ ok: false, status: 413 });
    expect(pulled).toBe(false);
  });

  it("rejects an empty form body", async () => {
    const request = new Request("http://localhost/api/test", { method: "POST" });
    const result = await readFormDataBody(request, { maxBytes: 1024 });
    expect(result).toMatchObject({ ok: false, status: 400 });
  });

  it("uses route-specific defaults for auth-sized forms", () => {
    expect(AUTH_FORM_MAX_BYTES).toBeLessThan(SMALL_FORM_MAX_BYTES);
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
