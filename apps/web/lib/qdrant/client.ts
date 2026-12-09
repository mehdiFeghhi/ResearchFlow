/**
 * T3-5a/D-38 — server-side Qdrant REST client.
 *
 * Contract:
 *   - All traffic goes through `safeFetchUrl`, so HTTPS/private-network policy,
 *     DNS pinning, redirect rejection and response-size caps are enforced.
 *   - The API key is sent only as the `api-key` header and never appears in an
 *     error, log, payload or result.
 *   - Every query uses an explicit Workspace filter. There is no unfiltered
 *     scroll/count/search in this module.
 *   - Transient failures (429/500/502/503 and transport errors) are retried with
 *     bounded backoff; permanent failures are surfaced immediately.
 *
 * This is a thin transport. Collection compatibility decisions live in the sink.
 */

import { SafeFetchError, safeFetchUrl } from "../safe-fetch-url";
import type { QdrantRuntimeConfig } from "./config";

export type QdrantDistance = "Cosine" | "Dot" | "Euclid" | "Manhattan";

export type QdrantMatchValue = string | number | boolean;
export type QdrantFilter = {
  must: Array<{ key: string; match: { value: QdrantMatchValue } }>;
};

export type QdrantPoint = {
  id: string;
  vector: readonly number[];
  payload: Record<string, unknown>;
};

export type QdrantCollectionConfig =
  | { exists: true; size: number; distance: string }
  | { exists: false };

export type QdrantScrolledPoint = {
  id: string;
  payload: Record<string, unknown> | null;
};

export type QdrantScrollResult = {
  points: QdrantScrolledPoint[];
  nextOffset: string | null;
};

export type QdrantClient = {
  health(): Promise<boolean>;
  getCollection(name: string): Promise<QdrantCollectionConfig>;
  createCollection(input: { name: string; size: number; distance: QdrantDistance }): Promise<void>;
  createPayloadIndexes(name: string): Promise<void>;
  upsert(name: string, points: readonly QdrantPoint[]): Promise<number>;
  deletePoints(name: string, ids: readonly string[]): Promise<void>;
  scroll(input: {
    name: string;
    filter: QdrantFilter;
    limit: number;
    offset?: string | null;
  }): Promise<QdrantScrollResult>;
  count(input: { name: string; filter: QdrantFilter }): Promise<number>;
};

export type QdrantErrorCode =
  | "network-error"
  | "timeout"
  | "http-error"
  | "invalid-response"
  | "collection-incompatible"
  | "collection-missing";

export class QdrantError extends Error {
  readonly code: QdrantErrorCode;
  readonly status?: number;

  constructor(code: QdrantErrorCode, message: string, status?: number) {
    super(message);
    this.name = "QdrantError";
    this.code = code;
    if (status !== undefined) this.status = status;
  }
}

const RETRIABLE_STATUS = new Set([429, 500, 502, 503]);
const DEFAULT_RETRY_DELAYS_MS = [250, 500, 1_000];
const MAX_RESPONSE_BYTES = 16 * 1024 * 1024;
const MAX_MESSAGE_CHARS = 200;

const PAYLOAD_INDEXES: ReadonlyArray<{
  field: string;
  schema: string | { type: string; is_tenant?: boolean };
}> = [
  { field: "workspaceId", schema: { type: "keyword", is_tenant: true } },
  { field: "documentId", schema: "keyword" },
  { field: "documentVersionId", schema: "keyword" },
  { field: "chunkSetId", schema: "keyword" },
  { field: "documentChunkId", schema: "keyword" },
  { field: "embeddingGenerationId", schema: "keyword" },
  { field: "embeddingId", schema: "keyword" },
  { field: "representationType", schema: "keyword" },
  { field: "configFingerprint", schema: "keyword" },
  { field: "model", schema: "keyword" },
  { field: "dimensions", schema: "integer" }
];

type RequestResult = { status: number; json: unknown };

export type QdrantClientOptions = {
  /** Test seam: replace the SSRF-safe transport. */
  fetch?: typeof safeFetchUrl;
  retryDelaysMs?: readonly number[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function messageOf(error: unknown): string {
  const raw = error instanceof Error ? error.message : "Qdrant request failed";
  return raw.replace(/\s+/g, " ").slice(0, MAX_MESSAGE_CHARS);
}

function parseJson(text: string): unknown {
  if (text.length === 0) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new QdrantError("invalid-response", "Qdrant returned invalid JSON.");
  }
}

export function createQdrantClient(
  config: QdrantRuntimeConfig,
  options: QdrantClientOptions = {}
): QdrantClient {
  const fetchImpl = options.fetch ?? safeFetchUrl;
  const retryDelaysMs = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;

  async function request(method: string, path: string, body?: unknown): Promise<RequestResult> {
    const url = `${config.url}${path}`;
    for (let attempt = 0; ; attempt += 1) {
      let response: Response;
      try {
        response = await fetchImpl(
          url,
          {
            method,
            headers: {
              "Content-Type": "application/json",
              "api-key": config.apiKey
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            signal: AbortSignal.timeout(config.timeoutMs)
          },
          {
            redirect: "error",
            requireHttps: !config.allowPrivateNetwork,
            allowPrivateNetwork: config.allowPrivateNetwork,
            trustedPrivateHosts: config.trustedHosts,
            timeoutMs: config.timeoutMs,
            maxResponseBytes: MAX_RESPONSE_BYTES
          }
        );
      } catch (error) {
        const retriable = attempt < retryDelaysMs.length;
        if (retriable) {
          await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
          continue;
        }
        if (error instanceof SafeFetchError && error.code === "timeout") {
          throw new QdrantError("timeout", "Qdrant request timed out.");
        }
        throw new QdrantError("network-error", `Qdrant request failed (${messageOf(error)}).`);
      }

      if (response.status === 404) {
        return { status: 404, json: null };
      }
      if (!response.ok) {
        if (RETRIABLE_STATUS.has(response.status) && attempt < retryDelaysMs.length) {
          await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
          continue;
        }
        throw new QdrantError("http-error", `Qdrant returned HTTP ${response.status}.`, response.status);
      }
      const text = await response.text();
      return { status: response.status, json: parseJson(text) };
    }
  }

  function assertOk(result: RequestResult, operation: string): void {
    if (result.status < 200 || result.status >= 300) {
      throw new QdrantError("http-error", `Qdrant ${operation} returned HTTP ${result.status}.`, result.status);
    }
  }

  return {
    async health(): Promise<boolean> {
      try {
        const result = await request("GET", "/collections");
        return result.status >= 200 && result.status < 300;
      } catch {
        return false;
      }
    },

    async getCollection(name: string): Promise<QdrantCollectionConfig> {
      const result = await request("GET", `/collections/${encodeURIComponent(name)}`);
      if (result.status === 404) return { exists: false };
      assertOk(result, "collection lookup");
      const params = isRecord(result.json)
        ? (result.json.result as Record<string, unknown> | undefined)?.config
        : undefined;
      const vectors =
        isRecord(params) && isRecord(params.params) ? (params.params.vectors as unknown) : undefined;
      if (!isRecord(vectors) || typeof vectors.size !== "number" || typeof vectors.distance !== "string") {
        throw new QdrantError(
          "collection-incompatible",
          `Collection "${name}" does not expose a single unnamed dense vector.`
        );
      }
      return { exists: true, size: vectors.size, distance: vectors.distance };
    },

    async createCollection(input): Promise<void> {
      const result = await request("PUT", `/collections/${encodeURIComponent(input.name)}`, {
        vectors: { size: input.size, distance: input.distance }
      });
      if (result.status === 409) return;
      assertOk(result, "collection creation");
    },

    async createPayloadIndexes(name: string): Promise<void> {
      for (const index of PAYLOAD_INDEXES) {
        const result = await request("PUT", `/collections/${encodeURIComponent(name)}/index`, {
          field_name: index.field,
          field_schema: index.schema
        });
        if (result.status === 409) continue;
        assertOk(result, `payload index creation (${index.field})`);
      }
    },

    async upsert(name, points): Promise<number> {
      if (points.length === 0) return 0;
      const result = await request(
        "PUT",
        `/collections/${encodeURIComponent(name)}/points?wait=true`,
        {
          points: points.map((point) => ({
            id: point.id,
            vector: [...point.vector],
            payload: point.payload
          }))
        }
      );
      assertOk(result, "point upsert");
      return points.length;
    },

    async deletePoints(name, ids): Promise<void> {
      if (ids.length === 0) return;
      const result = await request(
        "POST",
        `/collections/${encodeURIComponent(name)}/points/delete?wait=true`,
        { points: [...ids] }
      );
      assertOk(result, "point deletion");
    },

    async scroll(input): Promise<QdrantScrollResult> {
      const result = await request(
        "POST",
        `/collections/${encodeURIComponent(input.name)}/points/scroll`,
        {
          filter: input.filter,
          limit: Math.max(1, Math.min(input.limit, 1_000)),
          ...(input.offset ? { offset: input.offset } : {}),
          with_payload: true,
          with_vector: false
        }
      );
      assertOk(result, "point scroll");
      const payload = isRecord(result.json) ? result.json.result : undefined;
      if (!isRecord(payload) || !Array.isArray(payload.points)) {
        throw new QdrantError("invalid-response", "Qdrant scroll response is malformed.");
      }
      const points: QdrantScrolledPoint[] = payload.points.map((point) => {
        if (!isRecord(point) || typeof point.id !== "string") {
          throw new QdrantError("invalid-response", "Qdrant scroll returned a malformed point.");
        }
        return {
          id: point.id,
          payload: isRecord(point.payload) ? point.payload : null
        };
      });
      const next = payload.next_page_offset;
      return { points, nextOffset: typeof next === "string" ? next : null };
    },

    async count(input): Promise<number> {
      const result = await request(
        "POST",
        `/collections/${encodeURIComponent(input.name)}/points/count`,
        { filter: input.filter, exact: true }
      );
      assertOk(result, "point count");
      const payload = isRecord(result.json) ? result.json.result : undefined;
      if (!isRecord(payload) || typeof payload.count !== "number") {
        throw new QdrantError("invalid-response", "Qdrant count response is malformed.");
      }
      return payload.count;
    }
  };
}
