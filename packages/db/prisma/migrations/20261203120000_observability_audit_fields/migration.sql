-- Observability v1 — canonical audit metadata and delivery correlation.
--
-- Additive only:
--   * new AuditAction catalog values for important business actions;
--   * AuditOutcome enum (SUCCESS/FAILURE/DENIED);
--   * nullable event/subsystem/requestId/traceId/errorCode columns;
--   * outcome defaults to SUCCESS for every pre-existing row.
--
-- The append-only triggers from 20261123120000_audit_append_only are not
-- dropped or weakened. No existing row or column is rewritten.

ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PAPER_INGESTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PAPER_REMOVED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'TOPIC_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'TOPIC_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'TOPIC_ARCHIVED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'RESEARCH_TASK_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'RESEARCH_TASK_ASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'RESEARCH_TASK_TRANSITIONED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DELIVERABLE_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DELIVERABLE_WITHDRAWN';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'AUDIT_VIEWED';

CREATE TYPE "AuditOutcome" AS ENUM ('SUCCESS', 'FAILURE', 'DENIED');

ALTER TABLE "AuditEvent"
  ADD COLUMN "event" TEXT,
  ADD COLUMN "outcome" "AuditOutcome" NOT NULL DEFAULT 'SUCCESS',
  ADD COLUMN "subsystem" TEXT,
  ADD COLUMN "requestId" TEXT,
  ADD COLUMN "traceId" TEXT,
  ADD COLUMN "errorCode" TEXT;

CREATE INDEX "AuditEvent_workspaceId_outcome_createdAt_idx"
  ON "AuditEvent"("workspaceId", "outcome", "createdAt");

CREATE INDEX "AuditEvent_event_createdAt_idx"
  ON "AuditEvent"("event", "createdAt");

CREATE INDEX "AuditEvent_traceId_idx" ON "AuditEvent"("traceId");
CREATE INDEX "AuditEvent_requestId_idx" ON "AuditEvent"("requestId");
