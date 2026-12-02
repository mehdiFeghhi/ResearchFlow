-- P4-T04 — explicit typed deliverable anchors (additive).
--
-- There is no entityType/entityId column. The four supported kinds have a
-- disjoint anchor shape enforced by TaskDeliverable_anchor_shape:
--   PAPER      -> paperId
--   ANNOTATION -> paperId + annotationId
--   TOPIC      -> topicId
--   TEXT       -> non-blank text only
--
-- Composite FKs prove that every anchor belongs to the same Workspace (and, for
-- ANNOTATION, the same WorkspacePaper). Anchor deletes use NO ACTION so a
-- referenced anchor cannot be hard-deleted while a deliverable still points at
-- it; Workspace/task cleanup cascades normally.
--
-- Withdrawal is soft. No application path hard-deletes a TaskDeliverable, so
-- submission history and submitter/withdrawer snapshots survive user deletion.

-- CreateEnum
CREATE TYPE "TaskDeliverableKind" AS ENUM ('PAPER', 'ANNOTATION', 'TOPIC', 'TEXT');

-- CreateEnum
CREATE TYPE "TaskDeliverableStatus" AS ENUM ('ACTIVE', 'WITHDRAWN');

-- CreateTable
CREATE TABLE "TaskDeliverable" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "kind" "TaskDeliverableKind" NOT NULL,
    "status" "TaskDeliverableStatus" NOT NULL DEFAULT 'ACTIVE',
    "paperId" TEXT,
    "annotationId" TEXT,
    "topicId" TEXT,
    "text" TEXT,
    "submittedById" TEXT,
    "submittedByNameSnapshot" TEXT NOT NULL,
    "withdrawnById" TEXT,
    "withdrawnByNameSnapshot" TEXT,
    "withdrawnAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaskDeliverable_pkey" PRIMARY KEY ("id")
);

-- The exact typed-anchor invariant.
ALTER TABLE "TaskDeliverable"
    ADD CONSTRAINT "TaskDeliverable_anchor_shape"
    CHECK (
        ("kind" = 'PAPER'
            AND "paperId" IS NOT NULL
            AND "annotationId" IS NULL
            AND "topicId" IS NULL
            AND "text" IS NULL)
        OR
        ("kind" = 'ANNOTATION'
            AND "paperId" IS NOT NULL
            AND "annotationId" IS NOT NULL
            AND "topicId" IS NULL
            AND "text" IS NULL)
        OR
        ("kind" = 'TOPIC'
            AND "paperId" IS NULL
            AND "annotationId" IS NULL
            AND "topicId" IS NOT NULL
            AND "text" IS NULL)
        OR
        ("kind" = 'TEXT'
            AND "paperId" IS NULL
            AND "annotationId" IS NULL
            AND "topicId" IS NULL
            AND "text" IS NOT NULL
            AND char_length(btrim("text")) > 0)
    );

ALTER TABLE "TaskDeliverable"
    ADD CONSTRAINT "TaskDeliverable_submitter_name_not_blank"
    CHECK (char_length(btrim("submittedByNameSnapshot")) > 0);

ALTER TABLE "TaskDeliverable"
    ADD CONSTRAINT "TaskDeliverable_withdrawal_consistency"
    CHECK (("status" = 'WITHDRAWN') = ("withdrawnAt" IS NOT NULL));

ALTER TABLE "TaskDeliverable"
    ADD CONSTRAINT "TaskDeliverable_withdrawer_snapshot"
    CHECK (
        "withdrawnAt" IS NULL
        OR (
            "withdrawnByNameSnapshot" IS NOT NULL
            AND char_length(btrim("withdrawnByNameSnapshot")) > 0
        )
    );

-- Annotation composite FK target: an annotation is identified within its
-- WorkspacePaper. The id is already unique; this only makes the composite FK
-- expressible and is additive.
CREATE UNIQUE INDEX "Annotation_workspaceId_paperId_id_key"
    ON "Annotation"("workspaceId", "paperId", "id");

-- CreateIndex
CREATE INDEX "TaskDeliverable_workspaceId_taskId_createdAt_idx"
    ON "TaskDeliverable"("workspaceId", "taskId", "createdAt");

-- CreateIndex
CREATE INDEX "TaskDeliverable_workspaceId_status_idx"
    ON "TaskDeliverable"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "TaskDeliverable_workspaceId_paperId_idx"
    ON "TaskDeliverable"("workspaceId", "paperId");

-- CreateIndex
CREATE INDEX "TaskDeliverable_workspaceId_annotationId_idx"
    ON "TaskDeliverable"("workspaceId", "annotationId");

-- CreateIndex
CREATE INDEX "TaskDeliverable_workspaceId_topicId_idx"
    ON "TaskDeliverable"("workspaceId", "topicId");

-- CreateIndex
CREATE INDEX "TaskDeliverable_submittedById_idx"
    ON "TaskDeliverable"("submittedById");

-- CreateIndex
CREATE INDEX "TaskDeliverable_withdrawnById_idx"
    ON "TaskDeliverable"("withdrawnById");

-- AddForeignKey
ALTER TABLE "TaskDeliverable" ADD CONSTRAINT "TaskDeliverable_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskDeliverable" ADD CONSTRAINT "TaskDeliverable_workspaceId_taskId_fkey"
    FOREIGN KEY ("workspaceId", "taskId") REFERENCES "ResearchTask"("workspaceId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskDeliverable" ADD CONSTRAINT "TaskDeliverable_workspaceId_paperId_fkey"
    FOREIGN KEY ("workspaceId", "paperId") REFERENCES "WorkspacePaper"("workspaceId", "paperId")
    ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskDeliverable"
    ADD CONSTRAINT "TaskDeliverable_workspaceId_paperId_annotationId_fkey"
    FOREIGN KEY ("workspaceId", "paperId", "annotationId")
    REFERENCES "Annotation"("workspaceId", "paperId", "id")
    ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskDeliverable" ADD CONSTRAINT "TaskDeliverable_workspaceId_topicId_fkey"
    FOREIGN KEY ("workspaceId", "topicId") REFERENCES "Topic"("workspaceId", "id")
    ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskDeliverable" ADD CONSTRAINT "TaskDeliverable_submittedById_fkey"
    FOREIGN KEY ("submittedById") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskDeliverable" ADD CONSTRAINT "TaskDeliverable_withdrawnById_fkey"
    FOREIGN KEY ("withdrawnById") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
