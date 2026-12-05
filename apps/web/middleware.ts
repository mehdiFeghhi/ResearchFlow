import { NextResponse, type NextRequest } from "next/server";
import {
  formatTraceParent,
  newRequestId,
  newSpanId,
  newTraceId,
  normalizeRequestId,
  normalizeTraceId,
  parseTraceParent
} from "@/lib/logging/ids";

/**
 * Correlation at the edge. Route handlers wrapped with withRequestLogging read
 * these headers; unwrapped handlers still receive correlation ids, and callers
 * receive them back even when a handler does not log.
 */
export function middleware(request: NextRequest): NextResponse {
  const traceParent = parseTraceParent(request.headers.get("traceparent"));
  const requestId = normalizeRequestId(request.headers.get("x-request-id")) ?? newRequestId();
  const traceId = traceParent?.traceId ?? normalizeTraceId(request.headers.get("x-trace-id")) ?? newTraceId();
  const spanId = newSpanId();

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-request-id", requestId);
  requestHeaders.set("x-trace-id", traceId);
  requestHeaders.set("x-span-id", spanId);
  requestHeaders.set("traceparent", formatTraceParent(traceId, spanId));

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("x-request-id", requestId);
  response.headers.set("x-trace-id", traceId);
  response.headers.set("traceparent", formatTraceParent(traceId, spanId));
  return response;
}

export const config = {
  matcher: [
    // Everything except static assets and image optimisation; API and page
    // requests both get correlation ids.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map|woff2?)$).*)"
  ]
};
