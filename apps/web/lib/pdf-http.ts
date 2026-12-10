/**
 * M7 — pure HTTP byte-range helpers for private PDF delivery.
 *
 * The viewer (pdf.js) issues `Range` requests. This module only interprets the
 * request header against the canonical object length and formats the response
 * headers; it performs no I/O and never decides authorization.
 *
 * Only a single range is supported. Multi-range requests are treated as
 * unsupported rather than silently served as a full body, so the client sees a
 * deterministic 416 instead of a surprising 200.
 */

export type ByteRange = { start: number; end: number };

export type ParsedRange =
  | { kind: "none" }
  | { kind: "partial"; range: ByteRange }
  | { kind: "unsatisfiable" }
  | { kind: "invalid" };

const SINGLE_RANGE = /^bytes=(\d*)-(\d*)$/;

export function parseRangeHeader(
  value: string | null | undefined,
  totalLength: number
): ParsedRange {
  if (value === null || value === undefined || value.trim() === "") {
    return { kind: "none" };
  }
  if (!Number.isSafeInteger(totalLength) || totalLength <= 0) {
    return { kind: "unsatisfiable" };
  }

  const match = SINGLE_RANGE.exec(value.trim());
  if (!match) {
    return { kind: "invalid" };
  }

  const startRaw = match[1] ?? "";
  const endRaw = match[2] ?? "";

  // `bytes=-` is not a range.
  if (startRaw === "" && endRaw === "") {
    return { kind: "invalid" };
  }

  // Suffix range: `bytes=-500` means the last 500 bytes.
  if (startRaw === "") {
    const suffixLength = Number(endRaw);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
      return { kind: "invalid" };
    }
    const start = Math.max(0, totalLength - suffixLength);
    return { kind: "partial", range: { start, end: totalLength - 1 } };
  }

  const start = Number(startRaw);
  if (!Number.isSafeInteger(start) || start < 0) {
    return { kind: "invalid" };
  }
  // A start at or past EOF can never be satisfied.
  if (start >= totalLength) {
    return { kind: "unsatisfiable" };
  }

  if (endRaw === "") {
    return { kind: "partial", range: { start, end: totalLength - 1 } };
  }

  const end = Number(endRaw);
  if (!Number.isSafeInteger(end) || end < start) {
    return { kind: "invalid" };
  }

  return {
    kind: "partial",
    range: { start, end: Math.min(end, totalLength - 1) }
  };
}

export function formatContentRange(range: ByteRange, totalLength: number): string {
  return `bytes ${range.start}-${range.end}/${totalLength}`;
}

export function formatUnsatisfiedRange(totalLength: number): string {
  return `bytes */${totalLength}`;
}
