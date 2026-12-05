/**
 * Centralized log redaction.
 *
 * Redaction is applied once, in the logger, before a record reaches any sink.
 * Developers may pass diagnostic metadata freely; passwords, keys, cookies,
 * signed URL query strings, document text and prompts never survive.
 */
import type { LogMetadata } from "./types";

export const REDACTED = "[REDACTED]";

/**
 * Keys whose value is never safe to persist. Matching is case-insensitive and
 * ignores separators, so `apiKey`, `api_key`, `x-api-key` all match.
 */
const SENSITIVE_KEY = new RegExp(
  [
    "pass(word|wd|phrase)?",
    "secret",
    "token",
    "api[-_ ]?key",
    "access[-_ ]?key",
    "private[-_ ]?key",
    "authorization",
    "auth[-_ ]?header",
    "cookie",
    "set[-_ ]?cookie",
    "session",
    "credential",
    "bearer",
    "refresh[-_ ]?token",
    "access[-_ ]?token",
    "signed[-_ ]?url",
    "presigned[-_ ]?url",
    "webhook",
    "prompt",
    "completion",
    "document[-_ ]?text",
    "document[-_ ]?content",
    "text[-_ ]?content",
    "paper[-_ ]?content",
    "quoted[-_ ]?text",
    "body",
    "content",
    "raw[-_ ]?text",
    "email",
    "phone",
    "address"
  ].join("|"),
  "i"
);

const SENSITIVE_VALUE_PATTERNS: readonly [RegExp, string][] = [
  // Authorization / bearer material.
  [/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [REDACTED]"],
  // Common provider token shapes.
  [/\b(sk|rk|ghp|gho|ghu|ghs|github_pat|xoxb|xoxp)-[A-Za-z0-9_-]{8,}/g, "[REDACTED_TOKEN]"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED_AWS_KEY]"],
  // JWT (three base64url segments).
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_JWT]"],
  // Credentials embedded in a URL.
  [/([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/gi, "$1[REDACTED]@"],
  // Signed URL query parameters (S3, GCS, Azure, Vercel Blob, generic).
  [/([?&](?:X-Amz-Signature|X-Amz-Credential|X-Amz-Security-Token|Signature|sig|token|se|sp|sv|sv|spr|skoid|sktid|sk|skt|ske|sks|skv)=)[^&#\s]+/gi, "$1[REDACTED]"],
  // Key=value secrets in free text (error messages).
  [/\b(password|passwd|secret|token|api[-_]?key|authorization)\s*[=:]\s*\S+/gi, "$1=[REDACTED]"]
];

const MAX_DEPTH = 6;
const MAX_KEYS = 50;
const MAX_ARRAY = 25;
const MAX_STRING = 1_000;

export function redactString(value: string): string {
  let output = value;
  for (const [pattern, replacement] of SENSITIVE_VALUE_PATTERNS) {
    output = output.replace(pattern, replacement);
  }
  return output.length > MAX_STRING ? `${output.slice(0, MAX_STRING)}…[truncated]` : output;
}

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY.test(key);
}

function redactValue(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) return value;

  if (typeof value === "string") return redactString(value);
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  if (typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "function" || typeof value === "symbol") return undefined;

  if (value instanceof Date) return value.toISOString();

  if (value instanceof Error) {
    return {
      type: value.name || "Error",
      message: redactString(value.message || "unknown error")
    };
  }

  if (depth >= MAX_DEPTH) return "[MAX_DEPTH]";

  if (Array.isArray(value)) {
    return value
      .slice(0, MAX_ARRAY)
      .map((entry) => redactValue(entry, depth + 1, seen))
      .filter((entry) => entry !== undefined);
  }

  if (typeof value === "object") {
    if (seen.has(value)) return "[CIRCULAR]";
    seen.add(value);
    const source = value as Record<string, unknown>;
    const output: Record<string, unknown> = {};
    let count = 0;
    for (const [key, raw] of Object.entries(source)) {
      if (count >= MAX_KEYS) break;
      if (isSensitiveKey(key)) {
        output[key] = REDACTED;
      } else {
        const safe = redactValue(raw, depth + 1, seen);
        if (safe !== undefined) output[key] = safe;
      }
      count += 1;
    }
    seen.delete(value);
    return output;
  }

  return undefined;
}

/**
 * Return metadata safe to persist. Nested objects are preserved (bounded),
 * unlike the flat Activity/audit sanitizer: operational logs need typed
 * structure, but never credential or content-bearing values.
 */
export function redactMetadata(metadata: unknown): LogMetadata | undefined {
  if (!metadata || typeof metadata !== "object") return undefined;
  const safe = redactValue(metadata, 0, new WeakSet());
  if (!safe || typeof safe !== "object" || Array.isArray(safe)) return undefined;
  const record = safe as LogMetadata;
  return Object.keys(record).length > 0 ? record : undefined;
}
