/**
 * Route-specific request-body limits shared by the edge proxy (declared-size
 * early rejection) and the route-level streaming readers (actual consumed
 * bytes). Keeping the numbers in one module prevents the proxy and a route
 * from disagreeing about whether a legitimate request is too large.
 *
 * Every limit is a byte count for the entire HTTP request body, including
 * multipart boundaries and headers for upload routes.
 */

export const DEFAULT_MAX_JSON_BODY_BYTES = 2 * 1024 * 1024;
export const PROFILE_JSON_MAX_BYTES = 16 * 1024;
export const AUTH_SIGNUP_JSON_MAX_BYTES = 16 * 1024;
export const AUTH_VERIFY_EMAIL_JSON_MAX_BYTES = 8 * 1024;
export const INGEST_JSON_MAX_BYTES = 4 * 1024 * 1024;
export const ANNOTATION_JSON_MAX_BYTES = 1024 * 1024;
export const AGENT_LLM_MAX_BYTES = 1024 * 1024;
export const AGENT_TOOL_MAX_BYTES = 256 * 1024;

export const AUTH_FORM_MAX_BYTES = 16 * 1024;
export const SMALL_FORM_MAX_BYTES = 64 * 1024;
export const WEBHOOK_TEXT_MAX_BYTES = 64 * 1024;

/**
 * Multipart framing (boundary, part headers, form fields) sits on top of the
 * PDF bytes themselves. 1 MiB is far above the framing for the small field set
 * these routes accept while still keeping the body cap bounded.
 */
export const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;

export const DEFAULT_MAX_PDF_UPLOAD_MB = 50;

/** Parse the MAX_JSON_BODY_BYTES environment value with the documented bounds. */
export function maxJsonBodyBytesFromEnv(raw: string | undefined): number {
  if (!raw) return DEFAULT_MAX_JSON_BODY_BYTES;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 1024 && parsed <= 64 * 1024 * 1024
    ? Math.trunc(parsed)
    : DEFAULT_MAX_JSON_BODY_BYTES;
}

/**
 * Parse a Content-Length header safely. Returns `{ ok: true, value: null }`
 * when absent, `{ ok: true, value }` for a single non-negative safe integer,
 * and `{ ok: false }` for malformed/multiple/negative/fractional values.
 */
export function parseContentLengthHeader(
  value: string | null
): { ok: true; value: number | null } | { ok: false } {
  if (value === null) return { ok: true, value: null };
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return { ok: false };
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 0) return { ok: false };
  return { ok: true, value: parsed };
}

export function maxPdfUploadBytes(maxPdfUploadMb: number): number {
  const safeMb =
    Number.isFinite(maxPdfUploadMb) && maxPdfUploadMb > 0
      ? Math.trunc(maxPdfUploadMb)
      : DEFAULT_MAX_PDF_UPLOAD_MB;
  return safeMb * 1024 * 1024 + MULTIPART_OVERHEAD_BYTES;
}

/**
 * Edge-safe variant for `proxy.ts`: the proxy cannot call the validated
 * `getEnv()`, so it parses the same environment value with the same default
 * and falls back to the documented default on anything malformed.
 */
export function maxPdfUploadBytesFromEnv(raw: string | undefined): number {
  if (!raw) return maxPdfUploadBytes(DEFAULT_MAX_PDF_UPLOAD_MB);
  const parsed = Number(raw);
  return maxPdfUploadBytes(
    Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_MAX_PDF_UPLOAD_MB
  );
}
