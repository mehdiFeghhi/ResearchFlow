import { afterEach, describe, expect, it } from "vitest";
import { SafeFetchError, type SafeFetchTransport } from "../safe-fetch-url";
import { ExternalSearchError } from "./errors";
import { fetchPageContent, type PageFetchOptions } from "./page-fetch";
import { publicDns } from "./test-support";

const HTML = "<html lang=\"en\"><head><title>Doc</title></head><body><h1>Hi</h1><p>Read me</p><script>bad()</script></body></html>";

function options(transport: SafeFetchTransport, overrides: Partial<PageFetchOptions> = {}): PageFetchOptions {
  return {
    userAgent: "ResearchFlow-Test/1.0",
    maxBytes: 32_000,
    timeoutMs: 1_000,
    maxTextChars: 10_000,
    requireHttps: true,
    allowedPorts: [80, 443],
    overrides: { dnsLookup: publicDns(), requestImpl: transport },
    ...overrides
  };
}

function respond(
  handler: (url: string, call: number) => Response | Promise<Response>
): { transport: SafeFetchTransport; calls: string[] } {
  const calls: string[] = [];
  const transport: SafeFetchTransport = async (target, _ip, _init, _opts, _signal, onSettled) => {
    calls.push(target.url.toString());
    onSettled();
    return handler(target.url.toString(), calls.length);
  };
  return { transport, calls };
}

describe("bounded page retrieval", () => {
  it("returns an immutable text snapshot, provenance and redirect chain", async () => {
    const { transport, calls } = respond((url) =>
      url.endsWith("/start")
        ? new Response(null, { status: 301, headers: { location: "https://final.test/page" } })
        : new Response(HTML, {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8", "content-language": "en" }
          })
    );
    const result = await fetchPageContent("https://start.test/start", options(transport), new AbortController().signal);

    expect(result.response.untrusted).toBe(true);
    expect(result.response.source).toMatchObject({
      requestedUrl: "https://start.test/start",
      finalUrl: "https://final.test/page",
      canonicalUrl: "https://final.test/page",
      httpStatus: 200,
      contentType: "text/html; charset=utf-8",
      title: "Doc",
      language: "en"
    });
    expect(result.response.source.redirects).toEqual([
      { from: "https://start.test/start", to: "https://final.test/page", status: 301 }
    ]);
    expect(result.response.snapshot).toMatchObject({
      text: "Hi\nRead me",
      textFormat: "text/plain",
      documentKind: "HTML",
      extractor: "basic-html-text-v1",
      truncated: false
    });
    expect(result.response.snapshot.contentHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(result.response.snapshot.text).not.toContain("bad()");
    expect(calls).toHaveLength(2);
  });

  it("returns plain text without markup", async () => {
    const { transport } = respond(
      () => new Response("plain text", { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } })
    );
    const result = await fetchPageContent("https://text.test/a", options(transport), new AbortController().signal);
    expect(result.response.snapshot).toMatchObject({
      text: "plain text",
      documentKind: "TEXT",
      extractor: "plain-text-v1"
    });
  });

  it("returns PDF metadata only and does not extract a second time", async () => {
    const { transport } = respond(
      () => new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
        status: 200,
        headers: { "content-type": "application/pdf" }
      })
    );
    const result = await fetchPageContent("https://pdf.test/a.pdf", options(transport), new AbortController().signal);
    expect(result.response.snapshot).toMatchObject({
      text: null,
      textFormat: "none",
      documentKind: "PDF",
      extractor: "none",
      byteLength: 4
    });
    expect(result.warnings).toContain("pdf_text_extraction_deferred");
  });

  it.each([
    ["application/json", "unsupported_content"],
    ["application/octet-stream", "unsupported_content"],
    ["", "unsupported_content"]
  ])("rejects content type %s", async (contentType, code) => {
    const { transport } = respond(
      () =>
        new Response(contentType ? "{}" : new Uint8Array([123, 125]), {
          status: 200,
          headers: contentType ? { "content-type": contentType } : {}
        })
    );
    await expect(
      fetchPageContent("https://bad.test/a", options(transport), new AbortController().signal)
    ).rejects.toMatchObject({ code });
  });

  it("rejects a compressed body", async () => {
    const { transport } = respond(
      () =>
        new Response("compressed", {
          status: 200,
          headers: { "content-type": "text/html", "content-encoding": "gzip" }
        })
    );
    await expect(
      fetchPageContent("https://zip.test/a", options(transport), new AbortController().signal)
    ).rejects.toMatchObject({ code: "unsupported_content" });
  });

  it("rejects an oversized body", async () => {
    const { transport } = respond(
      () => new Response(new Uint8Array(2_000), { status: 200, headers: { "content-type": "text/plain" } })
    );
    await expect(
      fetchPageContent("https://big.test/a", options(transport, { maxBytes: 1_000 }), new AbortController().signal)
    ).rejects.toMatchObject({ code: "too_large" });
  });

  it.each([
    "http://127.0.0.1/admin",
    "https://127.0.0.1/admin",
    "https://10.0.0.1/admin",
    "https://192.168.1.1/admin",
    "https://169.254.169.254/latest/meta-data",
    "https://[::1]/admin",
    "https://[fe80::1]/admin",
    "file:///etc/passwd",
    "https://user:pass@example.org/x",
    "https://example.org:8443/x"
  ])("rejects %s without a request", async (url) => {
    // No transport override: the real safeFetchUrl policy must reject before
    // any socket or DNS request.
    await expect(
      fetchPageContent(
        url,
        {
          userAgent: "ResearchFlow-Test/1.0",
          maxBytes: 1_000,
          timeoutMs: 500,
          maxTextChars: 1_000,
          requireHttps: true,
          allowedPorts: [80, 443]
        },
        new AbortController().signal
      )
    ).rejects.toMatchObject({ code: "blocked_url" });
  });

  it("rejects a redirect to a private address before following it", async () => {
    let calls = 0;
    const transport: SafeFetchTransport = async (_target, _ip, _init, _opts, _signal, onSettled) => {
      calls += 1;
      onSettled();
      return new Response(null, { status: 302, headers: { location: "https://10.0.0.5/secret" } });
    };
    await expect(
      fetchPageContent("https://public.test/a", options(transport), new AbortController().signal)
    ).rejects.toMatchObject({ code: "blocked_url" });
    expect(calls).toBe(1);
  });

  it("detects redirect loops", async () => {
    const { transport } = respond(
      () => new Response(null, { status: 302, headers: { location: "https://loop.test/a" } })
    );
    await expect(
      fetchPageContent("https://loop.test/a", options(transport), new AbortController().signal)
    ).rejects.toMatchObject({ code: "redirect_blocked" });
  });

  it("enforces a body deadline", async () => {
    const transport: SafeFetchTransport = async (_target, _ip, _init, _opts, signal, onSettled) => {
      onSettled();
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          signal.addEventListener("abort", () => controller.error(new SafeFetchError("timeout")), { once: true });
          controller.enqueue(new TextEncoder().encode("partial"));
        }
      });
      return new Response(stream, { status: 200, headers: { "content-type": "text/plain" } });
    };
    const started = Date.now();
    await expect(
      fetchPageContent("https://slow.test/a", options(transport, { timeoutMs: 100 }), new AbortController().signal)
    ).rejects.toMatchObject({ code: "provider_timeout" });
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("propagates caller cancellation", async () => {
    const controller = new AbortController();
    const transport: SafeFetchTransport = async (_target, _ip, _init, _opts, signal) => {
      return new Promise<Response>((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
    };
    const pending = fetchPageContent("https://cancel.test/a", options(transport, { timeoutMs: 5_000 }), controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "cancelled" });
  });

  it("truncates extracted text at the configured cap", async () => {
    const { transport } = respond(
      () =>
        new Response(`<p>${"word ".repeat(1_000)}</p>`, {
          status: 200,
          headers: { "content-type": "text/html" }
        })
    );
    const result = await fetchPageContent(
      "https://long.test/a",
      options(transport, { maxTextChars: 100 }),
      new AbortController().signal
    );
    expect(result.response.snapshot.text!.length).toBeLessThanOrEqual(100);
    expect(result.response.snapshot.truncated).toBe(true);
  });

  it("maps an unsafe scheme in the service vocabulary", async () => {
    await expect(
      fetchPageContent("ftp://example.org/a", options(respond(() => new Response("x")).transport), new AbortController().signal)
    ).rejects.toBeInstanceOf(ExternalSearchError);
  });
});
