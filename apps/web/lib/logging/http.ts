/**
 * HTTP API instrumentation. Wrapping a route handler creates one correlated
 * async scope, emits request start/completion/failure records and returns the
 * request/trace ids to the caller. It never changes the handler's response
 * semantics and never logs request bodies or authentication headers.
 */
import { readLogConfig } from "./config";
import { requestContextFromHeaders, runWithLogContext } from "./context";
import { formatTraceParent } from "./ids";
import { createLogger } from "./logger";
import { LOG_EVENTS } from "./types";
import { incrementCounter } from "@/lib/observability/counters";

const log = createLogger({ category: "HTTP_API", subsystem: "API" });

export type RouteHandler<Context = unknown> = (
  request: Request,
  context: Context
) => Promise<Response> | Response;

export type RequestLoggingOptions = {
  /** Stable route template, e.g. "/api/papers/[paperId]/analyze". */
  route?: string;
  operation?: string;
  /** Log the start record at INFO. Disable for very high-volume probes. */
  logStart?: boolean;
};

function isNextInternalControlFlow(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const digest = (error as { digest?: unknown }).digest;
  return typeof digest === "string" && (digest.startsWith("NEXT_REDIRECT") || digest === "NEXT_NOT_FOUND");
}

function withCorrelationHeaders(response: Response, requestId: string, traceId: string, spanId: string): Response {
  const apply = (headers: Headers) => {
    headers.set("x-request-id", requestId);
    headers.set("x-trace-id", traceId);
    headers.set("traceparent", formatTraceParent(traceId, spanId));
  };

  try {
    apply(response.headers);
    return response;
  } catch {
    // Some platform responses expose immutable headers; clone with the same
    // body/status so correlation is still visible to the caller.
    const cloned = new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: new Headers(response.headers)
    });
    apply(cloned.headers);
    return cloned;
  }
}

/**
 * Overloaded so Next.js sees a handler with a required route context while
 * simple tests can still call it with only a Request.
 */
export type LoggedRouteHandler<Context> = {
  (request: Request, context: Context): Promise<Response>;
  (request: Request): Promise<Response>;
};

export function withRequestLogging<Context = unknown>(
  handler: RouteHandler<Context>,
  options: RequestLoggingOptions = {}
): LoggedRouteHandler<Context> {
  const wrapped = async (request: Request, context?: Context): Promise<Response> => {
    const route = options.route ?? new URL(request.url).pathname;
    const requestContext = requestContextFromHeaders(request.headers, {
      ...(options.operation ? { operation: options.operation } : { operation: `${request.method} ${route}` })
    });

    return runWithLogContext(requestContext, async () => {
      const startedAt = Date.now();
      if (options.logStart !== false) {
        log.info(LOG_EVENTS.HTTP_REQUEST_STARTED, {
          message: "HTTP request started",
          metadata: {
            method: request.method,
            route,
            contentLength: request.headers.get("content-length") ?? undefined
          }
        });
      }

      try {
        const response = await handler(request, context as Context);
        const durationMs = Date.now() - startedAt;
        incrementCounter("http_requests_total");
        if (response.status >= 500) incrementCounter("http_5xx_total");
        else if (response.status >= 400) incrementCounter("http_4xx_total");
        const level = response.status >= 500 ? "ERROR" : response.status >= 400 ? "WARN" : "INFO";
        log.log({
          event: LOG_EVENTS.HTTP_REQUEST_COMPLETED,
          level,
          message: "HTTP request completed",
          outcome: response.status >= 500 ? "FAILURE" : response.status >= 400 ? "DENIED" : "SUCCESS",
          durationMs,
          metadata: { method: request.method, route, status: response.status }
        });
        if (durationMs >= readLogConfig().slowRequestMs) {
          log.warn(LOG_EVENTS.PERFORMANCE_SLOW_OPERATION, {
            message: "Slow HTTP request",
            durationMs,
            category: "PERFORMANCE_AND_HEALTH",
            metadata: { method: request.method, route, status: response.status }
          });
        }
        return withCorrelationHeaders(
          response,
          requestContext.requestId ?? "",
          requestContext.traceId ?? "",
          requestContext.spanId ?? ""
        );
      } catch (error) {
        if (isNextInternalControlFlow(error)) {
          // redirect()/notFound() are control flow, not failures, but they are
          // still requests an operator needs to see in the total.
          incrementCounter("http_requests_total");
          throw error;
        }
        incrementCounter("http_requests_total");
        incrementCounter("http_5xx_total");
        log.error(LOG_EVENTS.HTTP_REQUEST_FAILED, {
          message: "HTTP request failed with an unexpected exception",
          durationMs: Date.now() - startedAt,
          error,
          metadata: { method: request.method, route }
        });
        throw error;
      }
    });
  };
  return wrapped as LoggedRouteHandler<Context>;
}

export const withApiLogging = withRequestLogging;
