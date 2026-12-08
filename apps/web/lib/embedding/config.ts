/**
 * P1-T06 — resolve the workspace's embedding provider from PostgreSQL.
 *
 * Reuses the P1-T01/P1-T02 credential machinery unchanged:
 *   - the key is a versioned AES-256-GCM envelope decrypted only on the server;
 *   - the key is bound to the exact normalized destination approved at save
 *     time, so changing `baseUrl` cannot silently send it somewhere new;
 *   - a missing/bad envelope or key version fails closed (never plaintext,
 *     never an empty key).
 *
 * There is no environment fallback: embedding configuration is workspace data,
 * so no additional deployment-wide variables are introduced.
 */

import { prisma } from "@paper-viewer/db";
import { canonicalize } from "@paper-viewer/db/embedding-identity";
import { createHash } from "node:crypto";
import { decryptApiKey, normalizeLlmDestination } from "../llm-key-store";
import {
  EMBEDDING_PROVIDERS,
  EmbeddingError,
  type EmbeddingProvider,
  type EmbeddingRuntimeConfig
} from "./types";

/** The subset of `EmbeddingConfig` this module needs (keeps tests DB-free). */
export type EmbeddingConfigRow = {
  provider: string;
  baseUrl: string;
  model: string;
  modelRevision: string;
  dimensions: number;
  distanceMetric: string;
  normalization: string;
  batchSize: number;
  timeoutMs: number;
  apiKeyEnvelope: string;
  apiKeyDestination: string;
};

export type EmbeddingConfigDb = {
  embeddingConfig: {
    findUnique(args: { where: { workspaceId: string } }): Promise<EmbeddingConfigRow | null>;
  };
};

/**
 * Canonical destination identity (scheme + host[:port] + base path), reusing
 * the same canonicalizer as LLM credentials. Credentials in the URL are
 * rejected; query/hash are not part of a provider destination.
 */
export function normalizeEmbeddingDestination(baseUrl: string): string {
  try {
    return normalizeLlmDestination(baseUrl);
  } catch {
    throw new EmbeddingError("destination-mismatch", "Invalid embedding provider base URL.");
  }
}

/**
 * Fail closed unless the stored key is explicitly bound to the destination
 * being used. Unbound or mismatched rows are never authorized.
 */
export function assertEmbeddingDestination(
  row: Pick<EmbeddingConfigRow, "apiKeyDestination">,
  requestedBaseUrl: string
): void {
  const bound = row.apiKeyDestination;
  if (!bound) {
    throw new EmbeddingError("destination-mismatch", "Stored embedding API key is not bound to a destination.");
  }
  if (normalizeEmbeddingDestination(bound) !== normalizeEmbeddingDestination(requestedBaseUrl)) {
    throw new EmbeddingError(
      "destination-mismatch",
      "Stored embedding API key is not authorized for this destination."
    );
  }
}

/**
 * Decrypt a stored key for server-side use only. The settings GET handler uses
 * it solely to derive a masked value; POST uses it for a bound connectivity
 * test and `resolveEmbeddingConfig` uses it immediately before a provider
 * request. The plaintext must never enter a response, task payload or log.
 */
export function readEmbeddingApiKey(row: Pick<EmbeddingConfigRow, "apiKeyEnvelope">): string {
  return decryptApiKey(row.apiKeyEnvelope);
}

function toProvider(value: string): EmbeddingProvider {
  if (!(EMBEDDING_PROVIDERS as readonly string[]).includes(value)) {
    throw new EmbeddingError("not-configured", "Unsupported embedding provider.");
  }
  return value as EmbeddingProvider;
}

/**
 * Load and validate the workspace configuration. Every outbound embedding call
 * starts here, so the destination binding is always checked before decryption.
 */
export async function resolveEmbeddingConfig(
  workspaceId: string,
  db: EmbeddingConfigDb = prisma as unknown as EmbeddingConfigDb
): Promise<EmbeddingRuntimeConfig> {
  const row = await db.embeddingConfig.findUnique({ where: { workspaceId } });
  if (!row) {
    throw new EmbeddingError("not-configured", "Embedding provider is not configured for this workspace.");
  }
  assertEmbeddingDestination(row, row.baseUrl);
  const apiKey = readEmbeddingApiKey(row);
  return {
    provider: toProvider(row.provider),
    baseUrl: row.baseUrl,
    model: row.model,
    modelRevision: row.modelRevision,
    apiKey,
    dimensions: row.dimensions,
    distanceMetric: row.distanceMetric,
    normalization: row.normalization,
    batchSize: row.batchSize,
    timeoutMs: row.timeoutMs
  };
}

/** Non-secret compatibility contract used to plan and validate generations. */
export type EmbeddingContract = {
  readonly provider: EmbeddingProvider;
  readonly model: string;
  readonly modelRevision: string;
  readonly dimensions: number;
  readonly distanceMetric: string;
  readonly normalization: string;
  readonly representationType: "chunk";
};

/**
 * Resolve the Workspace compatibility contract without decrypting the key. This
 * is used to plan generations on activation and to verify, inside the worker,
 * that the active configuration still matches the generation's fingerprint.
 */
export async function resolveEmbeddingContract(
  workspaceId: string,
  db: EmbeddingConfigDb = prisma as unknown as EmbeddingConfigDb
): Promise<EmbeddingContract | null> {
  const row = await db.embeddingConfig.findUnique({ where: { workspaceId } });
  if (!row) return null;
  return {
    provider: toProvider(row.provider),
    model: row.model,
    modelRevision: row.modelRevision,
    dimensions: row.dimensions,
    distanceMetric: row.distanceMetric,
    normalization: row.normalization,
    representationType: "chunk"
  };
}

/**
 * Full runtime configuration digest (endpoint, batch, timeouts) for audit. It is
 * intentionally NOT part of the compatibility fingerprint or collection name.
 */
export function computeEmbeddingConfigHash(
  contract: EmbeddingContract,
  runtime: Pick<EmbeddingRuntimeConfig, "baseUrl" | "batchSize" | "timeoutMs">
): string {
  return (
    "sha256:" +
    createHash("sha256")
      .update(
        canonicalize({
          ...contract,
          baseUrl: runtime.baseUrl,
          batchSize: runtime.batchSize,
          timeoutMs: runtime.timeoutMs
        }),
        "utf8"
      )
      .digest("hex")
  );
}

export type EmbeddingConfigMetadata = {
  readonly contract: EmbeddingContract;
  readonly baseUrl: string;
  readonly batchSize: number;
  readonly timeoutMs: number;
};

/**
 * Non-secret configuration metadata for planning and audit. The API key is never
 * decrypted here; it is only decrypted at the destination of use.
 */
export async function resolveEmbeddingConfigMetadata(
  workspaceId: string,
  db: EmbeddingConfigDb = prisma as unknown as EmbeddingConfigDb
): Promise<EmbeddingConfigMetadata | null> {
  const row = await db.embeddingConfig.findUnique({ where: { workspaceId } });
  if (!row) return null;
  return {
    contract: {
      provider: toProvider(row.provider),
      model: row.model,
      modelRevision: row.modelRevision,
      dimensions: row.dimensions,
      distanceMetric: row.distanceMetric,
      normalization: row.normalization,
      representationType: "chunk"
    },
    baseUrl: row.baseUrl,
    batchSize: row.batchSize,
    timeoutMs: row.timeoutMs
  };
}
