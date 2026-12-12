-- CreateEnum
CREATE TYPE "ResearchClaimKind" AS ENUM ('EVIDENCE', 'INTERPRETATION', 'HYPOTHESIS', 'UNVERIFIED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'AGENT_APPROVAL_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'AGENT_ARTIFACT_CREATED';

-- AlterTable
ALTER TABLE "AgentApproval" ADD COLUMN     "idempotencyKey" TEXT;

-- AlterTable
ALTER TABLE "AgentArtifact" ADD COLUMN     "errorCode" TEXT,
ADD COLUMN     "errorMessage" TEXT,
ADD COLUMN     "idempotencyKey" TEXT;

-- AlterTable
ALTER TABLE "ReadingReport" ADD COLUMN     "citations" JSONB;

-- AlterTable
ALTER TABLE "ResearchFinding" ADD COLUMN     "citations" JSONB,
ADD COLUMN     "claimKind" "ResearchClaimKind";

-- CreateIndex
CREATE UNIQUE INDEX "AgentApproval_idempotencyKey_key" ON "AgentApproval"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "AgentArtifact_idempotencyKey_key" ON "AgentArtifact"("idempotencyKey");

-- CreateIndex
CREATE INDEX "AgentArtifact_runId_status_idx" ON "AgentArtifact"("runId", "status");

-- CreateIndex
CREATE INDEX "AgentArtifact_canonicalType_canonicalId_idx" ON "AgentArtifact"("canonicalType", "canonicalId");

-- RenameIndex
ALTER INDEX IF EXISTS "ActivitySessionContext_workspaceId_sessionId_contextType_contex" RENAME TO "ActivitySessionContext_workspaceId_sessionId_contextType_co_key";

