-- CreateEnum
CREATE TYPE "AgentOwnerType" AS ENUM ('USER', 'WORKSPACE', 'SYSTEM');

-- CreateEnum
CREATE TYPE "AgentStatus" AS ENUM ('ACTIVE', 'DISABLED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "AgentConversationStatus" AS ENUM ('ACTIVE', 'ARCHIVED', 'DELETED');

-- CreateEnum
CREATE TYPE "AgentMessageRole" AS ENUM ('USER', 'ASSISTANT', 'SYSTEM', 'TOOL');

-- CreateEnum
CREATE TYPE "AgentMessageStatus" AS ENUM ('COMPLETE', 'PARTIAL', 'FAILED');

-- CreateEnum
CREATE TYPE "AgentRunStatus" AS ENUM ('QUEUED', 'RUNNING', 'CANCELLING', 'CANCELLED', 'SUCCEEDED', 'FAILED', 'PAUSED', 'WAITING_APPROVAL');

-- CreateEnum
CREATE TYPE "AgentStepKind" AS ENUM ('MODEL', 'TOOL', 'SYSTEM');

-- CreateEnum
CREATE TYPE "AgentStepStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AgentToolCallStatus" AS ENUM ('PROPOSED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'DENIED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "AgentAuthorizationOutcome" AS ENUM ('ALLOWED', 'DENIED');

-- CreateEnum
CREATE TYPE "AgentRunEventSource" AS ENUM ('HERMES', 'RESEARCHFLOW');

-- CreateEnum
CREATE TYPE "AgentApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AgentArtifactStatus" AS ENUM ('PROPOSED', 'APPROVED', 'REJECTED', 'EXECUTED', 'FAILED');

-- CreateEnum
CREATE TYPE "AgentSandboxStatus" AS ENUM ('PROVISIONING', 'READY', 'STOPPING', 'STOPPED', 'FAILED');

-- CreateEnum
CREATE TYPE "AgentSandboxDriver" AS ENUM ('EXTERNAL', 'PROCESS');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'AGENT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'AGENT_CONVERSATION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'AGENT_RUN_STARTED';
ALTER TYPE "AuditAction" ADD VALUE 'AGENT_RUN_COMPLETED';
ALTER TYPE "AuditAction" ADD VALUE 'AGENT_RUN_FAILED';
ALTER TYPE "AuditAction" ADD VALUE 'AGENT_RUN_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'AGENT_TOOL_CALLED';
ALTER TYPE "AuditAction" ADD VALUE 'AGENT_TOOL_DENIED';
ALTER TYPE "AuditAction" ADD VALUE 'AGENT_APPROVAL_DECIDED';
ALTER TYPE "AuditAction" ADD VALUE 'AGENT_SANDBOX_PROVISIONED';

-- CreateTable
CREATE TABLE "Agent" (
    "id" TEXT NOT NULL,
    "ownerType" "AgentOwnerType" NOT NULL DEFAULT 'USER',
    "ownerUserId" TEXT,
    "name" TEXT NOT NULL,
    "status" "AgentStatus" NOT NULL DEFAULT 'ACTIVE',
    "config" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Agent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentConversation" (
    "id" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "title" TEXT,
    "status" "AgentConversationStatus" NOT NULL DEFAULT 'ACTIVE',
    "hermesSessionId" TEXT NOT NULL,
    "projectId" TEXT,
    "taskId" TEXT,
    "paperId" TEXT,
    "topicId" TEXT,
    "lastMessageAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "AgentConversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentMessage" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "runId" TEXT,
    "role" "AgentMessageRole" NOT NULL,
    "status" "AgentMessageStatus" NOT NULL DEFAULT 'COMPLETE',
    "content" TEXT NOT NULL DEFAULT '',
    "contentJson" JSONB,
    "citations" JSONB,
    "usage" JSONB,
    "seq" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentRun" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "runAsUserId" TEXT NOT NULL,
    "status" "AgentRunStatus" NOT NULL DEFAULT 'QUEUED',
    "runtimeVersion" TEXT,
    "hermesRunId" TEXT,
    "hermesSessionId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "inputMessageId" TEXT,
    "request" JSONB,
    "budget" JSONB,
    "usage" JSONB,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "retryOfRunId" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "lastHeartbeatAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentStep" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "kind" "AgentStepKind" NOT NULL,
    "status" "AgentStepStatus" NOT NULL DEFAULT 'PENDING',
    "title" TEXT,
    "summary" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "latencyMs" INTEGER,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentToolCall" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "stepId" TEXT,
    "toolName" TEXT NOT NULL,
    "toolVersion" TEXT,
    "status" "AgentToolCallStatus" NOT NULL DEFAULT 'PROPOSED',
    "authorization" "AgentAuthorizationOutcome",
    "inputHash" TEXT,
    "inputPreview" JSONB,
    "outputPreview" JSONB,
    "resultBytes" INTEGER,
    "latencyMs" INTEGER,
    "idempotencyKey" TEXT,
    "gatewayRequestId" TEXT,
    "hermesToolCallId" TEXT,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentToolCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentRunEvent" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "source" "AgentRunEventSource" NOT NULL,
    "eventType" TEXT NOT NULL,
    "hermesEventSeq" INTEGER,
    "payload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentRunEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentApproval" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "toolCallId" TEXT,
    "status" "AgentApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "payloadHash" TEXT NOT NULL,
    "payload" JSONB,
    "requestedByUserId" TEXT NOT NULL,
    "decidedByUserId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentApproval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentArtifact" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" "AgentArtifactStatus" NOT NULL DEFAULT 'PROPOSED',
    "payload" JSONB,
    "canonicalType" TEXT,
    "canonicalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentArtifact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentSandbox" (
    "id" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "driver" "AgentSandboxDriver" NOT NULL,
    "status" "AgentSandboxStatus" NOT NULL DEFAULT 'PROVISIONING',
    "endpoint" TEXT,
    "homePath" TEXT,
    "runtimeVersion" TEXT,
    "pid" INTEGER,
    "lastHealthyAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentSandbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Agent_ownerUserId_key" ON "Agent"("ownerUserId");

-- CreateIndex
CREATE INDEX "Agent_ownerUserId_idx" ON "Agent"("ownerUserId");

-- CreateIndex
CREATE UNIQUE INDEX "Agent_ownerType_ownerUserId_key" ON "Agent"("ownerType", "ownerUserId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentConversation_hermesSessionId_key" ON "AgentConversation"("hermesSessionId");

-- CreateIndex
CREATE INDEX "AgentConversation_agentId_createdAt_idx" ON "AgentConversation"("agentId", "createdAt");

-- CreateIndex
CREATE INDEX "AgentConversation_userId_workspaceId_idx" ON "AgentConversation"("userId", "workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentConversation_workspaceId_id_key" ON "AgentConversation"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "AgentMessage_conversationId_createdAt_idx" ON "AgentMessage"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "AgentMessage_runId_idx" ON "AgentMessage"("runId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentMessage_conversationId_seq_key" ON "AgentMessage"("conversationId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "AgentRun_idempotencyKey_key" ON "AgentRun"("idempotencyKey");

-- CreateIndex
CREATE INDEX "AgentRun_conversationId_createdAt_idx" ON "AgentRun"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "AgentRun_status_updatedAt_idx" ON "AgentRun"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "AgentRun_runAsUserId_createdAt_idx" ON "AgentRun"("runAsUserId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AgentRun_agentId_hermesRunId_key" ON "AgentRun"("agentId", "hermesRunId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentRun_workspaceId_id_key" ON "AgentRun"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "AgentStep_runId_createdAt_idx" ON "AgentStep"("runId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AgentStep_runId_seq_key" ON "AgentStep"("runId", "seq");

-- CreateIndex
CREATE INDEX "AgentToolCall_runId_createdAt_idx" ON "AgentToolCall"("runId", "createdAt");

-- CreateIndex
CREATE INDEX "AgentToolCall_runId_toolName_idx" ON "AgentToolCall"("runId", "toolName");

-- CreateIndex
CREATE UNIQUE INDEX "AgentToolCall_runId_idempotencyKey_key" ON "AgentToolCall"("runId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "AgentToolCall_runId_gatewayRequestId_key" ON "AgentToolCall"("runId", "gatewayRequestId");

-- CreateIndex
CREATE INDEX "AgentRunEvent_runId_createdAt_idx" ON "AgentRunEvent"("runId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AgentRunEvent_runId_seq_key" ON "AgentRunEvent"("runId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "AgentRunEvent_runId_source_hermesEventSeq_key" ON "AgentRunEvent"("runId", "source", "hermesEventSeq");

-- CreateIndex
CREATE INDEX "AgentApproval_runId_status_idx" ON "AgentApproval"("runId", "status");

-- CreateIndex
CREATE INDEX "AgentApproval_expiresAt_idx" ON "AgentApproval"("expiresAt");

-- CreateIndex
CREATE INDEX "AgentArtifact_runId_createdAt_idx" ON "AgentArtifact"("runId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AgentSandbox_agentId_key" ON "AgentSandbox"("agentId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentSandbox_userId_key" ON "AgentSandbox"("userId");

-- CreateIndex
CREATE INDEX "AgentSandbox_status_idx" ON "AgentSandbox"("status");

-- AddForeignKey
ALTER TABLE "Agent" ADD CONSTRAINT "Agent_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentConversation" ADD CONSTRAINT "AgentConversation_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentConversation" ADD CONSTRAINT "AgentConversation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentConversation" ADD CONSTRAINT "AgentConversation_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentMessage" ADD CONSTRAINT "AgentMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AgentConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentMessage" ADD CONSTRAINT "AgentMessage_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AgentRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AgentConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_runAsUserId_fkey" FOREIGN KEY ("runAsUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentStep" ADD CONSTRAINT "AgentStep_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AgentRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentToolCall" ADD CONSTRAINT "AgentToolCall_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AgentRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentToolCall" ADD CONSTRAINT "AgentToolCall_stepId_fkey" FOREIGN KEY ("stepId") REFERENCES "AgentStep"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentRunEvent" ADD CONSTRAINT "AgentRunEvent_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AgentRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentApproval" ADD CONSTRAINT "AgentApproval_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AgentRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentApproval" ADD CONSTRAINT "AgentApproval_toolCallId_fkey" FOREIGN KEY ("toolCallId") REFERENCES "AgentToolCall"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentApproval" ADD CONSTRAINT "AgentApproval_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentApproval" ADD CONSTRAINT "AgentApproval_decidedByUserId_fkey" FOREIGN KEY ("decidedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentArtifact" ADD CONSTRAINT "AgentArtifact_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AgentRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentSandbox" ADD CONSTRAINT "AgentSandbox_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentSandbox" ADD CONSTRAINT "AgentSandbox_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- M9-A invariants that Prisma cannot express declaratively.
-- ---------------------------------------------------------------------------

-- v1 implements Personal Agents only. A USER agent must name its owner; the
-- reserved WORKSPACE/SYSTEM owner types may relax this in a later migration.
ALTER TABLE "Agent"
  ADD CONSTRAINT "Agent_user_owner_required"
  CHECK ("ownerType" <> 'USER' OR "ownerUserId" IS NOT NULL);

-- A conversation has at most one live run. This is what makes the sandbox ->
-- active run -> Workspace resolution deterministic for the LLM proxy and Tool
-- Gateway.
CREATE UNIQUE INDEX "AgentRun_one_active_per_conversation"
  ON "AgentRun" ("conversationId")
  WHERE "status" IN ('QUEUED', 'RUNNING', 'CANCELLING', 'WAITING_APPROVAL');

-- A user sandbox serves at most one live run at a time (M9-A resource policy).
CREATE UNIQUE INDEX "AgentRun_one_active_per_agent"
  ON "AgentRun" ("agentId")
  WHERE "status" IN ('QUEUED', 'RUNNING', 'CANCELLING', 'WAITING_APPROVAL');

-- The Hermes session id is the routing handle, never an empty string.
ALTER TABLE "AgentConversation"
  ADD CONSTRAINT "AgentConversation_hermes_session_nonempty"
  CHECK (length("hermesSessionId") > 0);

ALTER TABLE "AgentRun"
  ADD CONSTRAINT "AgentRun_hermes_session_nonempty"
  CHECK (length("hermesSessionId") > 0);
