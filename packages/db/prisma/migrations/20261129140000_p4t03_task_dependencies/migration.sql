-- P4-T03 — Workspace-scoped human task dependencies (additive).
--
-- The edge is "taskId depends on dependsOnTaskId". Both endpoints use
-- composite FKs to ResearchTask(workspaceId, id), so a cross-Workspace edge is
-- impossible. A CHECK rejects self-edges and the unique key rejects duplicates.
--
-- Cycle detection is enforced twice:
--   * the service serializes structural writes with
--     pg_advisory_xact_lock(hashtext(workspaceId));
--   * this migration adds a recursive BEFORE INSERT/UPDATE trigger as a
--     database-level final guard.
--
-- Archiving does not delete rows. Dependencies cascade only when the task or
-- Workspace is hard-deleted (there is no hard-delete API for ResearchTask).

-- CreateTable
CREATE TABLE "TaskDependency" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "dependsOnTaskId" TEXT NOT NULL,
    "createdById" TEXT,
    "createdByNameSnapshot" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaskDependency_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "TaskDependency"
    ADD CONSTRAINT "TaskDependency_no_self_dependency"
    CHECK ("taskId" <> "dependsOnTaskId");

ALTER TABLE "TaskDependency"
    ADD CONSTRAINT "TaskDependency_creator_name_not_blank"
    CHECK (char_length(btrim("createdByNameSnapshot")) > 0);

-- CreateIndex
CREATE UNIQUE INDEX "TaskDependency_workspaceId_taskId_dependsOnTaskId_key"
    ON "TaskDependency"("workspaceId", "taskId", "dependsOnTaskId");

-- CreateIndex
CREATE INDEX "TaskDependency_workspaceId_dependsOnTaskId_idx"
    ON "TaskDependency"("workspaceId", "dependsOnTaskId");

-- CreateIndex
CREATE INDEX "TaskDependency_workspaceId_taskId_idx"
    ON "TaskDependency"("workspaceId", "taskId");

-- CreateIndex
CREATE INDEX "TaskDependency_workspaceId_createdAt_idx"
    ON "TaskDependency"("workspaceId", "createdAt");

-- AddForeignKey
ALTER TABLE "TaskDependency" ADD CONSTRAINT "TaskDependency_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskDependency" ADD CONSTRAINT "TaskDependency_workspaceId_taskId_fkey"
    FOREIGN KEY ("workspaceId", "taskId") REFERENCES "ResearchTask"("workspaceId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskDependency" ADD CONSTRAINT "TaskDependency_workspaceId_dependsOnTaskId_fkey"
    FOREIGN KEY ("workspaceId", "dependsOnTaskId") REFERENCES "ResearchTask"("workspaceId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskDependency" ADD CONSTRAINT "TaskDependency_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

-- Database-level cycle guard. The application still uses the advisory lock so
-- two concurrent cooperative writers cannot each miss the other's new edge.
CREATE OR REPLACE FUNCTION "task_dependency_cycle_guard"()
RETURNS trigger AS $$
DECLARE
    creates_cycle BOOLEAN;
BEGIN
    IF NEW."taskId" = NEW."dependsOnTaskId" THEN
        RAISE EXCEPTION 'A task cannot depend on itself'
            USING ERRCODE = '23514';
    END IF;

    IF TG_OP = 'INSERT' THEN
        WITH RECURSIVE reach(id) AS (
            SELECT NEW."dependsOnTaskId"
            UNION
            SELECT d."dependsOnTaskId"
              FROM "TaskDependency" d
              JOIN reach r ON d."taskId" = r.id
             WHERE d."workspaceId" = NEW."workspaceId"
        )
        SELECT EXISTS (SELECT 1 FROM reach WHERE id = NEW."taskId")
          INTO creates_cycle;
    ELSE
        WITH RECURSIVE reach(id) AS (
            SELECT NEW."dependsOnTaskId"
            UNION
            SELECT d."dependsOnTaskId"
              FROM "TaskDependency" d
              JOIN reach r ON d."taskId" = r.id
             WHERE d."workspaceId" = NEW."workspaceId"
               AND d."id" <> OLD."id"
        )
        SELECT EXISTS (SELECT 1 FROM reach WHERE id = NEW."taskId")
          INTO creates_cycle;
    END IF;

    IF creates_cycle THEN
        RAISE EXCEPTION 'Task dependency cycle rejected'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "TaskDependency_cycle_guard"
BEFORE INSERT OR UPDATE OF "workspaceId", "taskId", "dependsOnTaskId"
ON "TaskDependency"
FOR EACH ROW
EXECUTE FUNCTION "task_dependency_cycle_guard"();
