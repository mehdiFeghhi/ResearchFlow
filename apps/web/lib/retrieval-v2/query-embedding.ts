/**
 * T3-7 — query embedding under the active Workspace contract.
 *
 * The query is embedded with exactly the same provider/model/revision,
 * dimensions, distance metric and normalization as document passages. The
 * original query string is passed unchanged; this module never translates,
 * rewrites or truncates it.
 */

import { computeConfigFingerprint } from "@paper-viewer/db/embedding-identity";
import {
  resolveEmbeddingConfig,
  type EmbeddingConfigDb,
  type EmbeddingContract
} from "../embedding/config";
import { createEmbeddingProvider, validateAndNormalizeVectors, type EmbeddingProviderAdapter } from "../embedding/provider";
import { EmbeddingError, type EmbeddingRuntimeConfig } from "../embedding/types";
import { withBoundedTransaction } from "./bounded-db";
import type { RetrievalV2Db } from "./scope";

export type QueryEmbeddingFailureCode =
  | "embeddings-not-configured"
  | "embedding-config-error"
  | "embedding-failed";

export class QueryEmbeddingError extends Error {
  readonly code: QueryEmbeddingFailureCode;

  constructor(code: QueryEmbeddingFailureCode, message: string) {
    super(message);
    this.name = "QueryEmbeddingError";
    this.code = code;
  }
}

export type QueryEmbeddingDependencies = {
  resolveRuntime?: (workspaceId: string) => Promise<EmbeddingRuntimeConfig>;
  createProvider?: (config: EmbeddingRuntimeConfig) => EmbeddingProviderAdapter;
};

function compatibleRuntime(
  runtime: EmbeddingRuntimeConfig,
  contract: EmbeddingContract,
  fingerprint: string
): void {
  const runtimeFingerprint = computeConfigFingerprint({
    provider: runtime.provider,
    model: runtime.model,
    modelRevision: runtime.modelRevision,
    dimensions: runtime.dimensions,
    distanceMetric: runtime.distanceMetric,
    normalization: runtime.normalization,
    representationType: contract.representationType
  });
  if (
    runtimeFingerprint !== fingerprint ||
    runtime.dimensions !== contract.dimensions ||
    runtime.distanceMetric !== contract.distanceMetric ||
    runtime.normalization !== contract.normalization ||
    runtime.provider !== contract.provider ||
    runtime.model !== contract.model ||
    runtime.modelRevision !== contract.modelRevision
  ) {
    throw new QueryEmbeddingError(
      "embedding-config-error",
      "The active embedding configuration is incompatible with the retrieval generation."
    );
  }
}

export async function embedRetrievalQuery(
  input: {
    workspaceId: string;
    query: string;
    contract: EmbeddingContract;
    configFingerprint: string;
    timeoutMs: number;
  },
  db: RetrievalV2Db,
  dependencies: QueryEmbeddingDependencies = {}
): Promise<number[]> {
  const resolveRuntime =
    dependencies.resolveRuntime ??
    ((workspaceId: string) =>
      // The config read is part of the dense budget. Run it on the same
      // statement-timeout-bounded transaction as the rest of retrieval rather
      // than letting a slow PostgreSQL read outlive the request deadline.
      withBoundedTransaction(db, input.timeoutMs, (client) =>
        resolveEmbeddingConfig(workspaceId, client as unknown as EmbeddingConfigDb)
      ));

  let runtime: EmbeddingRuntimeConfig;
  try {
    runtime = await resolveRuntime(input.workspaceId);
  } catch (error) {
    if (error instanceof EmbeddingError && error.code === "not-configured") {
      throw new QueryEmbeddingError(
        "embeddings-not-configured",
        "Embedding provider is not configured for this workspace."
      );
    }
    throw new QueryEmbeddingError(
      "embedding-config-error",
      "The embedding configuration is unavailable or invalid."
    );
  }

  compatibleRuntime(runtime, input.contract, input.configFingerprint);

  // A retrieval-scoped deadline must not inherit the indexing timeout.
  const boundedRuntime: EmbeddingRuntimeConfig = {
    ...runtime,
    timeoutMs: Math.max(1, Math.min(runtime.timeoutMs, Math.trunc(input.timeoutMs)))
  };
  const provider =
    dependencies.createProvider?.(boundedRuntime) ??
    // Retrieval is latency-sensitive: one bounded attempt, no indexing backoff
    // schedule that could outlive the dense budget.
    createEmbeddingProvider(boundedRuntime, { retryDelaysMs: [] });

  let raw: number[][];
  try {
    raw = await provider.embedBatch([input.query]);
  } catch {
    throw new QueryEmbeddingError("embedding-failed", "The query embedding request failed.");
  }

  try {
    const [vector] = validateAndNormalizeVectors(raw, {
      expectedCount: 1,
      dimensions: input.contract.dimensions,
      normalization: input.contract.normalization
    });
    if (!vector || vector.length !== input.contract.dimensions) {
      throw new QueryEmbeddingError(
        "embedding-failed",
        "The query embedding has an incompatible dimensionality."
      );
    }
    return vector;
  } catch (error) {
    if (error instanceof QueryEmbeddingError) throw error;
    throw new QueryEmbeddingError(
      "embedding-failed",
      "The query embedding response is invalid."
    );
  }
}
