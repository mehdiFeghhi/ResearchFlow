-- Project Manager V1 — additive Task↔Project association, optional Project Lead,
-- Project activity vocabulary and deletion hardening.
--
-- Tenancy:
--   * ResearchTask.projectId is nullable; NULL is the normal standalone task.
--   * (workspaceId, projectId) -> Project(workspaceId, id) proves the Project
--     belongs to the same Workspace. ON DELETE RESTRICT keeps a Project with
--     Tasks non-deletable.
--   * WorkspacePaper.project already uses the same composite pattern.
--   * LibraryResourceProject.project is hardened from CASCADE to RESTRICT so a
--     Project delete cannot silently erase append-only reference history.
--
-- Project Lead (PD-PM-07–PD-PM-10):
--   * A Project has zero or one lead, represented by a nullable
--     WorkspaceMembership reference plus a durable name snapshot (D-11).
--   * A simple membership FK with ON DELETE SET NULL is used because a
--     composite FK with SET NULL would try to null the non-null workspaceId.
--   * A BEFORE trigger enforces same-Workspace ACTIVE membership, mirroring the
--     existing TaskAssignment guard.
--   * Disabling/deleting a membership clears the live reference while retaining
--     the snapshot; the Project, its Tasks and its Activity are not deleted.

-- AlterEnum
ALTER TYPE "ActivityType" ADD VALUE 'PROJECT_CREATED';
ALTER TYPE "ActivityType" ADD VALUE 'PROJECT_UPDATED';
ALTER TYPE "ActivityType" ADD VALUE 'PROJECT_ARCHIVED';
ALTER TYPE "ActivityType" ADD VALUE 'PROJECT_RESTORED';
ALTER TYPE "ActivityType" ADD VALUE 'PROJECT_DELETED';
ALTER TYPE "ActivityType" ADD VALUE 'PROJECT_TASK_ASSOCIATED';
ALTER TYPE "ActivityType" ADD VALUE 'PROJECT_TASK_MOVED';
ALTER TYPE "ActivityType" ADD VALUE 'PROJECT_TASK_REMOVED';
ALTER TYPE "ActivityType" ADD VALUE 'PROJECT_LEAD_ASSIGNED';
ALTER TYPE "ActivityType" ADD VALUE 'PROJECT_LEAD_REASSIGNED';
ALTER TYPE "ActivityType" ADD VALUE 'PROJECT_LEAD_REMOVED';

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "leadMembershipId" TEXT,
ADD COLUMN     "leadNameSnapshot" TEXT;

-- AlterTable
ALTER TABLE "ResearchTask" ADD COLUMN     "projectId" TEXT;

-- CreateIndex
CREATE INDEX "Project_workspaceId_leadMembershipId_idx" ON "Project"("workspaceId", "leadMembershipId");

-- CreateIndex
CREATE INDEX "ResearchTask_workspaceId_projectId_createdAt_idx" ON "ResearchTask"("workspaceId", "projectId", "createdAt");

-- CreateIndex
CREATE INDEX "ResearchTask_workspaceId_projectId_archivedAt_status_idx" ON "ResearchTask"("workspaceId", "projectId", "archivedAt", "status");

-- DropForeignKey (LibraryResourceProject now RESTRICTs Project deletion)
ALTER TABLE "LibraryResourceProject" DROP CONSTRAINT "LibraryResourceProject_workspaceId_projectId_fkey";

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_leadMembershipId_fkey" FOREIGN KEY ("leadMembershipId") REFERENCES "WorkspaceMembership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LibraryResourceProject" ADD CONSTRAINT "LibraryResourceProject_workspaceId_projectId_fkey" FOREIGN KEY ("workspaceId", "projectId") REFERENCES "Project"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResearchTask" ADD CONSTRAINT "ResearchTask_workspaceId_projectId_fkey" FOREIGN KEY ("workspaceId", "projectId") REFERENCES "Project"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A live lead always has a non-blank durable name snapshot.
ALTER TABLE "Project" ADD CONSTRAINT "Project_lead_snapshot_check"
    CHECK ("leadMembershipId" IS NULL OR ("leadNameSnapshot" IS NOT NULL AND char_length(btrim("leadNameSnapshot")) > 0));

-- Same-Workspace ACTIVE membership guard. A scalar FK cannot express this
-- composite rule, so the database is the final defence if a service check is
-- bypassed.
CREATE OR REPLACE FUNCTION "project_lead_membership_guard"() RETURNS trigger AS $$
DECLARE
    membership_workspace TEXT;
    membership_status "MembershipStatus";
BEGIN
    IF NEW."leadMembershipId" IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT "workspaceId", "status"
      INTO membership_workspace, membership_status
      FROM "WorkspaceMembership"
     WHERE "id" = NEW."leadMembershipId";

    IF NOT FOUND THEN
        RAISE EXCEPTION 'ProjectLeadMembershipNotFound' USING ERRCODE = '23503';
    END IF;
    IF membership_workspace <> NEW."workspaceId" THEN
        RAISE EXCEPTION 'ProjectLeadMembershipWorkspaceMismatch' USING ERRCODE = '23514';
    END IF;
    IF membership_status <> 'ACTIVE' THEN
        RAISE EXCEPTION 'ProjectLeadMembershipNotActive' USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Project_lead_membership_guard"
BEFORE INSERT OR UPDATE OF "workspaceId", "leadMembershipId" ON "Project"
FOR EACH ROW
EXECUTE FUNCTION "project_lead_membership_guard"();

-- Membership disable/delete clears the live lead reference but intentionally
-- keeps leadNameSnapshot. It never deletes the Project, Tasks or Activity.
-- A BEFORE UPDATE trigger must return NEW to let the status change proceed; a
-- BEFORE DELETE trigger must return OLD. The TG_OP branch keeps one function
-- for both without cancelling the disable.
CREATE OR REPLACE FUNCTION "workspace_membership_clear_project_lead"() RETURNS trigger AS $$
BEGIN
    UPDATE "Project"
       SET "leadMembershipId" = NULL
     WHERE "leadMembershipId" = OLD."id";
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "WorkspaceMembership_clear_project_lead_on_delete"
BEFORE DELETE ON "WorkspaceMembership"
FOR EACH ROW
EXECUTE FUNCTION "workspace_membership_clear_project_lead"();

CREATE TRIGGER "WorkspaceMembership_clear_project_lead_on_disable"
BEFORE UPDATE OF "status" ON "WorkspaceMembership"
FOR EACH ROW
WHEN (NEW."status" = 'DISABLED' AND OLD."status" <> 'DISABLED')
EXECUTE FUNCTION "workspace_membership_clear_project_lead"();
