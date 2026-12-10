/**
 * M4 — opaque, signed cursor for fused Retrieval V2 pagination.
 *
 * The cursor is a keyset position in the *final fused ordering*, not an offset
 * into either retrieval channel. It contains only the last returned item's
 * deterministic sort key plus a fingerprint of the request it belongs to.
 *
 * Security properties:
 *   - HMAC-SHA256 signed with `AUTH_SECRET` (a process-local ephemeral secret is
 *     used only when no configured secret exists, so unit tests and local tools
 *     still work; production always has `AUTH_SECRET`);
 *   - the binding fingerprint covers Workspace, viewer, scope, query and
 *     filters, so a cursor cannot be replayed by another user or scope;
 *   - malformed, tampered or stale-version cursors fail with a uniform
 *     `INVALID_CURSOR` error;
 *   - the cursor carries no authorization decision. Every page is revalidated
 *     against canonical PostgreSQL.
 *
 * The cursor is deliberately stateless. It does not expire by time; it is
 * invalidated by a changed request binding, by `AUTH_SECRET` rotation, and by
 * data changes that move the keyset (documented in the M4 contract).
 */

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  RETRIEVAL_V2_CURSOR_VERSION,
  RETRIEVAL_V2_DENSE_VALIDATED_DEPTH,
  RETRIEVAL_V2_LEXICAL_DEPTH,
  RETRIEVAL_V2_MAX_CURSOR_LENGTH,
  RETRIEVAL_V2_RRF_K,
  RetrievalV2Error,
  type RetrievalV2Filters,
  type RetrievalV2Scope
} from "./types";

export type RetrievalCursorKey = {
  score: number;
  paperId: string;
  pageNumber: number;
  ord: number;
  chunkId: string;
};

export type RetrievalCursorBinding = {
  workspaceId: string;
  viewerId: string;
  scope: RetrievalV2Scope;
  scopeId: string | null;
  query: string;
  filters?: RetrievalV2Filters;
};

type CursorEnvelope = {
  v: number;
  b: string;
  k: {
    s: number;
    p: string;
    pg: number;
    o: number;
    c: string;
  };
};

let fallbackSecret: string | null = null;

/**
 * Resolve the signing secret. `AUTH_SECRET` is already required by the
 * application environment. The ephemeral fallback exists so pure unit tests and
 * local tooling do not need a configured environment; it is never used when a
 * configured secret is present.
 */
export function resolveCursorSecret(): string {
  const configured = process.env.AUTH_SECRET;
  if (typeof configured === "string" && configured.length >= 16) return configured;
  if (!fallbackSecret) fallbackSecret = randomBytes(32).toString("base64url");
  return fallbackSecret;
}

function stableFilters(filters: RetrievalV2Filters | undefined): {
  paperIds: string[];
  pageRange: { from: number; to: number } | null;
  blockKinds: string[];
} {
  const paperIds = [...new Set((filters?.paperIds ?? []).map((id) => id.trim()))]
    .filter((id) => id.length > 0)
    .sort();
  const blockKinds = [...new Set(filters?.blockKinds ?? [])].sort();
  return {
    paperIds,
    pageRange: filters?.pageRange
      ? { from: filters.pageRange.from, to: filters.pageRange.to }
      : null,
    blockKinds
  };
}

/**
 * Stable fingerprint of everything that makes a cursor non-transferable.
 * The shape is explicit and key-ordered so it does not depend on object
 * insertion order or locale.
 */
export function retrievalRequestBindingFingerprint(binding: RetrievalCursorBinding): string {
  const payload = JSON.stringify({
    v: RETRIEVAL_V2_CURSOR_VERSION,
    sort: 1,
    scoring: {
      rrfK: RETRIEVAL_V2_RRF_K,
      lexicalDepth: RETRIEVAL_V2_LEXICAL_DEPTH,
      denseDepth: RETRIEVAL_V2_DENSE_VALIDATED_DEPTH
    },
    workspaceId: binding.workspaceId,
    viewerId: binding.viewerId,
    scope: binding.scope,
    scopeId: binding.scopeId ?? null,
    query: binding.query,
    filters: stableFilters(binding.filters)
  });
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

function sign(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body, "utf8").digest("base64url");
}

function invalidCursor(): never {
  // Uniform message: callers must not learn whether the failure was a bad
  // signature, a different scope, or a different query.
  throw new RetrievalV2Error("INVALID_CURSOR", "Invalid retrieval cursor.", 400);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

export function encodeRetrievalCursor(
  key: RetrievalCursorKey,
  binding: RetrievalCursorBinding,
  secret: string = resolveCursorSecret()
): string {
  const envelope: CursorEnvelope = {
    v: RETRIEVAL_V2_CURSOR_VERSION,
    b: retrievalRequestBindingFingerprint(binding),
    k: {
      s: key.score,
      p: key.paperId,
      pg: key.pageNumber,
      o: key.ord,
      c: key.chunkId
    }
  };
  const body = Buffer.from(JSON.stringify(envelope), "utf8").toString("base64url");
  return `${body}.${sign(body, secret)}`;
}

/**
 * Decode and verify a cursor. Throws `RetrievalV2Error("INVALID_CURSOR", 400)`
 * for any malformed, tampered, wrong-version or wrong-binding value.
 */
export function decodeRetrievalCursor(
  cursor: string,
  binding: RetrievalCursorBinding,
  secret: string = resolveCursorSecret()
): RetrievalCursorKey {
  if (typeof cursor !== "string" || cursor.length === 0 || cursor.length > RETRIEVAL_V2_MAX_CURSOR_LENGTH) {
    invalidCursor();
  }
  const parts = cursor.split(".");
  if (parts.length !== 2) invalidCursor();
  const [body, signature] = parts as [string, string];
  if (body.length === 0 || signature.length === 0) invalidCursor();

  const expected = sign(body, secret);
  const actualBuffer = Buffer.from(signature, "utf8");
  const expectedBuffer = Buffer.from(expected, "utf8");
  if (
    actualBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(actualBuffer, expectedBuffer)
  ) {
    invalidCursor();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    invalidCursor();
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) invalidCursor();

  const envelope = parsed as Record<string, unknown>;
  if (envelope.v !== RETRIEVAL_V2_CURSOR_VERSION) invalidCursor();
  if (envelope.b !== retrievalRequestBindingFingerprint(binding)) invalidCursor();

  const rawKey = envelope.k;
  if (!rawKey || typeof rawKey !== "object" || Array.isArray(rawKey)) invalidCursor();
  const key = rawKey as Record<string, unknown>;
  if (
    !isFiniteNumber(key.s) ||
    !isNonEmptyString(key.p) ||
    !isNonNegativeInteger(key.pg) ||
    !isNonNegativeInteger(key.o) ||
    !isNonEmptyString(key.c)
  ) {
    invalidCursor();
  }

  return {
    score: key.s,
    paperId: key.p,
    pageNumber: key.pg,
    ord: key.o,
    chunkId: key.c
  };
}
