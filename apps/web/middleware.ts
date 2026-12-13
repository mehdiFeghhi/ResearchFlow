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

const DEFAULT_API_BODY_LIMIT = 2 * 1024 * 1024;
const UPLOAD_BODY_LIMIT = 64 * 1024 * 1024;

function bodyLimitFor(pathname: string, method: string): number | null {
  if (!pathname.startsWith("/api/")) return null;
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(method)) return null;
  // Multipart PDF upload routes enforce MAX_PDF_UPLOAD_MB themselves; allow the
  // documented maximum plus multipart overhead before rejecting at the edge.
  if (pathname === "/api/papers" || pathname.endsWith("/files")) {
    return UPLOAD_BODY_LIMIT;
  }
  return DEFAULT_API_BODY_LIMIT;
}

/**
 * Correlation at the edge. Route handlers wrapped with withRequestLogging read
 * these headers; unwrapped handlers still receive correlation ids, and callers
 * receive them back even when a handler does not log.
 *
 * Declared oversized API bodies are rejected here before a route parser sees
 * them; route-level bounded readers cover chunked bodies.
 */
export function middleware(request: NextRequest): NextResponse {
  const limit = bodyLimitFor(request.nextUrl.pathname, request.method);
  if (limit !== null) {
    const declared = request.headers.get("content-length");
    const length = declared ? Number(declared) : Number.NaN;
    if (Number.isFinite(length) && length > limit) {
      // Reject before the route (and any parser) runs. Chunked bodies without a
      // Content-Length are still bounded by the route-level readers used on
      // credential, annotation, ingest, and agent endpoints.
      return NextResponse.json(
        { error: "Request body too large" },
        { status: 413, headers: { "cache-control": "no-store" } }
      );
    }
  }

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
