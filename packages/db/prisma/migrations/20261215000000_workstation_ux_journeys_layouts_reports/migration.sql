-- Workstation UX: canonical multi-Journey containers, persisted spatial layout,
-- and structured per-node reports on the canonical ReadingReport model.

-- Activity vocabulary for Journey lifecycle and layout edits.
ALTER TYPE "ActivityType" ADD VALUE IF NOT EXISTS 'JOURNEY_CREATED';
ALTER TYPE "ActivityType" ADD VALUE IF NOT EXISTS 'JOURNEY_UPDATED';
ALTER TYPE "ActivityType" ADD VALUE IF NOT EXISTS 'JOURNEY_ARCHIVED';
ALTER TYPE "ActivityType" ADD VALUE IF NOT EXISTS 'JOURNEY_NODE_LAYOUT_UPDATED';

-- Structured node report sections and canonical subject anchor.
ALTER TABLE "ReadingReport"
  ADD COLUMN "subjectType" "JourneyEntityType",
  ADD COLUMN "subjectId" TEXT,
  ADD COLUMN "sections" JSONB;

CREATE INDEX "ReadingReport_workspaceId_subjectType_subjectId_idx"
  ON "ReadingReport"("workspaceId", "subjectType", "subjectId");

-- One canonical Journey per existing Workspace that already has paths. The
-- backfill is deterministic and preserves every existing path and node.
CREATE TABLE "Journey" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "createdById" TEXT,
  "createdByNameSnapshot" TEXT NOT NULL,
  "archivedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Journey_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Journey_workspaceId_id_key" ON "Journey"("workspaceId", "id");
CREATE INDEX "Journey_workspaceId_archivedAt_createdAt_idx"
  ON "Journey"("workspaceId", "archivedAt", "createdAt");
CREATE INDEX "Journey_createdById_idx" ON "Journey"("createdById");

ALTER TABLE "Journey"
  ADD CONSTRAINT "Journey_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Journey"
  ADD CONSTRAINT "Journey_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "Journey" (
  "id", "workspaceId", "name", "description", "createdById",
  "createdByNameSnapshot", "createdAt", "updatedAt"
)
SELECT
  'journey_' || substr(md5("workspaceId"), 1, 24),
  "workspaceId",
  'Research Journey',
  'Collaborative research journey over canonical Workspace resources.',
  MIN("ownerId"),
  COALESCE(MIN("ownerNameSnapshot"), 'Workspace'),
  MIN("createdAt"),
  MAX("updatedAt")
FROM "JourneyPath"
GROUP BY "workspaceId";

ALTER TABLE "JourneyPath" ADD COLUMN "journeyId" TEXT;

UPDATE "JourneyPath"
SET "journeyId" = 'journey_' || substr(md5("workspaceId"), 1, 24);

ALTER TABLE "JourneyPath" ALTER COLUMN "journeyId" SET NOT NULL;

CREATE INDEX "JourneyPath_workspaceId_journeyId_archivedAt_idx"
  ON "JourneyPath"("workspaceId", "journeyId", "archivedAt");

ALTER TABLE "JourneyPath"
  ADD CONSTRAINT "JourneyPath_workspaceId_journeyId_fkey"
  FOREIGN KEY ("workspaceId", "journeyId") REFERENCES "Journey"("workspaceId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Persisted spatial layout: one row per canonical resource and scope. Rows
-- with ownerKey = 'shared' are collaborative; ownerKey = 'user:<id>' is a
-- researcher's private arrangement. Absence falls back to deterministic auto
-- layout.
CREATE TABLE "JourneyNodeLayout" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "journeyId" TEXT NOT NULL,
  "ownerKey" TEXT NOT NULL DEFAULT 'shared',
  "ownerId" TEXT,
  "entityType" "JourneyEntityType" NOT NULL,
  "entityId" TEXT NOT NULL,
  "x" DOUBLE PRECISION NOT NULL,
  "z" DOUBLE PRECISION NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "updatedById" TEXT,
  "updatedByNameSnapshot" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "JourneyNodeLayout_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "JourneyNodeLayout_journeyId_ownerKey_entityType_entityId_key"
  ON "JourneyNodeLayout"("journeyId", "ownerKey", "entityType", "entityId");
CREATE INDEX "JourneyNodeLayout_workspaceId_journeyId_idx"
  ON "JourneyNodeLayout"("workspaceId", "journeyId");
CREATE INDEX "JourneyNodeLayout_workspaceId_entityType_entityId_idx"
  ON "JourneyNodeLayout"("workspaceId", "entityType", "entityId");

ALTER TABLE "JourneyNodeLayout"
  ADD CONSTRAINT "JourneyNodeLayout_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JourneyNodeLayout"
  ADD CONSTRAINT "JourneyNodeLayout_workspaceId_journeyId_fkey"
  FOREIGN KEY ("workspaceId", "journeyId") REFERENCES "Journey"("workspaceId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;
