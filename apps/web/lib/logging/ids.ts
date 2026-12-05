/**
 * Correlation identifier helpers. This module uses only Web Crypto so it can
 * also be imported by the Edge middleware.
 */

function randomHex(bytes: number): string {
  const buffer = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(buffer);
  return Array.from(buffer, (value) => value.toString(16).padStart(2, "0")).join("");
}

export function newRequestId(): string {
  return `req_${randomHex(12)}`;
}

export function newTraceId(): string {
  return randomHex(16);
}

export function newSpanId(): string {
  return randomHex(8);
}

export function newJobId(): string {
  return `job_${randomHex(12)}`;
}

const SAFE_REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;
const TRACE_ID = /^[0-9a-f]{32}$/i;
const SPAN_ID = /^[0-9a-f]{16}$/i;

export function normalizeRequestId(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && SAFE_REQUEST_ID.test(trimmed) ? trimmed : undefined;
}

export function normalizeTraceId(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && TRACE_ID.test(trimmed) && !/^0+$/.test(trimmed) ? trimmed.toLowerCase() : undefined;
}

export function normalizeSpanId(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && SPAN_ID.test(trimmed) && !/^0+$/.test(trimmed) ? trimmed.toLowerCase() : undefined;
}

/** Parse a W3C traceparent header (`00-<traceId>-<spanId>-<flags>`). */
export function parseTraceParent(value: string | null | undefined): { traceId: string; spanId: string } | null {
  if (!value) return null;
  const match = /^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/i.exec(value.trim());
  if (!match) return null;
  const traceId = normalizeTraceId(match[1]);
  const spanId = normalizeSpanId(match[2]);
  return traceId && spanId ? { traceId, spanId } : null;
}

export function formatTraceParent(traceId: string, spanId: string, flags = "01"): string {
  return `00-${traceId}-${spanId}-${flags}`;
}
