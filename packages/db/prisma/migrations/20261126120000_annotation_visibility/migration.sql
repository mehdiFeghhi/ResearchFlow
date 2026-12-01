-- P3-T01 — Annotation visibility foundation (additive).
--
-- This migration introduces the physical PERSONAL/WORKSPACE model without
-- changing any read path. Enforcement lands in P3-T02; this migration only
-- makes the data available.
--
-- Backfill: PostgreSQL fills every existing "Annotation" row with the new
-- NOT NULL DEFAULT 'WORKSPACE' as part of ADD COLUMN. No separate UPDATE is
-- needed, and no existing field is rewritten. "sharedAt" is nullable and
-- remains NULL for existing rows (they were never explicitly shared).
--
-- Deliberately excluded from T01: sharedById, author/actor snapshots, FK
-- action changes, archive fields, Note/Finding, and any contribution table.
-- The actor of a future share operation is recorded by AuditEvent.

-- CreateEnum
CREATE TYPE "Visibility" AS ENUM ('PERSONAL', 'WORKSPACE');

-- AlterTable
ALTER TABLE "Annotation"
  ADD COLUMN "visibility" "Visibility" NOT NULL DEFAULT 'WORKSPACE',
  ADD COLUMN "sharedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Annotation_workspaceId_visibility_authorId_idx"
  ON "Annotation"("workspaceId", "visibility", "authorId");

-- CreateIndex
CREATE INDEX "Annotation_workspaceId_paperId_visibility_idx"
  ON "Annotation"("workspaceId", "paperId", "visibility");
