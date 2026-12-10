import { describe, expect, it } from "vitest";
import {
  createDeterministicEmbeddingProvider,
  l2Normalize,
  validateAndNormalizeVectors
} from "./provider";
import { EmbeddingError } from "./types";

describe("validateAndNormalizeVectors", () => {
  it("accepts the expected count and dimensions", () => {
    const vectors = validateAndNormalizeVectors([[0.1, 0.2, 0.3]], {
      expectedCount: 1,
      dimensions: 3,
      normalization: "provider"
    });
    expect(vectors).toEqual([[0.1, 0.2, 0.3]]);
  });

  it("rejects a wrong count", () => {
    expect(() =>
      validateAndNormalizeVectors([[0.1, 0.2, 0.3]], {
        expectedCount: 2,
        dimensions: 3,
        normalization: "provider"
      })
    ).toThrow(EmbeddingError);
  });

  it("rejects wrong dimensions", () => {
    expect(() =>
      validateAndNormalizeVectors([[0.1, 0.2]], {
        expectedCount: 1,
        dimensions: 3,
        normalization: "provider"
      })
    ).toThrow(/dimension mismatch/i);
  });

  it("rejects NaN and Infinity", () => {
    expect(() =>
      validateAndNormalizeVectors([[Number.NaN, 0, 0]], {
        expectedCount: 1,
        dimensions: 3,
        normalization: "provider"
      })
    ).toThrow(EmbeddingError);
    expect(() =>
      validateAndNormalizeVectors([[Number.POSITIVE_INFINITY, 0, 0]], {
        expectedCount: 1,
        dimensions: 3,
        normalization: "provider"
      })
    ).toThrow(EmbeddingError);
  });

  it("L2-normalizes when configured and rejects a zero vector", () => {
    const [vector] = validateAndNormalizeVectors([[3, 4]], {
      expectedCount: 1,
      dimensions: 2,
      normalization: "l2"
    });
    expect(vector).toEqual([0.6, 0.8]);
    expect(() => l2Normalize([0, 0])).toThrow(/zero/i);
  });

  it("rejects a zero-norm vector under every normalization mode", () => {
    for (const normalization of ["provider", "l2", "none"] as const) {
      expect(() =>
        validateAndNormalizeVectors([[0, 0, 0]], {
          expectedCount: 1,
          dimensions: 3,
          normalization
        })
      ).toThrow(/zero or non-finite norm/i);
    }
  });
});

describe("deterministic provider", () => {
  it("produces reproducible, correctly shaped vectors", async () => {
    const provider = createDeterministicEmbeddingProvider({ dimensions: 16, normalization: "l2" });
    const first = await provider.embedBatch(["alpha", "beta"]);
    const second = await provider.embedBatch(["alpha", "beta"]);
    expect(first).toEqual(second);
    expect(first).toHaveLength(2);
    expect(first[0]).toHaveLength(16);
    expect(first[0]).not.toEqual(first[1]);
    const norm = Math.sqrt(first[0]!.reduce((sum, value) => sum + value * value, 0));
    expect(norm).toBeCloseTo(1, 10);
  });

  it("can be told to fail deterministically", async () => {
    const provider = createDeterministicEmbeddingProvider(
      { dimensions: 4, normalization: "none" },
      { failOnText: "boom" }
    );
    await expect(provider.embedBatch(["boom"])).rejects.toThrow(EmbeddingError);
  });
});
