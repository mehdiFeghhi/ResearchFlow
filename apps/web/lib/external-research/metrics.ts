/**
 * Bounded in-process operational metrics for the external search service.
 *
 * Metrics are process-local (the service is stateless and may be restarted at
 * any time). They intentionally carry no query text, URL content, user id,
 * workspace id or token. `/metrics` requires the internal credential.
 */

import type { ExternalServiceMetrics } from "./types";

export class ExternalSearchMetrics {
  private readonly counters = new Map<string, number>();
  private readonly latency = new Map<string, { count: number; sum: number; max: number }>();

  increment(name: string, by = 1): void {
    if (by <= 0) return;
    this.counters.set(name, (this.counters.get(name) ?? 0) + by);
  }

  observe(name: string, durationMs: number): void {
    if (!Number.isFinite(durationMs) || durationMs < 0) return;
    const current = this.latency.get(name) ?? { count: 0, sum: 0, max: 0 };
    const rounded = Math.round(durationMs);
    this.latency.set(name, {
      count: current.count + 1,
      sum: current.sum + rounded,
      max: Math.max(current.max, rounded)
    });
  }

  snapshot(): ExternalServiceMetrics {
    return {
      counters: Object.fromEntries([...this.counters.entries()].sort(([a], [b]) => a.localeCompare(b))),
      latencyMs: Object.fromEntries(
        [...this.latency.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([name, value]) => [name, { ...value }])
      )
    };
  }
}
