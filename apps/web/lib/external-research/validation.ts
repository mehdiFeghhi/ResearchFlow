/**
 * Server-side validation for the external search contract.
 *
 * Clients may not pass arbitrary SearXNG parameters. Only the fields declared
 * here are accepted, every value is bounded, unknown fields are rejected, and
 * `safeSearch: false` is not permitted. The model never supplies a trusted
 * identity or a trusted destination through this interface.
 */

import { ExternalSearchError } from "./errors";
import {
  EXTERNAL_SEARCH_CATEGORIES,
  EXTERNAL_SEARCH_DEFAULTS,
  type ExternalSearchCategory
} from "./types";

export type ExternalSearchLimits = {
  readonly maxResults: number;
  readonly searchTimeoutMs: number;
  readonly fetchTimeoutMs: number;
  readonly fetchMaxBytes: number;
};

export type NormalizedSearchRequest = {
  readonly requestId: string | undefined;
  readonly query: string;
  readonly language: string;
  readonly category: ExternalSearchCategory;
  readonly maxResults: number;
  readonly safeSearch: true;
  readonly timeoutMs: number;
};

export type NormalizedFetchRequest = {
  readonly requestId: string | undefined;
  readonly url: string;
  readonly maxBytes: number;
  readonly timeoutMs: number;
};

const REQUEST_ID = /^[A-Za-z0-9._:-]{1,64}$/;
const LANGUAGE = /^(?:auto|all|[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?)$/;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

function invalid(message: string): never {
  throw new ExternalSearchError("invalid_request", message);
}

function plainObject(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    invalid("request body must be a JSON object");
  }
  return value as Record<string, unknown>;
}

function assertOnlyKeys(body: Record<string, unknown>, allowed: readonly string[]): void {
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) invalid(`unsupported field: ${key}`);
  }
}

function optionalInteger(
  value: unknown,
  field: string,
  minimum: number,
  maximum: number
): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value)) {
    invalid(`${field} must be an integer`);
  }
  if (value < minimum || value > maximum) {
    invalid(`${field} must be between ${minimum} and ${maximum}`);
  }
  return value;
}

function optionalRequestId(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !REQUEST_ID.test(value)) {
    invalid("requestId must be 1-64 safe characters");
  }
  return value;
}

function clipped(value: number, maximum: number, fallback: number): number {
  return Math.min(value, maximum, fallback);
}

export function parseRequestIdHeader(value: string | string[] | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return REQUEST_ID.test(trimmed) ? trimmed : undefined;
}

export function parseSearchRequest(raw: unknown, limits: ExternalSearchLimits): NormalizedSearchRequest {
  const body = plainObject(raw);
  assertOnlyKeys(body, ["requestId", "query", "language", "category", "maxResults", "safeSearch", "timeoutMs"]);

  if (typeof body.query !== "string") invalid("query is required");
  const query = body.query.trim();
  if (query.length === 0) invalid("query must not be empty");
  if ([...query].length > 512) invalid("query must be at most 512 characters");
  if (CONTROL.test(query)) invalid("query contains control characters");

  const language = body.language === undefined ? "auto" : body.language;
  if (typeof language !== "string" || language.length > 20 || !LANGUAGE.test(language)) {
    invalid("language must be a BCP-47 language tag or 'auto'");
  }

  const category = body.category === undefined ? "general" : body.category;
  if (
    typeof category !== "string" ||
    !(EXTERNAL_SEARCH_CATEGORIES as readonly string[]).includes(category)
  ) {
    invalid(`category must be one of: ${EXTERNAL_SEARCH_CATEGORIES.join(", ")}`);
  }

  const resultCap = Math.min(limits.maxResults, EXTERNAL_SEARCH_DEFAULTS.maxResultsCap);
  const requested = optionalInteger(
    body.maxResults,
    "maxResults",
    1,
    Math.max(1, resultCap)
  );
  const maxResults = requested ?? Math.min(EXTERNAL_SEARCH_DEFAULTS.maxResults, resultCap);

  const requestedSafeSearch = body.safeSearch;
  if (requestedSafeSearch !== undefined && requestedSafeSearch !== true) {
    invalid("safeSearch must be true; unfiltered external search is not permitted");
  }

  const timeoutCap = Math.max(1_000, limits.searchTimeoutMs);
  // The service is authoritative for its own cap. A caller's larger budget is
  // clamped rather than rejected: the caller cannot extend the service beyond
  // its configured deadline, and a valid Agent budget must not become a 400.
  const timeoutMs = Math.min(
    optionalInteger(body.timeoutMs, "timeoutMs", 1_000, 60_000) ?? timeoutCap,
    timeoutCap
  );

  return {
    requestId: optionalRequestId(body.requestId),
    query,
    language,
    category: category as ExternalSearchCategory,
    maxResults: clipped(maxResults, resultCap, EXTERNAL_SEARCH_DEFAULTS.maxResultsCap),
    safeSearch: true,
    timeoutMs
  };
}

export function parseFetchRequest(raw: unknown, limits: ExternalSearchLimits): NormalizedFetchRequest {
  const body = plainObject(raw);
  assertOnlyKeys(body, ["requestId", "url", "maxBytes", "timeoutMs"]);

  if (typeof body.url !== "string") invalid("url is required");
  const url = body.url.trim();
  if (url.length === 0) invalid("url is required");
  if (url.length > 2_048) invalid("url must be at most 2048 characters");
  if (CONTROL.test(url)) invalid("url contains control characters");

  const byteCap = Math.max(1_024, Math.min(limits.fetchMaxBytes, EXTERNAL_SEARCH_DEFAULTS.fetchMaxBytesCap));
  const maxBytes = optionalInteger(body.maxBytes, "maxBytes", 1_024, byteCap) ?? byteCap;

  const timeoutCap = Math.max(1_000, limits.fetchTimeoutMs);
  const timeoutMs = Math.min(
    optionalInteger(body.timeoutMs, "timeoutMs", 1_000, 60_000) ?? timeoutCap,
    timeoutCap
  );

  return {
    requestId: optionalRequestId(body.requestId),
    url,
    maxBytes,
    timeoutMs
  };
}

/** Validate a caller-supplied correlation id before it reaches logs or headers. */
export function isValidRequestId(value: string): boolean {
  return REQUEST_ID.test(value);
}

/** Exported for the request parser tests. */
export const MAX_SEARCH_QUERY_CHARS = 512;
