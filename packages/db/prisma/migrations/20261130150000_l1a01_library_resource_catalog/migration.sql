-- L1a-01 — Research Library catalog and reference schema (additive).
--
-- Scope:
--   * LibraryResource: Workspace-owned catalog/access record for one Paper.
--   * LibraryResourceTask / LibraryResourceProject: append-only reference
--     history, with one active reference per pair.
--   * Enums, indexes, checks and composite tenant foreign keys.
--
-- Deliberately not implemented here:
--   * backfill, access resolver, API, UI, PRIVATE/TASK_PARTICIPANTS behavior;
--   * non-paper documents/formats;
--   * any change to WorkspacePaper, Document, DocumentVersion, PaperFile,
--     extraction, Qdrant or Agent tables.
--
-- `Paper` remains the global bibliographic identity. A LibraryResource must
-- point through `WorkspacePaper(workspaceId, paperId)`, so a Workspace cannot
-- wrap a Paper it does not own. The global Paper row is not modified.

-- 1. Enums -----------------------------------------------------------------

CREATE TYPE "LibraryResourceCategory" AS ENUM (
    'PAPER',
    'BOOK',
    'TECHNICAL_REPORT',
    'DATASET',
    'DOCUMENTATION',
    'OTHER'
);

CREATE TYPE "LibraryAccessScope" AS ENUM (
    'WORKSPACE',
    'PRIVATE',
    'TASK_PARTICIPANTS'
);

CREATE TYPE "LibraryResourceState" AS ENUM (
    'ACTIVE',
    'ARCHIVED'
);

-- 2. LibraryResource -------------------------------------------------------

CREATE TABLE "LibraryResource" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "category" "LibraryResourceCategory" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "ownerId" TEXT,
    "ownerNameSnapshot" TEXT NOT NULL,
    "accessScope" "LibraryAccessScope" NOT NULL DEFAULT 'WORKSPACE',
    "state" "LibraryResourceState" NOT NULL DEFAULT 'ACTIVE',
    "archivedAt" TIMESTAMP(3),
    "paperId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LibraryResource_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "LibraryResource_title_not_blank"
        CHECK (char_length(btrim("title")) > 0),
    CONSTRAINT "LibraryResource_owner_name_not_blank"
        CHECK (char_length(btrim("ownerNameSnapshot")) > 0),
    -- L1 is paper-backed only. The enum keeps future categories reserved, but
    -- this check prevents a non-paper row until L2 explicitly relaxes it.
    CONSTRAINT "LibraryResource_l1_category_paper"
        CHECK ("category" = 'PAPER'),
    -- Archive and archivedAt cannot disagree.
    CONSTRAINT "LibraryResource_archive_consistency"
        CHECK (("state" = 'ARCHIVED') = ("archivedAt" IS NOT NULL))
);

-- Exactly one catalog resource per Workspace/Paper. Because paperId is NOT NULL
-- in L1, this is the direct uniqueness guarantee; it also prevents duplicate
-- catalog wrappers around the same WorkspacePaper.
CREATE UNIQUE INDEX "LibraryResource_workspaceId_paperId_key"
    ON "LibraryResource"("workspaceId", "paperId");

-- Composite target for tenant-safe Task/Project references.
CREATE UNIQUE INDEX "LibraryResource_workspaceId_id_key"
    ON "LibraryResource"("workspaceId", "id");

CREATE INDEX "LibraryResource_workspaceId_category_state_idx"
    ON "LibraryResource"("workspaceId", "category", "state");
CREATE INDEX "LibraryResource_workspaceId_accessScope_state_idx"
    ON "LibraryResource"("workspaceId", "accessScope", "state");
CREATE INDEX "LibraryResource_workspaceId_ownerId_idx"
    ON "LibraryResource"("workspaceId", "ownerId");
CREATE INDEX "LibraryResource_workspaceId_state_updatedAt_idx"
    ON "LibraryResource"("workspaceId", "state", "updatedAt");

ALTER TABLE "LibraryResource" ADD CONSTRAINT "LibraryResource_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- D-11: deleting a User clears the live identity but never the attribution
-- snapshot or the resource.
ALTER TABLE "LibraryResource" ADD CONSTRAINT "LibraryResource_ownerId_fkey"
    FOREIGN KEY ("ownerId") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

-- Tenancy + Paper-association proof. The referenced WorkspacePaper must be in
-- the same Workspace. A Paper that is global-only (no WorkspacePaper) cannot be
-- wrapped. Cascading is reserved for a parent-row hard delete; no L1 route
-- exposes WorkspacePaper deletion.
ALTER TABLE "LibraryResource" ADD CONSTRAINT "LibraryResource_workspaceId_paperId_fkey"
    FOREIGN KEY ("workspaceId", "paperId")
    REFERENCES "WorkspacePaper"("workspaceId", "paperId")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- 3. LibraryResourceTask ---------------------------------------------------

CREATE TABLE "LibraryResourceTask" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "createdById" TEXT,
    "createdByNameSnapshot" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedById" TEXT,
    "removedByNameSnapshot" TEXT,
    "removedAt" TIMESTAMP(3),

    CONSTRAINT "LibraryResourceTask_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "LibraryResourceTask_created_name_not_blank"
        CHECK (char_length(btrim("createdByNameSnapshot")) > 0),
    CONSTRAINT "LibraryResourceTask_removal_attribution"
        CHECK (
            "removedAt" IS NULL
            OR (
                "removedByNameSnapshot" IS NOT NULL
                AND char_length(btrim("removedByNameSnapshot")) > 0
            )
        )
);

-- One ACTIVE reference per (Workspace, Resource, Task). Historical removed rows
-- may repeat; re-adding creates a new row rather than reopening an old one.
CREATE UNIQUE INDEX "LibraryResourceTask_workspaceId_resourceId_taskId_active_key"
    ON "LibraryResourceTask"("workspaceId", "resourceId", "taskId")
    WHERE "removedAt" IS NULL;

CREATE INDEX "LibraryResourceTask_workspaceId_resourceId_removedAt_idx"
    ON "LibraryResourceTask"("workspaceId", "resourceId", "removedAt");
CREATE INDEX "LibraryResourceTask_workspaceId_taskId_removedAt_idx"
    ON "LibraryResourceTask"("workspaceId", "taskId", "removedAt");
CREATE INDEX "LibraryResourceTask_workspaceId_createdAt_idx"
    ON "LibraryResourceTask"("workspaceId", "createdAt");
CREATE INDEX "LibraryResourceTask_createdById_idx"
    ON "LibraryResourceTask"("createdById");
CREATE INDEX "LibraryResourceTask_removedById_idx"
    ON "LibraryResourceTask"("removedById");

ALTER TABLE "LibraryResourceTask" ADD CONSTRAINT "LibraryResourceTask_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- Composite tenant FKs: resource and task must belong to the same Workspace.
ALTER TABLE "LibraryResourceTask" ADD CONSTRAINT "LibraryResourceTask_workspaceId_resourceId_fkey"
    FOREIGN KEY ("workspaceId", "resourceId")
    REFERENCES "LibraryResource"("workspaceId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LibraryResourceTask" ADD CONSTRAINT "LibraryResourceTask_workspaceId_taskId_fkey"
    FOREIGN KEY ("workspaceId", "taskId")
    REFERENCES "ResearchTask"("workspaceId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LibraryResourceTask" ADD CONSTRAINT "LibraryResourceTask_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "LibraryResourceTask" ADD CONSTRAINT "LibraryResourceTask_removedById_fkey"
    FOREIGN KEY ("removedById") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

-- 4. LibraryResourceProject ------------------------------------------------

CREATE TABLE "LibraryResourceProject" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "createdById" TEXT,
    "createdByNameSnapshot" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedById" TEXT,
    "removedByNameSnapshot" TEXT,
    "removedAt" TIMESTAMP(3),

    CONSTRAINT "LibraryResourceProject_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "LibraryResourceProject_created_name_not_blank"
        CHECK (char_length(btrim("createdByNameSnapshot")) > 0),
    CONSTRAINT "LibraryResourceProject_removal_attribution"
        CHECK (
            "removedAt" IS NULL
            OR (
                "removedByNameSnapshot" IS NOT NULL
                AND char_length(btrim("removedByNameSnapshot")) > 0
            )
        )
);

CREATE UNIQUE INDEX "LibraryResourceProject_ws_resource_project_active_key"
    ON "LibraryResourceProject"("workspaceId", "resourceId", "projectId")
    WHERE "removedAt" IS NULL;

CREATE INDEX "LibraryResourceProject_workspaceId_resourceId_removedAt_idx"
    ON "LibraryResourceProject"("workspaceId", "resourceId", "removedAt");
CREATE INDEX "LibraryResourceProject_workspaceId_projectId_removedAt_idx"
    ON "LibraryResourceProject"("workspaceId", "projectId", "removedAt");
CREATE INDEX "LibraryResourceProject_workspaceId_createdAt_idx"
    ON "LibraryResourceProject"("workspaceId", "createdAt");
CREATE INDEX "LibraryResourceProject_createdById_idx"
    ON "LibraryResourceProject"("createdById");
CREATE INDEX "LibraryResourceProject_removedById_idx"
    ON "LibraryResourceProject"("removedById");

ALTER TABLE "LibraryResourceProject" ADD CONSTRAINT "LibraryResourceProject_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LibraryResourceProject" ADD CONSTRAINT "LibraryResourceProject_workspaceId_resourceId_fkey"
    FOREIGN KEY ("workspaceId", "resourceId")
    REFERENCES "LibraryResource"("workspaceId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LibraryResourceProject" ADD CONSTRAINT "LibraryResourceProject_workspaceId_projectId_fkey"
    FOREIGN KEY ("workspaceId", "projectId")
    REFERENCES "Project"("workspaceId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LibraryResourceProject" ADD CONSTRAINT "LibraryResourceProject_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "LibraryResourceProject" ADD CONSTRAINT "LibraryResourceProject_removedById_fkey"
    FOREIGN KEY ("removedById") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

-- 5. Append-only reference history ----------------------------------------
--
-- The application has no hard-delete reference route. These triggers enforce
-- the normal write path at the database boundary:
--   * identity/creation columns are immutable;
--   * an active row may only transition to a soft-removed row;
--   * a removed row cannot be reopened or have its removal timestamp/actor
--     snapshot rewritten.
--
-- User deletion is a FK SET NULL on createdById/removedById. That referential
-- action is allowed because the name snapshots remain immutable. Parent/tenant
-- cascade deletes are not blocked here; no L1 application route exposes them.

CREATE OR REPLACE FUNCTION "library_resource_task_append_only"()
RETURNS trigger AS $$
BEGIN
    IF NEW."workspaceId" IS DISTINCT FROM OLD."workspaceId"
       OR NEW."resourceId" IS DISTINCT FROM OLD."resourceId"
       OR NEW."taskId" IS DISTINCT FROM OLD."taskId"
       OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
       OR NEW."createdByNameSnapshot" IS DISTINCT FROM OLD."createdByNameSnapshot" THEN
        RAISE EXCEPTION 'LibraryResourceTask identity and creation attribution are immutable';
    END IF;

    IF OLD."removedAt" IS NOT NULL THEN
        IF NEW."removedAt" IS DISTINCT FROM OLD."removedAt" THEN
            RAISE EXCEPTION 'LibraryResourceTask removal timestamp is immutable once set';
        END IF;
        IF NEW."removedByNameSnapshot" IS DISTINCT FROM OLD."removedByNameSnapshot" THEN
            RAISE EXCEPTION 'LibraryResourceTask removal attribution is immutable';
        END IF;
        IF NEW."createdById" IS DISTINCT FROM OLD."createdById"
           AND NOT (OLD."createdById" IS NOT NULL AND NEW."createdById" IS NULL) THEN
            RAISE EXCEPTION 'LibraryResourceTask creator FK may only be nulled by user deletion';
        END IF;
        IF NEW."removedById" IS DISTINCT FROM OLD."removedById"
           AND NOT (OLD."removedById" IS NOT NULL AND NEW."removedById" IS NULL) THEN
            RAISE EXCEPTION 'LibraryResourceTask remover FK may only be nulled by user deletion';
        END IF;
        RETURN NEW;
    END IF;

    IF NEW."removedAt" IS NULL THEN
        -- Allow only a User-deletion SET NULL on createdById for an active row.
        IF OLD."createdById" IS NOT NULL
           AND NEW."createdById" IS NULL
           AND NEW."removedById" IS NOT DISTINCT FROM OLD."removedById"
           AND NEW."removedByNameSnapshot" IS NOT DISTINCT FROM OLD."removedByNameSnapshot"
        THEN
            RETURN NEW;
        END IF;
        RAISE EXCEPTION 'LibraryResourceTask active rows may only be soft-removed or have actor FKs nulled';
    END IF;

    IF NEW."removedByNameSnapshot" IS NULL
       OR char_length(btrim(NEW."removedByNameSnapshot")) = 0 THEN
        RAISE EXCEPTION 'LibraryResourceTask soft removal requires actor attribution';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "LibraryResourceTask_append_only"
BEFORE UPDATE ON "LibraryResourceTask"
FOR EACH ROW
EXECUTE FUNCTION "library_resource_task_append_only"();

CREATE OR REPLACE FUNCTION "library_resource_project_append_only"()
RETURNS trigger AS $$
BEGIN
    IF NEW."workspaceId" IS DISTINCT FROM OLD."workspaceId"
       OR NEW."resourceId" IS DISTINCT FROM OLD."resourceId"
       OR NEW."projectId" IS DISTINCT FROM OLD."projectId"
       OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
       OR NEW."createdByNameSnapshot" IS DISTINCT FROM OLD."createdByNameSnapshot" THEN
        RAISE EXCEPTION 'LibraryResourceProject identity and creation attribution are immutable';
    END IF;

    IF OLD."removedAt" IS NOT NULL THEN
        IF NEW."removedAt" IS DISTINCT FROM OLD."removedAt" THEN
            RAISE EXCEPTION 'LibraryResourceProject removal timestamp is immutable once set';
        END IF;
        IF NEW."removedByNameSnapshot" IS DISTINCT FROM OLD."removedByNameSnapshot" THEN
            RAISE EXCEPTION 'LibraryResourceProject removal attribution is immutable';
        END IF;
        IF NEW."createdById" IS DISTINCT FROM OLD."createdById"
           AND NOT (OLD."createdById" IS NOT NULL AND NEW."createdById" IS NULL) THEN
            RAISE EXCEPTION 'LibraryResourceProject creator FK may only be nulled by user deletion';
        END IF;
        IF NEW."removedById" IS DISTINCT FROM OLD."removedById"
           AND NOT (OLD."removedById" IS NOT NULL AND NEW."removedById" IS NULL) THEN
            RAISE EXCEPTION 'LibraryResourceProject remover FK may only be nulled by user deletion';
        END IF;
        RETURN NEW;
    END IF;

    IF NEW."removedAt" IS NULL THEN
        IF OLD."createdById" IS NOT NULL
           AND NEW."createdById" IS NULL
           AND NEW."removedById" IS NOT DISTINCT FROM OLD."removedById"
           AND NEW."removedByNameSnapshot" IS NOT DISTINCT FROM OLD."removedByNameSnapshot"
        THEN
            RETURN NEW;
        END IF;
        RAISE EXCEPTION 'LibraryResourceProject active rows may only be soft-removed or have actor FKs nulled';
    END IF;

    IF NEW."removedByNameSnapshot" IS NULL
       OR char_length(btrim(NEW."removedByNameSnapshot")) = 0 THEN
        RAISE EXCEPTION 'LibraryResourceProject soft removal requires actor attribution';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "LibraryResourceProject_append_only"
BEFORE UPDATE ON "LibraryResourceProject"
FOR EACH ROW
EXECUTE FUNCTION "library_resource_project_append_only"();
