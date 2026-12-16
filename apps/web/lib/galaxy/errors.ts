/**
 * Safe, classified scholarly provider errors. Messages never contain
 * credentials, raw upstream bodies or stack traces.
 */

export type ScholarlyErrorCode =
  | "DISABLED"
  | "NOT_CONFIGURED"
  | "LICENSE_NOT_ACKNOWLEDGED"
  | "CREDENTIAL_UNAVAILABLE"
  | "AUTH"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "NETWORK"
  | "UPSTREAM"
  | "NOT_FOUND"
  | "INVALID_RESPONSE"
  | "BAD_REQUEST"
  | "CANCELLED";

export class ScholarlyProviderError extends Error {
  readonly code: ScholarlyErrorCode;
  readonly provider: string;
  readonly status?: number;
  readonly retryAfterMs?: number;

  constructor(
    code: ScholarlyErrorCode,
    message: string,
    options: { provider?: string; status?: number; retryAfterMs?: number } = {}
  ) {
    super(message);
    this.name = "ScholarlyProviderError";
    this.code = code;
    this.provider = options.provider ?? "unknown";
    if (options.status !== undefined) this.status = options.status;
    if (options.retryAfterMs !== undefined) this.retryAfterMs = options.retryAfterMs;
  }
}

export function isScholarlyProviderError(error: unknown): error is ScholarlyProviderError {
  return error instanceof ScholarlyProviderError;
}

export function providerErrorCode(error: unknown): ScholarlyErrorCode {
  return isScholarlyProviderError(error) ? error.code : "UPSTREAM";
}

export function toSafeProviderError(
  error: unknown,
  provider: string = "unknown"
): ScholarlyProviderError {
  if (isScholarlyProviderError(error)) return error;
  return new ScholarlyProviderError("UPSTREAM", "Scholarly provider request failed.", { provider });
}
