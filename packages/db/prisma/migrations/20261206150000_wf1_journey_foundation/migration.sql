-- WF-1 — Research Journey foundation.
--
-- Additive only. The Journey layer stores path identity and canonical-resource
-- membership. It does not copy Paper/Task/Topic/Report/Finding rows, does not
-- create a generic graph node/edge store, and does not change any canonical
-- entity. Shared nodes are derived at read time by grouping path nodes on
-- (workspaceId, entityType, entityId).

-- CreateEnum
CREATE TYPE "JourneyEntityType" AS ENUM ('PAPER', 'TASK', 'TOPIC', 'REPORT', 'FINDING');

-- CreateEnum
CREATE TYPE "JourneyNodeStatus" AS ENUM ('PLANNED', 'ACTIVE', 'COMPLETED', 'BLOCKED', 'ABANDONED');

-- CreateEnum
CREATE TYPE "JourneyColorKey" AS ENUM ('indigo', 'teal', 'rose', 'amber', 'violet', 'cyan', 'olive', 'slate');

-- AlterEnum
ALTER TYPE "ActivityType" ADD VALUE 'JOURNEY_PATH_CREATED';
ALTER TYPE "ActivityType" ADD VALUE 'JOURNEY_PATH_UPDATED';
ALTER TYPE "ActivityType" ADD VALUE 'JOURNEY_PATH_ARCHIVED';
ALTER TYPE "ActivityType" ADD VALUE 'JOURNEY_PATH_RESTORED';
ALTER TYPE "ActivityType" ADD VALUE 'JOURNEY_NODE_ADDED';
ALTER TYPE "ActivityType" ADD VALUE 'JOURNEY_NODE_REMOVED';
ALTER TYPE "ActivityType" ADD VALUE 'JOURNEY_NODE_STATUS_CHANGED';
ALTER TYPE "ActivityType" ADD VALUE 'JOURNEY_NODE_MOVED';

-- CreateTable
CREATE TABLE "JourneyPath" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "ownerId" TEXT,
    "ownerNameSnapshot" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "colorKey" "JourneyColorKey" NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JourneyPath_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JourneyPathNode" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "pathId" TEXT NOT NULL,
    "entityType" "JourneyEntityType" NOT NULL,
    "entityId" TEXT NOT NULL,
    "status" "JourneyNodeStatus" NOT NULL DEFAULT 'PLANNED',
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JourneyPathNode_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "JourneyPath_workspaceId_id_key" ON "JourneyPath"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "JourneyPath_workspaceId_archivedAt_idx" ON "JourneyPath"("workspaceId", "archivedAt");

-- CreateIndex
CREATE INDEX "JourneyPath_workspaceId_ownerId_archivedAt_idx" ON "JourneyPath"("workspaceId", "ownerId", "archivedAt");

-- CreateIndex
CREATE INDEX "JourneyPath_ownerId_idx" ON "JourneyPath"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "JourneyPathNode_workspaceId_pathId_entityType_entityId_key" ON "JourneyPathNode"("workspaceId", "pathId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "JourneyPathNode_workspaceId_pathId_position_idx" ON "JourneyPathNode"("workspaceId", "pathId", "position");

-- CreateIndex
CREATE INDEX "JourneyPathNode_workspaceId_entityType_entityId_idx" ON "JourneyPathNode"("workspaceId", "entityType", "entityId");

-- AddForeignKey
ALTER TABLE "JourneyPath" ADD CONSTRAINT "JourneyPath_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JourneyPath" ADD CONSTRAINT "JourneyPath_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JourneyPathNode" ADD CONSTRAINT "JourneyPathNode_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JourneyPathNode" ADD CONSTRAINT "JourneyPathNode_workspaceId_pathId_fkey" FOREIGN KEY ("workspaceId", "pathId") REFERENCES "JourneyPath"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Integrity checks Prisma cannot express.
ALTER TABLE "JourneyPath"
    ADD CONSTRAINT "JourneyPath_name_not_blank"
    CHECK (char_length(btrim("name")) > 0);

ALTER TABLE "JourneyPath"
    ADD CONSTRAINT "JourneyPath_owner_name_not_blank"
    CHECK (char_length(btrim("ownerNameSnapshot")) > 0);

ALTER TABLE "JourneyPathNode"
    ADD CONSTRAINT "JourneyPathNode_entity_id_not_blank"
    CHECK (char_length(btrim("entityId")) > 0);

ALTER TABLE "JourneyPathNode"
    ADD CONSTRAINT "JourneyPathNode_position_non_negative"
    CHECK ("position" >= 0);
