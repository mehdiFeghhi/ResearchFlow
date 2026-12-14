-- M12 — serialize approval execution.
--
-- A pre-approved row (or two requests that both read APPROVED) must not run the
-- canonical action twice. The application now claims exactly one row with a
-- conditional update to EXECUTING before invoking the action. FAILED is a
-- terminal post-claim state so a crashed/duplicated execution is visible rather
-- than silently retried.

ALTER TYPE "AgentApprovalStatus" ADD VALUE 'EXECUTING';
ALTER TYPE "AgentApprovalStatus" ADD VALUE 'FAILED';
