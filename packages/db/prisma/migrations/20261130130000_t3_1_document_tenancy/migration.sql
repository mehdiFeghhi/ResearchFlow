-- T3-1/D-22 — Workspace-owned document tenancy schema.
--
-- Additive migration:
--   * no existing column is altered or dropped;
--   * no existing row is backfilled or assigned to a Workspace;
--   * legacy PaperFile rows with ownerWorkspaceId = NULL remain valid but
--     cannot be referenced by a DocumentVersion (the composite FK cannot match
--     a NULL owner).
--
-- `Paper` remains the global bibliographic identity. `Document` and
-- `DocumentVersion` are Workspace-owned and are attached to `WorkspacePaper`
-- and `PaperFile` through composite tenant foreign keys.

-- 1. Document-version lifecycle enum (distinct from PaperFile.status and from
--    the extraction-run states introduced in T3-2).
CREATE TYPE "DocumentVersionStatus" AS ENUM ('PENDING', 'PROCESSING', 'READY', 'FAILED');

-- 2. Composite unique target for tenant-safe DocumentVersion -> PaperFile.
--    id is already unique; this makes (ownerWorkspaceId, id) a valid composite
--    FK target. NULL ownerWorkspaceId rows are allowed by PostgreSQL unique
--    semantics and cannot satisfy the non-null composite FK.
CREATE UNIQUE INDEX "PaperFile_ownerWorkspaceId_id_key"
  ON "PaperFile"("ownerWorkspaceId", "id");

-- 3. The Workspace's document representation of one global Paper.
CREATE TABLE "Document" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "paperId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

-- One Document per (Workspace, Paper); composite target for future children.
CREATE UNIQUE INDEX "Document_workspaceId_paperId_key"
  ON "Document"("workspaceId", "paperId");
CREATE UNIQUE INDEX "Document_workspaceId_id_key"
  ON "Document"("workspaceId", "id");
CREATE INDEX "Document_workspaceId_paperId_idx"
  ON "Document"("workspaceId", "paperId");

ALTER TABLE "Document" ADD CONSTRAINT "Document_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- The owning Workspace must already have the Paper in its library. This is the
-- database-level tenancy proof; application predicates are defence in depth.
ALTER TABLE "Document" ADD CONSTRAINT "Document_workspaceId_paperId_fkey"
  FOREIGN KEY ("workspaceId", "paperId") REFERENCES "WorkspacePaper"("workspaceId", "paperId")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- 4. Immutable byte revision of a Document. Active extraction/chunk pointers
--    are intentionally deferred to T3-2.
CREATE TABLE "DocumentVersion" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "paperFileId" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "pageCount" INTEGER,
    "status" "DocumentVersionStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocumentVersion_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DocumentVersion_version_positive" CHECK ("version" > 0)
);

CREATE UNIQUE INDEX "DocumentVersion_documentId_version_key"
  ON "DocumentVersion"("documentId", "version");
CREATE UNIQUE INDEX "DocumentVersion_workspaceId_id_key"
  ON "DocumentVersion"("workspaceId", "id");
CREATE INDEX "DocumentVersion_documentId_status_idx"
  ON "DocumentVersion"("documentId", "status");
CREATE INDEX "DocumentVersion_workspaceId_documentId_idx"
  ON "DocumentVersion"("workspaceId", "documentId");
CREATE INDEX "DocumentVersion_workspaceId_paperFileId_idx"
  ON "DocumentVersion"("workspaceId", "paperFileId");

ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Composite tenant FK: the version and its Document must share a Workspace.
ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_workspaceId_documentId_fkey"
  FOREIGN KEY ("workspaceId", "documentId") REFERENCES "Document"("workspaceId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Composite tenant FK: the referenced private bytes must be owned by the same
-- Workspace. A PaperFile from another Workspace cannot be used. Legacy NULL
-- ownerWorkspaceId rows cannot be referenced. Version rows are never removed
-- implicitly when a PaperFile is deleted.
ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_workspaceId_paperFileId_fkey"
  FOREIGN KEY ("workspaceId", "paperFileId") REFERENCES "PaperFile"("ownerWorkspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
