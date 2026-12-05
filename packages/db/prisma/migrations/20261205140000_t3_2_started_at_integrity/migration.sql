-- T3-2 final provenance remediation — startedAt is write-once.
--
-- The prior remediation froze terminal rows but allowed a terminal transition
-- to alter or clear startedAt in the same UPDATE. This migration:
--
--   1. preflights existing rows and aborts on inconsistent lifecycle metadata;
--   2. replaces the run transition trigger with explicit write-once semantics.
--
-- It is additive: no table/column rewrite, no timestamp repair, no backfill.
-- Invalid existing data aborts the migration rather than being silently
-- normalized.

-- 1. Preflight: a SUCCEEDED run must have both a start and a completion
--    timestamp. A SUCCEEDED run with startedAt NULL cannot be repaired safely.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "ExtractionRun"
    WHERE "status" = 'SUCCEEDED'
      AND "startedAt" IS NULL
  ) THEN
    RAISE EXCEPTION
      'T3-2 final remediation: a SUCCEEDED ExtractionRun has no startedAt; resolve the data before applying this migration';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "ExtractionRun"
    WHERE "status" = 'RUNNING'
      AND ("startedAt" IS NULL OR "finishedAt" IS NOT NULL OR "error" IS NOT NULL)
  ) THEN
    RAISE EXCEPTION
      'T3-2 final remediation: a RUNNING ExtractionRun has inconsistent startedAt/finishedAt/error metadata; resolve it before applying this migration';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "ExtractionRun"
    WHERE "status" = 'QUEUED'
      AND ("startedAt" IS NOT NULL OR "finishedAt" IS NOT NULL OR "error" IS NOT NULL)
  ) THEN
    RAISE EXCEPTION
      'T3-2 final remediation: a QUEUED ExtractionRun has operational metadata; resolve it before applying this migration';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "ExtractionRun"
    WHERE "status" = 'SUCCEEDED'
      AND ("finishedAt" IS NULL OR "error" IS NOT NULL)
  ) THEN
    RAISE EXCEPTION
      'T3-2 final remediation: a SUCCEEDED ExtractionRun has inconsistent finishedAt/error metadata; resolve it before applying this migration';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "ExtractionRun"
    WHERE "status" = 'FAILED'
      AND "finishedAt" IS NULL
  ) THEN
    RAISE EXCEPTION
      'T3-2 final remediation: a FAILED ExtractionRun has no finishedAt; resolve the data before applying this migration';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "ExtractionRun"
    WHERE "startedAt" IS NOT NULL
      AND "finishedAt" IS NOT NULL
      AND "finishedAt" < "startedAt"
  ) THEN
    RAISE EXCEPTION
      'T3-2 final remediation: an ExtractionRun has finishedAt earlier than startedAt; resolve the timestamps before applying this migration';
  END IF;
END $$;

-- 2. Replace the transition guard. The existing trigger
--    "ExtractionRun_transition_guard" continues to call this function.
--
--    Rules:
--      * identity/provenance fields remain immutable from creation;
--      * terminal states remain fully immutable;
--      * QUEUED -> RUNNING is the only transition that may initialize
--        startedAt, and it must set it exactly once;
--      * QUEUED -> FAILED is a pre-execution failure and must keep startedAt
--        NULL;
--      * RUNNING -> SUCCEEDED/FAILED must preserve the exact startedAt;
--      * SUCCEEDED requires a non-NULL startedAt and a persisted page;
--      * finishedAt cannot precede startedAt.
CREATE OR REPLACE FUNCTION "t3_2_enforce_extraction_run_transition"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  has_page boolean;
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."workspaceId" IS DISTINCT FROM OLD."workspaceId"
     OR NEW."documentVersionId" IS DISTINCT FROM OLD."documentVersionId"
     OR NEW."kind" IS DISTINCT FROM OLD."kind"
     OR NEW."backgroundTaskId" IS DISTINCT FROM OLD."backgroundTaskId"
     OR NEW."idempotencyKey" IS DISTINCT FROM OLD."idempotencyKey"
     OR NEW."engine" IS DISTINCT FROM OLD."engine"
     OR NEW."engineVersion" IS DISTINCT FROM OLD."engineVersion"
     OR NEW."configHash" IS DISTINCT FROM OLD."configHash"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'ExtractionRun identity and provenance are immutable';
  END IF;

  IF OLD."status" IN ('SUCCEEDED', 'FAILED') THEN
    IF NEW."status" IS DISTINCT FROM OLD."status"
       OR NEW."startedAt" IS DISTINCT FROM OLD."startedAt"
       OR NEW."finishedAt" IS DISTINCT FROM OLD."finishedAt"
       OR NEW."error" IS DISTINCT FROM OLD."error" THEN
      RAISE EXCEPTION 'ExtractionRun terminal state is immutable (was %)', OLD."status";
    END IF;
    RETURN NEW;
  END IF;

  -- startedAt is write-once. It may be initialized only by QUEUED -> RUNNING.
  IF OLD."startedAt" IS NOT NULL
     AND NEW."startedAt" IS DISTINCT FROM OLD."startedAt" THEN
    RAISE EXCEPTION 'ExtractionRun.startedAt is write-once and cannot be changed after it is set';
  END IF;

  IF NEW."status" IS DISTINCT FROM OLD."status" THEN
    IF NOT (
      (OLD."status" = 'QUEUED'  AND NEW."status" IN ('RUNNING', 'FAILED'))
      OR (OLD."status" = 'RUNNING' AND NEW."status" IN ('SUCCEEDED', 'FAILED'))
    ) THEN
      RAISE EXCEPTION 'Invalid ExtractionRun state transition % -> %', OLD."status", NEW."status";
    END IF;

    IF OLD."status" = 'QUEUED' AND NEW."status" = 'RUNNING' THEN
      IF OLD."startedAt" IS NOT NULL
         OR NEW."startedAt" IS NULL
         OR NEW."finishedAt" IS NOT NULL
         OR NEW."error" IS NOT NULL THEN
        RAISE EXCEPTION 'QUEUED -> RUNNING must initialize startedAt exactly once and keep finishedAt/error NULL';
      END IF;
    ELSIF OLD."status" = 'QUEUED' AND NEW."status" = 'FAILED' THEN
      IF NEW."startedAt" IS NOT NULL THEN
        RAISE EXCEPTION 'QUEUED -> FAILED is a pre-execution failure and must keep startedAt NULL';
      END IF;
      IF NEW."finishedAt" IS NULL THEN
        RAISE EXCEPTION 'FAILED ExtractionRun requires finishedAt';
      END IF;
    ELSIF OLD."status" = 'RUNNING' AND NEW."status" = 'SUCCEEDED' THEN
      IF OLD."startedAt" IS NULL OR NEW."startedAt" IS NULL THEN
        RAISE EXCEPTION 'SUCCEEDED ExtractionRun from RUNNING must preserve a non-NULL startedAt';
      END IF;
      IF NEW."finishedAt" IS NULL OR NEW."error" IS NOT NULL THEN
        RAISE EXCEPTION 'SUCCEEDED ExtractionRun requires finishedAt and no error';
      END IF;
    ELSIF OLD."status" = 'RUNNING' AND NEW."status" = 'FAILED' THEN
      IF OLD."startedAt" IS NULL OR NEW."startedAt" IS NULL THEN
        RAISE EXCEPTION 'FAILED ExtractionRun from RUNNING must preserve a non-NULL startedAt';
      END IF;
      IF NEW."finishedAt" IS NULL THEN
        RAISE EXCEPTION 'FAILED ExtractionRun requires finishedAt';
      END IF;
    END IF;
  ELSIF NEW."startedAt" IS DISTINCT FROM OLD."startedAt"
     OR NEW."finishedAt" IS DISTINCT FROM OLD."finishedAt"
     OR NEW."error" IS DISTINCT FROM OLD."error" THEN
    RAISE EXCEPTION 'ExtractionRun operational metadata may only change with a state transition';
  END IF;

  IF NEW."startedAt" IS NOT NULL
     AND NEW."finishedAt" IS NOT NULL
     AND NEW."finishedAt" < NEW."startedAt" THEN
    RAISE EXCEPTION 'ExtractionRun.finishedAt cannot precede startedAt';
  END IF;

  IF NEW."status" = 'SUCCEEDED' THEN
    SELECT EXISTS (
      SELECT 1
      FROM "ExtractedPage" p
      WHERE p."workspaceId" = NEW."workspaceId"
        AND p."extractionRunId" = NEW."id"
    ) INTO has_page;
    IF NOT has_page THEN
      RAISE EXCEPTION 'SUCCEEDED ExtractionRun requires at least one ExtractedPage';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
