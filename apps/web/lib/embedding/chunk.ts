/**
 * P1-T06 — text chunking and vector integrity helpers used by the background
 * embedding handler. Pure functions: no I/O, no provider knowledge.
 */

import { createHash } from "node:crypto";

export const DEFAULT_CHUNK_CHARS = 4_000;
export const DEFAULT_CHUNK_OVERLAP = 200;
export const DEFAULT_MAX_CHUNKS = 100;

export type ChunkOptions = {
  maxChars?: number;
  overlap?: number;
  maxChunks?: number;
};

function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(Math.max(Math.trunc(value), min), max);
}

/** Avoid splitting a surrogate pair at a chunk boundary. */
function safeStart(text: string, index: number): number {
  if (index <= 0 || index >= text.length) return Math.max(0, Math.min(index, text.length));
  const code = text.charCodeAt(index);
  return code >= 0xdc00 && code <= 0xdfff ? index - 1 : index;
}

/**
 * Split text into overlapping chunks, preferring paragraph/line/space
 * boundaries near the end of each window. Deterministic and dependency-free so
 * the same paper always yields the same chunks (useful for idempotent work).
 */
export function chunkText(text: string, options: ChunkOptions = {}): string[] {
  const maxChars = clampInt(options.maxChars, DEFAULT_CHUNK_CHARS, 64, 32_000);
  const overlap = clampInt(options.overlap, DEFAULT_CHUNK_OVERLAP, 0, Math.floor(maxChars / 2));
  const maxChunks = clampInt(options.maxChunks, DEFAULT_MAX_CHUNKS, 1, 1_000);

  const normalized = text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
  if (!normalized) return [];

  const chunks: string[] = [];
  let start = 0;
  while (start < normalized.length && chunks.length < maxChunks) {
    let end = Math.min(start + maxChars, normalized.length);
    if (end < normalized.length) {
      const window = normalized.slice(start, end);
      const breakAt = Math.max(
        window.lastIndexOf("\n\n"),
        window.lastIndexOf("\n"),
        window.lastIndexOf(" ")
      );
      // Only break early when it does not waste most of the window.
      if (breakAt >= Math.floor(maxChars * 0.6)) end = start + breakAt + 1;
    }
    // Never end a chunk between the two halves of a surrogate pair.
    if (end < normalized.length && end > start) {
      const code = normalized.charCodeAt(end);
      if (code >= 0xdc00 && code <= 0xdfff) end -= 1;
    }
    const chunk = normalized.slice(start, end).trim();
    if (chunk) chunks.push(chunk);
    if (end >= normalized.length) break;
    const next = safeStart(normalized, end - overlap);
    start = next > start ? next : end;
  }
  return chunks;
}

/**
 * Stable digest over validated vectors, used as a task result marker instead of
 * persisting the vectors themselves. Not a cryptographic commitment to the
 * provider — just a way to prove the same input produced the same output.
 */
export function vectorsChecksum(vectors: readonly (readonly number[])[]): string {
  const hash = createHash("sha256");
  for (const vector of vectors) {
    hash.update(`${vector.length}:`);
    for (const value of vector) {
      hash.update(value.toPrecision(17)).update(",");
    }
    hash.update("\n");
  }
  return hash.digest("hex");
}
