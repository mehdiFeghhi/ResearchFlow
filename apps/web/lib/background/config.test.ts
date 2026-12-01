import { describe, expect, it } from "vitest";
import { readWorkerConfig } from "./config";

describe("worker configuration", () => {
  it("uses safe defaults when nothing is set", () => {
    expect(readWorkerConfig({})).toEqual({
      concurrency: 2,
      pollIntervalMs: 1_000,
      staleAfterMs: 120_000,
      heartbeatMs: 15_000,
      shutdownGraceMs: 25_000,
      maxAttempts: 3
    });
  });

  it("accepts valid overrides", () => {
    const config = readWorkerConfig({ TASK_WORKER_CONCURRENCY: "5", TASK_STALE_AFTER_MS: "60000" });
    expect(config.concurrency).toBe(5);
    expect(config.staleAfterMs).toBe(60_000);
  });

  it("clamps heartbeat below the stale threshold and rejects invalid values", () => {
    expect(readWorkerConfig({ TASK_STALE_AFTER_MS: "10000", TASK_HEARTBEAT_MS: "30000" }).heartbeatMs).toBe(5_000);
    expect(() => readWorkerConfig({ TASK_WORKER_CONCURRENCY: "99" })).toThrow("TASK_WORKER_CONCURRENCY");
    expect(() => readWorkerConfig({ TASK_POLL_INTERVAL_MS: "abc" })).toThrow("TASK_POLL_INTERVAL_MS");
  });
});
