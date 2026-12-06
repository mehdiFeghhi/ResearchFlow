-- T3-3 — Workspace-scoped chunk persistence and explicit active chunk pointers.
--
-- Additive only. No existing T3-1/T3-2 table, column, row or pointer is
-- rewritten. A chunk set is built from one SUCCEEDED ExtractionRun; chunks are
-- immutable once written; the active set is selected only by the explicit
-- DocumentVersion.activeChunkSetId pointer.

-- CreateEnum
CREATE TYPE "ChunkSetStatus" AS ENUM ('BUILDING', 'READY', 'FAILED');

-- AlterTable
ALTER TABLE "DocumentVersion" ADD COLUMN     "activeChunkSetId" TEXT;

-- CreateTable
CREATE TABLE "ChunkSet" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "documentVersionId" TEXT NOT NULL,
    "extractionRunId" TEXT NOT NULL,
    "chunkerVersion" TEXT NOT NULL,
    "configHash" TEXT NOT NULL,
    "status" "ChunkSetStatus" NOT NULL DEFAULT 'BUILDING',
    "error" TEXT,
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChunkSet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentChunk" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "chunkSetId" TEXT NOT NULL,
    "documentVersionId" TEXT NOT NULL,
    "extractionRunId" TEXT NOT NULL,
    "pageId" TEXT NOT NULL,
    "ord" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "blockKind" "BlockKind" NOT NULL,
    "pageNumber" INTEGER NOT NULL,
    "endPage" INTEGER NOT NULL,
    "sectionPath" TEXT,
    "bbox" JSONB,
    "charStart" INTEGER,
    "charEnd" INTEGER,
    "tokenCount" INTEGER NOT NULL,
    "chunkKey" TEXT NOT NULL,
    "searchVector" tsvector,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentChunk_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
-- Composite target so a chunk's denormalized page number is proven against the
-- referenced ExtractedPage row, not merely the page id.
CREATE UNIQUE INDEX "ExtractedPage_workspaceId_extractionRunId_id_pageNumber_key" ON "ExtractedPage"("workspaceId", "extractionRunId", "id", "pageNumber");

-- CreateIndex
CREATE INDEX "ChunkSet_workspaceId_documentVersionId_status_idx" ON "ChunkSet"("workspaceId", "documentVersionId", "status");

-- CreateIndex
CREATE INDEX "ChunkSet_workspaceId_extractionRunId_idx" ON "ChunkSet"("workspaceId", "extractionRunId");

-- CreateIndex
CREATE UNIQUE INDEX "ChunkSet_workspaceId_id_key" ON "ChunkSet"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ChunkSet_workspaceId_documentVersionId_id_key" ON "ChunkSet"("workspaceId", "documentVersionId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ChunkSet_workspaceId_id_documentVersionId_extractionRunId_key" ON "ChunkSet"("workspaceId", "id", "documentVersionId", "extractionRunId");

-- CreateIndex
CREATE INDEX "DocumentChunk_workspaceId_documentVersionId_idx" ON "DocumentChunk"("workspaceId", "documentVersionId");

-- CreateIndex
CREATE INDEX "DocumentChunk_workspaceId_chunkSetId_pageNumber_idx" ON "DocumentChunk"("workspaceId", "chunkSetId", "pageNumber");

-- CreateIndex
CREATE INDEX "DocumentChunk_searchVector_idx" ON "DocumentChunk" USING GIN ("searchVector");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentChunk_workspaceId_id_key" ON "DocumentChunk"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentChunk_workspaceId_chunkSetId_ord_key" ON "DocumentChunk"("workspaceId", "chunkSetId", "ord");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentChunk_workspaceId_chunkSetId_chunkKey_key" ON "DocumentChunk"("workspaceId", "chunkSetId", "chunkKey");

-- CreateIndex
CREATE INDEX "DocumentVersion_workspaceId_activeChunkSetId_idx" ON "DocumentVersion"("workspaceId", "activeChunkSetId");

-- AddForeignKey
ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_workspaceId_id_activeChunkSetId_fkey" FOREIGN KEY ("workspaceId", "id", "activeChunkSetId") REFERENCES "ChunkSet"("workspaceId", "documentVersionId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChunkSet" ADD CONSTRAINT "ChunkSet_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChunkSet" ADD CONSTRAINT "ChunkSet_workspaceId_documentVersionId_fkey" FOREIGN KEY ("workspaceId", "documentVersionId") REFERENCES "DocumentVersion"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChunkSet" ADD CONSTRAINT "ChunkSet_workspaceId_documentVersionId_extractionRunId_fkey" FOREIGN KEY ("workspaceId", "documentVersionId", "extractionRunId") REFERENCES "ExtractionRun"("workspaceId", "documentVersionId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentChunk" ADD CONSTRAINT "DocumentChunk_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentChunk" ADD CONSTRAINT "DocumentChunk_workspaceId_chunkSetId_documentVersionId_ext_fkey" FOREIGN KEY ("workspaceId", "chunkSetId", "documentVersionId", "extractionRunId") REFERENCES "ChunkSet"("workspaceId", "id", "documentVersionId", "extractionRunId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
-- The FK includes `pageNumber`, so the denormalized page provenance must agree
-- with the referenced ExtractedPage row.
ALTER TABLE "DocumentChunk" ADD CONSTRAINT "DocumentChunk_workspaceId_extractionRunId_pageId_pageNumbe_fkey" FOREIGN KEY ("workspaceId", "extractionRunId", "pageId", "pageNumber") REFERENCES "ExtractedPage"("workspaceId", "extractionRunId", "id", "pageNumber") ON DELETE CASCADE ON UPDATE CASCADE;

-- T3-3 domain checks. Prisma does not model CHECK constraints; the migration
-- and the database remain the source of truth for these invariants.
ALTER TABLE "DocumentChunk"
  ADD CONSTRAINT "DocumentChunk_ord_nonnegative" CHECK ("ord" >= 0),
  ADD CONSTRAINT "DocumentChunk_pageNumber_positive" CHECK ("pageNumber" > 0),
  -- T3-3 blocks are single-page, so a chunk's start and end page must be the
  -- same and (via the composite FK above) match the referenced page row.
  ADD CONSTRAINT "DocumentChunk_page_range" CHECK ("endPage" = "pageNumber"),
  ADD CONSTRAINT "DocumentChunk_tokenCount_positive" CHECK ("tokenCount" > 0),
  ADD CONSTRAINT "DocumentChunk_char_range" CHECK (
    ("charStart" IS NULL OR "charStart" >= 0)
    AND ("charEnd" IS NULL OR "charEnd" >= 0)
    AND ("charStart" IS NULL OR "charEnd" IS NULL OR "charEnd" >= "charStart")
  );

-- The lexical vector is derived from the immutable chunk text. T3-3 does not
-- implement retrieval; T3-7 consumes this GIN-indexed column. `simple` is used
-- deliberately: the product stores English and Simplified Chinese content, so a
-- language-specific stemmer would be incorrect.
CREATE OR REPLACE FUNCTION "t3_3_set_chunk_search_vector"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW."searchVector" := to_tsvector('simple', COALESCE(NEW."text", ''));
  RETURN NEW;
END;
$$;

CREATE TRIGGER "DocumentChunk_search_vector"
  BEFORE INSERT OR UPDATE OF "text" ON "DocumentChunk"
  FOR EACH ROW
  EXECUTE FUNCTION "t3_3_set_chunk_search_vector"();

-- A new chunk set must start BUILDING and carry no completion metadata.
CREATE OR REPLACE FUNCTION "t3_3_enforce_chunk_set_initial_state"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."status" IS DISTINCT FROM 'BUILDING' THEN
    RAISE EXCEPTION 'ChunkSet must be created in BUILDING state, not %', NEW."status";
  END IF;
  IF NEW."error" IS NOT NULL OR NEW."finishedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'ChunkSet must be created without error or finishedAt';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "ChunkSet_initial_state_guard"
  BEFORE INSERT ON "ChunkSet"
  FOR EACH ROW
  EXECUTE FUNCTION "t3_3_enforce_chunk_set_initial_state"();

-- Chunk-set provenance is immutable from creation. BUILDING -> READY/FAILED is
-- the only transition. READY requires at least one persisted chunk. Terminal
-- sets are fully frozen.
CREATE OR REPLACE FUNCTION "t3_3_enforce_chunk_set_transition"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  has_chunk boolean;
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."workspaceId" IS DISTINCT FROM OLD."workspaceId"
     OR NEW."documentVersionId" IS DISTINCT FROM OLD."documentVersionId"
     OR NEW."extractionRunId" IS DISTINCT FROM OLD."extractionRunId"
     OR NEW."chunkerVersion" IS DISTINCT FROM OLD."chunkerVersion"
     OR NEW."configHash" IS DISTINCT FROM OLD."configHash"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'ChunkSet identity and provenance are immutable';
  END IF;

  IF OLD."status" IN ('READY', 'FAILED') THEN
    IF NEW."status" IS DISTINCT FROM OLD."status"
       OR NEW."error" IS DISTINCT FROM OLD."error"
       OR NEW."finishedAt" IS DISTINCT FROM OLD."finishedAt"
       OR NEW."updatedAt" IS DISTINCT FROM OLD."updatedAt" THEN
      RAISE EXCEPTION 'ChunkSet terminal state is immutable (was %)', OLD."status";
    END IF;
    RETURN NEW;
  END IF;

  IF NEW."status" IS DISTINCT FROM OLD."status" THEN
    IF NOT (OLD."status" = 'BUILDING' AND NEW."status" IN ('READY', 'FAILED')) THEN
      RAISE EXCEPTION 'Invalid ChunkSet state transition % -> %', OLD."status", NEW."status";
    END IF;

    IF NEW."status" = 'READY' THEN
      IF NEW."finishedAt" IS NULL OR NEW."error" IS NOT NULL THEN
        RAISE EXCEPTION 'READY ChunkSet requires finishedAt and no error';
      END IF;
      SELECT EXISTS (
        SELECT 1
        FROM "DocumentChunk" c
        WHERE c."workspaceId" = NEW."workspaceId"
          AND c."chunkSetId" = NEW."id"
      ) INTO has_chunk;
      IF NOT has_chunk THEN
        RAISE EXCEPTION 'READY ChunkSet requires at least one DocumentChunk';
      END IF;
    ELSIF NEW."status" = 'FAILED' THEN
      IF NEW."finishedAt" IS NULL THEN
        RAISE EXCEPTION 'FAILED ChunkSet requires finishedAt';
      END IF;
    END IF;
  ELSIF NEW."error" IS DISTINCT FROM OLD."error"
     OR NEW."finishedAt" IS DISTINCT FROM OLD."finishedAt" THEN
    RAISE EXCEPTION 'ChunkSet operational metadata may only change with a state transition';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "ChunkSet_transition_guard"
  BEFORE UPDATE ON "ChunkSet"
  FOR EACH ROW
  EXECUTE FUNCTION "t3_3_enforce_chunk_set_transition"();

-- Chunks may be inserted/deleted only while their parent set is BUILDING. The
-- parent row is locked FOR UPDATE so a write and the BUILDING -> READY
-- transition serialize instead of racing. Cascades from an explicitly deleted
-- parent (trigger depth > 1) are allowed.
CREATE OR REPLACE FUNCTION "t3_3_document_chunk_status_guard"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_workspace text;
  v_chunk_set text;
  v_status "ChunkSetStatus";
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_workspace := OLD."workspaceId";
    v_chunk_set := OLD."chunkSetId";
    IF pg_trigger_depth() > 1 THEN
      RETURN OLD;
    END IF;
  ELSE
    v_workspace := NEW."workspaceId";
    v_chunk_set := NEW."chunkSetId";
  END IF;

  SELECT s."status"
    INTO v_status
    FROM "ChunkSet" s
   WHERE s."workspaceId" = v_workspace
     AND s."id" = v_chunk_set
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'DocumentChunk parent ChunkSet was not found in this Workspace';
  END IF;
  IF v_status IS DISTINCT FROM 'BUILDING' THEN
    RAISE EXCEPTION 'DocumentChunk may only be inserted or deleted while its ChunkSet is BUILDING (current %)', v_status;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "DocumentChunk_status_guard"
  BEFORE INSERT OR DELETE ON "DocumentChunk"
  FOR EACH ROW
  EXECUTE FUNCTION "t3_3_document_chunk_status_guard"();

-- Chunk content is write-once. Corrections and re-chunking create a new set.
CREATE OR REPLACE FUNCTION "t3_3_prevent_document_chunk_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'DocumentChunk rows are immutable; create a new ChunkSet instead';
END;
$$;

CREATE TRIGGER "DocumentChunk_immutable_guard"
  BEFORE UPDATE ON "DocumentChunk"
  FOR EACH ROW
  EXECUTE FUNCTION "t3_3_prevent_document_chunk_mutation"();

-- Direct deletion of a completed chunk set is rejected. A parent
-- DocumentVersion/Workspace cascade (trigger depth > 1) remains possible until
-- an approved retention operation is introduced (D-26).
CREATE OR REPLACE FUNCTION "t3_3_chunk_set_delete_guard"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD."status" IN ('READY', 'FAILED')
     AND pg_trigger_depth() = 1 THEN
    RAISE EXCEPTION 'Completed ChunkSet cannot be deleted directly; use an approved retention operation';
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER "ChunkSet_delete_guard"
  BEFORE DELETE ON "ChunkSet"
  FOR EACH ROW
  EXECUTE FUNCTION "t3_3_chunk_set_delete_guard"();

-- The active chunk set pointer must reference a READY set of this exact
-- Workspace and DocumentVersion, and the set must have been built from the
-- currently active ExtractionRun. Fetching the set row FOR UPDATE serializes
-- the pointer update against chunk writes and the READY transition.
CREATE OR REPLACE FUNCTION "t3_3_enforce_active_chunk_set_ready"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_status "ChunkSetStatus";
  v_run text;
BEGIN
  IF NEW."activeChunkSetId" IS NOT NULL THEN
    SELECT cs."status", cs."extractionRunId"
      INTO v_status, v_run
      FROM "ChunkSet" cs
     WHERE cs."workspaceId" = NEW."workspaceId"
       AND cs."documentVersionId" = NEW."id"
       AND cs."id" = NEW."activeChunkSetId"
     FOR UPDATE;

    IF NOT FOUND OR v_status IS DISTINCT FROM 'READY' THEN
      RAISE EXCEPTION
        'activeChunkSetId must reference a READY ChunkSet of this Workspace and DocumentVersion';
    END IF;
    IF NEW."activeExtractionRunId" IS NULL OR v_run IS DISTINCT FROM NEW."activeExtractionRunId" THEN
      RAISE EXCEPTION
        'activeChunkSetId must be built from the active ExtractionRun of this DocumentVersion';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "DocumentVersion_active_chunk_set_guard"
  BEFORE INSERT OR UPDATE OF "activeChunkSetId", "activeExtractionRunId" ON "DocumentVersion"
  FOR EACH ROW
  EXECUTE FUNCTION "t3_3_enforce_active_chunk_set_ready"();
