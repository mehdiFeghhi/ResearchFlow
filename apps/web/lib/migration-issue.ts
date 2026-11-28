import { prisma } from "@paper-viewer/db";

/**
 * P1-T12: MigrationIssue lifecycle.
 *
 * P1-T11 found that a later, less specific failure could overwrite a more
 * specific diagnosis (for example PRIVATE_DESTINATION_UNVERIFIED became
 * LEGACY_BYTES_UNAVAILABLE). The rules below make that impossible:
 *
 * - `firstReason` / `firstDetail` are written once and never changed.
 * - Every distinct observation is appended to MigrationIssueEvent.
 * - A repeated identical observation is idempotent: it bumps the counter and
 *   `lastObservedAt`, but does not spam the event log.
 * - A new observation on a resolved issue reopens it (REOPENED) and clears the
 *   previous resolution, because the condition evidently recurred.
 * - Resolution requires an explicit, non-empty `resolutionReason`. Absence of a
 *   failure is never treated as resolution; a caller must supply evidence.
 */

export const CUTOVER_ENTITY_TYPE = "Cutover";
export const CUTOVER_ENTITY_ID = "legacy-file-migration";
export const CUTOVER_ISSUE_ID = `${CUTOVER_ENTITY_TYPE.toLowerCase()}-${CUTOVER_ENTITY_ID}`;

export const CUTOVER_IN_PROGRESS = "MIGRATION_IN_PROGRESS";
export const CUTOVER_INCOMPLETE = "MIGRATION_INCOMPLETE";
export const CUTOVER_COMPLETE = "MIGRATION_COMPLETE";

export type MigrationIssueKind = "OBSERVED" | "REOPENED" | "RESOLVED";

/** `flag()` and the cutover marker share this id derivation. */
export function migrationIssueId(entityType: string, entityId: string): string {
  return `${entityType.toLowerCase()}-${entityId}`;
}

export type ObserveMigrationIssueInput = {
  entityType: string;
  entityId: string;
  reason: string;
  detail?: string | null;
  now?: Date | undefined;
};

export type ObserveMigrationIssueResult = {
  id: string;
  created: boolean;
  reopened: boolean;
  eventRecorded: boolean;
};

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}

export async function observeMigrationIssue(
  input: ObserveMigrationIssueInput
): Promise<ObserveMigrationIssueResult> {
  const id = migrationIssueId(input.entityType, input.entityId);
  const now = input.now ?? new Date();

  // Optimistic concurrency: the update is guarded by the exact row state that
  // was read. If another writer changed it, the guard matches nothing and this
  // call retries against the new state instead of silently overwriting it.
  // Update + event append share one transaction, so a crash cannot leave an
  // untracked state change.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const existing = await prisma.migrationIssue.findUnique({ where: { id } });

    if (!existing) {
      try {
        await prisma.$transaction(async (tx) => {
          await tx.migrationIssue.create({
            data: {
              id,
              entityType: input.entityType,
              entityId: input.entityId,
              reason: input.reason,
              firstReason: input.reason,
              detail: input.detail ?? null,
              firstDetail: input.detail ?? null,
              observationCount: 1,
              lastObservedAt: now
            }
          });
          await tx.migrationIssueEvent.create({
            data: { issueId: id, kind: "OBSERVED", reason: input.reason, detail: input.detail ?? null }
          });
        });
        return { id, created: true, reopened: false, eventRecorded: true };
      } catch (error) {
        if (isUniqueViolation(error)) continue; // another writer created it first
        throw error;
      }
    }

    // `undefined` means "leave the existing detail alone"; an explicit null
    // clears it. A less specific observation must not erase a more specific
    // detail.
    const detail = input.detail === undefined ? existing.detail : input.detail;
    const reopened = existing.resolvedAt !== null;
    const changed = existing.reason !== input.reason || (existing.detail ?? null) !== (detail ?? null);

    const applied = await prisma.$transaction(async (tx) => {
      const guard = await tx.migrationIssue.updateMany({
        where: {
          id,
          reason: existing.reason,
          detail: existing.detail,
          resolvedAt: existing.resolvedAt
        },
        data: {
          reason: input.reason,
          detail,
          observationCount: { increment: 1 },
          lastObservedAt: now,
          ...(reopened ? { resolvedAt: null, resolutionReason: null } : {})
        }
      });
      if (guard.count === 0) return false;
      if (reopened || changed) {
        await tx.migrationIssueEvent.create({
          data: {
            issueId: id,
            kind: reopened ? "REOPENED" : "OBSERVED",
            reason: input.reason,
            detail: detail ?? null
          }
        });
      }
      return true;
    });

    if (applied) {
      return { id, created: false, reopened, eventRecorded: reopened || changed };
    }
  }

  throw new Error(`MigrationIssue ${id} could not be observed under concurrent updates`);
}

export type ResolveMigrationIssueInput = {
  id: string;
  resolutionReason: string;
  /** Optional current-state reason (the cutover marker uses this). */
  reason?: string;
  now?: Date | undefined;
};

export async function resolveMigrationIssue(
  input: ResolveMigrationIssueInput
): Promise<{ id: string; changed: boolean }> {
  const resolutionReason = input.resolutionReason?.trim();
  if (!resolutionReason) {
    throw new Error("MigrationIssue resolution requires a non-empty resolutionReason");
  }

  const existing = await prisma.migrationIssue.findUnique({ where: { id: input.id } });
  if (!existing) {
    throw new Error(`MigrationIssue not found: ${input.id}`);
  }
  if (existing.resolvedAt) {
    // Repeated resolution is idempotent: no second RESOLVED event, no timestamp
    // churn, no silent reason change.
    return { id: input.id, changed: false };
  }

  const now = input.now ?? new Date();
  const changed = await prisma.$transaction(async (tx) => {
    // Guard on "still unresolved": if another writer resolved it between the
    // read and this statement, this call must not create a second RESOLVED event.
    const guard = await tx.migrationIssue.updateMany({
      where: { id: input.id, resolvedAt: null },
      data: {
        resolvedAt: now,
        resolutionReason,
        ...(input.reason ? { reason: input.reason } : {})
      }
    });
    if (guard.count === 0) return false;
    await tx.migrationIssueEvent.create({
      data: {
        issueId: input.id,
        kind: "RESOLVED",
        reason: input.reason ?? existing.reason,
        detail: resolutionReason
      }
    });
    return true;
  });
  return { id: input.id, changed };
}

/**
 * Resolve an issue only when the caller has positive evidence AND the issue is
 * one of the reasons that evidence can actually close. Ambiguous ownership is
 * deliberately excluded: only an operator with authoritative evidence may close
 * it (runbook §9).
 */
export async function resolveIssueWithEvidence(input: {
  id: string;
  allowedReasons: readonly string[];
  resolutionReason: string;
  now?: Date | undefined;
}): Promise<boolean> {
  const existing = await prisma.migrationIssue.findUnique({ where: { id: input.id } });
  if (!existing || existing.resolvedAt) return false;

  const allowed = new Set(input.allowedReasons);
  // Both the current and the immutable first reason must be auto-resolvable.
  // This is deliberately not an "either" check: an ownership ambiguity that was
  // observed at any point must be closed by an operator with authoritative
  // evidence, even if a later run happens to report a byte-level failure.
  const currentOk = allowed.has(existing.reason);
  const firstOk = existing.firstReason === null || allowed.has(existing.firstReason);
  if (!currentOk || !firstOk) return false;

  const resolved = await resolveMigrationIssue({
    id: input.id,
    resolutionReason: input.resolutionReason,
    now: input.now
  });
  return resolved.changed;
}

/**
 * Failures that a successful, fully verified re-run may close automatically.
 * They describe the bytes/destination, not ownership or public exposure.
 */
export const AUTO_RESOLVABLE_REASONS = [
  "LEGACY_BYTES_UNAVAILABLE",
  "LEGACY_SOURCE_MISSING",
  "LEGACY_SOURCE_UNREADABLE",
  "PRIVATE_DESTINATION_UNVERIFIED",
  "PRIVATE_DESTINATION_CHECKSUM_MISMATCH",
  "LEGACY_OBJECT_PRESERVED",
  "MIGRATION_FAILED",
  "S3_AUDIT_FAILED"
] as const;

export async function resolveVerifiedIssue(input: {
  entityType: string;
  entityId: string;
  resolutionReason: string;
  now?: Date | undefined;
}): Promise<boolean> {
  return resolveIssueWithEvidence({
    id: migrationIssueId(input.entityType, input.entityId),
    allowedReasons: AUTO_RESOLVABLE_REASONS,
    resolutionReason: input.resolutionReason,
    now: input.now
  });
}

export async function startCutoverMarker(now = new Date()): Promise<ObserveMigrationIssueResult> {
  return observeMigrationIssue({
    entityType: CUTOVER_ENTITY_TYPE,
    entityId: CUTOVER_ENTITY_ID,
    reason: CUTOVER_IN_PROGRESS,
    detail: "started",
    now
  });
}

export type CutoverCompletionInput = {
  ambiguous: number;
  anonymousStillSucceeds: number;
  unresolvedBlockingIssues: number;
  now?: Date | undefined;
};

/**
 * The marker is resolved only when the migration itself has no unresolved work.
 * Preserved legacy sources (invalidation deliberately disabled) are reported
 * separately and do not block *migration* completion, but they still block
 * multi-workspace enablement and make the CLI exit non-zero.
 */
export async function finishCutoverMarker(input: CutoverCompletionInput): Promise<boolean> {
  const now = input.now ?? new Date();
  if (
    input.ambiguous > 0 ||
    input.anonymousStillSucceeds > 0 ||
    input.unresolvedBlockingIssues > 0
  ) {
    await observeMigrationIssue({
      entityType: CUTOVER_ENTITY_TYPE,
      entityId: CUTOVER_ENTITY_ID,
      reason: CUTOVER_INCOMPLETE,
      detail: `ambiguous=${input.ambiguous}; anonymous=${input.anonymousStillSucceeds}; unresolved=${input.unresolvedBlockingIssues}`,
      now
    });
    return false;
  }

  await resolveMigrationIssue({
    id: CUTOVER_ISSUE_ID,
    resolutionReason: "every required private destination verified; no anonymous access remains",
    reason: CUTOVER_COMPLETE,
    now
  });
  return true;
}
