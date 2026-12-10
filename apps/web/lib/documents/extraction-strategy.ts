import { getEnv, type Env } from "@/lib/env";
import { resolveDoclingConfig } from "./docling/config";
import type { DoclingRuntimeConfig } from "./docling/types";

/**
 * T3-4a Docling extension — explicit extraction strategy selection.
 *
 * FAST_TEXT     unpdf only. No external infrastructure.
 * STRUCTURED    Docling standard pipeline, OCR disabled.
 *
 * Document Intelligence V1 supports directly extractable text only. OCR and
 * scanned/image-only PDFs are out of scope: there is deliberately no OCR
 * strategy, no OCR fallback and no retryable OCR error path. A document with
 * no usable direct text terminates as `NO_EXTRACTABLE_TEXT`.
 *
 * Strategy is deployment-scoped, not a Workspace/member setting.
 */

export const EXTRACTION_STRATEGIES = ["FAST_TEXT", "STRUCTURED"] as const;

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
  strategy: ExtractionStrategy;
  docling: DoclingRuntimeConfig | null;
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
>;

export function resolveExtractionPipeline(
  env: StrategyEnv = getEnv()
): ResolvedExtractionPipeline {
  const requestedStrategy = env.DOCUMENT_EXTRACTION_STRATEGY;

  // Defensive runtime guard for stale deployment configuration. The schema no
  // longer accepts this value, but an unsupported OCR request must fail
  // explicitly rather than silently falling back to OCR or to another parser.
  if (String(requestedStrategy) === "STRUCTURED_WITH_OCR") {
    throw new ExtractionPipelineConfigurationError("OCR_NOT_SUPPORTED");
  }

  if (requestedStrategy === "FAST_TEXT") {
    return {
      requestedStrategy,
      strategy: "FAST_TEXT",
      docling: null
    };
  }

  const docling = resolveDoclingConfig(env);
  if (!docling) {
    throw new ExtractionPipelineConfigurationError("DOCLING_NOT_CONFIGURED");
  }

  return {
    requestedStrategy,
    strategy: "STRUCTURED",
    docling
  };
}
