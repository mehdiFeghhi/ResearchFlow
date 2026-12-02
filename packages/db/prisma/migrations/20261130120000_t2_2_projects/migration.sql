-- P2/T2-2 — Workspace-scoped Project and WorkspacePaper filing.
--
-- Additive migration: no existing column is altered or dropped, and existing
-- WorkspacePaper rows receive projectId = NULL (library root). No backfill.

-- 1. Flat, workspace-scoped collaboration container (ADR-004).
CREATE TABLE "Project" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- 2. Composite tenant target for WorkspacePaper's filing FK.
CREATE UNIQUE INDEX "Project_workspaceId_id_key" ON "Project"("workspaceId", "id");

-- 3. Default project list/order query.
CREATE INDEX "Project_workspaceId_archived_sortOrder_idx"
  ON "Project"("workspaceId", "archived", "sortOrder");

-- 4. Project belongs to exactly one workspace; deleting a workspace cascades.
ALTER TABLE "Project" ADD CONSTRAINT "Project_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Project" ADD CONSTRAINT "Project_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- 5. Nullable filing column. Every existing row is valid at NULL with no
--    backfill. The composite FK below (rather than a plain projectId FK) proves
--    the project belongs to the same workspace as the WorkspacePaper.
ALTER TABLE "WorkspacePaper" ADD COLUMN "projectId" TEXT;

CREATE INDEX "WorkspacePaper_workspaceId_projectId_idx"
  ON "WorkspacePaper"("workspaceId", "projectId");

ALTER TABLE "WorkspacePaper" ADD CONSTRAINT "WorkspacePaper_workspaceId_projectId_fkey"
  FOREIGN KEY ("workspaceId", "projectId") REFERENCES "Project"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
