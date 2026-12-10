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
  DOCLING_TRUSTED_HOSTS: undefined
};

const docling = "https://docling.example.com/convert";

describe("resolveExtractionPipeline", () => {
  it("selects FAST_TEXT without external configuration", () => {
    const result = resolveExtractionPipeline(base);
    expect(result.strategy).toBe("FAST_TEXT");
    expect(result.docling).toBeNull();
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
    expect(result.docling).not.toBeNull();
  });

  it("rejects the retired OCR strategy instead of falling back to OCR", () => {
    expect(() =>
      resolveExtractionPipeline({
        ...base,
        DOCUMENT_EXTRACTION_STRATEGY: "STRUCTURED_WITH_OCR" as never,
        DOCLING_SERVICE_URL: docling
      })
    ).toThrow(ExtractionPipelineConfigurationError);
  });
});
