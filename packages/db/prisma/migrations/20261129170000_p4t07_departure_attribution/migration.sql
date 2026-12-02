-- P4-T07 — departure hardening for TaskAssignment.
--
-- The P4-T02 membership guard correctly rejects a live assignment whose
-- membership is missing or belongs to another Workspace. However, deleting a
-- User cascades the WorkspaceMembership and then sets TaskAssignment.assigneeId
-- to NULL. Depending on FK action order, the guard can see the already-deleted
-- membership while assigneeId is being nulled, and reject a legitimate account
-- deletion.
--
-- A NULL assigneeId is the FK's historical-attribution state (the immutable
-- assigneeNameSnapshot remains). Skip the live-membership check in that case.
-- The guard still enforces same-Workspace ACTIVE membership for every row that
-- has a current assignee.
CREATE OR REPLACE FUNCTION "task_assignment_membership_guard"()
RETURNS trigger AS $$
DECLARE
    membership_workspace TEXT;
    membership_status "MembershipStatus";
    membership_user TEXT;
BEGIN
    IF NEW."assigneeMembershipId" IS NULL OR NEW."assigneeId" IS NULL THEN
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

    IF NEW."assigneeId" <> membership_user THEN
        RAISE EXCEPTION 'TaskAssignment assigneeId must match its WorkspaceMembership user'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
