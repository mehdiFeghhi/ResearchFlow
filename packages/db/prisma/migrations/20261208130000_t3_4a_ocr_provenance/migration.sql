-- T3-4a OCR extension — additive page provenance and deterministic no-text outcome.
--
-- No existing row is rewritten. Existing ExtractedPage rows default to
-- DIRECT_TEXT; OCR columns remain NULL. The new DocumentVersionStatus value is
-- not used by this migration, only added to the enum for the application.

CREATE TYPE "PageTextSource" AS ENUM ('DIRECT_TEXT', 'OCR', 'NO_TEXT', 'OCR_FAILED');

ALTER TYPE "DocumentVersionStatus" ADD VALUE IF NOT EXISTS 'NO_EXTRACTABLE_TEXT';

ALTER TABLE "ExtractedPage"
  ADD COLUMN "textSource" "PageTextSource" NOT NULL DEFAULT 'DIRECT_TEXT',
  ADD COLUMN "ocrConfidence" DOUBLE PRECISION,
  ADD COLUMN "ocrProvider" TEXT,
  ADD COLUMN "ocrProviderVersion" TEXT,
  ADD COLUMN "ocrError" TEXT;

ALTER TABLE "ExtractedPage"
  ADD CONSTRAINT "ExtractedPage_ocrConfidence_range"
  CHECK ("ocrConfidence" IS NULL OR ("ocrConfidence" >= 0 AND "ocrConfidence" <= 1));

-- Supports coverage queries without changing the canonical page ordering.
CREATE INDEX "ExtractedPage_workspaceId_extractionRunId_textSource_idx"
  ON "ExtractedPage"("workspaceId", "extractionRunId", "textSource");
