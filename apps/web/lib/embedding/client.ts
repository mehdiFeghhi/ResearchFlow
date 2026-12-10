/**
 * P1-T06 — OpenAI-compatible external embedding client.
 *
 * Contract:
 *   - Every request goes through P1-T03 `safeFetchUrl`. There is no raw
 *     `fetch()` here, so DNS is validated, the socket is pinned to a validated
 *     IP, HTTPS is required and redirects are rejected while the Bearer key is
 *     attached.
 *   - Responses are parsed defensively: exact vector count, integer indices,
 *     finite numeric components and the configured dimensions are all checked
 *     before a vector is returned to callers.
 *   - Provider error bodies are reduced to a short, redacted message. Keys,
 *     envelopes and raw bodies are never included in an error, log or result.
 */

import { sanitizeError } from "../background/sanitize";
import { SafeFetchError, safeFetchUrl } from "../safe-fetch-url";
import {
  EmbeddingError,
  MAX_EMBEDDING_BATCH_SIZE,
  MAX_EMBEDDING_DIMENSIONS,
  type EmbeddingModelInfo,
  type EmbeddingRuntimeConfig
} from "./types";

const RETRIABLE_STATUS = new Set([429, 500, 502, 503]);
const DEFAULT_RETRY_DELAYS_MS = [1_000, 2_000];
/** 256 inputs × 8192 dims is well under this; anything larger is not a vector response. */
const MAX_RESPONSE_BYTES = 32 * 1024 * 1024;
const MAX_INPUT_CHARS = 32_000;
const MAX_ERROR_MESSAGE_CHARS = 200;

export type EmbeddingClient = {
  embed(text: string): Promise<number[]>;
  embedBatch(texts: readonly string[], options?: { onProgress?: (done: number, total: number) => void }): Promise<number[][]>;
  getModelInfo(): EmbeddingModelInfo;
};

export type EmbeddingClientOptions = {
  /** Override retry backoff (tests pass an empty array or zeros). */
  retryDelaysMs?: readonly number[];
};

type RawEmbeddingEntry = { index?: unknown; embedding?: unknown };

function endpoint(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, "")}${path}`;
}

/**
 * Redact the exact configured key before the generic P1-T05 sanitizer runs.
 * The sanitizer only knows common formats (`Bearer …`, `sk-…`, `key=value`);
 * a provider may echo an arbitrary key verbatim or URL-encoded, so the known
 * secret is removed explicitly here. The result is safe to return to the
 * settings API, persist in `BackgroundTask.lastError`, or log.
 */
function safeProviderMessage(raw: string, apiKey: string): string {
  let withoutKey = raw;
  if (apiKey) {
    withoutKey = withoutKey.split(apiKey).join("[redacted]");
    withoutKey = withoutKey.split(encodeURIComponent(apiKey)).join("[redacted]");
  }
  return sanitizeError(withoutKey).slice(0, MAX_ERROR_MESSAGE_CHARS);
}

function providerMessage(payload: unknown, fallback: string, apiKey: string): string {
  let raw = fallback;
  if (typeof payload === "object" && payload !== null) {
    const error = (payload as { error?: unknown }).error;
    if (typeof error === "string" && error) raw = error;
    else if (typeof error === "object" && error !== null) {
      const message = (error as { message?: unknown }).message;
      if (typeof message === "string" && message) raw = message;
    }
    if (raw === fallback) {
      const message = (payload as { message?: unknown }).message;
      if (typeof message === "string" && message) raw = message;
    }
  }
  return safeProviderMessage(raw, apiKey);
}

function invalidResponse(message: string): EmbeddingError {
  return new EmbeddingError("invalid-response", message);
}

/**
 * Validate an OpenAI-compatible embedding payload and return vectors in input
 * order. Exported for direct unit testing.
 */
export function parseEmbeddingResponse(
  payload: unknown,
  expectedCount: number,
  dimensions: number
): number[][] {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw invalidResponse("Embedding provider returned a malformed response.");
  }
  const data = (payload as { data?: unknown }).data;
  if (!Array.isArray(data)) {
    throw invalidResponse("Embedding provider response has no data array.");
  }
  if (data.length !== expectedCount) {
    throw new EmbeddingError(
      "invalid-response",
      `Embedding provider returned ${data.length} vector(s) for ${expectedCount} input(s).`
    );
  }

  const entries = data as RawEmbeddingEntry[];
  const allIndexed = entries.every((entry) => Number.isInteger(entry?.index));
  let ordered = entries;
  if (allIndexed) {
    const seen = new Set<number>();
    for (const entry of entries) {
      const index = entry.index as number;
      if (index < 0 || index >= expectedCount || seen.has(index)) {
        throw invalidResponse("Embedding provider returned duplicate or out-of-range indices.");
      }
      seen.add(index);
    }
    ordered = [...entries].sort((a, b) => (a.index as number) - (b.index as number));
  }

  return ordered.map((entry, position) => {
    const vector = entry?.embedding;
    if (!Array.isArray(vector)) {
      throw invalidResponse(`Embedding ${position} is missing its vector.`);
    }
    if (vector.length !== dimensions) {
      throw new EmbeddingError(
        "dimension-mismatch",
        `Embedding dimension mismatch: expected ${dimensions}, received ${vector.length}.`
      );
    }
    const numbers = vector.map((value) => {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw invalidResponse(`Embedding ${position} contains a non-numeric value.`);
      }
      return value;
    });
    return numbers;
  });
}

function mapTransportError(error: unknown): EmbeddingError {
  if (error instanceof EmbeddingError) return error;
  if (error instanceof SafeFetchError) {
    if (error.code === "timeout") {
      return new EmbeddingError("timeout", "Embedding provider request timed out.");
    }
    // Blocked DNS/SSRF, TLS and connection failures all land here. The original
    // message is deliberately not forwarded: it may contain resolver details.
    return new EmbeddingError("network-error", "Embedding provider request failed.");
  }
  if (error instanceof Error && error.name === "TimeoutError") {
    return new EmbeddingError("timeout", "Embedding provider request timed out.");
  }
  return new EmbeddingError("network-error", "Embedding provider request failed.");
}

async function readError(response: Response, apiKey: string): Promise<EmbeddingError> {
  let payload: unknown = null;
  try {
    const text = await response.text();
    payload = text ? (JSON.parse(text) as unknown) : null;
  } catch {
    payload = null;
  }
  return new EmbeddingError(
    "http-error",
    providerMessage(payload, `Embedding provider returned HTTP ${response.status}.`, apiKey),
    response.status
  );
}

function validateInputs(texts: readonly string[]): string[] {
  if (!Array.isArray(texts) || texts.length === 0) {
    throw new EmbeddingError("invalid-input", "At least one text is required.");
  }
  return texts.map((text, index) => {
    if (typeof text !== "string" || text.trim().length === 0) {
      throw new EmbeddingError("invalid-input", `Text ${index} is empty.`);
    }
    if (text.length > MAX_INPUT_CHARS) {
      throw new EmbeddingError("invalid-input", `Text ${index} exceeds ${MAX_INPUT_CHARS} characters.`);
    }
    return text;
  });
}

async function postEmbeddings(
  config: EmbeddingRuntimeConfig,
  inputs: readonly string[]
): Promise<unknown> {
  const body = JSON.stringify({ model: config.model, input: inputs });
  let response: Response;
  try {
    response = await safeFetchUrl(
      endpoint(config.baseUrl, "/embeddings"),
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.apiKey}`
        },
        body,
        signal: AbortSignal.timeout(config.timeoutMs)
      },
      {
        // Credentialed request: no redirect may ever receive the Authorization header.
        redirect: "error",
        requireHttps: !config.allowPrivateNetwork,
        allowPrivateNetwork: config.allowPrivateNetwork === true,
        trustedPrivateHosts: config.trustedPrivateHosts ?? [],
        timeoutMs: config.timeoutMs,
        maxResponseBytes: MAX_RESPONSE_BYTES
      }
    );
  } catch (error) {
    throw mapTransportError(error);
  }

  if (!response.ok) throw await readError(response, config.apiKey);
  try {
    return (await response.json()) as unknown;
  } catch {
    throw invalidResponse("Embedding provider returned invalid JSON.");
  }
}

async function requestWithRetry(
  config: EmbeddingRuntimeConfig,
  inputs: readonly string[],
  retryDelaysMs: readonly number[]
): Promise<number[][]> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const payload = await postEmbeddings(config, inputs);
      return parseEmbeddingResponse(payload, inputs.length, config.dimensions);
    } catch (error) {
      const delay = retryDelaysMs[attempt];
      const retriable =
        error instanceof EmbeddingError && error.code === "http-error" && error.status !== undefined
          ? RETRIABLE_STATUS.has(error.status)
          : false;
      if (!retriable || delay === undefined) throw error;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

/** Build a client bound to one workspace configuration. */
export function createEmbeddingClient(
  config: EmbeddingRuntimeConfig,
  options: EmbeddingClientOptions = {}
): EmbeddingClient {
  const retryDelaysMs = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  const batchSize = Math.max(1, Math.min(config.batchSize, MAX_EMBEDDING_BATCH_SIZE));

  async function embedBatch(
    texts: readonly string[],
    batchOptions: { onProgress?: (done: number, total: number) => void } = {}
  ): Promise<number[][]> {
    const inputs = validateInputs(texts);
    const vectors: number[][] = [];
    for (let start = 0; start < inputs.length; start += batchSize) {
      const slice = inputs.slice(start, start + batchSize);
      const batch = await requestWithRetry(config, slice, retryDelaysMs);
      vectors.push(...batch);
      batchOptions.onProgress?.(vectors.length, inputs.length);
    }
    return vectors;
  }

  return {
    async embed(text: string): Promise<number[]> {
      const [vector] = await embedBatch([text]);
      return vector!;
    },

    embedBatch,

    getModelInfo(): EmbeddingModelInfo {
      return {
        provider: config.provider,
        model: config.model,
        modelRevision: config.modelRevision,
        dimensions: config.dimensions,
        distanceMetric: config.distanceMetric,
        normalization: config.normalization,
        batchSize: config.batchSize,
        timeoutMs: config.timeoutMs
      };
    }
  };
}

/**
 * Lightweight connectivity probe for the settings screen. It sends one short
 * input and reports the vector size the provider actually returned, without
 * requiring the operator to know the dimensions in advance. Uses the same SSRF
 * controls and redirect policy as real calls.
 */
export async function probeEmbeddingProvider(config: {
  baseUrl: string;
  model: string;
  apiKey: string;
  timeoutMs: number;
  allowPrivateNetwork?: boolean;
  trustedPrivateHosts?: readonly string[];
}): Promise<{ model: string; dimensions: number }> {
  const payload = await postEmbeddings(
    {
      provider: "openai-compatible",
      baseUrl: config.baseUrl,
      model: config.model,
      modelRevision: "probe",
      apiKey: config.apiKey,
      dimensions: 1,
      distanceMetric: "Cosine",
      normalization: "provider",
      batchSize: 1,
      timeoutMs: config.timeoutMs,
      ...(config.allowPrivateNetwork !== undefined
        ? { allowPrivateNetwork: config.allowPrivateNetwork }
        : {}),
      ...(config.trustedPrivateHosts
        ? { trustedPrivateHosts: config.trustedPrivateHosts }
        : {})
    },
    ["connection test"]
  );
  if (typeof payload !== "object" || payload === null) {
    throw invalidResponse("Embedding provider returned a malformed response.");
  }
  const data = (payload as { data?: unknown }).data;
  if (!Array.isArray(data) || data.length !== 1) {
    throw invalidResponse("Embedding provider returned an unexpected vector count.");
  }
  const vector = (data[0] as RawEmbeddingEntry)?.embedding;
  if (!Array.isArray(vector) || vector.length === 0) {
    throw invalidResponse("Embedding provider returned an empty vector.");
  }
  // Reject an oversized vector before iterating it: a hostile provider must
  // not make this admin-only probe walk millions of components.
  if (vector.length > MAX_EMBEDDING_DIMENSIONS) {
    throw new EmbeddingError(
      "dimension-mismatch",
      `Embedding provider returned more than ${MAX_EMBEDDING_DIMENSIONS} dimensions.`
    );
  }
  for (const value of vector) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw invalidResponse("Embedding provider returned a non-numeric vector.");
    }
  }
  const reportedModel = (payload as { model?: unknown }).model;
  return {
    model: typeof reportedModel === "string" && reportedModel ? reportedModel : config.model,
    dimensions: vector.length
  };
}
