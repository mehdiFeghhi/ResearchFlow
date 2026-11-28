-- P1 Workspace Foundation — Expand -> Migrate -> Validate -> (no Contract yet).
--
-- Security contract (P0 v4 §12, approved 2026-11-22):
--   * every additive column is nullable/optional first;
--   * ownership is only assigned where it can be PROVEN (S3 key prefix, sole
--     workspace, or a verified WorkspacePaper + membership pair);
--   * rows whose owner cannot be proven are written to MigrationIssue and are
--     NEVER silently shared or given a blanket default workspace id;
--   * the NOT NULL / tighter constraints (Contract step) are deliberately NOT
--     applied here — they require operator resolution of MigrationIssue rows.
-- This migration is additive: no existing column or row is deleted. The legacy
-- global Paper.blobUrl column is retained for rollback, but application code no
-- longer writes or reads it (see SECURITY_DESIGN.md).

-- ---------------------------------------------------------------------------
-- EXPAND
-- ---------------------------------------------------------------------------

-- CreateEnum
CREATE TYPE "WorkspaceStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('WORKSPACE_CREATED', 'WORKSPACE_UPDATED', 'WORKSPACE_ARCHIVED', 'WORKSPACE_UNARCHIVED', 'WORKSPACE_DELETED', 'WORKSPACE_RESTORED', 'WORKSPACE_PURGED', 'OWNERSHIP_TRANSFERRED', 'MEMBER_INVITED', 'INVITATION_ACCEPTED', 'INVITATION_REVOKED', 'MEMBER_ROLE_CHANGED', 'MEMBER_REMOVED', 'MEMBER_LEFT', 'CREDENTIAL_CHANGED', 'CONTENT_SHARED');

-- AlterEnum
ALTER TYPE "ActivityType" ADD VALUE 'WORKSPACE_CREATED';
ALTER TYPE "ActivityType" ADD VALUE 'MEMBER_INVITED';
ALTER TYPE "ActivityType" ADD VALUE 'MEMBER_JOINED';
ALTER TYPE "ActivityType" ADD VALUE 'MEMBER_REMOVED';
ALTER TYPE "ActivityType" ADD VALUE 'OWNERSHIP_TRANSFERRED';

-- DropIndex (the global paperId-unique extraction cache is replaced by a
-- workspace-scoped unique index below; data is preserved)
DROP INDEX "PaperFileExtract_paperId_key";

-- AlterTable
ALTER TABLE "Invitation" ADD COLUMN     "invitedById" TEXT,
ADD COLUMN     "revokedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "PaperChatMessage" ADD COLUMN     "workspaceId" TEXT;

-- AlterTable
ALTER TABLE "PaperFile" ADD COLUMN     "ownerWorkspaceId" TEXT;

-- AlterTable
ALTER TABLE "PaperFileExtract" ADD COLUMN     "ownerWorkspaceId" TEXT;

-- AlterTable
ALTER TABLE "Workspace" ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "slug" TEXT,
ADD COLUMN     "status" "WorkspaceStatus" NOT NULL DEFAULT 'ACTIVE';

-- AlterTable
ALTER TABLE "WorkspaceMembership" ADD COLUMN     "status" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE';

-- AlterTable
ALTER TABLE "WorkspacePaper" ADD COLUMN     "blobUrl" TEXT;

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT,
    "workspaceName" TEXT NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "action" "AuditAction" NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MigrationIssue" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "MigrationIssue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AuditEvent_workspaceId_createdAt_idx" ON "AuditEvent"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditEvent_workspaceId_action_idx" ON "AuditEvent"("workspaceId", "action");

-- CreateIndex
CREATE INDEX "AuditEvent_workspaceId_targetType_targetId_idx" ON "AuditEvent"("workspaceId", "targetType", "targetId");

-- CreateIndex
CREATE INDEX "MigrationIssue_entityType_resolvedAt_idx" ON "MigrationIssue"("entityType", "resolvedAt");

-- CreateIndex
CREATE INDEX "Invitation_workspaceId_revokedAt_idx" ON "Invitation"("workspaceId", "revokedAt");

-- CreateIndex
CREATE INDEX "PaperAnalysis_workspaceId_idx" ON "PaperAnalysis"("workspaceId");

-- CreateIndex
CREATE INDEX "PaperChatMessage_workspaceId_paperId_userId_idx" ON "PaperChatMessage"("workspaceId", "paperId", "userId");

-- CreateIndex
CREATE INDEX "PaperFile_ownerWorkspaceId_paperId_idx" ON "PaperFile"("ownerWorkspaceId", "paperId");

-- CreateIndex
CREATE INDEX "PaperFile_ownerWorkspaceId_sha256_idx" ON "PaperFile"("ownerWorkspaceId", "sha256");

-- CreateIndex
CREATE UNIQUE INDEX "PaperFileExtract_ownerWorkspaceId_paperId_key" ON "PaperFileExtract"("ownerWorkspaceId", "paperId");

-- CreateIndex
CREATE UNIQUE INDEX "Workspace_slug_key" ON "Workspace"("slug");

-- CreateIndex
CREATE INDEX "Workspace_status_deletedAt_idx" ON "Workspace"("status", "deletedAt");

-- CreateIndex
CREATE INDEX "WorkspaceMembership_workspaceId_status_idx" ON "WorkspaceMembership"("workspaceId", "status");

-- ---------------------------------------------------------------------------
-- MIGRATE (deterministic backfill; ambiguous ownership is flagged, never guessed)
-- ---------------------------------------------------------------------------

-- 1. Workspace.createdById: the creator is the earliest ACTIVE membership.
--    This replaces the old unordered findFirst with a deterministic equivalent.
UPDATE "Workspace" w
SET "createdById" = m."userId"
FROM (
  SELECT DISTINCT ON ("workspaceId") "workspaceId", "userId"
  FROM "WorkspaceMembership"
  WHERE "status" = 'ACTIVE'
  ORDER BY "workspaceId", "createdAt" ASC, "id" ASC
) m
WHERE m."workspaceId" = w."id";

-- 2. PaperFile.ownerWorkspaceId.
--    2a. S3 keys already carry the workspace prefix: workspaces/<id>/papers/...
--        Only accept it when that workspace exists AND actually has the paper
--        in its library (otherwise the composite tenant FK would be invalid).
UPDATE "PaperFile" f
SET "ownerWorkspaceId" = sub."workspaceId"
FROM (
  SELECT "id", substring("objectKey" from '^workspaces/([^/]+)/') AS "workspaceId"
  FROM "PaperFile"
  WHERE "objectKey" ~ '^workspaces/[^/]+/'
) sub
WHERE f."id" = sub."id"
  AND EXISTS (SELECT 1 FROM "Workspace" w WHERE w."id" = sub."workspaceId")
  AND EXISTS (
    SELECT 1 FROM "WorkspacePaper" wp
    WHERE wp."workspaceId" = sub."workspaceId" AND wp."paperId" = f."paperId"
  );

--    2b. Single-workspace deployments: the sole workspace owns all files whose
--        paper is in its library. Multi-workspace installs are intentionally NOT
--        backfilled this way.
UPDATE "PaperFile" f
SET "ownerWorkspaceId" = w."id"
FROM "Workspace" w
WHERE f."ownerWorkspaceId" IS NULL
  AND (SELECT COUNT(*) FROM "Workspace") = 1
  AND EXISTS (
    SELECT 1 FROM "WorkspacePaper" wp
    WHERE wp."workspaceId" = w."id" AND wp."paperId" = f."paperId"
  );

--    2c. Anything still unowned is flagged for operator review.
INSERT INTO "MigrationIssue" ("id", "entityType", "entityId", "reason", "detail")
SELECT 'paperfile-' || f."id", 'PaperFile', f."id", 'AMBIGUOUS_OWNER_WORKSPACE', f."objectKey"
FROM "PaperFile" f
WHERE f."ownerWorkspaceId" IS NULL;

-- 3. PaperFileExtract.ownerWorkspaceId: inherit the file's owner, but only when
--    all files for that paper agree on a single owner.
UPDATE "PaperFileExtract" e
SET "ownerWorkspaceId" = o."owner"
FROM (
  SELECT "paperId", MIN("ownerWorkspaceId") AS "owner"
  FROM "PaperFile"
  WHERE "ownerWorkspaceId" IS NOT NULL
  GROUP BY "paperId"
  HAVING COUNT(DISTINCT "ownerWorkspaceId") = 1
) o
WHERE e."paperId" = o."paperId";

--    3b. Sole-workspace fallback for extractions whose file is unavailable.
UPDATE "PaperFileExtract" e
SET "ownerWorkspaceId" = w."id"
FROM "Workspace" w
WHERE e."ownerWorkspaceId" IS NULL
  AND (SELECT COUNT(*) FROM "Workspace") = 1;

INSERT INTO "MigrationIssue" ("id", "entityType", "entityId", "reason", "detail")
SELECT 'extract-' || e."id", 'PaperFileExtract', e."id", 'AMBIGUOUS_OWNER_WORKSPACE', e."paperId"
FROM "PaperFileExtract" e
WHERE e."ownerWorkspaceId" IS NULL;

-- 4. PaperChatMessage.workspaceId: prefer a workspace where the user is an
--    ACTIVE member AND the paper is in that workspace's library.
UPDATE "PaperChatMessage" c
SET "workspaceId" = o."workspaceId"
FROM (
  SELECT DISTINCT ON (c2."id") c2."id", wp."workspaceId"
  FROM "PaperChatMessage" c2
  JOIN "WorkspacePaper" wp ON wp."paperId" = c2."paperId"
  JOIN "WorkspaceMembership" m
    ON m."workspaceId" = wp."workspaceId"
   AND m."userId" = c2."userId"
   AND m."status" = 'ACTIVE'
  ORDER BY c2."id", wp."createdAt" ASC, wp."id" ASC
) o
WHERE c."id" = o."id";

INSERT INTO "MigrationIssue" ("id", "entityType", "entityId", "reason", "detail")
SELECT 'chat-' || c."id", 'PaperChatMessage', c."id", 'AMBIGUOUS_WORKSPACE', c."paperId"
FROM "PaperChatMessage" c
WHERE c."workspaceId" IS NULL;

-- 5. PaperAnalysis: drop invalid workspace references, then use the sole
--    workspace where unambiguous. Nullable references are flagged, not guessed.
UPDATE "PaperAnalysis" a
SET "workspaceId" = NULL
WHERE a."workspaceId" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "Workspace" w WHERE w."id" = a."workspaceId");

INSERT INTO "MigrationIssue" ("id", "entityType", "entityId", "reason", "detail")
SELECT 'analysis-' || a."id", 'PaperAnalysis', a."id", 'INVALID_OR_MISSING_WORKSPACE', a."paperId"
FROM "PaperAnalysis" a
WHERE a."workspaceId" IS NULL;

-- 6. Legacy public Blob URLs are NOT copied into WorkspacePaper.blobUrl: doing
--    so would persist a public object identifier. They are flagged for the
--    storage migration script (migrate-legacy-files.ts), which copies bytes to
--    private keys, re-points metadata, revokes the public objects and clears
--    Paper.blobUrl. Application code already rejects legacy public URL paths.
INSERT INTO "MigrationIssue" ("id", "entityType", "entityId", "reason", "detail")
SELECT 'legacyblob-' || p."id", 'Paper', p."id", 'LEGACY_PUBLIC_BLOB_URL', p."blobUrl"
FROM "Paper" p
WHERE p."blobUrl" IS NOT NULL AND p."blobUrl" <> '';

-- ---------------------------------------------------------------------------
-- VALIDATE (operators: resolve every MigrationIssue before the Contract step)
-- SELECT * FROM "MigrationIssue" WHERE "resolvedAt" IS NULL;
-- Assertions: no PaperFile with NULL ownerWorkspaceId; no PaperChatMessage with
-- NULL workspaceId; every AuditEvent has a non-empty actorName/workspaceName.
-- ---------------------------------------------------------------------------

-- AddForeignKey
ALTER TABLE "Workspace" ADD CONSTRAINT "Workspace_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaperAnalysis" ADD CONSTRAINT "PaperAnalysis_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaperChatMessage" ADD CONSTRAINT "PaperChatMessage_workspaceId_paperId_fkey" FOREIGN KEY ("workspaceId", "paperId") REFERENCES "WorkspacePaper"("workspaceId", "paperId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaperFileExtract" ADD CONSTRAINT "PaperFileExtract_ownerWorkspaceId_fkey" FOREIGN KEY ("ownerWorkspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaperFile" ADD CONSTRAINT "PaperFile_ownerWorkspaceId_fkey" FOREIGN KEY ("ownerWorkspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaperFile" ADD CONSTRAINT "PaperFile_ownerWorkspaceId_paperId_fkey" FOREIGN KEY ("ownerWorkspaceId", "paperId") REFERENCES "WorkspacePaper"("workspaceId", "paperId") ON DELETE CASCADE ON UPDATE CASCADE;
