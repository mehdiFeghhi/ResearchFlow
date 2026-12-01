-- P3-T04 — Contribution activity emission.
--
-- Additive enum extension only. No table, column, index or row is changed, and
-- no event is backfilled (the roadmap explicitly excludes historical fake
-- events). CONTENT_SHARED is declared here because P3-T05 owns the share
-- endpoint and its audit emission; this task does not emit it.

-- AlterEnum
ALTER TYPE "ActivityType" ADD VALUE 'ANNOTATION_CREATED';
ALTER TYPE "ActivityType" ADD VALUE 'ANNOTATION_UPDATED';
ALTER TYPE "ActivityType" ADD VALUE 'ANNOTATION_DELETED';
ALTER TYPE "ActivityType" ADD VALUE 'COMMENT_CREATED';
ALTER TYPE "ActivityType" ADD VALUE 'COMMENT_UPDATED';
ALTER TYPE "ActivityType" ADD VALUE 'COMMENT_DELETED';
ALTER TYPE "ActivityType" ADD VALUE 'CONTENT_SHARED';
