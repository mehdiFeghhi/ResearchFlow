-- Literature Discovery Galaxy — additive schema only.
-- Canonical Paper remains the single bibliographic identity; no Library,
-- Journey, Document or Workspace duplicate is introduced.

-- CreateEnum
CREATE TYPE "GalaxyRelationshipType" AS ENUM (
  'CITES',
  'RELATED',
  'BIBLIOGRAPHIC_COUPLING',
  'CO_CITATION',
  'SEMANTIC_SIMILARITY',
  'SHARED_AUTHOR',
  'SHARED_TOPIC',
  'SHARED_VENUE'
);

-- AlterTable: display metadata enriched from scholarly providers. Provenance
-- lives in PaperExternalIdentity.
ALTER TABLE "Paper"
  ADD COLUMN "venue" TEXT,
  ADD COLUMN "citationCount" INTEGER,
  ADD COLUMN "citationCountSource" TEXT;

-- CreateTable
CREATE TABLE "GalaxyProviderConfig" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "enabled" BOOLEAN,
  "cacheEnabled" BOOLEAN,
  "cacheTtlHours" INTEGER,
  "apiKeyEnvelope" TEXT,
  "apiKeyDestination" TEXT,
  "licenseAcknowledgedAt" TIMESTAMP(3),
  "updatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "GalaxyProviderConfig_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "GalaxyProviderConfig_cacheTtlHours_check"
    CHECK ("cacheTtlHours" IS NULL OR ("cacheTtlHours" >= 1 AND "cacheTtlHours" <= 720))
);

-- CreateTable
CREATE TABLE "PaperExternalIdentity" (
  "id" TEXT NOT NULL,
  "paperId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "externalId" TEXT NOT NULL,
  "doi" TEXT,
  "arxivId" TEXT,
  "matchMethod" TEXT NOT NULL,
  "confidence" DOUBLE PRECISION NOT NULL,
  "provenance" JSONB,
  "normalizedTitle" TEXT,
  "publicationYear" INTEGER,
  "firstAuthor" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "PaperExternalIdentity_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PaperExternalIdentity_confidence_check"
    CHECK ("confidence" >= 0 AND "confidence" <= 1)
);

-- CreateTable
CREATE TABLE "PaperRelationship" (
  "id" TEXT NOT NULL,
  "sourcePaperId" TEXT NOT NULL,
  "targetPaperId" TEXT NOT NULL,
  "type" "GalaxyRelationshipType" NOT NULL,
  "score" DOUBLE PRECISION,
  "sourceProvider" TEXT NOT NULL,
  "derivationMethod" TEXT NOT NULL,
  "evidence" JSONB NOT NULL,
  "lastUpdatedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PaperRelationship_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PaperRelationship_distinct_papers_check"
    CHECK ("sourcePaperId" <> "targetPaperId")
);

-- CreateTable
CREATE TABLE "ScholarlyRecordCache" (
  "id" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "cacheKey" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ScholarlyRecordCache_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GalaxyExploration" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "focalPaperId" TEXT NOT NULL,
  "expandedPaperIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "filters" JSONB,
  "lastAccessedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "GalaxyExploration_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GalaxyProviderConfig_workspaceId_provider_key" ON "GalaxyProviderConfig"("workspaceId", "provider");
CREATE INDEX "GalaxyProviderConfig_workspaceId_idx" ON "GalaxyProviderConfig"("workspaceId");

CREATE UNIQUE INDEX "PaperExternalIdentity_provider_externalId_key" ON "PaperExternalIdentity"("provider", "externalId");
CREATE INDEX "PaperExternalIdentity_paperId_idx" ON "PaperExternalIdentity"("paperId");
CREATE INDEX "PaperExternalIdentity_doi_idx" ON "PaperExternalIdentity"("doi");
CREATE INDEX "PaperExternalIdentity_arxivId_idx" ON "PaperExternalIdentity"("arxivId");
CREATE INDEX "PaperExternalIdentity_normalizedTitle_publicationYear_idx" ON "PaperExternalIdentity"("normalizedTitle", "publicationYear");

CREATE UNIQUE INDEX "PaperRelationship_sourcePaperId_targetPaperId_type_key" ON "PaperRelationship"("sourcePaperId", "targetPaperId", "type");
CREATE INDEX "PaperRelationship_targetPaperId_type_idx" ON "PaperRelationship"("targetPaperId", "type");
CREATE INDEX "PaperRelationship_sourcePaperId_type_idx" ON "PaperRelationship"("sourcePaperId", "type");
CREATE INDEX "PaperRelationship_type_lastUpdatedAt_idx" ON "PaperRelationship"("type", "lastUpdatedAt");

CREATE UNIQUE INDEX "ScholarlyRecordCache_provider_cacheKey_key" ON "ScholarlyRecordCache"("provider", "cacheKey");
CREATE INDEX "ScholarlyRecordCache_expiresAt_idx" ON "ScholarlyRecordCache"("expiresAt");

CREATE INDEX "GalaxyExploration_workspaceId_userId_updatedAt_idx" ON "GalaxyExploration"("workspaceId", "userId", "updatedAt");
CREATE INDEX "GalaxyExploration_workspaceId_focalPaperId_idx" ON "GalaxyExploration"("workspaceId", "focalPaperId");

-- AddForeignKey
ALTER TABLE "GalaxyProviderConfig" ADD CONSTRAINT "GalaxyProviderConfig_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PaperExternalIdentity" ADD CONSTRAINT "PaperExternalIdentity_paperId_fkey"
  FOREIGN KEY ("paperId") REFERENCES "Paper"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PaperRelationship" ADD CONSTRAINT "PaperRelationship_sourcePaperId_fkey"
  FOREIGN KEY ("sourcePaperId") REFERENCES "Paper"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PaperRelationship" ADD CONSTRAINT "PaperRelationship_targetPaperId_fkey"
  FOREIGN KEY ("targetPaperId") REFERENCES "Paper"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "GalaxyExploration" ADD CONSTRAINT "GalaxyExploration_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GalaxyExploration" ADD CONSTRAINT "GalaxyExploration_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GalaxyExploration" ADD CONSTRAINT "GalaxyExploration_focalPaperId_fkey"
  FOREIGN KEY ("focalPaperId") REFERENCES "Paper"("id") ON DELETE CASCADE ON UPDATE CASCADE;
