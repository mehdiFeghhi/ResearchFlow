-- P2-T03.1 — Explicit archive-operation identity (additive).
--
-- A timestamp records *when* a topic was archived; it is not a reliable
-- operation identifier. This migration adds one nullable UUID column shared by
-- every topic archived by the same request. All archive operations executed
-- after this migration receive a fresh application-generated UUID, so two
-- operations in the same millisecond remain distinct.
--
-- Existing rows are preserved exactly:
--   * visible topics keep `archivedAt = NULL` and get `archiveBatchId = NULL`;
--   * archived topics keep their existing `archivedAt` and get
--     `archiveBatchId = NULL`.
--
-- The migration deliberately does NOT invent historical batch membership. A
-- legacy archived row with a NULL batch id is restored individually by the
-- service; it cannot belong to a batch that was never recorded.
ALTER TABLE "Topic" ADD COLUMN "archiveBatchId" TEXT;

-- Restore resolves exactly one archive operation inside one workspace.
CREATE INDEX "Topic_workspaceId_archiveBatchId_idx"
  ON "Topic"("workspaceId", "archiveBatchId");

-- A batch id can only describe an archived row. The inverse is intentionally
-- not required: legacy archived rows legitimately have a NULL batch id.
ALTER TABLE "Topic" ADD CONSTRAINT "Topic_archive_batch_requires_timestamp"
  CHECK ("archiveBatchId" IS NULL OR "archivedAt" IS NOT NULL);
