import { describe, expect, it } from "vitest";
import {
  buildDensePayloadV2,
  DENSE_PAYLOAD_SCHEMA_VERSION,
  parseDensePayloadV2,
  type DensePayloadInput
} from "./payload";

function input(overrides: Partial<DensePayloadInput> = {}): DensePayloadInput {
  return {
    workspaceId: "ws-1",
    paperId: "paper-1",
    documentId: "doc-1",
    documentVersionId: "version-1",
    extractionRunId: "run-1",
    chunkSetId: "set-1",
    documentChunkId: "chunk-1",
    embeddingGenerationId: "gen-1",
    embeddingId: "embedding-1",
    representationType: "chunk",
    provider: "openai-compatible",
    model: "test-embed",
    modelRevision: "rev-1",
    dimensions: 1024,
    distanceMetric: "Cosine",
    normalization: "l2",
    configFingerprint: "sha256:abc",
    chunkerVersion: "t3-3.1",
    blockKind: "PARAGRAPH",
    pageNumber: 3,
    endPage: 4,
    indexedAt: new Date("2026-12-10T12:00:00.000Z"),
    ...overrides
  };
}

describe("dense payload v2", () => {
  it("builds the complete immutable payload contract with an explicit version", () => {
    const payload = buildDensePayloadV2(input());
    expect(DENSE_PAYLOAD_SCHEMA_VERSION).toBe(2);
    expect(payload).toEqual({
      schemaVersion: 2,
      workspaceId: "ws-1",
      paperId: "paper-1",
      documentId: "doc-1",
      documentVersionId: "version-1",
      extractionRunId: "run-1",
      chunkSetId: "set-1",
      documentChunkId: "chunk-1",
      embeddingGenerationId: "gen-1",
      embeddingId: "embedding-1",
      representationType: "chunk",
      provider: "openai-compatible",
      model: "test-embed",
      modelRevision: "rev-1",
      dimensions: 1024,
      distanceMetric: "Cosine",
      normalization: "l2",
      configFingerprint: "sha256:abc",
      chunkerVersion: "t3-3.1",
      blockKind: "PARAGRAPH",
      pageNumber: 3,
      endPage: 4,
      indexedAt: "2026-12-10T12:00:00.000Z"
    });
  });

  it("round-trips a complete payload and never includes chunk text", () => {
    const built = buildDensePayloadV2(input());
    expect(parseDensePayloadV2(built)).toEqual(built);
    expect(JSON.stringify(built)).not.toContain("text");
  });

  it("rejects missing required metadata and the legacy schema version", () => {
    const built = buildDensePayloadV2(input());
    expect(parseDensePayloadV2({ ...built, paperId: undefined })).toBeNull();
    expect(parseDensePayloadV2({ ...built, extractionRunId: "" })).toBeNull();
    expect(parseDensePayloadV2({ ...built, blockKind: "UNKNOWN" })).toBeNull();
    expect(parseDensePayloadV2({ ...built, schemaVersion: 1 })).toBeNull();
    expect(parseDensePayloadV2({ ...built, dimensions: "1024" })).toBeNull();
    expect(parseDensePayloadV2({ ...built, pageNumber: 0 })).toBeNull();
    expect(parseDensePayloadV2({ ...built, endPage: 2 })).toBeNull();
    expect(parseDensePayloadV2({ ...built, indexedAt: "not-a-date" })).toBeNull();
    expect(parseDensePayloadV2(null)).toBeNull();
  });

  it("rejects invalid input instead of writing a partially usable point", () => {
    expect(() => buildDensePayloadV2(input({ blockKind: "UNKNOWN" }))).toThrow();
    expect(() => buildDensePayloadV2(input({ distanceMetric: "Hamming" }))).toThrow();
    expect(() => buildDensePayloadV2(input({ pageNumber: 0 }))).toThrow();
    expect(() => buildDensePayloadV2(input({ dimensions: 0 }))).toThrow();
    expect(() => buildDensePayloadV2(input({ indexedAt: "not-a-date" }))).toThrow();
  });
});
