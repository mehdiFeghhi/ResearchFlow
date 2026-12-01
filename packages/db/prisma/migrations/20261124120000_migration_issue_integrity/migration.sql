-- P1-T12: MigrationIssue diagnostic integrity.
--
-- Additive only. No existing column or row is deleted. The original diagnosis
-- is copied into `firstReason`/`firstDetail`, and one OBSERVED event is created
-- for every pre-existing issue so the history is complete from the first
-- observation onward.

-- AlterTable
ALTER TABLE "MigrationIssue" ADD COLUMN     "firstDetail" TEXT,
ADD COLUMN     "firstReason" TEXT,
ADD COLUMN     "lastObservedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "observationCount" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "resolutionReason" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "MigrationIssueEvent" (
    "id" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "reason" TEXT,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MigrationIssueEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MigrationIssueEvent_issueId_createdAt_idx" ON "MigrationIssueEvent"("issueId", "createdAt");

-- AddForeignKey
ALTER TABLE "MigrationIssueEvent" ADD CONSTRAINT "MigrationIssueEvent_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "MigrationIssue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill the immutable first observation for rows created before P1-T12.
UPDATE "MigrationIssue"
SET "firstReason" = "reason",
    "firstDetail" = "detail"
WHERE "firstReason" IS NULL;

-- Give every pre-existing issue an initial history row. Deterministic ids keep
-- this safe if the migration is ever replayed on a restored snapshot.
INSERT INTO "MigrationIssueEvent" ("id", "issueId", "kind", "reason", "detail", "createdAt")
SELECT 'legacy-' || "id", "id", 'OBSERVED', "reason", "detail", "createdAt"
FROM "MigrationIssue" mi
WHERE NOT EXISTS (
    SELECT 1 FROM "MigrationIssueEvent" e WHERE e."issueId" = mi."id"
);
