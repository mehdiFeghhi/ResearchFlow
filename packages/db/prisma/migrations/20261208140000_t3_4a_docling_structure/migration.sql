-- T3-4a Docling extension — additive structural provenance.
--
-- Nothing is rewritten or dropped. Existing ExtractedPage/ExtractionBlock rows
-- keep NULL for the new nullable columns, which are only populated by the
-- Docling structured pipeline (parser identity remains on ExtractionRun).

ALTER TABLE "ExtractedPage"
  ADD COLUMN "ocrModel" TEXT,
  ADD COLUMN "ocrModelVersion" TEXT;

ALTER TABLE "ExtractionBlock"
  ADD COLUMN "headingLevel" INTEGER;

ALTER TABLE "ExtractionBlock"
  ADD CONSTRAINT "ExtractionBlock_headingLevel_range"
  CHECK ("headingLevel" IS NULL OR ("headingLevel" >= 1 AND "headingLevel" <= 6));
