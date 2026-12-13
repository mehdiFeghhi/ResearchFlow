import { describe, expect, it } from "vitest";
import { ExternalSearchError } from "./errors";
import {
  parseFetchRequest,
  parseRequestIdHeader,
  parseSearchRequest,
  type ExternalSearchLimits
} from "./validation";

const limits: ExternalSearchLimits = {
  maxResults: 10,
  searchTimeoutMs: 12_000,
  fetchTimeoutMs: 15_000,
  fetchMaxBytes: 1_048_576
};

function expectInvalid(fn: () => unknown, detail?: string): void {
  try {
    fn();
    throw new Error("expected an invalid_request error");
  } catch (error) {
    expect(error).toBeInstanceOf(ExternalSearchError);
    expect((error as ExternalSearchError).code).toBe("invalid_request");
    if (detail) expect((error as ExternalSearchError).detail ?? "").toContain(detail);
  }
}

describe("search request validation", () => {
  it("applies conservative defaults", () => {
    expect(parseSearchRequest({ query: "  retrieval augmented generation  " }, limits)).toEqual({
      requestId: undefined,
      query: "retrieval augmented generation",
      language: "auto",
      category: "general",
      maxResults: 10,
      safeSearch: true,
      timeoutMs: 12_000
    });
  });

  it("accepts Persian and regional language tags", () => {
    expect(parseSearchRequest({ query: "بازیابی", language: "fa" }, limits).language).toBe("fa");
    expect(parseSearchRequest({ query: "x", language: "en-US" }, limits).language).toBe("en-US");
  });

  it.each([
    [{}, "query is required"],
    [{ query: "" }, "query must not be empty"],
    [{ query: "x".repeat(513) }, "at most 512"],
    [{ query: "bad\u0000query" }, "control characters"],
    [{ query: "x", language: "english" }, "language"],
    [{ query: "x", category: "images" }, "category"],
    [{ query: "x", maxResults: 0 }, "maxResults"],
    [{ query: "x", maxResults: 11 }, "maxResults"],
    [{ query: "x", maxResults: 1.5 }, "maxResults"],
    [{ query: "x", safeSearch: false }, "safeSearch"],
    [{ query: "x", timeoutMs: 500 }, "timeoutMs"],
    [{ query: "x", timeoutMs: 60_001 }, "timeoutMs"],
    [{ query: "x", engines: "google" }, "unsupported field"],
    [{ query: "x", requestId: "bad id" }, "requestId"]
  ])("rejects %j", (body, message) => {
    expectInvalid(() => parseSearchRequest(body, limits), message);
  });

  it("rejects non-object bodies and arrays", () => {
    expectInvalid(() => parseSearchRequest(null, limits), "JSON object");
    expectInvalid(() => parseSearchRequest([], limits), "JSON object");
    expectInvalid(() => parseSearchRequest("query", limits), "JSON object");
  });

  it("honours a tighter result cap", () => {
    expect(parseSearchRequest({ query: "x", maxResults: 3 }, { ...limits, maxResults: 3 }).maxResults).toBe(3);
    expectInvalid(() => parseSearchRequest({ query: "x", maxResults: 4 }, { ...limits, maxResults: 3 }));
  });

  it("clamps a caller timeout to the service cap instead of rejecting it", () => {
    expect(parseSearchRequest({ query: "x", timeoutMs: 20_000 }, limits).timeoutMs).toBe(12_000);
    expect(parseSearchRequest({ query: "x", timeoutMs: 2_000 }, limits).timeoutMs).toBe(2_000);
  });

  it("uses a valid request id but ignores an invalid header id", () => {
    expect(parseSearchRequest({ query: "x", requestId: "run-1" }, limits).requestId).toBe("run-1");
    expect(parseRequestIdHeader("abc-123")).toBe("abc-123");
    expect(parseRequestIdHeader("bad id")).toBeUndefined();
    expect(parseRequestIdHeader(undefined)).toBeUndefined();
  });
});

describe("fetch request validation", () => {
  it("applies bounded defaults", () => {
    expect(parseFetchRequest({ url: " https://example.org/a " }, limits)).toEqual({
      requestId: undefined,
      url: "https://example.org/a",
      maxBytes: 1_048_576,
      timeoutMs: 15_000
    });
  });

  it.each([
    [{}, "url is required"],
    [{ url: "" }, "url is required"],
    [{ url: `https://example.org/${"a".repeat(2_048)}` }, "2048"],
    [{ url: "https://example.org/\u0000" }, "control characters"],
    [{ url: "https://example.org/", maxBytes: 100 }, "maxBytes"],
    [{ url: "https://example.org/", maxBytes: 2_000_000 }, "maxBytes"],
    [{ url: "https://example.org/", timeoutMs: 500 }, "timeoutMs"],
    [{ url: "https://example.org/", redirect: "follow" }, "unsupported field"]
  ])("rejects %j", (body, message) => {
    expectInvalid(() => parseFetchRequest(body, limits), message);
  });

  it("never accepts an upstream parameter", () => {
    expectInvalid(
      () => parseFetchRequest({ url: "https://example.org/", engine: "google" }, limits),
      "unsupported field"
    );
  });

  it("clamps a caller timeout to the service cap", () => {
    expect(parseFetchRequest({ url: "https://example.org/", timeoutMs: 30_000 }, limits).timeoutMs).toBe(15_000);
  });
});
