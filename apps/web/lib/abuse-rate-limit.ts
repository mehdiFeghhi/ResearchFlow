/**
 * Small bounded fixed-window limiter for unauthenticated account flows
 * (signup, verification resend, health probes). Process-local like the
 * existing auth limiter; deployments with multiple instances should pair it
 * with an edge rate limit. Never stores raw email addresses: keys are hashed.
 */
import { createHash } from "node:crypto";

type Bucket = { count: number; resetAt: number };

export class FixedWindowLimiter {
  private buckets = new Map<string, Bucket>();
  constructor(
    private readonly maxBuckets = 20_000,
    private readonly now: () => number = () => Date.now()
  ) {}

  private digest(scope: string, key: string): string {
    return `${scope}:${createHash("sha256").update(key.trim().toLowerCase()).digest("base64url")}`;
  }

  check(scope: string, key: string, limit: number, windowMs: number): { allowed: boolean; retryAfterSeconds: number; remaining: number } {
    const now = this.now();
    if (this.buckets.size > this.maxBuckets) this.sweep(now);
    const bucketKey = this.digest(scope, key);
    let bucket = this.buckets.get(bucketKey);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      this.buckets.set(bucketKey, bucket);
    }
    const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    return { allowed: bucket.count < limit, retryAfterSeconds, remaining: Math.max(0, limit - bucket.count) };
  }

  consume(scope: string, key: string, limit: number, windowMs: number): { allowed: boolean; retryAfterSeconds: number; remaining: number } {
    const decision = this.check(scope, key, limit, windowMs);
    if (decision.allowed) {
      const bucketKey = this.digest(scope, key);
      const bucket = this.buckets.get(bucketKey);
      if (bucket) bucket.count += 1;
    }
    return decision;
  }

  reset(): void {
    this.buckets.clear();
  }

  private sweep(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
    while (this.buckets.size > this.maxBuckets) {
      const oldest = this.buckets.keys().next().value;
      if (oldest === undefined) break;
      this.buckets.delete(oldest);
    }
  }
}

export const accountFlowLimiter = new FixedWindowLimiter();
