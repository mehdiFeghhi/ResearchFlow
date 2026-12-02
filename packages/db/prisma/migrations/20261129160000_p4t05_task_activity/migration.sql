-- P4-T05 — human ResearchTask activity events and D-11 actor retention.
--
-- ActivityType additions are deliberately RESEARCH_TASK_* and separate from the
-- machine TASK_CREATED/TASK_COMPLETED/TASK_FAILED/TASK_CANCELLED vocabulary.
--
-- Activity.actorId becomes nullable with ON DELETE SET NULL, and an immutable
-- actorNameSnapshot is added/backfilled. Deleting a user therefore keeps the
-- historical feed row and attribution instead of cascading it away. The policy
-- is the approved D-11 retain/no-cascade principle; the fallback name is the
-- P3 recommended "Former member" (never email).

-- AlterEnum
ALTER TYPE "ActivityType" ADD VALUE 'RESEARCH_TASK_CREATED';
ALTER TYPE "ActivityType" ADD VALUE 'RESEARCH_TASK_UPDATED';
ALTER TYPE "ActivityType" ADD VALUE 'RESEARCH_TASK_STATUS_CHANGED';
ALTER TYPE "ActivityType" ADD VALUE 'RESEARCH_TASK_ASSIGNED';
ALTER TYPE "ActivityType" ADD VALUE 'RESEARCH_TASK_UNASSIGNED';
ALTER TYPE "ActivityType" ADD VALUE 'RESEARCH_TASK_ARCHIVED';
ALTER TYPE "ActivityType" ADD VALUE 'RESEARCH_TASK_DEPENDENCY_ADDED';
ALTER TYPE "ActivityType" ADD VALUE 'RESEARCH_TASK_DEPENDENCY_REMOVED';
ALTER TYPE "ActivityType" ADD VALUE 'RESEARCH_TASK_DELIVERABLE_SUBMITTED';
ALTER TYPE "ActivityType" ADD VALUE 'RESEARCH_TASK_DELIVERABLE_WITHDRAWN';

-- AlterTable
ALTER TABLE "Activity" ADD COLUMN "actorNameSnapshot" TEXT;

UPDATE "Activity" a
   SET "actorNameSnapshot" = COALESCE(NULLIF(btrim(u."name"), ''), 'Former member')
  FROM "User" u
 WHERE u."id" = a."actorId";

-- AlterTable: retain history when the actor is deleted.
ALTER TABLE "Activity" ALTER COLUMN "actorId" DROP NOT NULL;
ALTER TABLE "Activity" DROP CONSTRAINT "Activity_actorId_fkey";
ALTER TABLE "Activity"
    ADD CONSTRAINT "Activity_actorId_fkey"
    FOREIGN KEY ("actorId") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
