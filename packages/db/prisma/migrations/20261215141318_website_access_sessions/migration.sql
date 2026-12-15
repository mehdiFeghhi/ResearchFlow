-- CreateEnum
CREATE TYPE "WebsiteSessionHeader" AS ENUM ('COOKIE', 'AUTHORIZATION');

-- CreateEnum
CREATE TYPE "WebsiteSessionStatus" AS ENUM ('UNTESTED', 'WORKING', 'REJECTED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_SESSION_SAVED';
ALTER TYPE "AuditAction" ADD VALUE 'WEBSITE_SESSION_REVOKED';

-- CreateTable
CREATE TABLE "WebsiteAccessSession" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "headerName" "WebsiteSessionHeader" NOT NULL,
    "credentialEnvelope" TEXT NOT NULL,
    "credentialDestination" TEXT NOT NULL,
    "credentialHint" TEXT NOT NULL,
    "status" "WebsiteSessionStatus" NOT NULL DEFAULT 'UNTESTED',
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WebsiteAccessSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WebsiteAccessSession_workspaceId_userId_idx" ON "WebsiteAccessSession"("workspaceId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "WebsiteAccessSession_workspaceId_userId_domain_key" ON "WebsiteAccessSession"("workspaceId", "userId", "domain");

-- AddForeignKey
ALTER TABLE "WebsiteAccessSession" ADD CONSTRAINT "WebsiteAccessSession_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebsiteAccessSession" ADD CONSTRAINT "WebsiteAccessSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
