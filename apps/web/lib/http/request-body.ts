/**
 * Bounded request-body readers.
 *
 * Next.js route handlers have no default body-size limit. Reading
 * `request.json()` on an attacker-controlled body therefore buffers the whole
 * payload and only then validates it — the failure mode behind
 * GHSA-mrhx-c7xc-m3w5. Every route that accepts a JSON body should use
 * `readJsonBody` so an oversized body is rejected with 413 before any parser
 * (including Zod) sees it.
 *
 * The reader enforces the cap while streaming, so a chunked request without a
 * `Content-Length` header cannot bypass it.
 */

export const DEFAULT_MAX_JSON_BODY_BYTES = 2 * 1024 * 1024;

export type JsonBodyResult =
  | { ok: true; value: unknown }
  | { ok: false; status: 400 | 413; error: string; retryAfter?: number };

function configuredDefault(): number {
  const raw = process.env.MAX_JSON_BODY_BYTES;
  if (!raw) return DEFAULT_MAX_JSON_BODY_BYTES;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 1024 && parsed <= 64 * 1024 * 1024
    ? Math.trunc(parsed)
    : DEFAULT_MAX_JSON_BODY_BYTES;
}

export function maxJsonBodyBytes(): number {
  return configuredDefault();
}

/** Declared-length gate. Cheap, and useful before touching the stream. */
export function declaredBodyTooLarge(request: Request, maxBytes: number): boolean {
  const declared = request.headers.get("content-length");
  if (!declared) return false;
  const length = Number(declared);
  return Number.isFinite(length) && length > maxBytes;
}

export function payloadTooLarge(): Response {
  return Response.json(
    { error: "Request body too large" },
    { status: 413, headers: { "cache-control": "no-store" } }
  );
}

/**
 * Read and parse a JSON body with a hard byte cap. Returns a discriminated
 * result instead of throwing so route handlers keep their normal error shape.
 */
export async function readJsonBody(
  request: Request,
  options: { maxBytes?: number } = {}
): Promise<JsonBodyResult> {
  const maxBytes = options.maxBytes ?? configuredDefault();

  if (declaredBodyTooLarge(request, maxBytes)) {
    return { ok: false, status: 413, error: "Request body too large" };
  }

  const body = request.body;
  if (!body) {
    return { ok: false, status: 400, error: "Request body is required" };
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        // Stop pulling from the socket. The response can be sent immediately;
        // cancelling the reader releases the buffered chunks.
        await reader.cancel().catch(() => undefined);
        return { ok: false, status: 413, error: "Request body too large" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, error: "Request body could not be read" };
  } finally {
    reader.releaseLock();
  }

  if (total === 0) {
    return { ok: false, status: 400, error: "Request body is required" };
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return { ok: true, value: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(merged)) };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON" };
  }
}

/**
 * Cheap guard for `request.formData()` routes. `formData()` normally only sees
 * small fields in this application (login, reset, bootstrap), but a declared
 * multi-megabyte body still costs memory before any field is read.
 */
export function formBodyTooLarge(request: Request, maxBytes = 64 * 1024): boolean {
  return declaredBodyTooLarge(request, maxBytes);
}
