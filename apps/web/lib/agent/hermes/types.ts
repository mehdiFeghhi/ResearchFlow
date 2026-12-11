/** M9-A — Hermes Runs API types (pinned v1.0.0 contract). */

export type HermesRunStatus =
  | "started"
  | "queued"
  | "claimed"
  | "running"
  | "stopping"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted"
  | "unknown"
  | "waiting_for_approval";

export type HermesUsage = {
  input_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
  cache_read_tokens?: number;
  cache_write_tokens?: number;
};

export type HermesRun = {
  runId: string;
  status: HermesRunStatus;
  sessionId?: string;
  output?: string;
  error?: string;
  usage?: HermesUsage;
  runtime?: Record<string, unknown>;
  pendingControls?: unknown;
  shutdownRequestedAt?: number;
  raw: Record<string, unknown>;
};

export type HermesRunEvent = {
  /** Monotonic stream sequence (SSE id / payload.seq). */
  seq: number | null;
  /** e.g. run.started, tool.started, message.delta, run.completed */
  type: string;
  /** Full decoded payload, including seq/run_id/session_id/ts. */
  data: Record<string, unknown>;
};

export type CreateRunInput = {
  /** User message plus a bounded context card. */
  input: string;
  /** ResearchFlow conversation id; opaque routing handle only. */
  sessionId: string;
  /** ResearchFlow system prompt for this run. */
  instructions?: string;
  conversationHistory?: Array<{ role: string; content: string }>;
};

export const TERMINAL_HERMES_EVENTS = new Set([
  "run.completed",
  "run.failed",
  "run.cancelled",
  "run.interrupted"
]);

export const TERMINAL_HERMES_STATUSES = new Set<HermesRunStatus>([
  "completed",
  "failed",
  "cancelled",
  "interrupted"
]);
