/**
 * T3-5 — provider-neutral embedding execution contract.
 *
 * The worker depends on `EmbeddingProviderAdapter`, not on a concrete vendor.
 * The only production wire format today is `openai-compatible` (reusing the
 * hardened P1-T06 client). Tests inject a deterministic adapter so the entire
 * pipeline can be exercised without a real model endpoint.
 */

import {
  assertNormalization
} from "@paper-viewer/db/embedding-identity";
import { createHash } from "node:crypto";
import { createEmbeddingClient } from "./client";
import { EmbeddingError, type EmbeddingRuntimeConfig } from "./types";

export type EmbeddingProgress = (done: number, total: number) => void;

export type EmbeddingProviderAdapter = {
  embedBatch(texts: readonly string[], options?: { onProgress?: EmbeddingProgress }): Promise<number[][]>;
};

export type VectorValidation = {
  expectedCount: number;
  dimensions: number;
  normalization: string;
};

function assertFinite(vector: unknown, dimensions: number, position: number): number[] {
  if (!Array.isArray(vector)) {
    throw new EmbeddingError("invalid-response", `Embedding ${position} is missing its vector.`);
  }
  if (vector.length !== dimensions) {
    throw new EmbeddingError(
      "dimension-mismatch",
      `Embedding dimension mismatch: expected ${dimensions}, received ${vector.length}.`
    );
  }
  return vector.map((value) => {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new EmbeddingError("invalid-response", `Embedding ${position} contains a non-numeric value.`);
    }
    return value;
  });
}

function assertNonZeroNorm(vector: readonly number[], position: number): void {
  let sum = 0;
  for (const value of vector) sum += value * value;
  const norm = Math.sqrt(sum);
  if (!Number.isFinite(norm) || norm === 0) {
    throw new EmbeddingError(
      "invalid-response",
      `Embedding ${position} has zero or non-finite norm.`
    );
  }
}

/** L2-normalize a finite vector. A zero vector is rejected, never silently kept. */
export function l2Normalize(vector: readonly number[]): number[] {
  let sum = 0;
  for (const value of vector) sum += value * value;
  const norm = Math.sqrt(sum);
  if (!Number.isFinite(norm) || norm === 0) {
    throw new EmbeddingError("invalid-response", "Embedding vector has zero or non-finite norm.");
  }
  return vector.map((value) => value / norm);
}

/**
 * Validate count, dimensions and finiteness, then apply the configured
 * normalization. Normalization is part of the compatibility fingerprint, so the
 * same vectors can never be compared under two different contracts.
 */
export function validateAndNormalizeVectors(
  vectors: readonly number[][],
  input: VectorValidation
): number[][] {
  const normalization = assertNormalization(input.normalization);
  if (!Array.isArray(vectors) || vectors.length !== input.expectedCount) {
    throw new EmbeddingError(
      "invalid-response",
      `Embedding provider returned ${vectors.length} vector(s) for ${input.expectedCount} input(s).`
    );
  }
  return vectors.map((vector, position) => {
    const numbers = assertFinite(vector, input.dimensions, position);
    // A zero vector carries no direction under any normalization mode. It is
    // never a valid query or document embedding, so "provider" and "none" must
    // reject it exactly like "l2".
    assertNonZeroNorm(numbers, position);
    return normalization === "l2" ? l2Normalize(numbers) : numbers;
  });
}

/** Production provider factory. Rejects an unsupported wire format. */
export function createEmbeddingProvider(
  config: EmbeddingRuntimeConfig,
  options: { retryDelaysMs?: readonly number[] } = {}
): EmbeddingProviderAdapter {
  if (config.provider === "openai-compatible") {
    const client = createEmbeddingClient(config, options);
    return { embedBatch: (texts, batchOptions) => client.embedBatch(texts, batchOptions) };
  }
  throw new EmbeddingError("not-configured", "Unsupported embedding provider.");
}

/**
 * Deterministic adapter for tests and local verification. It derives a bounded,
 * reproducible vector from SHA-256 of the input; it must never be selected in
 * production because it makes no semantic claim.
 */
export function createDeterministicEmbeddingProvider(
  config: Pick<EmbeddingRuntimeConfig, "dimensions" | "normalization">,
  options: { failOnText?: string } = {}
): EmbeddingProviderAdapter {
  return {
    async embedBatch(texts) {
      return texts.map((text) => {
        if (options.failOnText && text.includes(options.failOnText)) {
          throw new EmbeddingError("http-error", "Deterministic provider failure requested by test.", 503);
        }
        const values: number[] = [];
        let block = 0;
        while (values.length < config.dimensions) {
          const digest = createHash("sha256").update(`${block}:${text}`, "utf8").digest();
          for (const byte of digest) {
            values.push((byte / 255) * 2 - 1);
            if (values.length >= config.dimensions) break;
          }
          block += 1;
        }
        return config.normalization === "l2" ? l2Normalize(values) : values;
      });
    }
  };
}
