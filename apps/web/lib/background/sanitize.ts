/**
 * P1-T05 — defensive sanitizers for task payload metadata and error text.
 * Activity rows and task error columns are displayed through APIs, so they
 * must never carry API keys, document bodies, cookies, webhook URLs or stacks.
 */
const SENSITIVE_KEY = /(api[-_ ]?key|token|secret|password|authorization|cookie|bearer|credential|webhook|private[-_ ]?key)/i;
const MAX_KEYS = 20;
const MAX_STRING = 200;
const MAX_JSON_BYTES = 4096;

type SafeValue = string | number | boolean | null;

/** Keep only a small flat set of scalar metadata under non-sensitive keys. */
export function sanitizeMetadata(value: unknown): Record<string, SafeValue> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const result: Record<string, SafeValue> = {};
  let count = 0;
  for (const [key, raw] of Object.entries(value)) {
    if (count >= MAX_KEYS) break;
    if (SENSITIVE_KEY.test(key)) continue;
    let safe: SafeValue;
    if (typeof raw === "string") safe = raw.slice(0, MAX_STRING);
    else if (typeof raw === "number" && Number.isFinite(raw)) safe = raw;
    else if (typeof raw === "boolean") safe = raw;
    else if (raw === null) safe = null;
    else continue; // no nested objects/arrays: they could hide key material
    result[key] = safe;
    count += 1;
  }
  // Final byte cap: drop trailing keys until the JSON is small enough.
  while (Object.keys(result).length > 0 && JSON.stringify(result).length > MAX_JSON_BYTES) {
    delete result[Object.keys(result).at(-1)!];
  }
  return Object.keys(result).length > 0 ? result : null;
}

/** Turn an unknown error into a short, redacted message safe to persist/return. */
export function sanitizeError(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "unknown error";
  return raw
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/:\/\/[^/@\s]+@/g, "://[redacted]@")
    .replace(/\b(sk|ghp|gho|github_pat)-[A-Za-z0-9_-]{6,}/g, "[redacted-token]")
    .replace(/(api[-_ ]?key|token|secret|password)\s*[=:]\s*\S+/gi, "$1=[redacted]")
    .slice(0, MAX_STRING);
}
