-- P4-T02 — Single-assignee human task assignment (additive).
--
-- D-05b keeps multi-assignee deferred: the partial unique index permits at most
-- one ACTIVE assignment per task. Reassignment closes the previous row
-- (`removedAt`) and inserts a new one, so assignment history and attribution are
-- retained instead of overwritten.
--
-- Tenancy:
--   * TaskAssignment.workspaceId -> Workspace(id) ON DELETE CASCADE;
--   * (workspaceId, taskId) -> ResearchTask(workspaceId, id), proving the task is
--     in the same Workspace;
--   * assigneeMembershipId -> WorkspaceMembership(id) plus a DB trigger that
--     rejects a membership from another Workspace or a non-ACTIVE membership.
--
-- Departure (D-11 principle):
--   * deleting/disabling a membership closes the active assignment;
--   * the TaskAssignment row is retained with assigneeNameSnapshot and
--     assignedByNameSnapshot;
--   * deleting a User sets user FKs null; it never deletes the task or history.

-- CreateTable
CREATE TABLE "TaskAssignment" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "assigneeId" TEXT,
    "assigneeMembershipId" TEXT,
    "assigneeNameSnapshot" TEXT NOT NULL,
    "assignedById" TEXT,
    "assignedByNameSnapshot" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),

    CONSTRAINT "TaskAssignment_pkey" PRIMARY KEY ("id")
);

-- Cheap invariants that Prisma cannot express.
ALTER TABLE "TaskAssignment"
    ADD CONSTRAINT "TaskAssignment_assignee_name_not_blank"
    CHECK (char_length(btrim("assigneeNameSnapshot")) > 0);

ALTER TABLE "TaskAssignment"
    ADD CONSTRAINT "TaskAssignment_assigner_name_not_blank"
    CHECK (char_length(btrim("assignedByNameSnapshot")) > 0);

-- CreateIndex
CREATE INDEX "TaskAssignment_workspaceId_taskId_removedAt_idx" ON "TaskAssignment"("workspaceId", "taskId", "removedAt");

-- CreateIndex
CREATE INDEX "TaskAssignment_workspaceId_assigneeId_removedAt_idx" ON "TaskAssignment"("workspaceId", "assigneeId", "removedAt");

-- CreateIndex
CREATE INDEX "TaskAssignment_assigneeId_idx" ON "TaskAssignment"("assigneeId");

-- CreateIndex
CREATE INDEX "TaskAssignment_assigneeMembershipId_idx" ON "TaskAssignment"("assigneeMembershipId");

-- CreateIndex
CREATE INDEX "TaskAssignment_assignedById_idx" ON "TaskAssignment"("assignedById");

-- Single-active-assignment guarantee (D-05b keeps multi-assignee deferred).
-- Rows whose membership was deleted become historical even if removedAt was not
-- explicitly set, so they are excluded from the active set.
CREATE UNIQUE INDEX "TaskAssignment_workspaceId_taskId_active_key"
    ON "TaskAssignment"("workspaceId", "taskId")
    WHERE "removedAt" IS NULL AND "assigneeMembershipId" IS NOT NULL;

-- AddForeignKey
ALTER TABLE "TaskAssignment" ADD CONSTRAINT "TaskAssignment_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskAssignment" ADD CONSTRAINT "TaskAssignment_workspaceId_taskId_fkey" FOREIGN KEY ("workspaceId", "taskId") REFERENCES "ResearchTask"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskAssignment" ADD CONSTRAINT "TaskAssignment_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskAssignment" ADD CONSTRAINT "TaskAssignment_assigneeMembershipId_fkey" FOREIGN KEY ("assigneeMembershipId") REFERENCES "WorkspaceMembership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskAssignment" ADD CONSTRAINT "TaskAssignment_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Enforce same-Workspace ACTIVE membership for every assignment row.
CREATE OR REPLACE FUNCTION "task_assignment_membership_guard"()
RETURNS trigger AS $$
DECLARE
    membership_workspace TEXT;
    membership_status "MembershipStatus";
    membership_user TEXT;
BEGIN
    IF NEW."assigneeMembershipId" IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT "workspaceId", "userId", "status"
      INTO membership_workspace, membership_user, membership_status
      FROM "WorkspaceMembership"
     WHERE "id" = NEW."assigneeMembershipId";

    IF membership_workspace IS NULL THEN
        RAISE EXCEPTION 'TaskAssignment assignee membership does not exist'
            USING ERRCODE = '23503';
    END IF;

    IF membership_workspace <> NEW."workspaceId" OR membership_status <> 'ACTIVE' THEN
        RAISE EXCEPTION 'TaskAssignment assignee must be an ACTIVE member of the same workspace'
            USING ERRCODE = '23514';
    END IF;

    -- A SetNull user FK during account deletion is allowed (NEW.assigneeId IS
    -- NULL); a live assignment must point at the membership's actual user.
    IF NEW."assigneeId" IS NOT NULL AND NEW."assigneeId" <> membership_user THEN
        RAISE EXCEPTION 'TaskAssignment assigneeId must match its WorkspaceMembership user'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "TaskAssignment_membership_guard"
BEFORE INSERT OR UPDATE OF "workspaceId", "assigneeId", "assigneeMembershipId"
ON "TaskAssignment"
FOR EACH ROW
EXECUTE FUNCTION "task_assignment_membership_guard"();

-- Close the active assignment before the membership row is deleted or disabled.
-- The row is retained: only removedAt changes, and the name snapshots stay.
CREATE OR REPLACE FUNCTION "workspace_membership_close_task_assignments"()
RETURNS trigger AS $$
BEGIN
    UPDATE "TaskAssignment"
       SET "removedAt" = COALESCE("removedAt", CURRENT_TIMESTAMP)
     WHERE "workspaceId" = OLD."workspaceId"
       AND "assigneeMembershipId" = OLD."id"
       AND "removedAt" IS NULL;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "WorkspaceMembership_close_task_assignments_on_delete"
BEFORE DELETE ON "WorkspaceMembership"
FOR EACH ROW
EXECUTE FUNCTION "workspace_membership_close_task_assignments"();

CREATE TRIGGER "WorkspaceMembership_close_task_assignments_on_disable"
BEFORE UPDATE OF "status" ON "WorkspaceMembership"
FOR EACH ROW
WHEN (NEW."status" = 'DISABLED' AND OLD."status" <> 'DISABLED')
EXECUTE FUNCTION "workspace_membership_close_task_assignments"();
