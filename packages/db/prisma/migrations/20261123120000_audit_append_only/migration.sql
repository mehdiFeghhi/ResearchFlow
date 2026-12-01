-- P1-T10-E — database-enforced append-only AuditEvent.
--
-- Application code has no update/delete route, but the Prisma client still
-- exposes auditEvent.update/updateMany/delete/deleteMany. A database trigger is
-- the only mechanism that survives a future code path, a manual SQL session or
-- a compromised application credential. It does not change the table shape,
-- indexes, snapshot attribution or the Activity Feed, and adds no purge logic.
--
-- CREATE OR REPLACE + DROP TRIGGER IF EXISTS keep this migration re-runnable in
-- staging. It is additive: no existing row or column is modified.

CREATE OR REPLACE FUNCTION audit_event_append_only()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'AuditEvent is append-only: % is not permitted', TG_OP
    USING ERRCODE = 'integrity_constraint_violation';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS audit_event_no_update ON "AuditEvent";
CREATE TRIGGER audit_event_no_update
  BEFORE UPDATE ON "AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION audit_event_append_only();

DROP TRIGGER IF EXISTS audit_event_no_delete ON "AuditEvent";
CREATE TRIGGER audit_event_no_delete
  BEFORE DELETE ON "AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION audit_event_append_only();

-- Row-level triggers do not fire for TRUNCATE; block that explicitly.
DROP TRIGGER IF EXISTS audit_event_no_truncate ON "AuditEvent";
CREATE TRIGGER audit_event_no_truncate
  BEFORE TRUNCATE ON "AuditEvent"
  FOR STATEMENT EXECUTE FUNCTION audit_event_append_only();
