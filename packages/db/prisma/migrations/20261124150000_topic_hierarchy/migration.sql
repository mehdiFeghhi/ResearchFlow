-- P2-T01 — Canonical workspace topic hierarchy (additive).
--
-- This migration introduces two new tables and no changes to existing columns,
-- rows or data:
--   * "Topic"                — workspace-scoped adjacency-list tree;
--   * "WorkspacePaperTopic"  — explicit paper ↔ topic association for one
--                              workspace.
--
-- Tenancy is structural, not conventional:
--   * Topic.workspaceId → Workspace(id);
--   * Topic(workspaceId, parentId) → Topic(workspaceId, id) proves a parent
--     belongs to the same workspace;
--   * WorkspacePaperTopic(workspaceId, paperId) → WorkspacePaper(workspaceId,
--     paperId) proves the paper is in that workspace;
--   * WorkspacePaperTopic(workspaceId, topicId) → Topic(workspaceId, id)
--     proves the topic is in that workspace.
--
-- Cycle prevention is NOT provided by the self-referential foreign key: a
-- foreign key only proves that the referenced row exists. Application code
-- (packages/core/src/topic-tree.ts plus the transactional write path in
-- P2-T03) is the cycle authority. The database can enforce the cheap
-- invariants: no self-parent, depth range, sibling name uniqueness and the
-- composite workspace FKs.
--
-- Deletion policy:
--   * deleting a Topic with children is RESTRICTed by the self-FK;
--   * deleting a Topic with paper associations is RESTRICTed by the
--     WorkspacePaperTopic → Topic FK;
--   * deleting a WorkspacePaper (or a Workspace) cascades its association
--     rows; archived topics keep their associations.
--
-- CreateTable
CREATE TABLE "Topic" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "parentId" TEXT,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "depth" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Topic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkspacePaperTopic" (
    "workspaceId" TEXT NOT NULL,
    "paperId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkspacePaperTopic_pkey" PRIMARY KEY ("workspaceId","paperId","topicId")
);

-- CreateIndex
CREATE INDEX "Topic_workspaceId_parentId_sortOrder_idx" ON "Topic"("workspaceId", "parentId", "sortOrder");

-- CreateIndex
CREATE INDEX "Topic_workspaceId_archivedAt_idx" ON "Topic"("workspaceId", "archivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Topic_workspaceId_id_key" ON "Topic"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Topic_workspaceId_slug_key" ON "Topic"("workspaceId", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "Topic_workspaceId_parentId_name_key" ON "Topic"("workspaceId", "parentId", "name");

-- CreateIndex
CREATE INDEX "WorkspacePaperTopic_workspaceId_topicId_idx" ON "WorkspacePaperTopic"("workspaceId", "topicId");

-- CreateIndex
CREATE INDEX "WorkspacePaperTopic_topicId_idx" ON "WorkspacePaperTopic"("topicId");

-- P2-T01 structural invariants Prisma cannot express in schema.prisma.
--
-- Case-insensitive sibling names. PostgreSQL treats NULL parentId values as
-- distinct, so the generated unique index on (workspaceId, parentId, name)
-- does not protect root names. Two partial indexes cover the two cases:
-- roots and non-root siblings.
CREATE UNIQUE INDEX "Topic_root_name_ci_key"
  ON "Topic" ("workspaceId", lower("name"))
  WHERE "parentId" IS NULL;

CREATE UNIQUE INDEX "Topic_sibling_name_ci_key"
  ON "Topic" ("workspaceId", "parentId", lower("name"))
  WHERE "parentId" IS NOT NULL;

-- A row cannot be its own parent. Longer cycles cannot be rejected by a CHECK
-- constraint because they span multiple rows; see the cycle-prevention notes.
ALTER TABLE "Topic" ADD CONSTRAINT "Topic_no_self_parent"
  CHECK ("parentId" IS NULL OR "parentId" <> "id");

-- Defence in depth for the application-level depth cap (MAX_TOPIC_DEPTH = 8).
-- The cached depth must also equal its structural depth; that consistency is
-- recomputed transactionally by the application when a topic is created/moved.
ALTER TABLE "Topic" ADD CONSTRAINT "Topic_depth_range"
  CHECK ("depth" >= 0 AND "depth" <= 8);

-- AddForeignKey
ALTER TABLE "Topic" ADD CONSTRAINT "Topic_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Topic" ADD CONSTRAINT "Topic_workspaceId_parentId_fkey" FOREIGN KEY ("workspaceId", "parentId") REFERENCES "Topic"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Topic" ADD CONSTRAINT "Topic_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkspacePaperTopic" ADD CONSTRAINT "WorkspacePaperTopic_workspaceId_paperId_fkey" FOREIGN KEY ("workspaceId", "paperId") REFERENCES "WorkspacePaper"("workspaceId", "paperId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkspacePaperTopic" ADD CONSTRAINT "WorkspacePaperTopic_workspaceId_topicId_fkey" FOREIGN KEY ("workspaceId", "topicId") REFERENCES "Topic"("workspaceId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkspacePaperTopic" ADD CONSTRAINT "WorkspacePaperTopic_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
