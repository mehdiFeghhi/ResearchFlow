/**
 * Bounded request-body readers.
 *
 * Next.js route handlers have no default body-size limit. Reading
 * `request.json()` on an attacker-controlled body therefore buffers the whole
 * payload and only then validates it — the failure mode behind
 * GHSA-mrhx-c7xc-m3w5. Every route that accepts a JSON, form or text body must
 * use these readers so an oversized body is rejected with HTTP 413 before any
 * parser (including Zod or multipart parsing) sees it.
 *
 * Limits are enforced against actual bytes consumed while streaming, so a
 * chunked request without a `Content-Length` header cannot bypass them. A
 * declared `Content-Length` is still checked first to reject early without
 * touching the stream. Reading stops as soon as the configured limit is
 * exceeded and the underlying reader is cancelled so the rest of the body is
 * never buffered. Waiting for that cancellation is bounded (CANCEL_TIMEOUT_MS)
 * so a stalled underlying cancel() cannot delay the 413 response indefinitely.
 */

import {
  DEFAULT_MAX_JSON_BODY_BYTES,
  SMALL_FORM_MAX_BYTES,
  maxJsonBodyBytesFromEnv,
  parseContentLengthHeader
} from "./body-limits";

export { DEFAULT_MAX_JSON_BODY_BYTES };
export { parseContentLengthHeader } from "./body-limits";

export type BodyReadFailure = {
  ok: false;
  status: 400 | 413;
  error: string;
};

export type JsonBodyResult = { ok: true; value: unknown } | BodyReadFailure;
export type TextBodyResult = { ok: true; value: string } | BodyReadFailure;
export type FormDataBodyResult = { ok: true; value: FormData } | BodyReadFailure;

export class BodyTooLargeError extends Error {
  constructor() {
    super("Request body too large");
    this.name = "BodyTooLargeError";
  }
}

/**
 * Upper bound on how long a bounded reader waits for the source stream's
 * `cancel()` promise before returning 413 / erroring the bounded stream.
 * Normal Next/undici streams cancel immediately; this prevents a stalled
 * underlying cancel() from delaying an oversized-request response forever.
 */
export const CANCEL_TIMEOUT_MS = 100;

/**
 * Request cancellation and wait at most `timeoutMs` for it to settle. The
 * cancel promise's rejection is always handled so a late failure cannot become
 * an unhandled rejection; the timer is cleared when cancellation settles.
 */
function cancelReaderWithTimeout(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  reason?: unknown,
  timeoutMs = CANCEL_TIMEOUT_MS
): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    try {
      reader.cancel(reason).then(finish, finish);
    } catch {
      finish();
    }
  });
}

function configuredDefault(): number {
  return maxJsonBodyBytesFromEnv(process.env.MAX_JSON_BODY_BYTES);
}

export function maxJsonBodyBytes(): number {
  return configuredDefault();
}

/**
 * Parse the declared Content-Length safely.
 *
 * Returns:
 * - `null` when the header is absent (chunked/streaming bodies are normal)
 * - `{ ok: true, value }` for a single non-negative integer
 * - `{ ok: false }` for malformed values (negative, fractional, comma-joined,
 *   non-numeric, or beyond safe integer precision)
 */
export function parseContentLength(
  request: Request
): { ok: true; value: number | null } | { ok: false } {
  return parseContentLengthHeader(request.headers.get("content-length"));
}

/** True only when a valid declared Content-Length exceeds the limit. */
export function declaredBodyTooLarge(request: Request, maxBytes: number): boolean {
  const parsed = parseContentLength(request);
  return parsed.ok && parsed.value !== null && parsed.value > maxBytes;
}

/**
 * Cheap declared-length gate returning the exact response to send, or null
 * when the body may proceed to streaming checks.
 */
export function declaredBodyError(request: Request, maxBytes: number): BodyReadFailure | null {
  const parsed = parseContentLength(request);
  if (!parsed.ok) {
    return { ok: false, status: 400, error: "Invalid Content-Length header" };
  }
  if (parsed.value !== null && parsed.value > maxBytes) {
    return { ok: false, status: 413, error: "Request body too large" };
  }
  return null;
}

export function payloadTooLarge(): Response {
  return Response.json(
    { error: "Request body too large" },
    { status: 413, headers: { "cache-control": "no-store" } }
  );
}

export function bodyErrorResponse(result: BodyReadFailure): Response {
  return Response.json(
    { error: result.error },
    { status: result.status, headers: { "cache-control": "no-store" } }
  );
}

/**
 * Read the request stream up to `maxBytes`. Stops reading and cancels the
 * underlying stream on the first chunk that would cross the limit, so an
 * oversized body is never fully buffered.
 */
async function readBoundedBytes(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; bytes: Uint8Array } | BodyReadFailure> {
  const declaredError = declaredBodyError(request, maxBytes);
  if (declaredError) return declaredError;

  const body = request.body;
  if (!body) {
    return { ok: true, bytes: new Uint8Array(0) };
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      if (total + value.byteLength > maxBytes) {
        // Stop pulling from the socket immediately. The response can be sent
        // without waiting for the rest of an oversized/chunked body; a stalled
        // cancel() is bounded so it cannot delay the 413 indefinitely.
        await cancelReaderWithTimeout(reader);
        return { ok: false, status: 413, error: "Request body too large" };
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } catch {
    return { ok: false, status: 400, error: "Request body could not be read" };
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // The reader may already be released after cancellation.
    }
  }

  if (total === 0) {
    return { ok: true, bytes: new Uint8Array(0) };
  }
  if (chunks.length === 1) {
    return { ok: true, bytes: chunks[0]! };
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes: merged };
}

/**
 * Read and parse a JSON body with a hard byte cap. Returns a discriminated
 * result instead of throwing so route handlers keep their normal error shape.
 */
export async function readJsonBody(
  request: Request,
  options: { maxBytes?: number; allowEmpty?: boolean } = {}
): Promise<JsonBodyResult> {
  const maxBytes = options.maxBytes ?? configuredDefault();
  const read = await readBoundedBytes(request, maxBytes);
  if (!read.ok) return read;
  if (read.bytes.byteLength === 0) {
    if (options.allowEmpty) {
      return { ok: true, value: undefined };
    }
    return { ok: false, status: 400, error: "Request body is required" };
  }
  try {
    return {
      ok: true,
      value: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(read.bytes))
    };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON" };
  }
}

/** Read a UTF-8 text body with a hard byte cap. */
export async function readTextBody(
  request: Request,
  options: { maxBytes?: number } = {}
): Promise<TextBodyResult> {
  const maxBytes = options.maxBytes ?? configuredDefault();
  const read = await readBoundedBytes(request, maxBytes);
  if (!read.ok) return read;
  if (read.bytes.byteLength === 0) {
    return { ok: false, status: 400, error: "Request body is required" };
  }
  try {
    return {
      ok: true,
      value: new TextDecoder("utf-8", { fatal: true }).decode(read.bytes)
    };
  } catch {
    return { ok: false, status: 400, error: "Invalid UTF-8 body" };
  }
}

/**
 * Read and parse `multipart/form-data` or `application/x-www-form-urlencoded`
 * with a hard cap enforced while the request stream is consumed.
 *
 * The request stream is piped through a byte-counting ReadableStream instead
 * of being copied into a second buffer: `Response.formData()` reads from the
 * bounded stream and the source reader is cancelled as soon as a chunk would
 * exceed the limit. This preserves normal multipart/JSON semantics and stops
 * oversized uploads before the multipart parser buffers the rest.
 */
export async function readFormDataBody(
  request: Request,
  options: { maxBytes?: number } = {}
): Promise<FormDataBodyResult> {
  const maxBytes = options.maxBytes ?? SMALL_FORM_MAX_BYTES;
  const declaredError = declaredBodyError(request, maxBytes);
  if (declaredError) return declaredError;

  const contentType = request.headers.get("content-type");
  if (!contentType) {
    return { ok: false, status: 400, error: "Invalid form data" };
  }
  const body = request.body;
  if (!body) {
    return { ok: false, status: 400, error: "Request body is required" };
  }

  const source = body.getReader();
  let total = 0;
  let exceeded = false;
  let sourceClosed = false;

  const bounded = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        for (;;) {
          const { done, value } = await source.read();
          if (done) {
            sourceClosed = true;
            controller.close();
            return;
          }
          if (!value || value.byteLength === 0) continue;
          if (total + value.byteLength > maxBytes) {
            exceeded = true;
            await cancelReaderWithTimeout(source);
            controller.error(new BodyTooLargeError());
            return;
          }
          total += value.byteLength;
          controller.enqueue(value);
          return;
        }
      } catch (error) {
        controller.error(error);
      }
    },
    async cancel(reason) {
      if (!sourceClosed) {
        await cancelReaderWithTimeout(source, reason);
      }
    }
  });

  try {
    const formData = await new Response(bounded, {
      headers: { "content-type": contentType }
    }).formData();
    return { ok: true, value: formData };
  } catch (error) {
    if (exceeded || error instanceof BodyTooLargeError) {
      return { ok: false, status: 413, error: "Request body too large" };
    }
    return { ok: false, status: 400, error: "Invalid form data" };
  } finally {
    try {
      source.releaseLock();
    } catch {
      // Lock is already released when the stream finished or was cancelled.
    }
  }
}

/**
 * Backwards-compatible cheap guard for callers that only inspect the declared
 * length. New code should use the bounded readers above.
 */
export function formBodyTooLarge(request: Request, maxBytes = SMALL_FORM_MAX_BYTES): boolean {
  return declaredBodyTooLarge(request, maxBytes);
}
