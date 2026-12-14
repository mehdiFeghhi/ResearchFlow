/**
 * Authentication abuse protection.
 *
 * A small, dependency-free fixed-window limiter for the unauthenticated
 * credential endpoints. It is deliberately in-process: the Compose deployment
 * runs a single application container, and the reverse proxy is expected to
 * provide a coarse edge limit as well. The controls here must work even when
 * no proxy is present.
 *
 * Design constraints:
 * - Never store or log a raw email address. Keys are SHA-256 digests.
 * - Bounded memory: expired entries are swept and the map has a hard cap.
 * - No permanent lockout. The window ends and the account recovers.
 * - Per-IP and per-account limits are independent; a distributed attack
 *   against one account is still slowed by the account bucket, and one IP
 *   probing many accounts is slowed by the IP bucket.
 */

import { createHash } from "node:crypto";
import { incrementCounter } from "@/lib/observability/counters";

export type RateLimitDecision = {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
};

type Bucket = { count: number; resetAt: number };

const MAX_BUCKETS = 20_000;

function positiveInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return fallback;
  return Math.trunc(parsed);
}

export type AuthLimitConfig = {
  windowSeconds: number;
  ipMaxAttempts: number;
  accountMaxAttempts: number;
  /** Optional short cooldown applied after each failure; 0 disables it. */
  failureCooldownSeconds: number;
};

export function loadAuthLimitConfig(): AuthLimitConfig {
  return {
    windowSeconds: positiveInt(process.env.AUTH_RATE_LIMIT_WINDOW_SECONDS, 900, 60, 86_400),
    ipMaxAttempts: positiveInt(process.env.AUTH_RATE_LIMIT_IP_MAX, 50, 3, 10_000),
    accountMaxAttempts: positiveInt(process.env.AUTH_RATE_LIMIT_ACCOUNT_MAX, 10, 2, 1_000),
    failureCooldownSeconds: positiveInt(
      process.env.AUTH_RATE_LIMIT_FAILURE_COOLDOWN_SECONDS,
      0,
      0,
      3_600
    )
  };
}

function digest(value: string): string {
  return createHash("sha256").update(value.trim().toLowerCase()).digest("base64url");
}

/**
 * Resolve the client IP. `x-forwarded-for` is only trusted when
 * `TRUST_PROXY=true`; otherwise anyone could rotate the header and bypass the
 * limit. When no trustworthy address is available every caller shares one
 * bucket, which is still safer than no limit for a single-node deployment.
 */
export function clientIp(request: Request): string {
  if (process.env.TRUST_PROXY === "true") {
    const forwarded = request.headers.get("x-forwarded-for");
    if (forwarded) {
      const first = forwarded.split(",")[0]?.trim();
      if (first) return first;
    }
    const real = request.headers.get("x-real-ip")?.trim();
    if (real) return real;
  }
  return "local";
}

export class AuthRateLimiter {
  private buckets = new Map<string, Bucket>();

  constructor(
    private readonly config: AuthLimitConfig = loadAuthLimitConfig(),
    private readonly now: () => number = () => Date.now()
  ) {}

  private key(scope: string, value: string): string {
    return `${scope}:${digest(value)}`;
  }

  private bucket(key: string): Bucket {
    const now = this.now();
    const existing = this.buckets.get(key);
    if (existing && existing.resetAt > now) return existing;
    const fresh = { count: 0, resetAt: now + this.config.windowSeconds * 1000 };
    this.buckets.set(key, fresh);
    return fresh;
  }

  private sweep(now: number): void {
    if (this.buckets.size <= MAX_BUCKETS) return;
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
    // If the map is still at the cap after sweeping, drop the oldest entries.
    // Map preserves insertion order, so this bounds memory under a flood.
    while (this.buckets.size > MAX_BUCKETS) {
      const oldest = this.buckets.keys().next().value;
      if (oldest === undefined) break;
      this.buckets.delete(oldest);
    }
  }

  check(scope: "ip" | "account", value: string, maxAttempts: number): RateLimitDecision {
    const now = this.now();
    this.sweep(now);
    const bucket = this.bucket(this.key(scope, value));
    const remaining = Math.max(0, maxAttempts - bucket.count);
    const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    return {
      allowed: bucket.count < maxAttempts,
      retryAfterSeconds,
      remaining
    };
  }

  recordFailure(scope: "ip" | "account", value: string): void {
    const bucket = this.bucket(this.key(scope, value));
    bucket.count += 1;
    if (this.config.failureCooldownSeconds > 0) {
      bucket.resetAt = Math.max(
        bucket.resetAt,
        this.now() + this.config.failureCooldownSeconds * 1000
      );
    }
  }

  clear(scope: "ip" | "account", value: string): void {
    this.buckets.delete(this.key(scope, value));
  }

  reset(): void {
    this.buckets.clear();
  }
}

/** Process-wide limiter; routes share the same accounting. */
export const authRateLimiter = new AuthRateLimiter();

export type AuthAttempt = {
  ip: string;
  /** The submitted account identifier, or a fixed value when the form is malformed. */
  account: string;
};

/**
 * Check both buckets without revealing which one tripped. The returned
 * retry-after is the longer of the two remaining windows.
 */
export function checkAuthAttempt(attempt: AuthAttempt): RateLimitDecision {
  const config = loadAuthLimitConfig();
  const ip = authRateLimiter.check("ip", attempt.ip, config.ipMaxAttempts);
  const account = authRateLimiter.check("account", attempt.account, config.accountMaxAttempts);
  return {
    allowed: ip.allowed && account.allowed,
    retryAfterSeconds: Math.max(ip.retryAfterSeconds, account.retryAfterSeconds),
    remaining: Math.min(ip.remaining, account.remaining)
  };
}

export function recordAuthFailure(attempt: AuthAttempt): void {
  incrementCounter("auth_failures_total");
  authRateLimiter.recordFailure("ip", attempt.ip);
  authRateLimiter.recordFailure("account", attempt.account);
}

export function clearAuthFailures(attempt: AuthAttempt): void {
  // Clear only the account bucket on success. The IP bucket still accumulates
  // failures so a single host cannot probe many accounts indefinitely.
  authRateLimiter.clear("account", attempt.account);
}

/** Constant-ish JSON response for a rate-limited credential attempt. */
export function rateLimitedResponse(retryAfterSeconds: number): Response {
  incrementCounter("auth_rate_limited_total");
  return Response.json(
    { error: "Too many authentication attempts. Try again later." },
    {
      status: 429,
      headers: {
        "retry-after": String(Math.max(1, retryAfterSeconds)),
        "cache-control": "no-store"
      }
    }
  );
}
