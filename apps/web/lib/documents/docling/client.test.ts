import { describe, expect, it, vi } from "vitest";
import { SafeFetchError, safeFetchUrl } from "@/lib/safe-fetch-url";
import { HttpDoclingProvider } from "./client";
import type { DoclingResponse, DoclingRuntimeConfig } from "./types";

/**
 * T3-4a Docling extension — adapter contract. No live Docling service is used.
 */
const config: DoclingRuntimeConfig = {
  serviceUrl: "https://docling.example.com/convert",
  apiKey: null,
  timeoutMs: 120_000,
  maxRetries: 1,
  allowPrivateNetwork: false,
  trustedPrivateHosts: [],
  fingerprint: "f".repeat(64)
};

function block(ord: number, text: string) {
  return {
    ord,
    kind: "PARAGRAPH" as const,
    text,
    bbox: { x: 10, y: 10, w: 100, h: 12 },
    headingLevel: null,
    sectionPath: null,
    tableMeta: null
  };
}

function doclingResponse(overrides: Partial<DoclingResponse> = {}): DoclingResponse {
  return {
    protocolVersion: "1",
    parser: { name: "docling", version: "2.157.0", pipeline: "STANDARD" },
    ocr: null,
    pageCount: 1,
    pages: [
      {
        pageNumber: 1,
        widthPt: 612,
        heightPt: 792,
        rotation: 0,
        textSource: "DIRECT_TEXT",
        blocks: [block(0, "hello")]
      }
    ],
    pageFailures: [],
    warnings: [],
    timings: { convertMs: 12 },
    ...overrides
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });
}

const input = {
  pdf: new Uint8Array([1, 2, 3, 4]),
  strategy: "STRUCTURED" as const,
  ocr: null
};

describe("HttpDoclingProvider", () => {
  it("posts the PDF contract and returns the validated response", async () => {
    const fetch = vi.fn<typeof safeFetchUrl>(async () => jsonResponse(doclingResponse()));
    const provider = new HttpDoclingProvider(config, { fetch, sleep: async () => undefined });
    const result = await provider.convert(input);

    expect(result.parser.name).toBe("docling");
    expect(result.pages[0]!.blocks[0]!.text).toBe("hello");
    const [, init, options] = fetch.mock.calls[0]!;
    const body = JSON.parse(String(init!.body));
    expect(body.strategy).toBe("STRUCTURED");
    expect("ocrPageNumbers" in body).toBe(false);
    expect(body.pdf).toBe(Buffer.from(input.pdf).toString("base64"));
    expect(body.ocr).toBeNull();
    expect(options).toMatchObject({ redirect: "error", requireHttps: true });
  });

  it("passes the OCR backend descriptor without exposing it in logs", async () => {
    const fetch = vi.fn<typeof safeFetchUrl>(async () => jsonResponse(doclingResponse()));
    const provider = new HttpDoclingProvider(config, { fetch, sleep: async () => undefined });
    await provider.convert({
      ...input,
      strategy: "STRUCTURED_WITH_OCR",
      ocr: {
        serviceUrl: "http://vllm:8000/v1/chat/completions",
        apiKey: "secret",
        model: "ibm-granite/granite-docling-258M",
        modelRevision: "untied",
        preset: "granite_docling",
        provider: "vllm",
        timeoutMs: 90_000,
        maxRetries: 2,
        allowPrivateNetwork: true,
        trustedHosts: ["vllm"]
      }
    });
    const [, init] = fetch.mock.calls[0]!;
    const body = JSON.parse(String(init!.body));
    expect("ocrPageNumbers" in body).toBe(false);
    expect(body.ocr).toMatchObject({
      model: "ibm-granite/granite-docling-258M",
      preset: "granite_docling",
      maxRetries: 2
    });
    expect((init!.headers as Record<string, string>).authorization).toBeUndefined();
  });

  it("does not retry authentication failures", async () => {
    const fetch = vi.fn<typeof safeFetchUrl>(async () => jsonResponse({}, 401));
    const provider = new HttpDoclingProvider(
      { ...config, maxRetries: 3 },
      { fetch, sleep: async () => undefined }
    );
    await expect(provider.convert(input)).rejects.toMatchObject({
      failureCode: "AUTH_FAILED",
      retryable: false
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("retries transient server failures and succeeds", async () => {
    const fetch = vi.fn<typeof safeFetchUrl>(async () => jsonResponse({}, 503));
    fetch
      .mockResolvedValueOnce(jsonResponse({}, 503))
      .mockResolvedValueOnce(jsonResponse(doclingResponse()));
    const provider = new HttpDoclingProvider(
      { ...config, maxRetries: 2 },
      { fetch, sleep: async () => undefined }
    );
    const result = await provider.convert(input);
    expect(result.pageCount).toBe(1);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("reports retry exhaustion after the configured attempts", async () => {
    const fetch = vi.fn<typeof safeFetchUrl>(async () => jsonResponse({}, 503));
    const provider = new HttpDoclingProvider(
      { ...config, maxRetries: 2 },
      { fetch, sleep: async () => undefined }
    );
    await expect(provider.convert(input)).rejects.toMatchObject({
      failureCode: "RETRY_EXHAUSTED",
      retryable: true
    });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("retries timeouts and reports exhaustion", async () => {
    const fetch = vi.fn<typeof safeFetchUrl>(async () => {
      throw new SafeFetchError("timeout");
    });
    const provider = new HttpDoclingProvider(
      { ...config, maxRetries: 1 },
      { fetch, sleep: async () => undefined }
    );
    await expect(provider.convert(input)).rejects.toMatchObject({
      failureCode: "RETRY_EXHAUSTED"
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("does not retry SSRF or endpoint rejection", async () => {
    const fetch = vi.fn<typeof safeFetchUrl>(async () => {
      throw new SafeFetchError("blocked-address");
    });
    const provider = new HttpDoclingProvider(
      { ...config, maxRetries: 3 },
      { fetch, sleep: async () => undefined }
    );
    await expect(provider.convert(input)).rejects.toMatchObject({
      failureCode: "ENDPOINT_REJECTED",
      retryable: false
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("rejects malformed JSON", async () => {
    const fetch = vi.fn<typeof safeFetchUrl>(
      async () => new Response("not-json", { status: 200 })
    );
    const provider = new HttpDoclingProvider(config, { fetch, sleep: async () => undefined });
    await expect(provider.convert(input)).rejects.toMatchObject({ failureCode: "INVALID_RESPONSE" });
  });

  it("rejects a response that violates the page contract", async () => {
    const fetch = vi.fn<typeof safeFetchUrl>(async () =>
      jsonResponse(
        doclingResponse({
          pageCount: 2,
          pages: [
            {
              pageNumber: 1,
              widthPt: 612,
              heightPt: 792,
              rotation: 0,
              textSource: "DIRECT_TEXT",
              blocks: [block(0, "a")]
            },
            {
              pageNumber: 1,
              widthPt: 612,
              heightPt: 792,
              rotation: 0,
              textSource: "DIRECT_TEXT",
              blocks: [block(1, "b")]
            }
          ]
        })
      )
    );
    const provider = new HttpDoclingProvider(config, { fetch, sleep: async () => undefined });
    await expect(provider.convert(input)).rejects.toMatchObject({ failureCode: "INVALID_RESPONSE" });
  });

  it("rejects a page whose provenance contradicts its content", async () => {
    const fetch = vi.fn<typeof safeFetchUrl>(async () =>
      jsonResponse(
        doclingResponse({
          pages: [
            {
              pageNumber: 1,
              widthPt: 612,
              heightPt: 792,
              rotation: 0,
              textSource: "OCR",
              blocks: []
            }
          ]
        })
      )
    );
    const provider = new HttpDoclingProvider(config, { fetch, sleep: async () => undefined });
    await expect(provider.convert(input)).rejects.toMatchObject({ failureCode: "INVALID_RESPONSE" });
  });

  it("maps an oversized response without retrying", async () => {
    const fetch = vi.fn<typeof safeFetchUrl>(async () => {
      throw new SafeFetchError("response-too-large");
    });
    const provider = new HttpDoclingProvider(
      { ...config, maxRetries: 3 },
      { fetch, sleep: async () => undefined }
    );
    await expect(provider.convert(input)).rejects.toMatchObject({
      failureCode: "RESPONSE_TOO_LARGE",
      retryable: false
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
