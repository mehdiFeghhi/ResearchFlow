-- CreateEnum
CREATE TYPE "PlatformRole" AS ENUM ('USER', 'PLATFORM_ADMIN');

-- CreateEnum
CREATE TYPE "InferencePolicy" AS ENUM ('SHARED_ONLY', 'PERSONAL_ONLY', 'LOCAL_ONLY', 'EXPLICIT_FALLBACK');

-- CreateEnum
CREATE TYPE "WebsiteResourceType" AS ENUM ('ARTICLE', 'DOCUMENTATION', 'REPOSITORY', 'BLOG', 'PORTAL', 'DYNAMIC_APP', 'OTHER');

-- CreateEnum
CREATE TYPE "WebsiteExtractionStatus" AS ENUM ('READY', 'FAILED');

-- CreateEnum
CREATE TYPE "WebsiteAccessStatus" AS ENUM ('PUBLIC', 'EMBED_BLOCKED', 'ACCESS_RESTRICTED', 'UNAVAILABLE');

-- CreateEnum
CREATE TYPE "ProviderKind" AS ENUM ('OPENCODE_GO', 'OPENCODE_ZEN', 'OPENROUTER', 'OPENAI', 'ANTHROPIC', 'GEMINI', 'DEEPSEEK', 'OPENAI_COMPATIBLE', 'VLLM', 'OLLAMA');

-- CreateEnum
CREATE TYPE "ProviderConnectionOwnerType" AS ENUM ('USER', 'WORKSPACE');

-- CreateEnum
CREATE TYPE "ProviderConnectionStatus" AS ENUM ('UNTESTED', 'HEALTHY', 'FAILED', 'REVOKED');

-- CreateEnum
CREATE TYPE "EmailDeliveryKind" AS ENUM ('VERIFICATION', 'PASSWORD_RESET', 'INVITATION');

-- CreateEnum
CREATE TYPE "EmailDeliveryStatus" AS ENUM ('PENDING', 'SENT', 'DELIVERED', 'FAILED', 'BOUNCED', 'NOT_CONFIGURED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'USER_REGISTERED';
ALTER TYPE "AuditAction" ADD VALUE 'EMAIL_VERIFICATION_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'EMAIL_VERIFIED';
ALTER TYPE "AuditAction" ADD VALUE 'USER_SUSPENDED';
ALTER TYPE "AuditAction" ADD VALUE 'USER_REACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'PLATFORM_ADMIN_GRANTED';
ALTER TYPE "AuditAction" ADD VALUE 'PLATFORM_ADMIN_REVOKED';
ALTER TYPE "AuditAction" ADD VALUE 'PLATFORM_INVITATION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'PLATFORM_INVITATION_REVOKED';
ALTER TYPE "AuditAction" ADD VALUE 'PROVIDER_CONNECTION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'PROVIDER_CONNECTION_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'PROVIDER_CONNECTION_REVOKED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_ADDED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_REFRESHED';

-- AlterEnum
ALTER TYPE "JourneyEntityType" ADD VALUE 'WEBSITE';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "avatarUrl" TEXT,
ADD COLUMN     "bio" TEXT,
ADD COLUMN     "emailVerifiedAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "inferencePolicy" "InferencePolicy" NOT NULL DEFAULT 'SHARED_ONLY',
ADD COLUMN     "platformRole" "PlatformRole" NOT NULL DEFAULT 'USER',
ADD COLUMN     "preferredLocale" TEXT;

-- CreateTable
CREATE TABLE "EmailVerificationToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'en',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailVerificationToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailDelivery" (
    "id" TEXT NOT NULL,
    "kind" "EmailDeliveryKind" NOT NULL,
    "recipientEmail" TEXT NOT NULL,
    "recipientUserId" TEXT,
    "workspaceId" TEXT,
    "invitationId" TEXT,
    "provider" TEXT NOT NULL,
    "providerMessageId" TEXT,
    "status" "EmailDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "subject" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'en',
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "EmailDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProviderConnection" (
    "id" TEXT NOT NULL,
    "ownerType" "ProviderConnectionOwnerType" NOT NULL,
    "userId" TEXT,
    "workspaceId" TEXT,
    "provider" "ProviderKind" NOT NULL,
    "name" TEXT NOT NULL,
    "authMethod" TEXT NOT NULL DEFAULT 'api_key',
    "baseUrl" TEXT NOT NULL,
    "defaultModel" TEXT,
    "models" JSONB,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "status" "ProviderConnectionStatus" NOT NULL DEFAULT 'UNTESTED',
    "lastTestedAt" TIMESTAMP(3),
    "lastTestError" TEXT,
    "credentialEnvelope" TEXT,
    "credentialDestination" TEXT,
    "metadata" JSONB,
    "createdById" TEXT,
    "createdByNameSnapshot" TEXT NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProviderConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LlmUsageRecord" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "agentId" TEXT,
    "runId" TEXT,
    "conversationId" TEXT,
    "connectionId" TEXT,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "providerRequestId" TEXT,
    "source" TEXT NOT NULL DEFAULT 'agent',
    "streaming" BOOLEAN NOT NULL DEFAULT false,
    "inputTokens" INTEGER,
    "normalInputTokens" INTEGER,
    "cachedInputTokens" INTEGER,
    "cacheCreationInputTokens" INTEGER,
    "outputTokens" INTEGER,
    "reasoningTokens" INTEGER,
    "totalTokens" INTEGER,
    "durationMs" INTEGER,
    "actualCostUsd" DECIMAL(18,8),
    "baselineCostUsd" DECIMAL(18,8),
    "savingsUsd" DECIMAL(18,8),
    "costSource" TEXT NOT NULL DEFAULT 'UNAVAILABLE',
    "pricingVersion" TEXT,
    "cacheAvailable" BOOLEAN NOT NULL DEFAULT false,
    "rawUsage" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LlmUsageRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebsiteResource" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "normalizedUrl" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "resourceType" "WebsiteResourceType" NOT NULL DEFAULT 'ARTICLE',
    "description" TEXT,
    "author" TEXT,
    "publishedAt" TIMESTAMP(3),
    "language" TEXT,
    "siteName" TEXT,
    "currentVersion" INTEGER NOT NULL DEFAULT 1,
    "extractionStatus" "WebsiteExtractionStatus" NOT NULL DEFAULT 'FAILED',
    "accessStatus" "WebsiteAccessStatus" NOT NULL DEFAULT 'UNAVAILABLE',
    "lastFetchedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdByNameSnapshot" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WebsiteResource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebsiteSnapshot" (
    "id" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "requestedUrl" TEXT NOT NULL,
    "finalUrl" TEXT NOT NULL,
    "httpStatus" INTEGER,
    "contentType" TEXT,
    "title" TEXT,
    "description" TEXT,
    "author" TEXT,
    "publishedAt" TIMESTAMP(3),
    "language" TEXT,
    "siteName" TEXT,
    "textContent" TEXT,
    "contentHash" TEXT,
    "byteLength" INTEGER,
    "truncated" BOOLEAN NOT NULL DEFAULT false,
    "extractor" TEXT,
    "extractorVersion" TEXT,
    "links" JSONB,
    "embedBlocked" BOOLEAN NOT NULL DEFAULT false,
    "extractionStatus" "WebsiteExtractionStatus" NOT NULL DEFAULT 'FAILED',
    "errorCode" TEXT,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebsiteSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebsiteAnnotation" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "snapshotId" TEXT,
    "userId" TEXT,
    "userNameSnapshot" TEXT NOT NULL,
    "quote" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "position" JSONB,
    "visibility" "Visibility" NOT NULL DEFAULT 'PERSONAL',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WebsiteAnnotation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebsiteReadingState" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "progress" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "scrollOffset" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "lastSnapshotId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WebsiteReadingState_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmailVerificationToken_tokenHash_key" ON "EmailVerificationToken"("tokenHash");

-- CreateIndex
CREATE INDEX "EmailVerificationToken_userId_expiresAt_idx" ON "EmailVerificationToken"("userId", "expiresAt");

-- CreateIndex
CREATE INDEX "EmailDelivery_recipientUserId_createdAt_idx" ON "EmailDelivery"("recipientUserId", "createdAt");

-- CreateIndex
CREATE INDEX "EmailDelivery_recipientEmail_createdAt_idx" ON "EmailDelivery"("recipientEmail", "createdAt");

-- CreateIndex
CREATE INDEX "EmailDelivery_invitationId_idx" ON "EmailDelivery"("invitationId");

-- CreateIndex
CREATE INDEX "EmailDelivery_kind_status_createdAt_idx" ON "EmailDelivery"("kind", "status", "createdAt");

-- CreateIndex
CREATE INDEX "EmailDelivery_workspaceId_createdAt_idx" ON "EmailDelivery"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "ProviderConnection_ownerType_userId_revokedAt_idx" ON "ProviderConnection"("ownerType", "userId", "revokedAt");

-- CreateIndex
CREATE INDEX "ProviderConnection_workspaceId_revokedAt_idx" ON "ProviderConnection"("workspaceId", "revokedAt");

-- CreateIndex
CREATE INDEX "ProviderConnection_status_idx" ON "ProviderConnection"("status");

-- CreateIndex
CREATE INDEX "LlmUsageRecord_workspaceId_createdAt_idx" ON "LlmUsageRecord"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "LlmUsageRecord_userId_createdAt_idx" ON "LlmUsageRecord"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "LlmUsageRecord_provider_model_createdAt_idx" ON "LlmUsageRecord"("provider", "model", "createdAt");

-- CreateIndex
CREATE INDEX "LlmUsageRecord_conversationId_idx" ON "LlmUsageRecord"("conversationId");

-- CreateIndex
CREATE INDEX "LlmUsageRecord_runId_idx" ON "LlmUsageRecord"("runId");

-- CreateIndex
CREATE INDEX "WebsiteResource_workspaceId_updatedAt_idx" ON "WebsiteResource"("workspaceId", "updatedAt");

-- CreateIndex
CREATE INDEX "WebsiteResource_workspaceId_domain_idx" ON "WebsiteResource"("workspaceId", "domain");

-- CreateIndex
CREATE UNIQUE INDEX "WebsiteResource_workspaceId_normalizedUrl_key" ON "WebsiteResource"("workspaceId", "normalizedUrl");

-- CreateIndex
CREATE UNIQUE INDEX "WebsiteResource_workspaceId_id_key" ON "WebsiteResource"("workspaceId", "id");

-- CreateIndex
CREATE INDEX "WebsiteSnapshot_websiteId_fetchedAt_idx" ON "WebsiteSnapshot"("websiteId", "fetchedAt");

-- CreateIndex
CREATE INDEX "WebsiteSnapshot_workspaceId_fetchedAt_idx" ON "WebsiteSnapshot"("workspaceId", "fetchedAt");

-- CreateIndex
CREATE UNIQUE INDEX "WebsiteSnapshot_websiteId_version_key" ON "WebsiteSnapshot"("websiteId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "WebsiteSnapshot_websiteId_id_key" ON "WebsiteSnapshot"("websiteId", "id");

-- CreateIndex
CREATE INDEX "WebsiteAnnotation_websiteId_createdAt_idx" ON "WebsiteAnnotation"("websiteId", "createdAt");

-- CreateIndex
CREATE INDEX "WebsiteAnnotation_workspaceId_userId_idx" ON "WebsiteAnnotation"("workspaceId", "userId");

-- CreateIndex
CREATE INDEX "WebsiteAnnotation_websiteId_visibility_idx" ON "WebsiteAnnotation"("websiteId", "visibility");

-- CreateIndex
CREATE INDEX "WebsiteReadingState_workspaceId_userId_idx" ON "WebsiteReadingState"("workspaceId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "WebsiteReadingState_websiteId_userId_key" ON "WebsiteReadingState"("websiteId", "userId");

-- AddForeignKey
ALTER TABLE "EmailVerificationToken" ADD CONSTRAINT "EmailVerificationToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProviderConnection" ADD CONSTRAINT "ProviderConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProviderConnection" ADD CONSTRAINT "ProviderConnection_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebsiteResource" ADD CONSTRAINT "WebsiteResource_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebsiteSnapshot" ADD CONSTRAINT "WebsiteSnapshot_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "WebsiteResource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebsiteAnnotation" ADD CONSTRAINT "WebsiteAnnotation_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "WebsiteResource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebsiteAnnotation" ADD CONSTRAINT "WebsiteAnnotation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebsiteReadingState" ADD CONSTRAINT "WebsiteReadingState_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "WebsiteResource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebsiteReadingState" ADD CONSTRAINT "WebsiteReadingState_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
