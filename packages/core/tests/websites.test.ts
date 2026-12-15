import { describe, expect, it } from "vitest";
import {
  classifyWebsiteResourceType,
  normalizeWebsiteUrl,
  safePublishedDate,
  WebsiteUrlError
} from "../src/websites";

describe("website URL normalization", () => {
  it("canonicalizes tracking-free URLs and defaults to HTTPS", () => {
    const result = normalizeWebsiteUrl("http://Example.org:80/docs/guide/?utm_source=x&b=2&a=1#intro");
    expect(result.normalizedUrl).toBe("https://example.org/docs/guide?a=1&b=2");
    expect(result.domain).toBe("example.org");
    expect(normalizeWebsiteUrl("example.org/article").normalizedUrl).toBe("https://example.org/article");
  });

  it("preserves loopback HTTP for local development and rejects unsafe schemes or credentials", () => {
    expect(normalizeWebsiteUrl("http://127.0.0.1:8080/page").normalizedUrl).toBe("http://127.0.0.1:8080/page");
    expect(() => normalizeWebsiteUrl("javascript:alert(1)")).toThrow(WebsiteUrlError);
    expect(() => normalizeWebsiteUrl("https://user:pass@example.org/")).toThrow(WebsiteUrlError);
    expect(() => normalizeWebsiteUrl("   ")).toThrow(WebsiteUrlError);
  });

  it("classifies common resource families and validates dates", () => {
    expect(classifyWebsiteResourceType("https://github.com/org/repo")).toBe("REPOSITORY");
    expect(classifyWebsiteResourceType("https://docs.example.org/guide")).toBe("DOCUMENTATION");
    expect(classifyWebsiteResourceType("https://example.org/blog/post")).toBe("BLOG");
    expect(classifyWebsiteResourceType("https://example.org/article")).toBe("ARTICLE");
    expect(safePublishedDate("2026-12-01T00:00:00Z")?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(safePublishedDate("not-a-date")).toBeNull();
    expect(safePublishedDate("2999-01-01")).toBeNull();
  });
});
