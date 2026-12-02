-- P5-T04 — permissions and audit completion for ReadingReport/ResearchFinding.
--
-- Report/finding create, update and archive are contribution activity, not
-- security audit events (the P3/D-08 two-log rule). Only WORKSPACE-visible
-- mutations emit; PERSONAL mutations remain absent from the shared feed.
-- Publication and sharing keep their existing Activity + AuditEvent coverage.

-- AlterEnum
ALTER TYPE "ActivityType" ADD VALUE 'READING_REPORT_CREATED';
ALTER TYPE "ActivityType" ADD VALUE 'READING_REPORT_UPDATED';
ALTER TYPE "ActivityType" ADD VALUE 'READING_REPORT_ARCHIVED';
ALTER TYPE "ActivityType" ADD VALUE 'RESEARCH_FINDING_CREATED';
ALTER TYPE "ActivityType" ADD VALUE 'RESEARCH_FINDING_UPDATED';
ALTER TYPE "ActivityType" ADD VALUE 'RESEARCH_FINDING_ARCHIVED';
