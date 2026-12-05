-- T3-2 remediation — immutable completed snapshots, frozen provenance,
-- new-run retry semantics, current-version status protection and a
-- database-enforced BackgroundTask tenancy relation.
--
-- Additive only:
--   * adds a composite BackgroundTask target and FK;
--   * replaces trigger functions with stricter versions;
--   * adds lifecycle guards on pages/blocks, completed runs and current
--     document versions.
--
-- It never rewrites, deletes or auto-activates existing extraction data. Any
-- pre-existing row that cannot satisfy a new invariant aborts the migration
-- with an explicit exception.

-- 1. Preflight: an existing optional queue correlation must already be valid
--    in the same Workspace. A cross-Workspace or missing task is reported, not
--    rewritten.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "ExtractionRun" r
    LEFT JOIN "BackgroundTask" t
      ON t."workspaceId" = r."workspaceId"
     AND t."id" = r."backgroundTaskId"
    WHERE r."backgroundTaskId" IS NOT NULL
      AND t."id" IS NULL
  ) THEN
    RAISE EXCEPTION
      'T3-2 remediation: ExtractionRun.backgroundTaskId references a missing or cross-Workspace BackgroundTask; resolve the data before applying this migration';
  END IF;
END $$;

-- 2. Preflight: a SUCCEEDED run must contain at least one immutable page.
--    This is the database-enforced completeness contract introduced by the
--    remediation. Existing incomplete successful rows must be resolved first.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "ExtractionRun" r
    WHERE r."status" = 'SUCCEEDED'
      AND NOT EXISTS (
        SELECT 1
        FROM "ExtractedPage" p
        WHERE p."workspaceId" = r."workspaceId"
          AND p."extractionRunId" = r."id"
      )
  ) THEN
    RAISE EXCEPTION
      'T3-2 remediation: a SUCCEEDED ExtractionRun has no ExtractedPage; resolve incomplete successful runs before applying this migration';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "ExtractionRun" r
    WHERE (r."status" = 'QUEUED'
           AND (r."startedAt" IS NOT NULL OR r."finishedAt" IS NOT NULL OR r."error" IS NOT NULL))
       OR (r."status" = 'RUNNING'
           AND (r."startedAt" IS NULL OR r."finishedAt" IS NOT NULL OR r."error" IS NOT NULL))
       OR (r."status" = 'SUCCEEDED'
           AND (r."finishedAt" IS NULL OR r."error" IS NOT NULL))
       OR (r."status" = 'FAILED'
           AND r."finishedAt" IS NULL)
  ) THEN
    RAISE EXCEPTION
      'T3-2 remediation: an existing ExtractionRun has inconsistent lifecycle timestamps/error metadata; resolve it before applying this migration';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "Document" d
    JOIN "DocumentVersion" v
      ON v."workspaceId" = d."workspaceId"
     AND v."documentId" = d."id"
     AND v."id" = d."currentVersionId"
    WHERE v."status" IS DISTINCT FROM 'READY'
  ) THEN
    RAISE EXCEPTION
      'T3-2 remediation: an existing Document.currentVersionId references a non-READY DocumentVersion; resolve it before applying this migration';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "DocumentVersion" dv
    JOIN "ExtractionRun" r
      ON r."workspaceId" = dv."workspaceId"
     AND r."documentVersionId" = dv."id"
     AND r."id" = dv."activeExtractionRunId"
    WHERE r."status" IS DISTINCT FROM 'SUCCEEDED'
  ) THEN
    RAISE EXCEPTION
      'T3-2 remediation: an existing DocumentVersion.activeExtractionRunId references a non-SUCCEEDED ExtractionRun; resolve it before applying this migration';
  END IF;
END $$;

-- 3. Database-enforced optional BackgroundTask correlation. The unique
--    backgroundTaskId is intentionally nullable; NULL means no queue
--    correlation. A non-NULL value must identify a task in the same Workspace.
CREATE UNIQUE INDEX "BackgroundTask_workspaceId_id_key"
  ON "BackgroundTask"("workspaceId", "id");

ALTER TABLE "ExtractionRun"
  ADD CONSTRAINT "ExtractionRun_workspaceId_backgroundTaskId_fkey"
  FOREIGN KEY ("workspaceId", "backgroundTaskId")
  REFERENCES "BackgroundTask"("workspaceId", "id")
  ON DELETE NO ACTION ON UPDATE CASCADE;

-- 4. New runs start QUEUED and carry no operational timestamps/errors.
CREATE OR REPLACE FUNCTION "t3_2_enforce_extraction_run_initial_state"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."status" IS DISTINCT FROM 'QUEUED' THEN
    RAISE EXCEPTION 'ExtractionRun must be created in QUEUED state, not %', NEW."status";
  END IF;
  IF NEW."startedAt" IS NOT NULL
     OR NEW."finishedAt" IS NOT NULL
     OR NEW."error" IS NOT NULL THEN
    RAISE EXCEPTION 'ExtractionRun must be created without operational timestamps or error metadata';
  END IF;
  RETURN NEW;
END;
$$;

-- 5. Provenance is immutable from creation. Terminal states are fully frozen.
--    Retry is a NEW run; FAILED never returns to RUNNING.
--    SUCCEEDED requires at least one persisted page.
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

  IF NEW."status" IS DISTINCT FROM OLD."status" THEN
    IF NOT (
      (OLD."status" = 'QUEUED'  AND NEW."status" IN ('RUNNING', 'FAILED'))
      OR (OLD."status" = 'RUNNING' AND NEW."status" IN ('SUCCEEDED', 'FAILED'))
    ) THEN
      RAISE EXCEPTION 'Invalid ExtractionRun state transition % -> %', OLD."status", NEW."status";
    END IF;
  ELSIF NEW."startedAt" IS DISTINCT FROM OLD."startedAt"
     OR NEW."finishedAt" IS DISTINCT FROM OLD."finishedAt"
     OR NEW."error" IS DISTINCT FROM OLD."error" THEN
    RAISE EXCEPTION 'ExtractionRun operational metadata may only change with a state transition';
  END IF;

  IF NEW."status" = 'RUNNING' THEN
    IF NEW."startedAt" IS NULL
       OR NEW."finishedAt" IS NOT NULL
       OR NEW."error" IS NOT NULL THEN
      RAISE EXCEPTION 'RUNNING ExtractionRun requires startedAt and no finishedAt/error';
    END IF;
  ELSIF NEW."status" = 'SUCCEEDED' THEN
    IF NEW."finishedAt" IS NULL OR NEW."error" IS NOT NULL THEN
      RAISE EXCEPTION 'SUCCEEDED ExtractionRun requires finishedAt and no error';
    END IF;
    SELECT EXISTS (
      SELECT 1
      FROM "ExtractedPage" p
      WHERE p."workspaceId" = NEW."workspaceId"
        AND p."extractionRunId" = NEW."id"
    ) INTO has_page;
    IF NOT has_page THEN
      RAISE EXCEPTION 'SUCCEEDED ExtractionRun requires at least one ExtractedPage';
    END IF;
  ELSIF NEW."status" = 'FAILED' THEN
    IF NEW."finishedAt" IS NULL THEN
      RAISE EXCEPTION 'FAILED ExtractionRun requires finishedAt';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 6. A page can be inserted/updated/deleted only while its parent run is
--    RUNNING. The parent row is locked FOR UPDATE so page mutation and the
--    RUNNING -> SUCCEEDED transition serialize instead of racing. Cascades
--    from an explicitly deleted parent run/version/workspace (trigger depth
--    > 1) are allowed; direct writes to terminal snapshots are not.
CREATE OR REPLACE FUNCTION "t3_2_extracted_page_status_guard"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_workspace text;
  v_run text;
  v_status "ExtractionRunStatus";
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_workspace := OLD."workspaceId";
    v_run := OLD."extractionRunId";
    IF pg_trigger_depth() > 1 THEN
      RETURN OLD;
    END IF;
  ELSE
    v_workspace := NEW."workspaceId";
    v_run := NEW."extractionRunId";
  END IF;

  SELECT r."status"
    INTO v_status
    FROM "ExtractionRun" r
   WHERE r."workspaceId" = v_workspace
     AND r."id" = v_run
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ExtractedPage parent ExtractionRun was not found in this Workspace';
  END IF;
  IF v_status IS DISTINCT FROM 'RUNNING' THEN
    RAISE EXCEPTION 'ExtractedPage may only be inserted, updated or deleted while its ExtractionRun is RUNNING (current %)', v_status;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "ExtractedPage_status_guard"
  BEFORE INSERT OR UPDATE OR DELETE ON "ExtractedPage"
  FOR EACH ROW
  EXECUTE FUNCTION "t3_2_extracted_page_status_guard"();

-- 7. Blocks follow the same parent-run status and locking rules.
CREATE OR REPLACE FUNCTION "t3_2_extraction_block_status_guard"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_workspace text;
  v_run text;
  v_status "ExtractionRunStatus";
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_workspace := OLD."workspaceId";
    v_run := OLD."extractionRunId";
    IF pg_trigger_depth() > 1 THEN
      RETURN OLD;
    END IF;
  ELSE
    v_workspace := NEW."workspaceId";
    v_run := NEW."extractionRunId";
  END IF;

  SELECT r."status"
    INTO v_status
    FROM "ExtractionRun" r
   WHERE r."workspaceId" = v_workspace
     AND r."id" = v_run
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ExtractionBlock parent ExtractionRun was not found in this Workspace';
  END IF;
  IF v_status IS DISTINCT FROM 'RUNNING' THEN
    RAISE EXCEPTION 'ExtractionBlock may only be inserted, updated or deleted while its ExtractionRun is RUNNING (current %)', v_status;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "ExtractionBlock_status_guard"
  BEFORE INSERT OR UPDATE OR DELETE ON "ExtractionBlock"
  FOR EACH ROW
  EXECUTE FUNCTION "t3_2_extraction_block_status_guard"();

-- 8. Direct deletion of a completed run is rejected. A parent DocumentVersion/
--    Workspace cascade (trigger depth > 1) remains possible so existing
--    lifecycle deletion is not broken; an explicit retention operation can be
--    introduced later with its own authorization.
CREATE OR REPLACE FUNCTION "t3_2_extraction_run_delete_guard"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD."status" IN ('SUCCEEDED', 'FAILED')
     AND pg_trigger_depth() = 1 THEN
    RAISE EXCEPTION 'Completed ExtractionRun cannot be deleted directly; use an approved retention operation';
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER "ExtractionRun_delete_guard"
  BEFORE DELETE ON "ExtractionRun"
  FOR EACH ROW
  EXECUTE FUNCTION "t3_2_extraction_run_delete_guard"();

-- 9. Assigning currentVersionId locks the target version row and re-checks its
--    status, serializing against a concurrent status change.
CREATE OR REPLACE FUNCTION "t3_2_enforce_current_version_ready"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_status "DocumentVersionStatus";
BEGIN
  IF NEW."currentVersionId" IS NOT NULL THEN
    SELECT v."status"
      INTO v_status
      FROM "DocumentVersion" v
     WHERE v."workspaceId" = NEW."workspaceId"
       AND v."documentId" = NEW."id"
       AND v."id" = NEW."currentVersionId"
     FOR UPDATE;

    IF NOT FOUND OR v_status IS DISTINCT FROM 'READY' THEN
      RAISE EXCEPTION
        'currentVersionId must reference a READY version of this Workspace and Document';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 10. A version referenced as current cannot leave READY. The pointer update
--     locks the version row, so the two directions serialize without taking a
--     Document row lock here (avoiding a lock-order deadlock).
CREATE OR REPLACE FUNCTION "t3_2_prevent_current_version_downgrade"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_current text;
BEGIN
  IF NEW."status" IS DISTINCT FROM 'READY' THEN
    SELECT d."currentVersionId"
      INTO v_current
      FROM "Document" d
     WHERE d."workspaceId" = NEW."workspaceId"
       AND d."id" = NEW."documentId";

    IF FOUND AND v_current = NEW."id" THEN
      RAISE EXCEPTION 'The current DocumentVersion must remain READY';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "DocumentVersion_current_status_guard"
  BEFORE INSERT OR UPDATE OF "status" ON "DocumentVersion"
  FOR EACH ROW
  EXECUTE FUNCTION "t3_2_prevent_current_version_downgrade"();
