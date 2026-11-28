/** P1-T05 — worker tuning. All values are optional with safe production defaults. */
export type WorkerConfig = {
  readonly concurrency: number;
  readonly pollIntervalMs: number;
  readonly staleAfterMs: number;
  readonly heartbeatMs: number;
  readonly shutdownGraceMs: number;
  readonly maxAttempts: number;
};

function intFromEnv(env: Record<string, string | undefined>, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }
  return value;
}

export function readWorkerConfig(env: Record<string, string | undefined> = process.env): WorkerConfig {
  const pollIntervalMs = intFromEnv(env, "TASK_POLL_INTERVAL_MS", 1_000, 100, 60_000);
  const staleAfterMs = intFromEnv(env, "TASK_STALE_AFTER_MS", 120_000, 10_000, 3_600_000);
  const heartbeatMs = intFromEnv(env, "TASK_HEARTBEAT_MS", 15_000, 1_000, 300_000);
  return {
    concurrency: intFromEnv(env, "TASK_WORKER_CONCURRENCY", 2, 1, 20),
    pollIntervalMs,
    staleAfterMs,
    heartbeatMs: Math.min(heartbeatMs, Math.floor(staleAfterMs / 2)),
    shutdownGraceMs: intFromEnv(env, "TASK_SHUTDOWN_GRACE_MS", 25_000, 1_000, 120_000),
    maxAttempts: intFromEnv(env, "TASK_MAX_ATTEMPTS", 3, 1, 10)
  };
}
