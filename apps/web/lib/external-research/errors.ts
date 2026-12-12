/**
 * Typed, sanitized errors for the external search service.
 *
 * A caller receives a stable machine code and a short generic message. It must
 * never receive an upstream response body, a resolver detail, a stack trace, a
 * token or an internal URL. The optional `detail` is for server-side logs only
 * and is not serialized by `toErrorBody`.
 */

export type ExternalSearchErrorCode =
  | "invalid_request"
  | "unauthorized"
  | "rate_limited"
  | "busy"
  | "provider_unavailable"
  | "provider_timeout"
  | "invalid_upstream_response"
  | "blocked_url"
  | "redirect_blocked"
  | "unsupported_content"
  | "too_large"
  | "cancelled"
  | "internal_error";

const RETRYABLE: ReadonlySet<ExternalSearchErrorCode> = new Set([
  "rate_limited",
  "busy",
  "provider_unavailable",
  "provider_timeout",
  "internal_error"
]);

const STATUS: Record<ExternalSearchErrorCode, number> = {
  invalid_request: 400,
  unauthorized: 401,
  rate_limited: 429,
  busy: 429,
  provider_unavailable: 502,
  provider_timeout: 504,
  invalid_upstream_response: 502,
  blocked_url: 403,
  redirect_blocked: 403,
  unsupported_content: 415,
  too_large: 413,
  cancelled: 408,
  internal_error: 500
};

const SAFE_MESSAGE: Record<ExternalSearchErrorCode, string> = {
  invalid_request: "The request is invalid.",
  unauthorized: "A valid internal service credential is required.",
  rate_limited: "The external search service is rate limited.",
  busy: "The external search service is at capacity.",
  provider_unavailable: "The search provider is unavailable.",
  provider_timeout: "The search provider timed out.",
  invalid_upstream_response: "The search provider returned an unusable response.",
  blocked_url: "The destination is not permitted.",
  redirect_blocked: "The destination redirected to a location that is not permitted.",
  unsupported_content: "The destination content type is not supported.",
  too_large: "The destination response exceeds the configured limit.",
  cancelled: "The request was cancelled.",
  internal_error: "The external search service failed."
};

export class ExternalSearchError extends Error {
  readonly code: ExternalSearchErrorCode;
  readonly status: number;
  readonly retryable: boolean;
  /** Server-side diagnostic only; never serialized to a client. */
  readonly detail: string | undefined;

  constructor(code: ExternalSearchErrorCode, detail?: string) {
    super(SAFE_MESSAGE[code]);
    this.name = "ExternalSearchError";
    this.code = code;
    this.status = STATUS[code];
    this.retryable = RETRYABLE.has(code);
    this.detail = detail;
  }
}

export function isExternalSearchError(value: unknown): value is ExternalSearchError {
  return value instanceof ExternalSearchError;
}

export function externalServiceErrorBody(
  error: ExternalSearchError,
  requestId: string
): {
  error: { code: ExternalSearchErrorCode; message: string; requestId: string; retryable: boolean };
} {
  return {
    error: {
      code: error.code,
      message: SAFE_MESSAGE[error.code],
      requestId,
      retryable: error.retryable
    }
  };
}

/** Map an aborted operation to the stable cancellation code. */
export function asExternalSearchError(error: unknown): ExternalSearchError {
  if (error instanceof ExternalSearchError) return error;
  if (error instanceof Error && error.name === "AbortError") {
    return new ExternalSearchError("cancelled", "operation aborted");
  }
  return new ExternalSearchError("internal_error", "unexpected service failure");
}
