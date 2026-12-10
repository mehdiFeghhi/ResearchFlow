-- M2 — multilingual lexical search representation.
--
-- The canonical DocumentChunk.text remains immutable and unchanged. New chunks
-- persist an application-normalized `searchText` and the explicit normalization
-- version. Existing chunks keep NULL and continue to use their legacy
-- `text`-derived vector; re-chunking is the deliberate upgrade path.
--
-- No extension, generated column, external service or destructive backfill is
-- introduced.

ALTER TABLE "DocumentChunk" ADD COLUMN "searchText" TEXT;
ALTER TABLE "DocumentChunk" ADD COLUMN "searchNormalizationVersion" TEXT;

ALTER TABLE "DocumentChunk"
  ADD CONSTRAINT "DocumentChunk_search_normalization_pair" CHECK (
    ("searchText" IS NULL AND "searchNormalizationVersion" IS NULL)
    OR ("searchText" IS NOT NULL AND "searchNormalizationVersion" IS NOT NULL)
  );

-- The indexed representation is the normalized text when present; older chunks
-- fall back to their canonical text so they remain searchable until re-chunked.
CREATE OR REPLACE FUNCTION "t3_3_set_chunk_search_vector"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW."searchVector" := to_tsvector(
    'simple',
    COALESCE(NEW."searchText", NEW."text", '')
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER "DocumentChunk_search_vector" ON "DocumentChunk";
CREATE TRIGGER "DocumentChunk_search_vector"
  BEFORE INSERT OR UPDATE OF "text", "searchText" ON "DocumentChunk"
  FOR EACH ROW
  EXECUTE FUNCTION "t3_3_set_chunk_search_vector"();
