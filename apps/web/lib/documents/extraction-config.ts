import { createHash } from "node:crypto";
import { getEnv } from "@/lib/env";
import {
  resolveExtractionPipeline,
  type ExtractionStrategy
} from "./extraction-strategy";

/**
 * T3-6/D-T36-02 — extraction engine/configuration identity.
 *
 * The digest participates in reprocessing idempotency: same bytes with the same
 * engine/configuration is an idempotent no-op, while a changed configuration is
 * a new ExtractionRun on the same immutable DocumentVersion.
 *
 * Configuration resolution is best-effort at enqueue time. A deployment whose
 * structured parser is temporarily misconfigured still receives a deterministic
 * identity; the worker reports the actionable configuration failure. When the
 * deployment becomes valid the identity changes, so an explicit reprocess can
 * pick it up.
 */

export const DOCUMENT_EXTRACTION_CONFIG = {
  mergePages: false,
  blockGranularity: "page-or-structure",
  bboxPolicy: "validated-or-null",
  offsetPolicy: "exact-slice-or-null",
  readingOrder: "parser-order"
} as const;

export type ExtractionConfigIdentity = {
  /** Hash used by task/run idempotency. */
  configHash: string;
  /** Effective strategy when resolved, otherwise `UNAVAILABLE`. */
  strategy: ExtractionStrategy | "UNAVAILABLE";
  doclingFingerprint: string | null;
  ocrFingerprint: string | null;
};

export function extractionConfigHash(params: {
  strategy: string;
  doclingFingerprint: string | null;
  ocrFingerprint: string | null;
}): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        ...DOCUMENT_EXTRACTION_CONFIG,
        strategy: params.strategy,
        docling: params.doclingFingerprint,
        ocr: params.ocrFingerprint
      }),
      "utf8"
    )
    .digest("hex");
}

export function resolveExtractionConfigIdentity(): ExtractionConfigIdentity {
  try {
    const pipeline = resolveExtractionPipeline(getEnv());
    return {
      configHash: extractionConfigHash({
        strategy: pipeline.strategy,
        doclingFingerprint: pipeline.docling?.fingerprint ?? null,
        ocrFingerprint: pipeline.ocr?.fingerprint ?? null
      }),
      strategy: pipeline.strategy,
      doclingFingerprint: pipeline.docling?.fingerprint ?? null,
      ocrFingerprint: pipeline.ocr?.fingerprint ?? null
    };
  } catch {
    return {
      configHash: extractionConfigHash({
        strategy: "UNAVAILABLE",
        doclingFingerprint: null,
        ocrFingerprint: null
      }),
      strategy: "UNAVAILABLE",
      doclingFingerprint: null,
      ocrFingerprint: null
    };
  }
}
