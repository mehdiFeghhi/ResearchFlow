/**
 * P1-T06 — shared types and errors for the external embedding integration.
 *
 * ResearchFlow never runs an embedding model. It sends text to a configured
 * OpenAI-compatible `/embeddings` endpoint and validates the vectors it gets
 * back. These types are provider-agnostic on purpose: `provider` only selects
 * a wire format, and the only format implemented today is `openai-compatible`.
 */

export const EMBEDDING_PROVIDERS = ["openai-compatible"] as const;
export type EmbeddingProvider = (typeof EMBEDDING_PROVIDERS)[number];

export const DEFAULT_EMBEDDING_BATCH_SIZE = 32;
export const DEFAULT_EMBEDDING_TIMEOUT_MS = 30_000;
export const MAX_EMBEDDING_DIMENSIONS = 8_192;
export const MAX_EMBEDDING_BATCH_SIZE = 256;
export const MIN_EMBEDDING_TIMEOUT_MS = 1_000;
export const MAX_EMBEDDING_TIMEOUT_MS = 120_000;

/** Fully resolved runtime configuration. `apiKey` is plaintext in memory only. */
export type EmbeddingRuntimeConfig = {
  readonly provider: EmbeddingProvider;
  readonly baseUrl: string;
  readonly model: string;
  /** Immutable model revision; never a mutable `latest` label. */
  readonly modelRevision: string;
  readonly apiKey: string;
  readonly dimensions: number;
  readonly distanceMetric: string;
  readonly normalization: string;
  readonly batchSize: number;
  readonly timeoutMs: number;
  /**
   * M5 — explicit operator policy for a trusted self-hosted embedding service.
   * Private/loopback destinations remain blocked unless this is true AND the
   * exact hostname is trusted.
   */
  readonly allowPrivateNetwork?: boolean;
  readonly trustedPrivateHosts?: readonly string[];
};

/** Public model description — never contains the API key. */
export type EmbeddingModelInfo = {
  readonly provider: EmbeddingProvider;
  readonly model: string;
  readonly modelRevision: string;
  readonly dimensions: number;
  readonly distanceMetric: string;
  readonly normalization: string;
  readonly batchSize: number;
  readonly timeoutMs: number;
};

export type EmbeddingErrorCode =
  | "not-configured"
  | "destination-mismatch"
  | "invalid-input"
  | "timeout"
  | "network-error"
  | "http-error"
  | "invalid-response"
  | "dimension-mismatch"
  | "service-incompatible";

/**
 * Safe, caller-facing embedding failure. The message is always short and
 * redacted; provider bodies are never attached verbatim and no credential or
 * stack trace is ever stored on the error.
 */
export class EmbeddingError extends Error {
  readonly code: EmbeddingErrorCode;
  readonly status?: number;

  constructor(code: EmbeddingErrorCode, message: string, status?: number) {
    super(message);
    this.name = "EmbeddingError";
    this.code = code;
    if (status !== undefined) this.status = status;
  }
}
