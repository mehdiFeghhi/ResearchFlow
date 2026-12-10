/**
 * M5 — embedding service metadata compatibility.
 *
 * The service URL is a deployment location, not a model identity. Before any
 * vector is accepted, ResearchFlow reads `/v1/models` and checks that the
 * service's model, immutable revision, dimensions, metric, normalization and
 * contract version match the active embedding identity. An incompatible
 * service is rejected; vectors are never mixed across identities.
 *
 * Metadata is cached briefly per endpoint + identity. The cache is an
 * optimization only: a changed service is revalidated after the TTL.
 */

import { createHash } from "node:crypto";
import { SafeFetchError, safeFetchUrl } from "../safe-fetch-url";
import type { EmbeddingServiceConfig, EmbeddingServiceIdentityInput } from "./service-config";
import { EmbeddingError } from "./types";

const METADATA_CACHE_TTL_MS = 60_000;
const MAX_METADATA_BYTES = 1024 * 1024;
const MAX_ERROR_MESSAGE_CHARS = 200;

export type EmbeddingServiceMetadata = {
  provider: string;
  engine: string;
  model: string;
  revision: string;
  dimensions: number;
  maxSequenceLength: number;
  encodingModes: string[];
  normalization: string;
  distanceMetric: string;
  apiVersion: string;
};

export type EmbeddingServiceIdentity = {
  model: string;
  modelRevision: string;
  dimensions: number;
  distanceMetric: string;
  normalization: string;
};

export type EmbeddingServiceHealth = {
  status: string;
  ready: boolean;
  model: string | null;
  revision: string | null;
  dimensions: number | null;
  apiVersion: string | null;
};

export type MetadataOptions = {
  /** Test seam; defaults to the hardened `safeFetchUrl`. */
  fetcher?: typeof safeFetchUrl;
  /** 0 disables caching. */
  cacheTtlMs?: number;
  now?: () => number;
};

type CacheEntry = { expiresAt: number; metadata: EmbeddingServiceMetadata };
const metadataCache = new Map<string, CacheEntry>();

function cacheKey(
  config: EmbeddingServiceConfig,
  identity: EmbeddingServiceIdentity
): string {
  const keyHash = config.apiKey
    ? createHash("sha256").update(config.apiKey, "utf8").digest("hex").slice(0, 16)
    : "none";
  return JSON.stringify({
    url: config.apiBaseUrl,
    version: config.apiVersion,
    key: keyHash,
    identity
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new EmbeddingError(
      "invalid-response",
      `Embedding service metadata is missing ${field}.`
    );
  }
  return value;
}

function requirePositiveInteger(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new EmbeddingError(
      "invalid-response",
      `Embedding service metadata has an invalid ${field}.`
    );
  }
  return value;
}

export function parseEmbeddingServiceMetadata(payload: unknown): EmbeddingServiceMetadata {
  if (!isRecord(payload)) {
    throw new EmbeddingError("invalid-response", "Embedding service metadata is malformed.");
  }
  const data = payload.data;
  if (!Array.isArray(data) || data.length === 0 || !isRecord(data[0])) {
    throw new EmbeddingError("invalid-response", "Embedding service returned no model metadata.");
  }
  const model = data[0];
  const reportedId = typeof model.id === "string" ? model.id : undefined;
  const reportedModel = typeof model.model === "string" ? model.model : undefined;
  if (reportedId && reportedModel && reportedId !== reportedModel) {
    throw new EmbeddingError(
      "invalid-response",
      "Embedding service metadata reports inconsistent model identities."
    );
  }
  const encodingModes = model.encoding_modes;
  if (!Array.isArray(encodingModes) || !encodingModes.every((entry) => typeof entry === "string")) {
    throw new EmbeddingError(
      "invalid-response",
      "Embedding service metadata is missing encoding_modes."
    );
  }
  return {
    provider: typeof model.provider === "string" ? model.provider : "openai-compatible",
    engine: typeof model.engine === "string" ? model.engine : "unknown",
    model: requireString(reportedModel ?? reportedId, "model"),
    revision: requireString(model.revision ?? model.model_revision, "revision"),
    dimensions: requirePositiveInteger(model.dimensions, "dimensions"),
    maxSequenceLength: requirePositiveInteger(
      model.max_sequence_length ?? model.maxSequenceLength,
      "max_sequence_length"
    ),
    encodingModes: [...encodingModes],
    normalization: requireString(model.normalization, "normalization"),
    distanceMetric: requireString(model.distance_metric ?? model.distanceMetric, "distance_metric"),
    apiVersion: requireString(model.api_version ?? model.apiVersion, "api_version")
  };
}

function mapTransportError(error: unknown): EmbeddingError {
  if (error instanceof EmbeddingError) return error;
  if (error instanceof SafeFetchError) {
    if (error.code === "timeout") {
      return new EmbeddingError("timeout", "Embedding service metadata request timed out.");
    }
    return new EmbeddingError("network-error", "Embedding service metadata request failed.");
  }
  return new EmbeddingError("network-error", "Embedding service metadata request failed.");
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new EmbeddingError("invalid-response", "Embedding service returned invalid JSON.");
  }
}

async function fetchModels(
  config: EmbeddingServiceConfig,
  options: MetadataOptions
): Promise<EmbeddingServiceMetadata> {
  const fetcher = options.fetcher ?? safeFetchUrl;
  let response: Response;
  try {
    response = await fetcher(
      `${config.apiBaseUrl}/models`,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {})
        },
        signal: AbortSignal.timeout(config.timeoutMs)
      },
      {
        redirect: "error",
        requireHttps: !config.allowPrivateNetwork,
        allowPrivateNetwork: config.allowPrivateNetwork,
        trustedPrivateHosts: config.trustedPrivateHosts,
        timeoutMs: config.timeoutMs,
        maxResponseBytes: MAX_METADATA_BYTES
      }
    );
  } catch (error) {
    throw mapTransportError(error);
  }
  if (!response.ok) {
    let message = `Embedding service metadata returned HTTP ${response.status}.`;
    try {
      const text = await response.text();
      if (text) message = text.slice(0, MAX_ERROR_MESSAGE_CHARS);
    } catch {
      // Keep the bounded default message.
    }
    throw new EmbeddingError("http-error", message, response.status);
  }
  return parseEmbeddingServiceMetadata(await readJson(response));
}

/**
 * Fetch (or reuse) the service metadata and validate it against the active
 * identity. Throws `service-incompatible` when any compatibility field differs.
 */
export async function validateEmbeddingServiceMetadata(
  identity: EmbeddingServiceIdentity,
  config: EmbeddingServiceConfig,
  options: MetadataOptions = {}
): Promise<EmbeddingServiceMetadata> {
  const ttl = options.cacheTtlMs ?? METADATA_CACHE_TTL_MS;
  const now = options.now ?? Date.now;
  const key = cacheKey(config, identity);
  if (ttl > 0) {
    const cached = metadataCache.get(key);
    if (cached && cached.expiresAt > now()) return cached.metadata;
  }

  const metadata = await fetchModels(config, options);
  const mismatches: string[] = [];
  if (metadata.model !== identity.model) mismatches.push("model");
  if (metadata.revision !== identity.modelRevision) mismatches.push("model revision");
  if (metadata.dimensions !== identity.dimensions) mismatches.push("dimensions");
  if (metadata.distanceMetric.toLowerCase() !== identity.distanceMetric.toLowerCase()) {
    mismatches.push("distance metric");
  }
  if (metadata.normalization !== identity.normalization) mismatches.push("normalization");
  if (metadata.apiVersion !== config.apiVersion) mismatches.push("API version");
  if (!metadata.encodingModes.includes("document") || !metadata.encodingModes.includes("query")) {
    mismatches.push("encoding modes");
  }
  if (mismatches.length > 0) {
    throw new EmbeddingError(
      "service-incompatible",
      `Embedding service is incompatible (${mismatches.join(", ")}).`
    );
  }

  if (ttl > 0) {
    metadataCache.set(key, { expiresAt: now() + ttl, metadata });
  }
  return metadata;
}

/** Read `/health` for readiness and URL-replacement verification. */
export async function fetchEmbeddingServiceHealth(
  config: EmbeddingServiceConfig,
  options: MetadataOptions = {}
): Promise<EmbeddingServiceHealth> {
  const fetcher = options.fetcher ?? safeFetchUrl;
  let response: Response;
  try {
    response = await fetcher(
      `${config.rootUrl}/health`,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {})
        },
        signal: AbortSignal.timeout(config.timeoutMs)
      },
      {
        redirect: "error",
        requireHttps: !config.allowPrivateNetwork,
        allowPrivateNetwork: config.allowPrivateNetwork,
        trustedPrivateHosts: config.trustedPrivateHosts,
        timeoutMs: config.timeoutMs,
        maxResponseBytes: MAX_METADATA_BYTES
      }
    );
  } catch (error) {
    throw mapTransportError(error);
  }
  if (!response.ok) {
    throw new EmbeddingError(
      "http-error",
      `Embedding service health returned HTTP ${response.status}.`,
      response.status
    );
  }
  const payload = await readJson(response);
  if (!isRecord(payload)) {
    throw new EmbeddingError("invalid-response", "Embedding service health is malformed.");
  }
  return {
    status: typeof payload.status === "string" ? payload.status : "unknown",
    ready: payload.ready === true,
    model: typeof payload.model === "string" ? payload.model : null,
    revision: typeof payload.revision === "string" ? payload.revision : null,
    dimensions:
      typeof payload.dimensions === "number" && Number.isInteger(payload.dimensions)
        ? payload.dimensions
        : null,
    apiVersion: typeof payload.api_version === "string" ? payload.api_version : null
  };
}

/** Test-only cache reset. */
export function clearEmbeddingServiceMetadataCache(): void {
  metadataCache.clear();
}

/**
 * Merge the Workspace identity with optional environment identity values.
 * The Workspace row wins when both are present; an explicit disagreement is an
 * error, never a silent model switch.
 */
export function mergeEmbeddingServiceIdentity(
  workspace: EmbeddingServiceIdentity | null,
  envIdentity: EmbeddingServiceIdentityInput
): EmbeddingServiceIdentity {
  if (workspace) {
    for (const [field, value] of Object.entries(envIdentity) as Array<
      [keyof EmbeddingServiceIdentityInput, string | number | undefined]
    >) {
      if (value === undefined) continue;
      if (workspace[field] !== value) {
        throw new EmbeddingError(
          "service-incompatible",
          `EMBEDDING_SERVICE_${field.replace(/[A-Z]/g, (c) => `_${c}`).toUpperCase()} disagrees with the Workspace embedding identity.`
        );
      }
    }
    return workspace;
  }

  if (!envIdentity.model || !envIdentity.modelRevision || !envIdentity.dimensions) {
    throw new EmbeddingError(
      "not-configured",
      "Embedding service identity requires EMBEDDING_SERVICE_MODEL, EMBEDDING_SERVICE_MODEL_REVISION and EMBEDDING_SERVICE_DIMENSIONS when no Workspace embedding config exists."
    );
  }
  return {
    model: envIdentity.model,
    modelRevision: envIdentity.modelRevision,
    dimensions: envIdentity.dimensions,
    distanceMetric: envIdentity.distanceMetric ?? "Cosine",
    normalization: envIdentity.normalization ?? "l2"
  };
}
