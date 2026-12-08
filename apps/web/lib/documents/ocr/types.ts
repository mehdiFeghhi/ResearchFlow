/**
 * T3-4a Docling extension — self-hosted OCR/VLM backend configuration.
 *
 * OCR is consumed by the Docling sidecar through Docling's OpenAI-compatible
 * VLM pipeline engine. This module only describes the operator-controlled
 * backend; no OCR client, queue or persistence model exists in the canonical
 * pipeline.
 */

export type OcrBackendConfig = {
  /** OpenAI-compatible chat-completions endpoint used by Docling. */
  serviceUrl: string;
  apiKey: string | null;
  provider: string;
  model: string;
  modelRevision: string | null;
  preset: string;
  timeoutMs: number;
  maxRetries: number;
  allowPrivateNetwork: boolean;
  trustedHosts: string[];
  /** Hash used in ExtractionRun.configHash; never the URL or credentials. */
  fingerprint: string;
};

export type ResolvedOcrBackend = {
  config: OcrBackendConfig;
  fingerprint: string;
};
