-- T3-1 follow-up — enforce that a DocumentVersion's PaperFile belongs to the
-- same Paper as its parent Document, in addition to the same Workspace.
--
-- The T3-1 schema proved workspace identity only:
--   DocumentVersion(workspaceId, documentId) -> Document(workspaceId, id)
--   DocumentVersion(workspaceId, paperFileId) -> PaperFile(ownerWorkspaceId, id)
-- That allowed Document(paperId = P1) to cite PaperFile(paperId = P2) when both
-- were owned by the same Workspace.
--
-- The smallest database-enforced correction is a redundant `paperId` on
-- DocumentVersion plus two composite foreign keys:
--   (workspaceId, documentId, paperId) -> Document(workspaceId, id, paperId)
--   (workspaceId, paperId, paperFileId) -> PaperFile(ownerWorkspaceId, paperId, id)
-- `paperId` therefore has to equal both the parent Document's Paper and the
-- referenced PaperFile's Paper; it cannot drift through application writes.
--
-- Existing rows are backfilled only from their parent Document. No PaperFile
-- ownership is inferred or assigned. If an existing row already cites a
-- different Paper, the migration stops with an explicit error rather than
-- rewriting either side. Legacy PaperFile rows with ownerWorkspaceId = NULL
-- remain unchanged and remain ineligible for DocumentVersion references.

-- 1. Add the Paper identity column without making it NOT NULL yet.
ALTER TABLE "DocumentVersion" ADD COLUMN "paperId" TEXT;

-- 2. Backfill Paper identity from the parent Document. This is not an ownership
--    assignment: `documentId` already points at a Document that owns a Paper.
UPDATE "DocumentVersion" AS dv
SET "paperId" = d."paperId"
FROM "Document" AS d
WHERE d."workspaceId" = dv."workspaceId"
  AND d."id" = dv."documentId";

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "DocumentVersion" WHERE "paperId" IS NULL) THEN
    RAISE EXCEPTION
      'T3-1 follow-up: a DocumentVersion has no resolvable parent Document paperId';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "DocumentVersion" dv
    JOIN "PaperFile" pf ON pf."id" = dv."paperFileId"
    WHERE pf."ownerWorkspaceId" IS DISTINCT FROM dv."workspaceId"
       OR pf."paperId" IS DISTINCT FROM dv."paperId"
  ) THEN
    RAISE EXCEPTION
      'T3-1 follow-up: existing DocumentVersion rows cite a PaperFile from a different Workspace or Paper; resolve them before applying this migration';
  END IF;
END $$;

ALTER TABLE "DocumentVersion" ALTER COLUMN "paperId" SET NOT NULL;

-- 3. Composite FK targets carrying the Paper identity.
CREATE UNIQUE INDEX "Document_workspaceId_id_paperId_key"
  ON "Document"("workspaceId", "id", "paperId");

CREATE UNIQUE INDEX "PaperFile_ownerWorkspaceId_paperId_id_key"
  ON "PaperFile"("ownerWorkspaceId", "paperId", "id");

-- 4. Replace the Workspace-only relationships with Workspace + Paper
--    relationships. The new constraints are strictly stronger; the old
--    redundant constraints are removed so the schema has one source of truth.
ALTER TABLE "DocumentVersion"
  DROP CONSTRAINT "DocumentVersion_workspaceId_documentId_fkey";

ALTER TABLE "DocumentVersion"
  DROP CONSTRAINT "DocumentVersion_workspaceId_paperFileId_fkey";

ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_workspaceId_documentId_paperId_fkey"
  FOREIGN KEY ("workspaceId", "documentId", "paperId")
  REFERENCES "Document"("workspaceId", "id", "paperId")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_workspaceId_paperId_paperFileId_fkey"
  FOREIGN KEY ("workspaceId", "paperId", "paperFileId")
  REFERENCES "PaperFile"("ownerWorkspaceId", "paperId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
