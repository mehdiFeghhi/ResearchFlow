import type { PageBbox } from "@paper-viewer/core/page-extraction";

/**
 * T3-4a Docling extension — provider-independent structured parsing contract.
 *
 * The Node application owns routing, persistence, chunking and activation. The
 * Docling sidecar owns Docling invocation and converts DoclingDocument into
 * this bounded, versioned JSON contract. No Docling/Python type reaches the
 * canonical persistence layer.
 */

export const DOCLING_PROTOCOL_VERSION = "1";

export type DoclingStrategy = "STRUCTURED" | "STRUCTURED_WITH_OCR";

export type DoclingBlockKind =
  | "PARAGRAPH"
  | "HEADING"
  | "TABLE"
  | "FIGURE"
  | "LIST"
  | "CODE";

export type DoclingBlock = {
  /** Global reading order across the document. */
  ord: number;
  kind: DoclingBlockKind;
  text: string;
  bbox: PageBbox | null;
  headingLevel: number | null;
  sectionPath: string | null;
  tableMeta: Record<string, unknown> | null;
};

export type DoclingPageSource = "DIRECT_TEXT" | "OCR" | "NO_TEXT" | "OCR_FAILED";

export type DoclingPage = {
  pageNumber: number;
  widthPt: number;
  heightPt: number;
  rotation: number;
  /** Truthful acquisition source decided by the sidecar's hybrid merge. */
  textSource: DoclingPageSource;
  blocks: DoclingBlock[];
};

export type DoclingOcrMetadata = {
  enabled: boolean;
  provider: string | null;
  providerVersion: string | null;
  model: string | null;
  modelVersion: string | null;
};

export type DoclingPageFailure = {
  pageNumber: number;
  code: string;
};

export type DoclingResponse = {
  protocolVersion: string;
  parser: {
    name: string;
    version: string;
    pipeline: "STANDARD" | "VLM" | "HYBRID";
  };
  ocr: DoclingOcrMetadata | null;
  pageCount: number;
  pages: DoclingPage[];
  pageFailures: DoclingPageFailure[];
  warnings: string[];
  timings: {
    convertMs: number;
  };
};

export type DoclingOcrRequest = {
  /** OpenAI-compatible chat-completions endpoint, e.g. vLLM. */
  serviceUrl: string;
  apiKey: string | null;
  model: string;
  modelRevision: string | null;
  preset: string;
  provider: string;
  timeoutMs: number;
  maxRetries: number;
  allowPrivateNetwork: boolean;
  trustedHosts: string[];
};

export type DoclingConvertInput = {
  pdf: Uint8Array;
  strategy: DoclingStrategy;
  ocr: DoclingOcrRequest | null;
};

export type DoclingFailureCode =
  | "ENDPOINT_REJECTED"
  | "CONNECTION_FAILED"
  | "TIMEOUT"
  | "AUTH_FAILED"
  | "INVALID_REQUEST"
  | "INVALID_RESPONSE"
  | "RESPONSE_TOO_LARGE"
  | "RETRY_EXHAUSTED"
  | "CONVERSION_FAILED"
  | "PROVIDER_ERROR";

export class DoclingError extends Error {
  readonly code = "DOCLING_CONVERSION_FAILED";

  constructor(
    readonly failureCode: DoclingFailureCode,
    message: string,
    readonly retryable: boolean
  ) {
    super(message);
    this.name = "DoclingError";
  }
}

export type DoclingRuntimeConfig = {
  serviceUrl: string;
  apiKey: string | null;
  timeoutMs: number;
  maxRetries: number;
  allowPrivateNetwork: boolean;
  trustedPrivateHosts: string[];
  /** Hash used in ExtractionRun.configHash; never the URL or credentials. */
  fingerprint: string;
};

export interface DoclingProvider {
  convert(input: DoclingConvertInput): Promise<DoclingResponse>;
}

export type ResolvedDoclingProvider = {
  provider: DoclingProvider;
  fingerprint: string;
};
