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
  dimensions: number;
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
    apiKey,
    dimensions: row.dimensions,
    batchSize: row.batchSize,
    timeoutMs: row.timeoutMs
  };
}
