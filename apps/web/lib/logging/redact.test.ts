import { describe, expect, it } from "vitest";
import { REDACTED, isSensitiveKey, redactMetadata, redactString } from "./redact";

describe("centralized log redaction", () => {
  it("drops credential and content-bearing keys at every depth", () => {
    const result = redactMetadata({
      operation: "storePrivatePdf",
      password: "hunter2",
      apiKey: "sk-live-secret",
      authorization: "Bearer abc",
      signedUrl: "https://bucket/x?X-Amz-Signature=abc",
      prompt: "private prompt",
      documentText: "full paper text",
      body: "request body",
      nested: { refresh_token: "r1", content: "quote", safe: "kept" },
      list: [{ token: "t1", value: 1 }]
    });

    expect(result).toMatchObject({
      operation: "storePrivatePdf",
      password: REDACTED,
      apiKey: REDACTED,
      authorization: REDACTED,
      signedUrl: REDACTED,
      prompt: REDACTED,
      documentText: REDACTED,
      body: REDACTED,
      nested: { refresh_token: REDACTED, content: REDACTED, safe: "kept" },
      list: [{ token: REDACTED, value: 1 }]
    });
    expect(JSON.stringify(result)).not.toContain("hunter2");
    expect(JSON.stringify(result)).not.toContain("sk-live-secret");
    expect(JSON.stringify(result)).not.toContain("full paper text");
  });

  it("redacts credentials embedded in free text and URLs", () => {
    const value = redactString(
      "POST https://user:pass@example.test/x?token=abc&X-Amz-Signature=deadbeef Authorization: Bearer sk-abcdef123456"
    );
    expect(value).not.toContain("user:pass@");
    expect(value).not.toContain("token=abc");
    expect(value).not.toContain("deadbeef");
    expect(value).not.toContain("sk-abcdef123456");
    expect(value).toContain("[REDACTED]");
  });

  it("handles circular metadata, dates and bounded collections", () => {
    const circular: Record<string, unknown> = { name: "root", when: new Date("2026-01-01T00:00:00.000Z") };
    circular.self = circular;
    circular.list = Array.from({ length: 40 }, (_, index) => index);
    const result = redactMetadata(circular)!;
    expect(result.self).toBe("[CIRCULAR]");
    expect(result.when).toBe("2026-01-01T00:00:00.000Z");
    expect((result.list as number[]).length).toBe(25);
    expect(String(result.name)).toBe("root");
  });

  it("returns undefined for non-object metadata", () => {
    expect(redactMetadata("secret")).toBeUndefined();
    expect(redactMetadata([1, 2])).toBeUndefined();
    expect(redactMetadata(null)).toBeUndefined();
  });

  it("classifies common sensitive key spellings", () => {
    for (const key of ["password", "api_key", "apiKey", "x-api-key", "authorization", "sessionId", "llm_api_key"]) {
      expect(isSensitiveKey(key)).toBe(true);
    }
    expect(isSensitiveKey("workspaceId")).toBe(false);
    expect(isSensitiveKey("durationMs")).toBe(false);
  });
});
