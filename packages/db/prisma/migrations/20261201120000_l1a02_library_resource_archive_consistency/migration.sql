-- L1a-02 — allow historical archived LibraryResource rows without an invented
-- archivedAt timestamp.
--
-- WorkspacePaper has no authoritative archivedAt column. Archived rows may
-- only have `updatedAt`, which is not an archive event timestamp. L1a-02 must
-- map archived WorkspacePaper rows to ARCHIVED LibraryResources without
-- fabricating history, so archivedAt remains NULL for those backfilled rows.
--
-- ACTIVE rows still must not carry archivedAt. Live archive actions continue to
-- write the actual event timestamp.

ALTER TABLE "LibraryResource"
  DROP CONSTRAINT "LibraryResource_archive_consistency";

ALTER TABLE "LibraryResource"
  ADD CONSTRAINT "LibraryResource_archive_consistency"
  CHECK ("state" = 'ARCHIVED' OR "archivedAt" IS NULL);
