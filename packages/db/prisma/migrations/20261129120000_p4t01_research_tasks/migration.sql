-- P4-T01 — Human Research Task foundation (additive).
--
-- D-05a: `ResearchTask` is a human workflow domain. It is deliberately separate
-- from `BackgroundTask`: no worker handler, claim, lease, retry, runAfter or
-- machine `TaskStatus` value is involved, and no existing background table,
-- enum, query or state transition is altered.
--
-- Tenancy is structural:
--   * ResearchTask.workspaceId -> Workspace(id) ON DELETE CASCADE;
--   * ResearchTask(workspaceId, id) is unique so future P4 children can use a
--     composite FK and cannot reference a task from another Workspace.
--
-- Attribution follows approved D-11: `createdById` is nullable with
-- ON DELETE SET NULL while `createdByNameSnapshot` is an immutable name
-- snapshot written at creation. Deleting a user must never delete research
-- tasks or erase who created them.

-- CreateEnum
CREATE TYPE "ResearchTaskStatus" AS ENUM ('TODO', 'IN_PROGRESS', 'BLOCKED', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ResearchTaskPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'URGENT');

-- CreateTable
CREATE TABLE "ResearchTask" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" "ResearchTaskStatus" NOT NULL DEFAULT 'TODO',
    "priority" "ResearchTaskPriority" NOT NULL DEFAULT 'MEDIUM',
    "dueAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdByNameSnapshot" TEXT NOT NULL,
    "completedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResearchTask_pkey" PRIMARY KEY ("id")
);

-- Cheap database invariants that Prisma cannot express.
ALTER TABLE "ResearchTask"
    ADD CONSTRAINT "ResearchTask_title_not_blank"
    CHECK (char_length(btrim("title")) > 0);

-- A completed task always carries its completion instant; a task in any other
-- state never does. The service sets both fields in the same conditional update.
ALTER TABLE "ResearchTask"
    ADD CONSTRAINT "ResearchTask_completed_at_matches_status"
    CHECK (("status" = 'DONE') = ("completedAt" IS NOT NULL));

-- CreateIndex
CREATE UNIQUE INDEX "ResearchTask_workspaceId_id_key" ON "ResearchTask"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "ResearchTask_workspaceId_status_dueAt_idx" ON "ResearchTask"("workspaceId", "status", "dueAt");

-- CreateIndex
CREATE INDEX "ResearchTask_workspaceId_priority_idx" ON "ResearchTask"("workspaceId", "priority");

-- CreateIndex
CREATE INDEX "ResearchTask_workspaceId_archivedAt_idx" ON "ResearchTask"("workspaceId", "archivedAt");

-- CreateIndex
CREATE INDEX "ResearchTask_workspaceId_createdAt_idx" ON "ResearchTask"("workspaceId", "createdAt");

-- AddForeignKey
ALTER TABLE "ResearchTask" ADD CONSTRAINT "ResearchTask_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResearchTask" ADD CONSTRAINT "ResearchTask_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
