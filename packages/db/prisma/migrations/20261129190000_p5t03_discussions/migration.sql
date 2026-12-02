-- P5-T03 — Discussion + explicit publication events.
--
-- ADR-009 keeps `Comment` untouched and adds a second, explicitly anchored
-- thread table. A discussion has exactly one anchor (report, finding or human
-- task); replies must carry the same anchor as their parent. The trigger below
-- adds that invariant at the database boundary in addition to the service check.
--
-- There is no `visibility` column: effective visibility is inherited from the
-- anchor. Discussion deletion is a tombstone (body cleared, `deletedAt` set) so
-- replies and D-11 attribution are never cascade-deleted by the application.

-- AlterEnum
ALTER TYPE "ActivityType" ADD VALUE 'DISCUSSION_CREATED';
ALTER TYPE "ActivityType" ADD VALUE 'DISCUSSION_UPDATED';
ALTER TYPE "ActivityType" ADD VALUE 'DISCUSSION_DELETED';
ALTER TYPE "ActivityType" ADD VALUE 'CONTENT_PUBLISHED';

-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE 'CONTENT_PUBLISHED';

-- CreateTable
CREATE TABLE "Discussion" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "anchorReportId" TEXT,
    "anchorFindingId" TEXT,
    "anchorTaskId" TEXT,
    "authorId" TEXT,
    "authorNameSnapshot" TEXT NOT NULL,
    "parentId" TEXT,
    "body" TEXT NOT NULL,
    "pageNumber" INTEGER,
    "quotedText" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Discussion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Discussion_workspaceId_anchorReportId_createdAt_id_idx" ON "Discussion"("workspaceId", "anchorReportId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Discussion_workspaceId_anchorFindingId_createdAt_id_idx" ON "Discussion"("workspaceId", "anchorFindingId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Discussion_workspaceId_anchorTaskId_createdAt_id_idx" ON "Discussion"("workspaceId", "anchorTaskId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Discussion_workspaceId_parentId_idx" ON "Discussion"("workspaceId", "parentId");

-- CreateIndex
CREATE INDEX "Discussion_authorId_idx" ON "Discussion"("authorId");

-- CreateIndex
CREATE UNIQUE INDEX "Discussion_workspaceId_id_key" ON "Discussion"("workspaceId", "id");

-- AddForeignKey
ALTER TABLE "Discussion" ADD CONSTRAINT "Discussion_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Discussion" ADD CONSTRAINT "Discussion_workspaceId_anchorReportId_fkey" FOREIGN KEY ("workspaceId", "anchorReportId") REFERENCES "ReadingReport"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Discussion" ADD CONSTRAINT "Discussion_workspaceId_anchorFindingId_fkey" FOREIGN KEY ("workspaceId", "anchorFindingId") REFERENCES "ResearchFinding"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Discussion" ADD CONSTRAINT "Discussion_workspaceId_anchorTaskId_fkey" FOREIGN KEY ("workspaceId", "anchorTaskId") REFERENCES "ResearchTask"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Discussion" ADD CONSTRAINT "Discussion_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Discussion" ADD CONSTRAINT "Discussion_workspaceId_parentId_fkey" FOREIGN KEY ("workspaceId", "parentId") REFERENCES "Discussion"("workspaceId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- P5-T03 integrity checks (Prisma cannot express these).

ALTER TABLE "Discussion"
    ADD CONSTRAINT "Discussion_exactly_one_anchor"
    CHECK (
        (("anchorReportId" IS NOT NULL)::int +
         ("anchorFindingId" IS NOT NULL)::int +
         ("anchorTaskId" IS NOT NULL)::int) = 1
    );

ALTER TABLE "Discussion"
    ADD CONSTRAINT "Discussion_no_self_parent"
    CHECK ("parentId" IS NULL OR "parentId" <> "id");

ALTER TABLE "Discussion"
    ADD CONSTRAINT "Discussion_body_not_blank_when_live"
    CHECK ("deletedAt" IS NOT NULL OR char_length(btrim("body")) > 0);

ALTER TABLE "Discussion"
    ADD CONSTRAINT "Discussion_author_name_not_blank"
    CHECK (char_length(btrim("authorNameSnapshot")) > 0);

ALTER TABLE "Discussion"
    ADD CONSTRAINT "Discussion_page_positive"
    CHECK ("pageNumber" IS NULL OR "pageNumber" > 0);

-- A reply must be in the same Workspace and carry exactly the same anchor as
-- its parent. The composite FK proves the Workspace; this trigger proves the
-- anchor. It also rejects a reply whose parent does not exist.
CREATE OR REPLACE FUNCTION "Discussion_enforce_thread_anchor"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    parent_anchor_report TEXT;
    parent_anchor_finding TEXT;
    parent_anchor_task TEXT;
BEGIN
    IF NEW."parentId" IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT "anchorReportId", "anchorFindingId", "anchorTaskId"
      INTO parent_anchor_report, parent_anchor_finding, parent_anchor_task
      FROM "Discussion"
     WHERE "id" = NEW."parentId"
       AND "workspaceId" = NEW."workspaceId";

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Discussion parent % does not exist in workspace %',
            NEW."parentId", NEW."workspaceId"
            USING ERRCODE = '23503';
    END IF;

    IF parent_anchor_report IS DISTINCT FROM NEW."anchorReportId"
       OR parent_anchor_finding IS DISTINCT FROM NEW."anchorFindingId"
       OR parent_anchor_task IS DISTINCT FROM NEW."anchorTaskId" THEN
        RAISE EXCEPTION 'Discussion reply anchor must match its parent'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "Discussion_enforce_thread_anchor_trigger"
BEFORE INSERT OR UPDATE OF "parentId", "anchorReportId", "anchorFindingId", "anchorTaskId", "workspaceId"
ON "Discussion"
FOR EACH ROW EXECUTE FUNCTION "Discussion_enforce_thread_anchor"();
