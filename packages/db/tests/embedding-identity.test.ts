import { describe, expect, it } from "vitest";
import {
  canonicalize,
  collectionNameForFingerprint,
  computeConfigFingerprint,
  computeEmbeddingPointId,
  computeInputFingerprint,
  normalizeCompatibility,
  uuidV5
} from "../src/embedding-identity";

const BASE = {
  provider: "openai-compatible",
  model: "test-model",
  modelRevision: "rev-1",
  dimensions: 1024,
  distanceMetric: "Cosine",
  normalization: "l2",
  representationType: "chunk"
} as const;

describe("canonicalize", () => {
  it("is key-order independent", () => {
    expect(canonicalize({ b: 2, a: 1 })).toBe(canonicalize({ a: 1, b: 2 }));
  });

  it("preserves array order", () => {
    expect(canonicalize([1, 2])).not.toBe(canonicalize([2, 1]));
  });

  it("rejects non-finite numbers", () => {
    expect(() => canonicalize({ a: Number.NaN })).toThrow();
  });
});

describe("compatibility fingerprint", () => {
  it("is deterministic and formatted as a short sha256 token", () => {
    const fingerprint = computeConfigFingerprint(BASE);
    expect(fingerprint).toMatch(/^sha256:[0-9a-f]{32}$/);
    expect(computeConfigFingerprint({ ...BASE })).toBe(fingerprint);
  });

  it("changes when any vector-space parameter changes", () => {
    const base = computeConfigFingerprint(BASE);
    expect(computeConfigFingerprint({ ...BASE, modelRevision: "rev-2" })).not.toBe(base);
    expect(computeConfigFingerprint({ ...BASE, dimensions: 768 })).not.toBe(base);
    expect(computeConfigFingerprint({ ...BASE, distanceMetric: "Dot" })).not.toBe(base);
    expect(computeConfigFingerprint({ ...BASE, normalization: "none" })).not.toBe(base);
    expect(computeConfigFingerprint({ ...BASE, model: "other" })).not.toBe(base);
  });

  it("rejects unsupported metrics and normalizations", () => {
    expect(() => computeConfigFingerprint({ ...BASE, distanceMetric: "Hamming" })).toThrow();
    expect(() => computeConfigFingerprint({ ...BASE, normalization: "minmax" })).toThrow();
    expect(() => computeConfigFingerprint({ ...BASE, dimensions: 0 })).toThrow();
  });

  it("derives a stable collection name", () => {
    const fingerprint = computeConfigFingerprint(BASE);
    const name = collectionNameForFingerprint(fingerprint);
    expect(name).toMatch(/^rf_chunks_[0-9a-f]{16}$/);
    expect(collectionNameForFingerprint(fingerprint)).toBe(name);
  });

  it("normalizes defaults explicitly", () => {
    const compatibility = normalizeCompatibility({
      provider: BASE.provider,
      model: BASE.model,
      modelRevision: BASE.modelRevision,
      dimensions: BASE.dimensions,
      distanceMetric: BASE.distanceMetric,
      normalization: BASE.normalization
    });
    expect(compatibility.representationType).toBe("chunk");
    expect(compatibility.schemaVersion).toBe(1);
  });
});

describe("input fingerprint", () => {
  it("is stable and text-sensitive", () => {
    const first = computeInputFingerprint({
      representationType: "chunk",
      chunkerVersion: "t3-3-v1",
      text: "canonical text"
    });
    expect(first).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(
      computeInputFingerprint({
        representationType: "chunk",
        chunkerVersion: "t3-3-v1",
        text: "canonical text"
      })
    ).toBe(first);
    expect(
      computeInputFingerprint({
        representationType: "chunk",
        chunkerVersion: "t3-3-v1",
        text: "canonical text "
      })
    ).not.toBe(first);
  });

  it("does not normalize Unicode or whitespace", () => {
    const composed = computeInputFingerprint({
      representationType: "chunk",
      chunkerVersion: "v1",
      text: "\u00e9"
    });
    const decomposed = computeInputFingerprint({
      representationType: "chunk",
      chunkerVersion: "v1",
      text: "e\u0301"
    });
    expect(composed).not.toBe(decomposed);
  });
});

describe("point identity", () => {
  it("is a deterministic UUIDv5", () => {
    const id = computeEmbeddingPointId({
      workspaceId: "ws-1",
      embeddingGenerationId: "gen-1",
      documentChunkId: "chunk-1"
    });
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(
      computeEmbeddingPointId({
        workspaceId: "ws-1",
        embeddingGenerationId: "gen-1",
        documentChunkId: "chunk-1"
      })
    ).toBe(id);
  });

  it("changes with tenant, generation or chunk", () => {
    const base = { workspaceId: "ws-1", embeddingGenerationId: "gen-1", documentChunkId: "chunk-1" };
    const id = computeEmbeddingPointId(base);
    expect(computeEmbeddingPointId({ ...base, workspaceId: "ws-2" })).not.toBe(id);
    expect(computeEmbeddingPointId({ ...base, embeddingGenerationId: "gen-2" })).not.toBe(id);
    expect(computeEmbeddingPointId({ ...base, documentChunkId: "chunk-2" })).not.toBe(id);
  });

  it("matches a reference UUIDv5 vector", () => {
    // RFC 4122 test vector: DNS namespace + "www.example.com".
    expect(uuidV5("www.example.com", "6ba7b810-9dad-11d1-80b4-00c04fd430c8")).toBe(
      "2ed6657d-e927-568b-95e1-2665a8aea6a2"
    );
  });
});
