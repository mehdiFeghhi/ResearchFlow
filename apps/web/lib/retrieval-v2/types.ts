/**
 * T3-7 — canonical hybrid retrieval shared contract.
 *
 * This module contains only the public request/response vocabulary, bounded
 * limits and safe error taxonomy. It has no database, network or provider
 * dependency so route tests and pure fusion tests can import it directly.
 */

import type { BlockKind } from "@prisma/client";

export const RETRIEVAL_V2_SCHEMA_VERSION = 1;

export const RETRIEVAL_V2_SCOPES = ["paper", "project", "workspace"] as const;
export type RetrievalV2Scope = (typeof RETRIEVAL_V2_SCOPES)[number];

export const RETRIEVAL_V2_DEFAULT_LIMIT = 10;
export const RETRIEVAL_V2_MAX_LIMIT = 50;
export const RETRIEVAL_V2_MAX_QUERY_LENGTH = 2_000;
export const RETRIEVAL_V2_MAX_SCOPE_ID_LENGTH = 200;
export const RETRIEVAL_V2_MAX_PAPER_FILTERS = 25;

/**
 * Workspace/Project scope is resolved with deterministic keyset pagination, not
 * a silent fixed window. The page size bounds each database round trip; the
 * operational maximum makes the unavoidable memory/query ceiling explicit.
 * Reaching the maximum is observable (`retrieval.coverage.scope.complete` and
 * the `scope-truncated` degradation code), never silent.
 */
export const RETRIEVAL_V2_SCOPE_PAGE_SIZE = 100;
export const RETRIEVAL_V2_MAX_SCOPE_PAPERS = 1_000;

/** Independent candidate depths. These are initial, tunable defaults. */
export const RETRIEVAL_V2_LEXICAL_DEPTH = 100;
export const RETRIEVAL_V2_DENSE_SEARCH_LIMIT = 200;
export const RETRIEVAL_V2_DENSE_VALIDATED_DEPTH = 100;
export const RETRIEVAL_V2_PER_PAPER_CAP = 5;

/** Approved RRF baseline. It is not a calibrated probability. */
export const RETRIEVAL_V2_RRF_K = 60;

/** Response text bound; full text remains in PostgreSQL. */
export const RETRIEVAL_V2_MAX_TEXT_CHARS = 8_000;

/** Initial stage budgets. They are tunable and deliberately bounded. */
export const RETRIEVAL_V2_OVERALL_BUDGET_MS = 8_000;
export const RETRIEVAL_V2_LEXICAL_BUDGET_MS = 3_000;
export const RETRIEVAL_V2_DENSE_BUDGET_MS = 3_000;

export const RETRIEVAL_V2_BLOCK_KINDS = [
  "PARAGRAPH",
  "HEADING",
  "TABLE",
  "FIGURE",
  "LIST",
  "CODE"
] as const satisfies readonly BlockKind[];

export type RetrievalV2BlockKind = (typeof RETRIEVAL_V2_BLOCK_KINDS)[number];

export type RetrievalV2Filters = {
  paperIds?: readonly string[];
  pageRange?: { from: number; to: number };
  blockKinds?: readonly RetrievalV2BlockKind[];
};

export type RetrievalV2Request = {
  scope: RetrievalV2Scope;
  scopeId?: string | null;
  query: string;
  limit?: number;
  filters?: RetrievalV2Filters;
};

export type RetrievalV2ErrorCode =
  | "INVALID_INPUT"
  | "INVALID_QUERY"
  | "QUERY_TOO_LONG"
  | "INVALID_SCOPE"
  | "INVALID_FILTER"
  | "AUTHENTICATION_REQUIRED"
  | "WORKSPACE_NOT_FOUND"
  | "PAPER_NOT_FOUND"
  | "PROJECT_NOT_FOUND"
  | "RETRIEVAL_UNAVAILABLE"
  | "RETRIEVAL_TIMEOUT";

/**
 * Safe, caller-facing retrieval error. The message never contains provider
 * bodies, credentials, internal hosts, SQL or document text.
 */
export class RetrievalV2Error extends Error {
  readonly code: RetrievalV2ErrorCode;
  readonly status: number;

  constructor(code: RetrievalV2ErrorCode, message: string, status: number) {
    super(message);
    this.name = "RetrievalV2Error";
    this.code = code;
    this.status = status;
  }
}

export type RetrievalV2DegradationCode =
  | "dense-unavailable"
  | "dense-timeout"
  | "dense-collection-missing"
  | "dense-incompatible"
  | "dense-config-error"
  | "dense-not-ready"
  | "dense-partial"
  | "dense-stale-hits-dropped"
  | "embedding-failed"
  | "embeddings-not-configured"
  | "lexical-unavailable"
  | "scope-truncated"
  | "deadline-exceeded";

export type RetrievalV2Retriever = "lexical" | "dense" | "scope";

export type RetrievalV2Degradation = {
  code: RetrievalV2DegradationCode;
  retriever: RetrievalV2Retriever;
};

export type RetrievalV2Mode = "hybrid" | "lexical" | "dense";

/**
 * Explicit coverage, so a bounded scope or an incomplete dense index is visible
 * to callers instead of looking like a complete result set.
 *
 * - `scope.complete = false`: the operational paper ceiling was reached; some
 *   authorized papers were not considered.
 * - `dense.status`: `full` (every eligible document has a compatible READY
 *   generation), `partial` (some do), `none` (none do), `empty` (no eligible
 *   documents exist at all).
 */
export type RetrievalV2Coverage = {
  scope: {
    authorizedPapers: number;
    complete: boolean;
  };
  dense: {
    eligibleDocuments: number;
    coveredDocuments: number;
    status: "full" | "partial" | "none" | "empty";
  };
};

export type RetrievalV2Counts = {
  authorizedPapers: number;
  eligibleDocuments: number;
  denseGenerations: number;
  lexicalCandidates: number;
  denseCandidates: number;
  denseValidated: number;
  staleDenseHitsDropped: number;
  invalidCandidatesDropped: number;
};

export type RetrievalV2ResultItem = {
  chunkId: string;
  paper: { id: string; title: string };
  document: { id: string };
  documentVersion: { id: string; version: number; current: true };
  chunkSetId: string;
  pageNumber: number;
  endPage: number;
  sectionPath: string | null;
  blockKind: RetrievalV2BlockKind;
  bbox: unknown | null;
  charStart: number | null;
  charEnd: number | null;
  text: string;
  textTruncated: boolean;
  retrieval: "lexical" | "dense" | "both";
  lexicalRank: number | null;
  denseRank: number | null;
  rrfScore: number;
};

export type RetrievalV2Result = {
  schemaVersion: number;
  workspaceId: string;
  scope: { kind: RetrievalV2Scope; id: string | null };
  query: string;
  retrieval: {
    mode: RetrievalV2Mode;
    degraded: RetrievalV2Degradation[];
    counts: RetrievalV2Counts;
    coverage: RetrievalV2Coverage;
  };
  limit: number;
  items: RetrievalV2ResultItem[];
};

export function clampRetrievalLimit(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return RETRIEVAL_V2_DEFAULT_LIMIT;
  return Math.min(Math.max(Math.trunc(value), 1), RETRIEVAL_V2_MAX_LIMIT);
}

export function truncateRetrievalText(text: string): { text: string; textTruncated: boolean } {
  if (text.length <= RETRIEVAL_V2_MAX_TEXT_CHARS) {
    return { text, textTruncated: false };
  }
  return { text: text.slice(0, RETRIEVAL_V2_MAX_TEXT_CHARS), textTruncated: true };
}

export function retrievalErrorResponse(error: unknown): Response {
  if (error instanceof RetrievalV2Error) {
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  }
  return Response.json(
    { error: "Retrieval is temporarily unavailable.", code: "RETRIEVAL_UNAVAILABLE" },
    { status: 503 }
  );
}
