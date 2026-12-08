import { getEnv, type Env } from "@/lib/env";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { resolveDoclingConfig } from "./docling/config";
import type { DoclingRuntimeConfig } from "./docling/types";
import { resolveOcrConfig } from "./ocr/config";
import type { OcrBackendConfig } from "./ocr/types";

/**
 * T3-4a Docling extension — explicit extraction strategy selection.
 *
 * FAST_TEXT     unpdf only. No external infrastructure.
 * STRUCTURED    Docling standard pipeline, OCR disabled.
 * STRUCTURED_WITH_OCR
 *               Docling VLM pipeline against a self-hosted OpenAI-compatible
 *               inference server (vLLM). If OCR is not configured the run
 *               degrades to STRUCTURED and records why; it never invokes an
 *               arbitrary or implicit provider.
 *
 * Strategy is deployment-scoped, not a Workspace/member setting.
 */

export const EXTRACTION_STRATEGIES = [
  "FAST_TEXT",
  "STRUCTURED",
  "STRUCTURED_WITH_OCR"
] as const;

export type ExtractionStrategy = (typeof EXTRACTION_STRATEGIES)[number];

export class ExtractionPipelineConfigurationError extends Error {
  readonly code = "DOCUMENT_EXTRACTION_CONFIGURATION_INVALID";

  constructor(readonly reason: string) {
    super(`Document extraction is not configured: ${reason}`);
    this.name = "ExtractionPipelineConfigurationError";
  }
}

export type ResolvedExtractionPipeline = {
  requestedStrategy: ExtractionStrategy;
  /** Effective strategy after an OCR downgrade. */
  strategy: ExtractionStrategy;
  docling: DoclingRuntimeConfig | null;
  ocr: OcrBackendConfig | null;
  ocrDowngraded: boolean;
};

type StrategyEnv = Pick<
  Env,
  | "DOCUMENT_EXTRACTION_STRATEGY"
  | "DOCLING_SERVICE_URL"
  | "DOCLING_API_KEY"
  | "DOCLING_TIMEOUT_MS"
  | "DOCLING_MAX_RETRIES"
  | "DOCLING_ALLOW_PRIVATE_NETWORK"
  | "DOCLING_TRUSTED_HOSTS"
  | "OCR_ENABLED"
  | "OCR_SERVICE_URL"
  | "OCR_API_KEY"
  | "OCR_TIMEOUT_MS"
  | "OCR_MAX_RETRIES"
  | "OCR_PROVIDER"
  | "OCR_PRESET"
  | "OCR_MODEL"
  | "OCR_MODEL_REVISION"
  | "OCR_ALLOW_PRIVATE_NETWORK"
  | "OCR_TRUSTED_HOSTS"
>;

const log = createLogger({ category: "DOCUMENT_EXTRACTION", subsystem: "EXTRACTION" });

export function resolveExtractionPipeline(
  env: StrategyEnv = getEnv()
): ResolvedExtractionPipeline {
  const requestedStrategy = env.DOCUMENT_EXTRACTION_STRATEGY;

  if (requestedStrategy === "FAST_TEXT") {
    return {
      requestedStrategy,
      strategy: "FAST_TEXT",
      docling: null,
      ocr: null,
      ocrDowngraded: false
    };
  }

  const docling = resolveDoclingConfig(env);
  if (!docling) {
    throw new ExtractionPipelineConfigurationError("DOCLING_NOT_CONFIGURED");
  }

  if (requestedStrategy === "STRUCTURED") {
    return {
      requestedStrategy,
      strategy: "STRUCTURED",
      docling,
      ocr: null,
      ocrDowngraded: false
    };
  }

  const ocr = resolveOcrConfig(env);
  if (!ocr) {
    log.warn(LOG_EVENTS.OCR_DISABLED, {
      message: "STRUCTURED_WITH_OCR requested without a usable OCR backend; using STRUCTURED",
      metadata: { strategy: "STRUCTURED", ocrDowngraded: true }
    });
    return {
      requestedStrategy,
      strategy: "STRUCTURED",
      docling,
      ocr: null,
      ocrDowngraded: true
    };
  }

  log.info(LOG_EVENTS.DOCUMENT_EXTRACTION_STRATEGY_SELECTED, {
    message: "Structured extraction with self-hosted OCR selected",
    metadata: {
      strategy: requestedStrategy,
      ocrProvider: ocr.provider,
      ocrModel: ocr.model
    }
  });

  return {
    requestedStrategy,
    strategy: "STRUCTURED_WITH_OCR",
    docling,
    ocr,
    ocrDowngraded: false
  };
}
