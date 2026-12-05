/**
 * T3-2 — pure extraction-run state machine (Prisma-free).
 *
 * `BackgroundTask` remains the only executable queue. These rules describe the
 * domain provenance record only. A run's status is independent of activation:
 * creating or succeeding a run never changes a DocumentVersion pointer. Only an
 * explicit activation of a SUCCEEDED run may do that (enforced in persistence
 * and by the database trigger).
 */

export const EXTRACTION_RUN_STATUSES = ["QUEUED", "RUNNING", "SUCCEEDED", "FAILED"] as const;

export type ExtractionRunStatus = (typeof EXTRACTION_RUN_STATUSES)[number];

/**
 * Allowed domain transitions.
 *
 * A retry is a NEW `ExtractionRun`; `FAILED` is terminal and is never reused.
 * This preserves the failed attempt's immutable pages, blocks, error and
 * provenance. `QUEUED -> FAILED` remains the pre-execution/operational failure
 * path. `SUCCEEDED` and `FAILED` are both terminal.
 */
const TRANSITIONS: Readonly<Record<ExtractionRunStatus, readonly ExtractionRunStatus[]>> = {
  QUEUED: ["RUNNING", "FAILED"],
  RUNNING: ["SUCCEEDED", "FAILED"],
  SUCCEEDED: [],
  FAILED: []
};

export class ExtractionLifecycleError extends Error {
  readonly code = "EXTRACTION_INVALID_TRANSITION";

  constructor(
    readonly from: ExtractionRunStatus,
    readonly to: ExtractionRunStatus
  ) {
    super(`Invalid ExtractionRun state transition: ${from} -> ${to}`);
    this.name = "ExtractionLifecycleError";
  }
}

export function isExtractionRunStatus(value: string): value is ExtractionRunStatus {
  return (EXTRACTION_RUN_STATUSES as readonly string[]).includes(value);
}

export function canTransitionExtractionRun(
  from: ExtractionRunStatus,
  to: ExtractionRunStatus
): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertExtractionRunTransition(
  from: ExtractionRunStatus,
  to: ExtractionRunStatus
): void {
  if (!canTransitionExtractionRun(from, to)) {
    throw new ExtractionLifecycleError(from, to);
  }
}

export function isExtractionRunTerminal(status: ExtractionRunStatus): boolean {
  return TRANSITIONS[status].length === 0;
}

/**
 * Only an explicitly SUCCEEDED run may become active. RUNNING, QUEUED and
 * FAILED runs are always rejected. This is intentionally a separate predicate
 * from the status transitions: success does not activate by itself.
 */
export function canActivateExtractionRun(status: ExtractionRunStatus): boolean {
  return status === "SUCCEEDED";
}

export function assertExtractionRunActivatable(status: ExtractionRunStatus): void {
  if (!canActivateExtractionRun(status)) {
    throw new ExtractionLifecycleError(status, "SUCCEEDED");
  }
}

const MAX_ERROR_LENGTH = 500;

/**
 * Store a bounded, non-secret diagnostic on a failed run. The value is never
 * returned to clients as document content; it is only an operator diagnostic.
 * Callers must still avoid passing extracted text or credentials.
 */
export function sanitizeExtractionError(error: unknown): string | null {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : error === null || error === undefined
          ? ""
          : String(error);

  const oneLine = raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  if (!oneLine) return null;

  const redacted = oneLine
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [REDACTED]")
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, "[REDACTED]")
    .replace(/(api[-_]?key|token|secret|password)\s*[:=]\s*[^\s,;]+/gi, "$1=[REDACTED]");

  return redacted.length > MAX_ERROR_LENGTH ? `${redacted.slice(0, MAX_ERROR_LENGTH)}…` : redacted;
}
