-- CreateEnum
CREATE TYPE "ReadingReportStatus" AS ENUM ('DRAFT', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "ResearchFindingStatus" AS ENUM ('DRAFT', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "ResearchFindingProvenance" AS ENUM ('HUMAN', 'AI_ASSISTED');

-- CreateEnum
CREATE TYPE "FindingRelationKind" AS ENUM ('SUPPORTS', 'CONTRADICTS', 'EXTENDS', 'RELATED_TO', 'DERIVED_FROM');

-- CreateEnum
CREATE TYPE "FindingRelationProvenance" AS ENUM ('HUMAN', 'AI_SUGGESTED');

-- CreateTable
CREATE TABLE "ReadingReport" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "paperId" TEXT,
    "authorId" TEXT,
    "authorNameSnapshot" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',
    "status" "ReadingReportStatus" NOT NULL DEFAULT 'DRAFT',
    "visibility" "Visibility" NOT NULL DEFAULT 'WORKSPACE',
    "sharedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReadingReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResearchFinding" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "reportId" TEXT,
    "paperId" TEXT,
    "authorId" TEXT,
    "authorNameSnapshot" TEXT NOT NULL,
    "statement" TEXT NOT NULL,
    "detail" TEXT,
    "status" "ResearchFindingStatus" NOT NULL DEFAULT 'DRAFT',
    "provenance" "ResearchFindingProvenance" NOT NULL DEFAULT 'HUMAN',
    "confidence" DOUBLE PRECISION,
    "visibility" "Visibility" NOT NULL DEFAULT 'WORKSPACE',
    "sharedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResearchFinding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FindingRelation" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "fromFindingId" TEXT NOT NULL,
    "toFindingId" TEXT NOT NULL,
    "kind" "FindingRelationKind" NOT NULL,
    "provenance" "FindingRelationProvenance" NOT NULL DEFAULT 'HUMAN',
    "confidence" DOUBLE PRECISION,
    "createdById" TEXT,
    "createdByNameSnapshot" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FindingRelation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReadingReport_workspaceId_status_updatedAt_idx" ON "ReadingReport"("workspaceId", "status", "updatedAt");

-- CreateIndex
CREATE INDEX "ReadingReport_workspaceId_archivedAt_idx" ON "ReadingReport"("workspaceId", "archivedAt");

-- CreateIndex
CREATE INDEX "ReadingReport_workspaceId_paperId_idx" ON "ReadingReport"("workspaceId", "paperId");

-- CreateIndex
CREATE INDEX "ReadingReport_workspaceId_visibility_authorId_idx" ON "ReadingReport"("workspaceId", "visibility", "authorId");

-- CreateIndex
CREATE INDEX "ReadingReport_authorId_idx" ON "ReadingReport"("authorId");

-- CreateIndex
CREATE UNIQUE INDEX "ReadingReport_workspaceId_id_key" ON "ReadingReport"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "ResearchFinding_workspaceId_status_updatedAt_idx" ON "ResearchFinding"("workspaceId", "status", "updatedAt");

-- CreateIndex
CREATE INDEX "ResearchFinding_workspaceId_archivedAt_idx" ON "ResearchFinding"("workspaceId", "archivedAt");

-- CreateIndex
CREATE INDEX "ResearchFinding_workspaceId_reportId_idx" ON "ResearchFinding"("workspaceId", "reportId");

-- CreateIndex
CREATE INDEX "ResearchFinding_workspaceId_paperId_idx" ON "ResearchFinding"("workspaceId", "paperId");

-- CreateIndex
CREATE INDEX "ResearchFinding_workspaceId_visibility_authorId_idx" ON "ResearchFinding"("workspaceId", "visibility", "authorId");

-- CreateIndex
CREATE INDEX "ResearchFinding_authorId_idx" ON "ResearchFinding"("authorId");

-- CreateIndex
CREATE UNIQUE INDEX "ResearchFinding_workspaceId_id_key" ON "ResearchFinding"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "FindingRelation_workspaceId_kind_idx" ON "FindingRelation"("workspaceId", "kind");

-- CreateIndex
CREATE INDEX "FindingRelation_workspaceId_fromFindingId_idx" ON "FindingRelation"("workspaceId", "fromFindingId");

-- CreateIndex
CREATE INDEX "FindingRelation_workspaceId_toFindingId_idx" ON "FindingRelation"("workspaceId", "toFindingId");

-- CreateIndex
CREATE INDEX "FindingRelation_createdById_idx" ON "FindingRelation"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "FindingRelation_workspaceId_fromFindingId_toFindingId_kind__key" ON "FindingRelation"("workspaceId", "fromFindingId", "toFindingId", "kind", "provenance");

-- AddForeignKey
ALTER TABLE "ReadingReport" ADD CONSTRAINT "ReadingReport_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReadingReport" ADD CONSTRAINT "ReadingReport_workspaceId_paperId_fkey" FOREIGN KEY ("workspaceId", "paperId") REFERENCES "WorkspacePaper"("workspaceId", "paperId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReadingReport" ADD CONSTRAINT "ReadingReport_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResearchFinding" ADD CONSTRAINT "ResearchFinding_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResearchFinding" ADD CONSTRAINT "ResearchFinding_workspaceId_reportId_fkey" FOREIGN KEY ("workspaceId", "reportId") REFERENCES "ReadingReport"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResearchFinding" ADD CONSTRAINT "ResearchFinding_workspaceId_paperId_fkey" FOREIGN KEY ("workspaceId", "paperId") REFERENCES "WorkspacePaper"("workspaceId", "paperId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResearchFinding" ADD CONSTRAINT "ResearchFinding_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FindingRelation" ADD CONSTRAINT "FindingRelation_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FindingRelation" ADD CONSTRAINT "FindingRelation_workspaceId_fromFindingId_fkey" FOREIGN KEY ("workspaceId", "fromFindingId") REFERENCES "ResearchFinding"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FindingRelation" ADD CONSTRAINT "FindingRelation_workspaceId_toFindingId_fkey" FOREIGN KEY ("workspaceId", "toFindingId") REFERENCES "ResearchFinding"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FindingRelation" ADD CONSTRAINT "FindingRelation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- P5-T01 integrity checks (Prisma cannot express these).

ALTER TABLE "ReadingReport"
    ADD CONSTRAINT "ReadingReport_title_not_blank"
    CHECK (char_length(btrim("title")) > 0);

ALTER TABLE "ReadingReport"
    ADD CONSTRAINT "ReadingReport_author_name_not_blank"
    CHECK (char_length(btrim("authorNameSnapshot")) > 0);

ALTER TABLE "ReadingReport"
    ADD CONSTRAINT "ReadingReport_published_consistency"
    CHECK (("status" = 'PUBLISHED') = ("publishedAt" IS NOT NULL));

ALTER TABLE "ReadingReport"
    ADD CONSTRAINT "ReadingReport_personal_is_not_shared"
    CHECK ("visibility" = 'WORKSPACE' OR "sharedAt" IS NULL);

ALTER TABLE "ResearchFinding"
    ADD CONSTRAINT "ResearchFinding_statement_not_blank"
    CHECK (char_length(btrim("statement")) > 0);

ALTER TABLE "ResearchFinding"
    ADD CONSTRAINT "ResearchFinding_author_name_not_blank"
    CHECK (char_length(btrim("authorNameSnapshot")) > 0);

ALTER TABLE "ResearchFinding"
    ADD CONSTRAINT "ResearchFinding_published_consistency"
    CHECK (("status" = 'PUBLISHED') = ("publishedAt" IS NOT NULL));

ALTER TABLE "ResearchFinding"
    ADD CONSTRAINT "ResearchFinding_personal_is_not_shared"
    CHECK ("visibility" = 'WORKSPACE' OR "sharedAt" IS NULL);

ALTER TABLE "ResearchFinding"
    ADD CONSTRAINT "ResearchFinding_confidence_range"
    CHECK ("confidence" IS NULL OR ("confidence" >= 0 AND "confidence" <= 1));

ALTER TABLE "FindingRelation"
    ADD CONSTRAINT "FindingRelation_no_self_loop"
    CHECK ("fromFindingId" <> "toFindingId");

ALTER TABLE "FindingRelation"
    ADD CONSTRAINT "FindingRelation_created_by_name_not_blank"
    CHECK (char_length(btrim("createdByNameSnapshot")) > 0);

ALTER TABLE "FindingRelation"
    ADD CONSTRAINT "FindingRelation_confidence_range"
    CHECK ("confidence" IS NULL OR ("confidence" >= 0 AND "confidence" <= 1));
