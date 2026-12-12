import { describe, expect, it } from "vitest";
import { containsSecret, findSecretKinds, redactSecrets, viewMemoryEntry } from "./memory-policy";

describe("M9-C personal-memory secret policy", () => {
  it("detects credential shapes", () => {
    expect(containsSecret("key sk-abcdefghijklmnopqrstuvwx")).toBe(true);
    expect(containsSecret("AKIAABCDEFGHIJKLMNOP")).toBe(true);
    expect(containsSecret("ghp_abcdefghijklmnopqrstuvwxyz")).toBe(true);
    expect(containsSecret("password: correct-horse-battery")).toBe(true);
    expect(containsSecret("-----BEGIN RSA PRIVATE KEY-----")).toBe(true);
  });

  it("does not flag ordinary research prose", () => {
    expect(containsSecret("The user prefers concise answers with canonical citations.")).toBe(false);
    expect(containsSecret("Ask the user for an API key before configuring a provider.")).toBe(false);
    expect(containsSecret("The paper discusses password hashing as a topic.")).toBe(false);
  });

  it("redacts only the credential span", () => {
    const redacted = redactSecrets("token sk-abcdefghijklmnopqrstuvwx should not leak");
    expect(redacted).toContain("[REDACTED]");
    expect(redacted).not.toContain("sk-abcdefghijklmnopqrstuvwx");
    expect(redacted).toContain("should not leak");
  });

  it("marks and redacts a displayed entry", () => {
    const view = viewMemoryEntry("Use sk-abcdefghijklmnopqrstuvwx for the provider");
    expect(view.secretDetected).toBe(true);
    expect(view.text).not.toContain("sk-abcdefghijklmnopqrstuvwx");
  });

  it("reports distinct secret kinds without returning the secret", () => {
    const kinds = findSecretKinds("AKIAABCDEFGHIJKLMNOP and ghp_abcdefghijklmnopqrstuvwxyz");
    expect(kinds).toEqual(expect.arrayContaining(["aws-access-key", "github-token"]));
  });
});
