import { describe, expect, it } from "vitest";
import {
  ExtractionPipelineConfigurationError,
  resolveExtractionPipeline
} from "./extraction-strategy";

const base = {
  DOCUMENT_EXTRACTION_STRATEGY: "FAST_TEXT" as const,
  DOCLING_SERVICE_URL: undefined,
  DOCLING_API_KEY: undefined,
  DOCLING_TIMEOUT_MS: 120_000,
  DOCLING_MAX_RETRIES: 1,
  DOCLING_ALLOW_PRIVATE_NETWORK: "false" as const,
  DOCLING_TRUSTED_HOSTS: undefined,
  OCR_ENABLED: "false" as const,
  OCR_SERVICE_URL: undefined,
  OCR_API_KEY: undefined,
  OCR_TIMEOUT_MS: 120_000,
  OCR_MAX_RETRIES: 1,
  OCR_PROVIDER: "vllm",
  OCR_PRESET: "granite_docling",
  OCR_MODEL: "ibm-granite/granite-docling-258M",
  OCR_MODEL_REVISION: undefined,
  OCR_ALLOW_PRIVATE_NETWORK: "false" as const,
  OCR_TRUSTED_HOSTS: undefined
};

const docling = "https://docling.example.com/convert";
const ocr = "https://ocr.example.com/v1/chat/completions";

describe("resolveExtractionPipeline", () => {
  it("selects FAST_TEXT without external configuration", () => {
    const result = resolveExtractionPipeline(base);
    expect(result.strategy).toBe("FAST_TEXT");
    expect(result.docling).toBeNull();
    expect(result.ocr).toBeNull();
  });

  it("fails a STRUCTURED request when Docling is not configured", () => {
    expect(() =>
      resolveExtractionPipeline({ ...base, DOCUMENT_EXTRACTION_STRATEGY: "STRUCTURED" })
    ).toThrow(ExtractionPipelineConfigurationError);
  });

  it("selects STRUCTURED without OCR", () => {
    const result = resolveExtractionPipeline({
      ...base,
      DOCUMENT_EXTRACTION_STRATEGY: "STRUCTURED",
      DOCLING_SERVICE_URL: docling
    });
    expect(result.strategy).toBe("STRUCTURED");
    expect(result.ocr).toBeNull();
    expect(result.docling).not.toBeNull();
  });

  it("downgrades STRUCTURED_WITH_OCR when OCR is not configured", () => {
    const result = resolveExtractionPipeline({
      ...base,
      DOCUMENT_EXTRACTION_STRATEGY: "STRUCTURED_WITH_OCR",
      DOCLING_SERVICE_URL: docling
    });
    expect(result.strategy).toBe("STRUCTURED");
    expect(result.ocrDowngraded).toBe(true);
    expect(result.ocr).toBeNull();
  });

  it("selects STRUCTURED_WITH_OCR with a valid backend", () => {
    const result = resolveExtractionPipeline({
      ...base,
      DOCUMENT_EXTRACTION_STRATEGY: "STRUCTURED_WITH_OCR",
      DOCLING_SERVICE_URL: docling,
      OCR_ENABLED: "true",
      OCR_SERVICE_URL: ocr
    });
    expect(result.strategy).toBe("STRUCTURED_WITH_OCR");
    expect(result.ocrDowngraded).toBe(false);
    expect(result.ocr?.model).toBe("ibm-granite/granite-docling-258M");
  });
});
