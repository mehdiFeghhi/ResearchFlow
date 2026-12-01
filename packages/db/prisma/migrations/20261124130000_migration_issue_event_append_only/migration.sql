-- P1-T13 — database-enforced append-only MigrationIssueEvent.
--
-- P1-T12 kept this history append-only in application code only. The diagnostic
-- contract ("first observation → later observations → resolution") is evidence,
-- so a future code path or a manual SQL session must not be able to rewrite or
-- erase it. This mirrors the AuditEvent enforcement and changes no table shape.
--
-- Consequence: a MigrationIssue cannot be hard-deleted while its events exist
-- (the FK cascade would fire the DELETE trigger). That is intentional: retention
-- of diagnostic evidence is preferred over ad-hoc cleanup. Purging a whole
-- deployment/database is unaffected (DROP/TRUNCATE of the parent tables is an
-- operational action, and the triggers protect row-level tampering only).

CREATE OR REPLACE FUNCTION migration_issue_event_append_only()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'MigrationIssueEvent is append-only: % is not permitted', TG_OP
    USING ERRCODE = 'integrity_constraint_violation';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS migration_issue_event_no_update ON "MigrationIssueEvent";
CREATE TRIGGER migration_issue_event_no_update
  BEFORE UPDATE ON "MigrationIssueEvent"
  FOR EACH ROW EXECUTE FUNCTION migration_issue_event_append_only();

DROP TRIGGER IF EXISTS migration_issue_event_no_delete ON "MigrationIssueEvent";
CREATE TRIGGER migration_issue_event_no_delete
  BEFORE DELETE ON "MigrationIssueEvent"
  FOR EACH ROW EXECUTE FUNCTION migration_issue_event_append_only();

DROP TRIGGER IF EXISTS migration_issue_event_no_truncate ON "MigrationIssueEvent";
CREATE TRIGGER migration_issue_event_no_truncate
  BEFORE TRUNCATE ON "MigrationIssueEvent"
  FOR STATEMENT EXECUTE FUNCTION migration_issue_event_append_only();
