import { describe, expect, it } from "vitest";
import {
  chunkText,
  DEFAULT_CHUNK_CHARS,
  DEFAULT_MAX_CHUNKS,
  vectorsChecksum
} from "./chunk";

describe("chunkText", () => {
  it("returns no chunks for empty or whitespace-only text", () => {
    expect(chunkText("")).toEqual([]);
    expect(chunkText("   \n\t  ")).toEqual([]);
  });

  it("keeps short text in one chunk and normalizes line endings", () => {
    expect(chunkText("hello\r\nworld")).toEqual(["hello\nworld"]);
  });

  it("splits long text into bounded, deterministic chunks", () => {
    const text = "alpha beta gamma delta epsilon zeta eta theta ".repeat(200);
    const first = chunkText(text, { maxChars: 120, overlap: 20 });
    const second = chunkText(text, { maxChars: 120, overlap: 20 });

    expect(first.length).toBeGreaterThan(1);
    expect(first).toEqual(second);
    for (const chunk of first) {
      expect(chunk.length).toBeLessThanOrEqual(120);
      expect(chunk.length).toBeGreaterThan(0);
    }
  });

  it("caps the number of chunks", () => {
    const text = "word ".repeat(5_000);
    expect(chunkText(text, { maxChars: 100, overlap: 0, maxChunks: 3 })).toHaveLength(3);
    expect(chunkText(text, { maxChars: 100, overlap: 0 })).toHaveLength(DEFAULT_MAX_CHUNKS);
    expect(chunkText("short", { maxChunks: 0 })).toHaveLength(1);
  });

  it("uses safe defaults for invalid options", () => {
    const text = "x".repeat(DEFAULT_CHUNK_CHARS + 500);
    const chunks = chunkText(text, { maxChars: Number.NaN, overlap: -10 });
    expect(chunks.length).toBe(2);
    expect(chunks.every((chunk) => chunk.length <= DEFAULT_CHUNK_CHARS)).toBe(true);
  });

  it("does not split surrogate pairs", () => {
    const text = "😀".repeat(200);
    for (const chunk of chunkText(text, { maxChars: 101, overlap: 0 })) {
      expect(chunk).not.toMatch(/^[\uDC00-\uDFFF]/);
      expect(chunk).not.toMatch(/[\uD800-\uDBFF]$/);
    }
  });
});

describe("vectorsChecksum", () => {
  it("is stable for identical vectors and changes with content or order", () => {
    const a = [[0.1, 0.2], [0.3, 0.4]];
    expect(vectorsChecksum(a)).toBe(vectorsChecksum([[0.1, 0.2], [0.3, 0.4]]));
    expect(vectorsChecksum(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(vectorsChecksum(a)).not.toBe(vectorsChecksum([[0.1, 0.2], [0.4, 0.3]]));
    expect(vectorsChecksum(a)).not.toBe(vectorsChecksum([[0.1, 0.2]]));
  });

  it("returns a fixed digest for no vectors", () => {
    expect(vectorsChecksum([])).toMatch(/^[0-9a-f]{64}$/);
  });
});
