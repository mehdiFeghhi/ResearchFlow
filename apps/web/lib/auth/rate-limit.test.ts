import { afterEach, describe, expect, it } from "vitest";
import {
  AuthRateLimiter,
  authRateLimiter,
  checkAuthAttempt,
  clearAuthFailures,
  clientIp,
  loadAuthLimitConfig,
  recordAuthFailure,
  type AuthLimitConfig
} from "./rate-limit";

const config: AuthLimitConfig = {
  windowSeconds: 60,
  ipMaxAttempts: 3,
  accountMaxAttempts: 2,
  failureCooldownSeconds: 0
};

afterEach(() => {
  authRateLimiter.reset();
  delete process.env.TRUST_PROXY;
  delete process.env.AUTH_RATE_LIMIT_WINDOW_SECONDS;
  delete process.env.AUTH_RATE_LIMIT_IP_MAX;
  delete process.env.AUTH_RATE_LIMIT_ACCOUNT_MAX;
});

describe("AuthRateLimiter", () => {
  it("blocks an account after the configured number of failures", () => {
    let now = 0;
    const limiter = new AuthRateLimiter(config, () => now);
    expect(limiter.check("account", "user@example.com", 2).allowed).toBe(true);
    limiter.recordFailure("account", "user@example.com");
    expect(limiter.check("account", "user@example.com", 2).allowed).toBe(true);
    limiter.recordFailure("account", "user@example.com");
    expect(limiter.check("account", "user@example.com", 2).allowed).toBe(false);
  });

  it("recovers after the window elapses (no permanent lockout)", () => {
    let now = 0;
    const limiter = new AuthRateLimiter(config, () => now);
    limiter.recordFailure("account", "user@example.com");
    limiter.recordFailure("account", "user@example.com");
    expect(limiter.check("account", "user@example.com", 2).allowed).toBe(false);
    now = 61_000;
    expect(limiter.check("account", "user@example.com", 2).allowed).toBe(true);
  });

  it("treats the account key case-insensitively without storing the address", () => {
    let now = 0;
    const limiter = new AuthRateLimiter(config, () => now);
    limiter.recordFailure("account", "User@Example.com");
    expect(limiter.check("account", "user@example.com", 2).remaining).toBe(1);
  });

  it("clears only the requested scope", () => {
    let now = 0;
    const limiter = new AuthRateLimiter(config, () => now);
    limiter.recordFailure("account", "a@b.c");
    limiter.recordFailure("ip", "1.2.3.4");
    limiter.clear("account", "a@b.c");
    expect(limiter.check("account", "a@b.c", 2).remaining).toBe(2);
    expect(limiter.check("ip", "1.2.3.4", 3).remaining).toBe(2);
  });
});

describe("checkAuthAttempt", () => {
  it("enforces the lower of the IP and account buckets", () => {
    process.env.AUTH_RATE_LIMIT_IP_MAX = "10";
    process.env.AUTH_RATE_LIMIT_ACCOUNT_MAX = "2";
    process.env.AUTH_RATE_LIMIT_WINDOW_SECONDS = "60";
    const attempt = { ip: "203.0.113.9", account: "person@example.com" };
    recordAuthFailure(attempt);
    recordAuthFailure(attempt);
    const decision = checkAuthAttempt(attempt);
    expect(decision.allowed).toBe(false);
    expect(decision.retryAfterSeconds).toBeGreaterThan(0);
    clearAuthFailures(attempt);
    expect(checkAuthAttempt(attempt).allowed).toBe(true);
  });

  it("clamps invalid environment values to safe defaults", () => {
    process.env.AUTH_RATE_LIMIT_ACCOUNT_MAX = "-5";
    const limits = loadAuthLimitConfig();
    expect(limits.accountMaxAttempts).toBe(10);
  });
});

describe("clientIp", () => {
  it("ignores forwarded headers unless the proxy is trusted", () => {
    const request = new Request("http://localhost/api/auth/login", {
      headers: { "x-forwarded-for": "198.51.100.7" }
    });
    expect(clientIp(request)).toBe("local");
    process.env.TRUST_PROXY = "true";
    expect(clientIp(request)).toBe("198.51.100.7");
  });
});
