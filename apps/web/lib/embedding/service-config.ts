/**
 * M5 — deployment-level embedding service configuration.
 *
 * `EMBEDDING_SERVICE_URL` points ResearchFlow at an independent embedding
 * service. The URL is a deployment location, not a model identity: it is
 * deliberately excluded from the compatibility fingerprint.
 *
 * When the variable is unset, the existing per-Workspace `EmbeddingConfig`
 * endpoint, encrypted key and destination binding are used unchanged. When it
 * is set, the endpoint, connection policy and optional API key come from the
 * environment. The Workspace row, when present, remains the model/vector
 * identity anchor.
 *
 * This module reads `process.env` directly (like `qdrant/config.ts`) so an
 * unset optional service never forces the full application environment to be
 * parsed in unit tests or unrelated deployments.
 */

import { EndpointPolicyError, resolveTrustedEndpoint } from "../documents/endpoint-policy";
import { EmbeddingError } from "./types";

export const EMBEDDING_SERVICE_DEFAULT_API_VERSION = "m5-v1";
export const EMBEDDING_SERVICE_DEFAULT_TIMEOUT_MS = 30_000;
export const EMBEDDING_SERVICE_MIN_TIMEOUT_MS = 1_000;
export const EMBEDDING_SERVICE_MAX_TIMEOUT_MS = 120_000;
export const EMBEDDING_SERVICE_DEFAULT_BATCH_SIZE = 32;
export const EMBEDDING_SERVICE_MAX_BATCH_SIZE = 256;

export type EmbeddingServiceIdentityInput = {
  readonly model?: string;
  readonly modelRevision?: string;
  readonly dimensions?: number;
  readonly distanceMetric?: string;
  readonly normalization?: string;
};

export type EmbeddingServiceConfig = {
  /** Service root, used for `/health`. No trailing slash. */
  readonly rootUrl: string;
  /** Versioned API base, used for `/v1/models` and `/v1/embeddings`. */
  readonly apiBaseUrl: string;
  readonly apiKey: string;
  readonly timeoutMs: number;
  readonly apiVersion: string;
  readonly allowPrivateNetwork: boolean;
  readonly trustedPrivateHosts: readonly string[];
  /** Optional identity values used when no Workspace row exists. */
  readonly identity: EmbeddingServiceIdentityInput;
  readonly batchSize: number;
};

function parseTrustedHosts(value: string | undefined): string[] {
  if (typeof value !== "string") return [];
  return [
    ...new Set(
      value
        .split(",")
        .map((host) => host.trim().replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase())
        .filter((host) => host.length > 0)
    )
  ];
}

function readTimeout(value: string | undefined): number {
  const parsed = value ? Number(value) : EMBEDDING_SERVICE_DEFAULT_TIMEOUT_MS;
  if (!Number.isFinite(parsed)) return EMBEDDING_SERVICE_DEFAULT_TIMEOUT_MS;
  return Math.min(
    Math.max(Math.trunc(parsed), EMBEDDING_SERVICE_MIN_TIMEOUT_MS),
    EMBEDDING_SERVICE_MAX_TIMEOUT_MS
  );
}

function readBatchSize(value: string | undefined): number {
  const parsed = value ? Number(value) : EMBEDDING_SERVICE_DEFAULT_BATCH_SIZE;
  if (!Number.isFinite(parsed)) return EMBEDDING_SERVICE_DEFAULT_BATCH_SIZE;
  return Math.min(
    Math.max(Math.trunc(parsed), 1),
    EMBEDDING_SERVICE_MAX_BATCH_SIZE
  );
}

function readDimensions(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 8_192) {
    throw new EmbeddingError(
      "destination-mismatch",
      "EMBEDDING_SERVICE_DIMENSIONS must be an integer between 1 and 8192."
    );
  }
  return parsed;
}

function trimTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, "");
}

/**
 * Accept both `http://host:8001` and `http://host:8001/v1`. The application
 * client always calls `{apiBaseUrl}/embeddings`; health and model metadata use
 * `{rootUrl}/health` and `{apiBaseUrl}/models`.
 */
export function splitEmbeddingServiceUrl(rawUrl: string): {
  rootUrl: string;
  apiBaseUrl: string;
} {
  const url = new URL(rawUrl);
  const path = url.pathname.replace(/\/+$/, "");

  if (path === "/v1" || path.endsWith("/v1")) {
    const rootPath = path.slice(0, -3) || "/";
    const root = new URL(url.toString());
    root.pathname = rootPath;
    const api = new URL(url.toString());
    api.pathname = path;
    return {
      rootUrl: trimTrailingSlashes(root.toString()),
      apiBaseUrl: trimTrailingSlashes(api.toString())
    };
  }

  const root = new URL(url.toString());
  root.pathname = path || "/";
  const api = new URL(url.toString());
  api.pathname = `${path}/v1`.replace(/\/{2,}/g, "/");
  return {
    rootUrl: trimTrailingSlashes(root.toString()),
    apiBaseUrl: trimTrailingSlashes(api.toString())
  };
}

/**
 * Resolve the optional deployment-level service. `null` preserves the existing
 * per-Workspace behavior. Invalid configuration throws instead of silently
 * disabling embeddings.
 */
export function resolveEmbeddingServiceConfig(
  env: NodeJS.ProcessEnv = process.env
): EmbeddingServiceConfig | null {
  const rawUrl = (env.EMBEDDING_SERVICE_URL ?? "").trim();
  if (rawUrl.length === 0) return null;

  let endpoint;
  try {
    endpoint = resolveTrustedEndpoint({
      rawUrl,
      allowPrivateNetwork: (env.EMBEDDING_SERVICE_ALLOW_PRIVATE_NETWORK ?? "").trim() === "true",
      trustedHosts: parseTrustedHosts(env.EMBEDDING_SERVICE_TRUSTED_HOSTS)
    });
  } catch (error) {
    throw new EmbeddingError(
      "destination-mismatch",
      error instanceof EndpointPolicyError
        ? `EMBEDDING_SERVICE_URL is not usable: ${error.reason}.`
        : "EMBEDDING_SERVICE_URL is not usable."
    );
  }

  const { rootUrl, apiBaseUrl } = splitEmbeddingServiceUrl(endpoint.url);
  const apiVersion =
    (env.EMBEDDING_SERVICE_API_VERSION ?? "").trim() ||
    EMBEDDING_SERVICE_DEFAULT_API_VERSION;
  if (apiVersion.length > 64) {
    throw new EmbeddingError(
      "destination-mismatch",
      "EMBEDDING_SERVICE_API_VERSION is too long."
    );
  }

  const model = (env.EMBEDDING_SERVICE_MODEL ?? "").trim() || undefined;
  const modelRevision = (env.EMBEDDING_SERVICE_MODEL_REVISION ?? "").trim() || undefined;
  const distanceMetric =
    (env.EMBEDDING_SERVICE_DISTANCE_METRIC ?? "").trim() || undefined;
  const normalization = (env.EMBEDDING_SERVICE_NORMALIZATION ?? "").trim() || undefined;
  const dimensions = readDimensions(env.EMBEDDING_SERVICE_DIMENSIONS);

  return {
    rootUrl,
    apiBaseUrl,
    apiKey: (env.EMBEDDING_SERVICE_API_KEY ?? "").trim(),
    timeoutMs: readTimeout(env.EMBEDDING_SERVICE_TIMEOUT_MS),
    apiVersion,
    allowPrivateNetwork: endpoint.allowPrivateNetwork,
    trustedPrivateHosts: endpoint.trustedPrivateHosts,
    identity: {
      ...(model ? { model } : {}),
      ...(modelRevision ? { modelRevision } : {}),
      ...(dimensions !== undefined ? { dimensions } : {}),
      ...(distanceMetric ? { distanceMetric } : {}),
      ...(normalization ? { normalization } : {})
    },
    batchSize: readBatchSize(env.EMBEDDING_SERVICE_BATCH_SIZE)
  };
}
