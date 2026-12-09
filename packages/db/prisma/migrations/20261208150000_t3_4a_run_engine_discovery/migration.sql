-- T3-4a Docling extension — narrow, write-once parser-version discovery.
--
-- The Docling sidecar reports its exact version only after conversion. The run
-- is therefore created with engine = 'docling' and engineVersion NULL, then the
-- version is filled once while the run is still RUNNING. The engine label stays
-- immutable, terminal rows stay immutable, and no existing row is rewritten.

CREATE OR REPLACE FUNCTION "t3_2_enforce_extraction_run_transition"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  has_page boolean;
BEGIN
  -- T3-4a Docling extension: the parser *label* is fixed at creation, but the
  -- exact Docling version is discovered from the sidecar after the run starts.
  -- It is write-once (NULL -> value) and only while the run remains RUNNING.
  -- Terminal rows stay fully immutable. This is the only provenance exception.
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."workspaceId" IS DISTINCT FROM OLD."workspaceId"
     OR NEW."documentVersionId" IS DISTINCT FROM OLD."documentVersionId"
     OR NEW."kind" IS DISTINCT FROM OLD."kind"
     OR NEW."backgroundTaskId" IS DISTINCT FROM OLD."backgroundTaskId"
     OR NEW."idempotencyKey" IS DISTINCT FROM OLD."idempotencyKey"
     OR NEW."engine" IS DISTINCT FROM OLD."engine"
     OR (NEW."engineVersion" IS DISTINCT FROM OLD."engineVersion"
         AND NOT (OLD."status" = 'RUNNING'
                  AND NEW."status" = 'RUNNING'
                  AND OLD."engineVersion" IS NULL))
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
