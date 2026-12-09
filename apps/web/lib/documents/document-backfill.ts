import type { PrismaClient } from "@prisma/client";
import { sanitizeError } from "@/lib/background/sanitize";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { enqueuePaperFileProcessing } from "@/lib/documents/document-lifecycle";

/**
 * T3-6/D-T36-03 — bounded lazy backfill discovery, plus F-02 orphan recovery.
 *
 * Eligible resources are ACTIVE, visible, WORKSPACE-scoped Workspace papers
 * with a canonical S3 PaperFile and either:
 *
 *   1. no DocumentVersion for the latest immutable digest (a new source), or
 *   2. a PENDING DocumentVersion for that digest with no `document.extract`
 *      BackgroundTask at all (the version committed but the enqueue did not).
 *
 * The second case repairs the F-02 orphan window without making backfill a
 * general retry loop: a version with an active, retryable or terminal task is
 * excluded and keeps its existing queue/retry/reprocess semantics. Versions
 * that are READY, FAILED, PROCESSING or NO_EXTRACTABLE_TEXT are never treated
 * as orphans. PRIVATE, archived and source-less resources are excluded.
 * Legacy PaperFileExtract data is never used as canonical chunk input; that
 * retrieval bridge remains deferred to T3-7.
 *
 * The scan is bounded per batch. Because a processed candidate immediately has
 * a DocumentVersion (and now a task), the next batch skips it and continues
 * with the remaining resources: no separate cursor table or second queue is
 * required.
 */

const log = createLogger({ category: "DOCUMENT_EXTRACTION", subsystem: "EXTRACTION" });

export const DEFAULT_BACKFILL_BATCH_SIZE = 25;

export type BackfillCandidate = {
  paperId: string;
  paperFileId: string;
  sha256: string;
};

function boundedLimit(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return DEFAULT_BACKFILL_BATCH_SIZE;
  }
  return Math.min(Math.max(Math.trunc(value), 1), DEFAULT_BACKFILL_BATCH_SIZE);
}

export async function findBackfillCandidates(
  db: PrismaClient,
  input: { workspaceId: string; limit?: number }
): Promise<BackfillCandidate[]> {
  const limit = boundedLimit(input.limit);

  // One bounded, tenant-scoped query. The latest source object is resolved with
  // a lateral join. A candidate is selected only when it is either unrepresented
  // for that digest, or it is the F-02 orphan state: a PENDING version whose
  // extraction task never committed. A version with any extraction task (active,
  // retryable or terminal) is left to the existing queue semantics. Processed
  // candidates therefore disappear from the next batch automatically: progress
  // resumes without a cursor table or a second queue, and a workspace with many
  // already-represented papers cannot starve the unrepresented tail.
  const rows = await db.$queryRaw<
    Array<{ paperId: string; paperFileId: string; sha256: string }>
  >`
    SELECT wp."paperId" AS "paperId",
           pf."id" AS "paperFileId",
           pf."sha256" AS "sha256"
    FROM "WorkspacePaper" wp
    JOIN "LibraryResource" lr
      ON lr."workspaceId" = wp."workspaceId"
     AND lr."paperId" = wp."paperId"
    JOIN LATERAL (
      SELECT f."id", f."sha256"
      FROM "PaperFile" f
      WHERE f."ownerWorkspaceId" = wp."workspaceId"
        AND f."paperId" = wp."paperId"
      ORDER BY f."createdAt" DESC, f."id" DESC
      LIMIT 1
    ) pf ON TRUE
    WHERE wp."workspaceId" = ${input.workspaceId}
      AND wp."state" = 'visible'
      AND lr."state" = 'ACTIVE'
      AND lr."accessScope" = 'WORKSPACE'
      AND (
        -- New source: no canonical version exists for the latest digest.
        NOT EXISTS (
          SELECT 1
          FROM "Document" d
          JOIN "DocumentVersion" dv
            ON dv."workspaceId" = d."workspaceId"
           AND dv."documentId" = d."id"
          WHERE d."workspaceId" = wp."workspaceId"
            AND d."paperId" = wp."paperId"
            AND dv."sha256" = pf."sha256"
        )
        -- F-02 orphan: the version committed but its task never did. Only a
        -- PENDING version with no extraction task qualifies; any active,
        -- retryable or terminal task is deliberately not duplicated.
        OR EXISTS (
          SELECT 1
          FROM "Document" d
          JOIN "DocumentVersion" dv
            ON dv."workspaceId" = d."workspaceId"
           AND dv."documentId" = d."id"
          WHERE d."workspaceId" = wp."workspaceId"
            AND d."paperId" = wp."paperId"
            AND dv."sha256" = pf."sha256"
            AND dv."status" = 'PENDING'
            AND NOT EXISTS (
              SELECT 1
              FROM "BackgroundTask" bt
              WHERE bt."workspaceId" = wp."workspaceId"
                AND bt."type" = 'document.extract'
                AND bt."payload"->>'documentVersionId' = dv."id"
            )
        )
      )
    ORDER BY wp."id" ASC
    LIMIT ${limit}
  `;

  return rows.map((row) => ({
    paperId: row.paperId,
    paperFileId: row.paperFileId,
    sha256: row.sha256
  }));
}

export type BackfillBatchResult = {
  outcome: "DOCUMENT_BACKFILL_BATCH";
  limit: number;
  discovered: number;
  enqueued: number;
  skipped: number;
  failed: number;
};

export async function runBackfillBatch(
  db: PrismaClient,
  input: {
    workspaceId: string;
    createdById: string;
    limit?: number;
    onProgress?: (processed: number, total: number) => void;
    enqueue?: typeof enqueuePaperFileProcessing;
  }
): Promise<BackfillBatchResult> {
  const startedAt = Date.now();
  const limit = boundedLimit(input.limit);
  const enqueue = input.enqueue ?? enqueuePaperFileProcessing;
  log.info(LOG_EVENTS.DOCUMENT_BACKFILL_BATCH_STARTED, {
    workspaceId: input.workspaceId,
    operation: "document.backfill",
    metadata: { limit }
  });

  const candidates = await findBackfillCandidates(db, {
    workspaceId: input.workspaceId,
    limit
  });

  let enqueued = 0;
  let skipped = 0;
  let failed = 0;

  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index]!;
    try {
      const result = await enqueue(db, {
        workspaceId: input.workspaceId,
        paperId: candidate.paperId,
        paperFileId: candidate.paperFileId,
        createdById: input.createdById
      });
      if (result.state === "QUEUED" && !result.deduplicated) {
        enqueued += 1;
        log.info(LOG_EVENTS.DOCUMENT_BACKFILL_CANDIDATE_ENQUEUED, {
          workspaceId: input.workspaceId,
          resourceType: "Paper",
          resourceId: candidate.paperId,
          operation: "document.backfill",
          metadata: {
            paperId: candidate.paperId,
            paperFileId: candidate.paperFileId,
            documentId: result.documentId,
            documentVersionId: result.documentVersionId,
            taskId: result.taskId,
            versionCreated: result.versionCreated,
            deduplicated: result.deduplicated,
            recoveryOutcome: result.versionCreated ? "NEW_VERSION" : "REUSED_VERSION"
          }
        });
      } else {
        skipped += 1;
        log.info(LOG_EVENTS.DOCUMENT_BACKFILL_CANDIDATE_SKIPPED, {
          workspaceId: input.workspaceId,
          resourceType: "Paper",
          resourceId: candidate.paperId,
          operation: "document.backfill",
          metadata: {
            paperId: candidate.paperId,
            paperFileId: candidate.paperFileId,
            reason: result.state,
            documentId: result.documentId,
            documentVersionId: result.documentVersionId,
            versionCreated: result.versionCreated,
            deduplicated: result.deduplicated
          }
        });
      }
    } catch (error) {
      failed += 1;
      log.warn(LOG_EVENTS.DOCUMENT_BACKFILL_CANDIDATE_SKIPPED, {
        workspaceId: input.workspaceId,
        resourceType: "Paper",
        resourceId: candidate.paperId,
        operation: "document.backfill",
        error,
        outcome: "FAILURE",
        metadata: {
          paperId: candidate.paperId,
          paperFileId: candidate.paperFileId,
          reason: sanitizeError(error)
        }
      });
    }
    input.onProgress?.(index + 1, candidates.length);
  }

  const result: BackfillBatchResult = {
    outcome: "DOCUMENT_BACKFILL_BATCH",
    limit,
    discovered: candidates.length,
    enqueued,
    skipped,
    failed
  };

  log.info(LOG_EVENTS.DOCUMENT_BACKFILL_BATCH_COMPLETED, {
    workspaceId: input.workspaceId,
    operation: "document.backfill",
    durationMs: Date.now() - startedAt,
    metadata: {
      limit,
      discovered: candidates.length,
      enqueued,
      skipped,
      failed
    }
  });

  return result;
}
