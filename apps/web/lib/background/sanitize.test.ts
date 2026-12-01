import { describe, expect, it } from "vitest";
import { sanitizeError, sanitizeMetadata } from "./sanitize";

describe("task/activity sanitizers", () => {
  it("drops sensitive metadata keys and nested values", () => {
    const result = sanitizeMetadata({
      title: "paper",
      apiKey: "sk-super-secret",
      llm_api_key: "sk-other",
      password: "hunter2",
      webhookUrl: "https://secret.hook",
      authorization: "Bearer x",
      nested: { secret: "x" },
      list: [1, 2],
      count: 3,
      ok: true,
      nothing: null
    });
    expect(result).toEqual({ title: "paper", count: 3, ok: true, nothing: null });
    const json = JSON.stringify(result);
    expect(json).not.toContain("sk-super-secret");
    expect(json).not.toContain("hunter2");
  });

  it("caps strings, key count and total size", () => {
    const huge: Record<string, string> = {};
    for (let i = 0; i < 40; i += 1) huge[`key${i}`] = "x".repeat(500);
    const result = sanitizeMetadata(huge)!;
    expect(Object.keys(result).length).toBeLessThanOrEqual(20);
    expect(JSON.stringify(result).length).toBeLessThanOrEqual(4096);
    expect(String(Object.values(result)[0]).length).toBeLessThanOrEqual(200);
  });

  it("redacts credentials from error messages and never includes a stack", () => {
    const error = new Error("request to https://user:pass@llm.example failed with Bearer sk-abcdef123456 api_key=sk-xyz");
    error.stack = "stack trace with /home/mehd/secret/path";
    const message = sanitizeError(error);
    expect(message).not.toContain("pass@");
    expect(message).not.toContain("sk-abcdef123456");
    expect(message).not.toContain("sk-xyz");
    expect(message).not.toContain("stack trace");
  });

  it("handles non-object metadata and unknown errors", () => {
    expect(sanitizeMetadata("secret text")).toBeNull();
    expect(sanitizeMetadata([1, 2])).toBeNull();
    expect(sanitizeError({ weird: true })).toBe("unknown error");
  });
});
