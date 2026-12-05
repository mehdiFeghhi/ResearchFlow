/**
 * Request/job correlation context.
 *
 * AsyncLocalStorage is used instead of a module-level "current request" value:
 * concurrent Next.js requests and worker tasks must never observe each other's
 * correlation IDs. The store is created once per HTTP request or job and is
 * mutated only through `updateLogContext` inside that async scope.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import {
  newRequestId,
  newSpanId,
  newTraceId,
  normalizeRequestId,
  normalizeSpanId,
  normalizeTraceId,
  parseTraceParent
} from "./ids";
import type { LogContext } from "./types";

const storage = new AsyncLocalStorage<LogContext>();

function defined<T>(value: T | undefined): value is T {
  return value !== undefined && value !== null && value !== "";
}

function compact(context: LogContext): LogContext {
  const output: LogContext = {};
  for (const [key, value] of Object.entries(context)) {
    if (defined(value)) (output as Record<string, string>)[key] = value;
  }
  return output;
}

export function runWithLogContext<T>(context: LogContext, callback: () => T): T {
  return storage.run(compact(context), callback);
}

export function getLogContext(): LogContext {
  return storage.getStore() ?? {};
}

/** Merge correlation fields into the current async scope. No-op outside one. */
export function updateLogContext(patch: LogContext): boolean {
  const current = storage.getStore();
  if (!current) return false;
  Object.assign(current, compact(patch));
  return true;
}

/** Alias used by route/worker code to make the intent explicit. */
export const bindLogContext = updateLogContext;

/**
 * Build a request context from trusted headers. A caller-supplied request id is
 * accepted only if it is short and safe; trace ids must be valid W3C values.
 * Missing values are generated so every request remains correlatable.
 */
export function requestContextFromHeaders(
  headers: { get(name: string): string | null },
  extra: LogContext = {}
): LogContext {
  const traceParent = parseTraceParent(headers.get("traceparent"));
  const requestId = normalizeRequestId(headers.get("x-request-id")) ?? newRequestId();
  const traceId =
    traceParent?.traceId ??
    normalizeTraceId(headers.get("x-trace-id")) ??
    newTraceId();
  const spanId = normalizeSpanId(headers.get("x-span-id")) ?? newSpanId();

  return compact({
    requestId,
    traceId,
    spanId,
    ...extra
  });
}

export function newJobContext(extra: LogContext = {}): LogContext {
  return compact({
    requestId: newRequestId(),
    traceId: newTraceId(),
    spanId: newSpanId(),
    ...extra
  });
}
