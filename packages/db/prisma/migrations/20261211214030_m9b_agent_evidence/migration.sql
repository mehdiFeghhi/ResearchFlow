-- CreateTable
CREATE TABLE "AgentEvidence" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "paperId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "documentVersionId" TEXT NOT NULL,
    "chunkSetId" TEXT NOT NULL,
    "chunkId" TEXT NOT NULL,
    "pageNumber" INTEGER NOT NULL,
    "endPage" INTEGER NOT NULL,
    "sectionPath" TEXT,
    "charStart" INTEGER,
    "charEnd" INTEGER,
    "bbox" JSONB,
    "excerpt" TEXT NOT NULL,
    "retrievalMethod" TEXT NOT NULL,
    "rrfScore" DOUBLE PRECISION,
    "lexicalRank" INTEGER,
    "denseRank" INTEGER,
    "cited" BOOLEAN NOT NULL DEFAULT false,
    "validatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AgentEvidence_runId_paperId_idx" ON "AgentEvidence"("runId", "paperId");

-- CreateIndex
CREATE INDEX "AgentEvidence_runId_cited_idx" ON "AgentEvidence"("runId", "cited");

-- CreateIndex
CREATE UNIQUE INDEX "AgentEvidence_runId_ordinal_key" ON "AgentEvidence"("runId", "ordinal");

-- CreateIndex
CREATE UNIQUE INDEX "AgentEvidence_runId_chunkId_key" ON "AgentEvidence"("runId", "chunkId");

-- AddForeignKey
ALTER TABLE "AgentEvidence" ADD CONSTRAINT "AgentEvidence_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AgentRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
