import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";

process.env.AUTH_SECRET = "session-test-secret-0123456789";
process.env.DATABASE_URL = "postgresql://test:test@localhost:5432/test";
process.env.INGEST_API_KEY = "session-test-ingest-key";

import { createSessionToken, readSessionToken, SESSION_TTL_SECONDS } from "./session";

function legacyToken(payload: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", process.env.AUTH_SECRET!).update(body).digest("base64url");
  return `${body}.${signature}`;
}

describe("signed session tokens", () => {
  beforeEach(() => {
    process.env.AUTH_SECRET = "session-test-secret-0123456789";
    process.env.DATABASE_URL = "postgresql://test:test@localhost:5432/test";
    process.env.INGEST_API_KEY = "session-test-ingest-key";
  });

  it("adds an expiry and round-trips the payload", () => {
    const token = createSessionToken({ userId: "user-1", sessionId: "session-1", defaultWorkspaceId: "ws-1" });
    const payload = readSessionToken(token);
    expect(payload).not.toBeNull();
    expect(payload?.userId).toBe("user-1");
    expect(payload?.sessionId).toBe("session-1");
    expect(payload?.defaultWorkspaceId).toBe("ws-1");
    expect(payload?.exp).toBeGreaterThan(Date.now() / 1000);
    expect(payload!.exp! - Date.now() / 1000).toBeLessThanOrEqual(SESSION_TTL_SECONDS + 1);
  });

  it("refuses to mint a token without a canonical session id", () => {
    expect(() => createSessionToken({ userId: "user-1" })).toThrow(/sessionId/);
  });

  it("rejects an expired token even when the signature is valid", () => {
    const token = createSessionToken({
      userId: "user-1",
      sessionId: "session-1",
      exp: Math.floor(Date.now() / 1000) - 60
    });
    expect(readSessionToken(token)).toBeNull();
  });

  it("rejects a tampered payload", () => {
    const token = createSessionToken({ userId: "user-1", sessionId: "session-1" });
    const [body, signature] = token.split(".");
    const tampered = Buffer.from(
      JSON.stringify({
        userId: "user-2",
        sessionId: "session-2",
        exp: Math.floor(Date.now() / 1000) + 60
      }),
      "utf8"
    ).toString("base64url");
    expect(readSessionToken(`${tampered}.${signature}`)).toBeNull();
    expect(readSessionToken(`${body}.${signature}x`)).toBeNull();
  });

  it("rejects a pre-M12 token without a canonical session id", () => {
    expect(readSessionToken(legacyToken({ userId: "user-1" }))).toBeNull();
  });

  it("rejects a token without an expiry claim", () => {
    expect(
      readSessionToken(
        legacyToken({ userId: "user-1", sessionId: "session-1" })
      )
    ).toBeNull();
  });
});
