-- P2-T03 — Topic graph relations and removal of the arbitrary hierarchy cap.
--
-- Additive except for replacing the P2-T01 depth CHECK. The hierarchy
-- (`Topic.parentId` + cached `depth`) is retained because it is one
-- organizational view of the graph, not the whole model. P2-T03 makes `depth`
-- derived, non-negative metadata with no domain maximum; graph API traversal
-- limits live in application code and do not constrain the stored graph.

-- 1. Replace the domain depth cap with a non-negative cache invariant.
--    Existing rows (P2-T02 roots at depth 0, P2-T01 tests at depth <= 2) all
--    satisfy the new constraint; no data rewrite is required.
ALTER TABLE "Topic" DROP CONSTRAINT "Topic_depth_range";
ALTER TABLE "Topic" ADD CONSTRAINT "Topic_depth_nonnegative"
  CHECK ("depth" >= 0);

-- 2. Semantic edge vocabulary. Small, extensible enum: adding a type is an
--    additive enum migration, not an edge-table redesign.
CREATE TYPE "TopicRelationType" AS ENUM ('RELATED_TO', 'PREREQUISITE_OF');

-- 3. Typed semantic edges between two Topics in the same workspace.
CREATE TABLE "TopicRelation" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "sourceTopicId" TEXT NOT NULL,
    "targetTopicId" TEXT NOT NULL,
    "type" "TopicRelationType" NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TopicRelation_pkey" PRIMARY KEY ("id")
);

-- Directional duplicate guard. RELATED_TO rows are canonicalised by the
-- application so sourceTopicId < targetTopicId; the reverse order cannot exist.
CREATE UNIQUE INDEX "TopicRelation_workspaceId_type_sourceTopicId_targetTopicId_key"
  ON "TopicRelation"("workspaceId", "type", "sourceTopicId", "targetTopicId");

-- Incoming/outgoing graph traversal indexes.
CREATE INDEX "TopicRelation_workspaceId_sourceTopicId_type_idx"
  ON "TopicRelation"("workspaceId", "sourceTopicId", "type");
CREATE INDEX "TopicRelation_workspaceId_targetTopicId_type_idx"
  ON "TopicRelation"("workspaceId", "targetTopicId", "type");
CREATE INDEX "TopicRelation_workspaceId_type_idx"
  ON "TopicRelation"("workspaceId", "type");

-- Endpoint invariants Prisma cannot express.
ALTER TABLE "TopicRelation" ADD CONSTRAINT "TopicRelation_no_self_relation"
  CHECK ("sourceTopicId" <> "targetTopicId");

-- Symmetric edges have exactly one canonical stored order. This makes A↔B and
-- B↔A the same row even if an application path forgets to canonicalise.
ALTER TABLE "TopicRelation" ADD CONSTRAINT "TopicRelation_symmetric_order"
  CHECK (
    "type" <> 'RELATED_TO'::"TopicRelationType"
    OR "sourceTopicId" < "targetTopicId"
  );

-- 4. Workspace isolation: both endpoints are proven to belong to the same
--    workspace by composite FKs. RESTRICT means a topic with relationships
--    cannot be hard-deleted silently; deleting the workspace still cascades.
ALTER TABLE "TopicRelation" ADD CONSTRAINT "TopicRelation_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "TopicRelation" ADD CONSTRAINT "TopicRelation_workspaceId_sourceTopicId_fkey"
  FOREIGN KEY ("workspaceId", "sourceTopicId") REFERENCES "Topic"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "TopicRelation" ADD CONSTRAINT "TopicRelation_workspaceId_targetTopicId_fkey"
  FOREIGN KEY ("workspaceId", "targetTopicId") REFERENCES "Topic"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "TopicRelation" ADD CONSTRAINT "TopicRelation_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
