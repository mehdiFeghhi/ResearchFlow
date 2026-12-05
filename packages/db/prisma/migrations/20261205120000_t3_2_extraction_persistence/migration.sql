-- CreateEnum
CREATE TYPE "ExtractionRunStatus" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "BlockKind" AS ENUM ('PARAGRAPH', 'HEADING', 'TABLE', 'FIGURE', 'LIST', 'CODE');

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "currentVersionId" TEXT;

-- AlterTable
ALTER TABLE "DocumentVersion" ADD COLUMN     "activeExtractionRunId" TEXT,
ADD COLUMN     "extractor" TEXT;

-- CreateTable
CREATE TABLE "ExtractionRun" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "documentVersionId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'extract',
    "status" "ExtractionRunStatus" NOT NULL DEFAULT 'QUEUED',
    "backgroundTaskId" TEXT,
    "idempotencyKey" TEXT,
    "engine" TEXT,
    "engineVersion" TEXT,
    "configHash" TEXT,
    "error" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExtractionRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExtractedPage" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "extractionRunId" TEXT NOT NULL,
    "pageNumber" INTEGER NOT NULL,
    "widthPt" DOUBLE PRECISION NOT NULL,
    "heightPt" DOUBLE PRECISION NOT NULL,
    "rotation" INTEGER NOT NULL DEFAULT 0,
    "text" TEXT NOT NULL,
    "textSha256" TEXT NOT NULL,
    "pageLabel" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExtractedPage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExtractionBlock" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "extractionRunId" TEXT NOT NULL,
    "pageId" TEXT NOT NULL,
    "ord" INTEGER NOT NULL,
    "kind" "BlockKind" NOT NULL,
    "text" TEXT NOT NULL,
    "bbox" JSONB,
    "sectionPath" TEXT,
    "charStart" INTEGER,
    "charEnd" INTEGER,
    "tableMeta" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExtractionBlock_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ExtractionRun_workspaceId_documentVersionId_status_idx" ON "ExtractionRun"("workspaceId", "documentVersionId", "status");

-- CreateIndex
CREATE INDEX "ExtractionRun_workspaceId_documentVersionId_createdAt_idx" ON "ExtractionRun"("workspaceId", "documentVersionId", "createdAt");

-- CreateIndex
CREATE INDEX "ExtractionRun_workspaceId_backgroundTaskId_idx" ON "ExtractionRun"("workspaceId", "backgroundTaskId");

-- CreateIndex
CREATE UNIQUE INDEX "ExtractionRun_workspaceId_documentVersionId_id_key" ON "ExtractionRun"("workspaceId", "documentVersionId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ExtractionRun_workspaceId_id_key" ON "ExtractionRun"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ExtractionRun_workspaceId_idempotencyKey_key" ON "ExtractionRun"("workspaceId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "ExtractedPage_workspaceId_extractionRunId_idx" ON "ExtractedPage"("workspaceId", "extractionRunId");

-- CreateIndex
CREATE UNIQUE INDEX "ExtractedPage_workspaceId_id_key" ON "ExtractedPage"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ExtractedPage_workspaceId_extractionRunId_id_key" ON "ExtractedPage"("workspaceId", "extractionRunId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ExtractedPage_workspaceId_extractionRunId_pageNumber_key" ON "ExtractedPage"("workspaceId", "extractionRunId", "pageNumber");

-- CreateIndex
CREATE INDEX "ExtractionBlock_workspaceId_extractionRunId_pageId_ord_idx" ON "ExtractionBlock"("workspaceId", "extractionRunId", "pageId", "ord");

-- CreateIndex
CREATE UNIQUE INDEX "ExtractionBlock_workspaceId_id_key" ON "ExtractionBlock"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ExtractionBlock_workspaceId_extractionRunId_ord_key" ON "ExtractionBlock"("workspaceId", "extractionRunId", "ord");

-- CreateIndex
CREATE INDEX "Document_workspaceId_currentVersionId_idx" ON "Document"("workspaceId", "currentVersionId");

-- CreateIndex
CREATE INDEX "DocumentVersion_workspaceId_activeExtractionRunId_idx" ON "DocumentVersion"("workspaceId", "activeExtractionRunId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentVersion_workspaceId_documentId_id_key" ON "DocumentVersion"("workspaceId", "documentId", "id");

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_workspaceId_id_currentVersionId_fkey" FOREIGN KEY ("workspaceId", "id", "currentVersionId") REFERENCES "DocumentVersion"("workspaceId", "documentId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_workspaceId_id_activeExtractionRunId_fkey" FOREIGN KEY ("workspaceId", "id", "activeExtractionRunId") REFERENCES "ExtractionRun"("workspaceId", "documentVersionId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractionRun" ADD CONSTRAINT "ExtractionRun_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractionRun" ADD CONSTRAINT "ExtractionRun_workspaceId_documentVersionId_fkey" FOREIGN KEY ("workspaceId", "documentVersionId") REFERENCES "DocumentVersion"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractedPage" ADD CONSTRAINT "ExtractedPage_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractedPage" ADD CONSTRAINT "ExtractedPage_workspaceId_extractionRunId_fkey" FOREIGN KEY ("workspaceId", "extractionRunId") REFERENCES "ExtractionRun"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractionBlock" ADD CONSTRAINT "ExtractionBlock_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractionBlock" ADD CONSTRAINT "ExtractionBlock_workspaceId_extractionRunId_fkey" FOREIGN KEY ("workspaceId", "extractionRunId") REFERENCES "ExtractionRun"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractionBlock" ADD CONSTRAINT "ExtractionBlock_workspaceId_extractionRunId_pageId_fkey" FOREIGN KEY ("workspaceId", "extractionRunId", "pageId") REFERENCES "ExtractedPage"("workspaceId", "extractionRunId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- T3-2 domain checks (Prisma does not model CHECK constraints; the migration
-- and the database remain the source of truth for these invariants).
ALTER TABLE "ExtractedPage"
  ADD CONSTRAINT "ExtractedPage_pageNumber_positive" CHECK ("pageNumber" > 0),
  ADD CONSTRAINT "ExtractedPage_dimensions_positive" CHECK ("widthPt" > 0 AND "heightPt" > 0),
  ADD CONSTRAINT "ExtractedPage_rotation_valid" CHECK ("rotation" IN (0, 90, 180, 270));

ALTER TABLE "ExtractionBlock"
  ADD CONSTRAINT "ExtractionBlock_ord_nonnegative" CHECK ("ord" >= 0),
  ADD CONSTRAINT "ExtractionBlock_char_range" CHECK (
    ("charStart" IS NULL OR "charStart" >= 0)
    AND ("charEnd" IS NULL OR "charEnd" >= 0)
    AND ("charStart" IS NULL OR "charEnd" IS NULL OR "charEnd" >= "charStart")
  );

-- ExtractionRun identity is immutable, and only the documented state machine
-- may change status. A failed or running run can never become active because
-- activation reads this terminal SUCCEEDED state.
--
-- A new run must start QUEUED: creation is never an implicit success or
-- activation, even for a caller that bypasses the repository.
CREATE OR REPLACE FUNCTION "t3_2_enforce_extraction_run_initial_state"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."status" IS DISTINCT FROM 'QUEUED' THEN
    RAISE EXCEPTION 'ExtractionRun must be created in QUEUED state, not %', NEW."status";
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "ExtractionRun_initial_state_guard"
  BEFORE INSERT ON "ExtractionRun"
  FOR EACH ROW
  EXECUTE FUNCTION "t3_2_enforce_extraction_run_initial_state"();

CREATE OR REPLACE FUNCTION "t3_2_enforce_extraction_run_transition"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."workspaceId" IS DISTINCT FROM OLD."workspaceId"
     OR NEW."documentVersionId" IS DISTINCT FROM OLD."documentVersionId" THEN
    RAISE EXCEPTION 'ExtractionRun identity columns are immutable';
  END IF;

  IF NEW."status" IS DISTINCT FROM OLD."status" THEN
    IF NOT (
      (OLD."status" = 'QUEUED'  AND NEW."status" IN ('RUNNING', 'FAILED'))
      OR (OLD."status" = 'RUNNING' AND NEW."status" IN ('SUCCEEDED', 'FAILED'))
      OR (OLD."status" = 'FAILED'  AND NEW."status" = 'RUNNING')
    ) THEN
      RAISE EXCEPTION 'Invalid ExtractionRun state transition % -> %', OLD."status", NEW."status";
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "ExtractionRun_transition_guard"
  BEFORE UPDATE ON "ExtractionRun"
  FOR EACH ROW
  EXECUTE FUNCTION "t3_2_enforce_extraction_run_transition"();

-- The active extraction pointer can only reference a SUCCEEDED run belonging
-- to the same Workspace and DocumentVersion. The composite FK already enforces
-- the tenant/version relationship; this trigger adds the status condition that
-- a foreign key cannot express.
CREATE OR REPLACE FUNCTION "t3_2_enforce_active_extraction_is_succeeded"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."activeExtractionRunId" IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM "ExtractionRun" r
      WHERE r."workspaceId" = NEW."workspaceId"
        AND r."documentVersionId" = NEW."id"
        AND r."id" = NEW."activeExtractionRunId"
        AND r."status" = 'SUCCEEDED'
    ) THEN
      RAISE EXCEPTION
        'activeExtractionRunId must reference a SUCCEEDED run of this Workspace and DocumentVersion';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "DocumentVersion_active_extraction_guard"
  BEFORE INSERT OR UPDATE OF "activeExtractionRunId" ON "DocumentVersion"
  FOR EACH ROW
  EXECUTE FUNCTION "t3_2_enforce_active_extraction_is_succeeded"();

-- A Document may only point at a READY version that belongs to the same
-- Workspace and Document. The composite FK proves the relationship.
CREATE OR REPLACE FUNCTION "t3_2_enforce_current_version_ready"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."currentVersionId" IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM "DocumentVersion" v
      WHERE v."workspaceId" = NEW."workspaceId"
        AND v."documentId" = NEW."id"
        AND v."id" = NEW."currentVersionId"
        AND v."status" = 'READY'
    ) THEN
      RAISE EXCEPTION
        'currentVersionId must reference a READY version of this Workspace and Document';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "Document_current_version_guard"
  BEFORE INSERT OR UPDATE OF "currentVersionId" ON "Document"
  FOR EACH ROW
  EXECUTE FUNCTION "t3_2_enforce_current_version_ready"();

-- Extraction snapshots are write-once. Corrections/re-extraction create a new
-- run; they never rewrite a page or block that a citation may pin. Deletes are
-- still allowed so the D-26 retention process can prune unreferenced history.
CREATE OR REPLACE FUNCTION "t3_2_prevent_extracted_page_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."workspaceId" IS DISTINCT FROM OLD."workspaceId"
     OR NEW."extractionRunId" IS DISTINCT FROM OLD."extractionRunId"
     OR NEW."pageNumber" IS DISTINCT FROM OLD."pageNumber"
     OR NEW."widthPt" IS DISTINCT FROM OLD."widthPt"
     OR NEW."heightPt" IS DISTINCT FROM OLD."heightPt"
     OR NEW."rotation" IS DISTINCT FROM OLD."rotation"
     OR NEW."text" IS DISTINCT FROM OLD."text"
     OR NEW."textSha256" IS DISTINCT FROM OLD."textSha256" THEN
    RAISE EXCEPTION 'ExtractedPage text, geometry and identity are immutable';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "ExtractedPage_immutable_guard"
  BEFORE UPDATE ON "ExtractedPage"
  FOR EACH ROW
  EXECUTE FUNCTION "t3_2_prevent_extracted_page_mutation"();

CREATE OR REPLACE FUNCTION "t3_2_prevent_extraction_block_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."workspaceId" IS DISTINCT FROM OLD."workspaceId"
     OR NEW."extractionRunId" IS DISTINCT FROM OLD."extractionRunId"
     OR NEW."pageId" IS DISTINCT FROM OLD."pageId"
     OR NEW."ord" IS DISTINCT FROM OLD."ord"
     OR NEW."kind" IS DISTINCT FROM OLD."kind"
     OR NEW."text" IS DISTINCT FROM OLD."text"
     OR NEW."bbox" IS DISTINCT FROM OLD."bbox"
     OR NEW."sectionPath" IS DISTINCT FROM OLD."sectionPath"
     OR NEW."charStart" IS DISTINCT FROM OLD."charStart"
     OR NEW."charEnd" IS DISTINCT FROM OLD."charEnd"
     OR NEW."tableMeta" IS DISTINCT FROM OLD."tableMeta" THEN
    RAISE EXCEPTION 'ExtractionBlock content and identity are immutable';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "ExtractionBlock_immutable_guard"
  BEFORE UPDATE ON "ExtractionBlock"
  FOR EACH ROW
  EXECUTE FUNCTION "t3_2_prevent_extraction_block_mutation"();

