/**
 * Canonical error classification and serialization.
 *
 * Every interesting failure gets a stable code, a category, a retryability
 * hint and a safe message. Stack traces are included only when explicitly
 * enabled for restricted diagnostics; they are still passed through redaction.
 */
import { redactString } from "./redact";
import type { ErrorCategory, Retryability, SerializedError } from "./types";

const MAX_ERROR_MESSAGE = 500;

const RETRYABLE_CODES = new Set([
  "P1001", // can't reach database server
  "P1002", // database server timed out
  "P1017", // server closed the connection
  "P2024", // pool timeout
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "TIMEOUT",
  "TIMEOUTERROR",
  "UND_ERR_CONNECT_TIMEOUT",
  "429",
  "500",
  "502",
  "503",
  "504"
]);

const AUTHORIZATION_CODES = new Set([
  "WORKSPACE_INACCESSIBLE",
  "WORKSPACE_ARCHIVED",
  "WORKSPACE_DELETED",
  "CONTEXT_NOT_PERMITTED",
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "ACCESS_DENIED"
]);

const VALIDATION_CODES = new Set(["ZODERROR", "VALIDATION_ERROR", "INVALID_URL", "DISALLOWED_SCHEME"]);

const BUSINESS_CODES = new Set([
  "P2002", // unique constraint (often an expected idempotency/dedupe outcome)
  "P2003", // FK constraint
  "P2025", // record not found
  "NOT_FOUND",
  "CONFLICT",
  "INVALID_STATE"
]);

function readCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  if (typeof code === "string" && code.length > 0 && code.length <= 80) return code;
  if (typeof code === "number") return String(code);
  return undefined;
}

function readName(error: unknown): string {
  if (error instanceof Error && error.name) return error.name;
  if (typeof error === "object" && error !== null) {
    const name = (error as { name?: unknown }).name;
    if (typeof name === "string" && name.length > 0) return name;
  }
  return "Error";
}

function normalizeCode(code: string): string {
  return code
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toUpperCase()
    .slice(0, 80) || "UNKNOWN_ERROR";
}

export function classifyError(error: unknown): ErrorCategory {
  const code = readCode(error);
  const normalized = code ? normalizeCode(code) : "";
  const name = readName(error).toLowerCase();
  const message = error instanceof Error ? error.message : "";

  if (code && AUTHORIZATION_CODES.has(normalized)) return "AUTHORIZATION";
  if (name.includes("workspacecontext") || name.includes("authorization")) return "AUTHORIZATION";
  if (code && VALIDATION_CODES.has(normalized)) return "VALIDATION";
  if (name.includes("zod") || /validation|invalid (body|input|json)/i.test(message)) return "VALIDATION";
  if (code && BUSINESS_CODES.has(normalized)) return "BUSINESS";
  if (code && /^P\d{4}$/.test(code) && !RETRYABLE_CODES.has(code)) return "INFRASTRUCTURE";
  if (name.includes("llm") || /provider|upstream|gateway|rate limit|quota|openai|anthropic/i.test(message)) {
    return "EXTERNAL_PROVIDER";
  }
  if (name.includes("safefetch")) return "EXTERNAL_PROVIDER";
  if (normalized.includes("STORAGE")) return "INFRASTRUCTURE";
  if (
    name.includes("storage") ||
    name.includes("timeout") ||
    /database|prisma|econn|enotfound|socket|network|s3|bucket|blob/i.test(message)
  ) {
    return "INFRASTRUCTURE";
  }
  if (code && RETRYABLE_CODES.has(normalized)) return "INFRASTRUCTURE";
  return "UNEXPECTED";
}

export function classifyRetryability(error: unknown, category: ErrorCategory): Retryability {
  const code = readCode(error);
  if (code && RETRYABLE_CODES.has(code)) return "RETRYABLE";
  if (code && RETRYABLE_CODES.has(normalizeCode(code))) return "RETRYABLE";
  if (category === "VALIDATION" || category === "AUTHORIZATION" || category === "BUSINESS") return "NONE";
  if (category === "EXTERNAL_PROVIDER" || category === "INFRASTRUCTURE") return "UNKNOWN";
  return "UNKNOWN";
}

export function safeErrorMessage(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "unknown error";
  const redacted = redactString(raw || "unknown error");
  return redacted.length > MAX_ERROR_MESSAGE ? `${redacted.slice(0, MAX_ERROR_MESSAGE)}…[truncated]` : redacted;
}

function readCause(error: unknown): unknown {
  if (typeof error === "object" && error !== null && "cause" in error) {
    return (error as { cause?: unknown }).cause;
  }
  return undefined;
}

export function serializeError(
  error: unknown,
  options: { includeStack?: boolean } = {}
): SerializedError {
  const code = readCode(error);
  const type = readName(error);
  const category = classifyError(error);
  const normalizedCode = code ? normalizeCode(code) : normalizeCode(type);

  const serialized: SerializedError = {
    code: normalizedCode || "UNKNOWN_ERROR",
    type,
    category,
    message: safeErrorMessage(error),
    retryable: classifyRetryability(error, category)
  };

  if (options.includeStack && error instanceof Error && error.stack) {
    serialized.stack = redactString(error.stack);
  }

  const cause = readCause(error);
  if (cause !== undefined && cause !== error && cause !== null) {
    const causeCode = readCode(cause);
    // Avoid pathological chains; one level of cause is enough for diagnosis.
    serialized.cause = {
      code: causeCode ? normalizeCode(causeCode) : normalizeCode(readName(cause)),
      type: readName(cause),
      category: classifyError(cause),
      message: safeErrorMessage(cause),
      retryable: classifyRetryability(cause, classifyError(cause))
    };
  }

  return serialized;
}

/** Stable, human-safe classification for a failed operation. */
export function outcomeForError(error: unknown): "FAILURE" | "DENIED" {
  return classifyError(error) === "AUTHORIZATION" ? "DENIED" : "FAILURE";
}
