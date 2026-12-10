-- M8 — Context-aware Research Work Journal.
--
-- Canonical model:
--   * An ActivitySession is a completed work record, or the caller's open timer
--     when "endedAt" IS NULL. There is no separate active-timer table.
--   * Execution state (running/paused/completed) is derived from timestamps;
--     review state (pending/confirmed) is a separate column.
--   * One open session per actor and no overlapping completed sessions per
--     actor are enforced by PostgreSQL (partial unique + EXCLUDE).
--   * Project/Task references use composite FKs to the canonical rows.
--   * Additional research context (Paper/Topic/Library resource) is stored in
--     ActivitySessionContext and validated by a trigger.
--   * ActivityPresence records observed application context separately from
--     tracked/confirmed work time.
--   * ActivitySessionEvent is append-only.

CREATE TYPE "ActivityActorType" AS ENUM ('HUMAN', 'AGENT');
CREATE TYPE "ActivitySource" AS ENUM ('MANUAL', 'TIMER', 'CONTEXT_ASSISTED');
CREATE TYPE "ActivityReviewStatus" AS ENUM ('PENDING_REVIEW', 'CONFIRMED');
CREATE TYPE "ActivityContextType" AS ENUM (
  'WORKSPACE', 'PROJECT', 'TASK', 'PAPER', 'TOPIC', 'LIBRARY_RESOURCE'
);
CREATE TYPE "ActivityContextSource" AS ENUM ('EXPLICIT', 'INFERRED');
CREATE TYPE "ActivityIdleAction" AS ENUM ('OFF', 'ASK', 'PAUSE');
CREATE TYPE "ActivitySessionEventAction" AS ENUM (
  'CREATED', 'STARTED', 'PAUSED', 'RESUMED', 'COMPLETED',
  'CONTEXT_ADDED', 'CONTEXT_CHANGED', 'CONTEXT_REMOVED',
  'DESCRIPTION_UPDATED', 'CATEGORY_CHANGED', 'CORRECTED', 'REASSIGNED',
  'SPLIT', 'MERGED', 'CONFIRMED', 'REOPENED', 'FLAGGED',
  'DELETED', 'RESTORED', 'IDLE_DETECTED', 'IDLE_PAUSED'
);

-- User defaults used by the UI and reporting when a request does not supply a
-- timezone. Existing rows receive UTC / Monday.
ALTER TABLE "User"
  ADD COLUMN "timezone" TEXT NOT NULL DEFAULT 'UTC',
  ADD COLUMN "weekStartsOn" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "User"
  ADD CONSTRAINT "User_weekStartsOn_check" CHECK ("weekStartsOn" BETWEEN 0 AND 6);

CREATE TABLE "ActivityCategory" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "color" TEXT,
  "archived" BOOLEAN NOT NULL DEFAULT false,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ActivityCategory_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ActivitySession" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "actorType" "ActivityActorType" NOT NULL DEFAULT 'HUMAN',
  "actorKey" TEXT NOT NULL,
  "userId" TEXT,
  "userNameSnapshot" TEXT NOT NULL,
  "userEmailSnapshot" TEXT,
  "createdById" TEXT,
  "createdByNameSnapshot" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "categoryId" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL,
  "endedAt" TIMESTAMP(3),
  "pausedAt" TIMESTAMP(3),
  "resumedAt" TIMESTAMP(3),
  "accumulatedSeconds" INTEGER NOT NULL DEFAULT 0,
  "timezone" TEXT NOT NULL,
  "source" "ActivitySource" NOT NULL DEFAULT 'TIMER',
  "reviewStatus" "ActivityReviewStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
  "confirmedAt" TIMESTAMP(3),
  "confirmedById" TEXT,
  "flaggedReason" TEXT,
  "projectId" TEXT,
  "taskId" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "deletedAt" TIMESTAMP(3),
  "deletedById" TEXT,
  "deletedByNameSnapshot" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ActivitySession_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ActivitySessionContext" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "contextType" "ActivityContextType" NOT NULL,
  "contextId" TEXT NOT NULL,
  "labelSnapshot" TEXT,
  "source" "ActivityContextSource" NOT NULL DEFAULT 'EXPLICIT',
  "isPrimary" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ActivitySessionContext_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ActivitySessionEvent" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "action" "ActivitySessionEventAction" NOT NULL,
  "actorId" TEXT,
  "actorNameSnapshot" TEXT NOT NULL,
  "changes" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ActivitySessionEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ActivityPresence" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "contextType" "ActivityContextType" NOT NULL,
  "contextId" TEXT NOT NULL,
  "route" TEXT,
  "visible" BOOLEAN NOT NULL DEFAULT true,
  "observedSeconds" INTEGER NOT NULL DEFAULT 0,
  "lastHeartbeatAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ActivityPresence_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ActivityPreference" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "idleAction" "ActivityIdleAction" NOT NULL DEFAULT 'ASK',
  "idleThresholdSeconds" INTEGER NOT NULL DEFAULT 900,
  "idleGraceSeconds" INTEGER NOT NULL DEFAULT 60,
  "contextAssistEnabled" BOOLEAN NOT NULL DEFAULT true,
  "autoSwitchContext" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ActivityPreference_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ActivityCategory_workspaceId_name_key"
  ON "ActivityCategory"("workspaceId", "name");
CREATE INDEX "ActivityCategory_workspaceId_archived_sortOrder_idx"
  ON "ActivityCategory"("workspaceId", "archived", "sortOrder");

CREATE UNIQUE INDEX "ActivitySession_workspaceId_id_key" ON "ActivitySession"("workspaceId", "id");
CREATE INDEX "ActivitySession_workspaceId_startedAt_idx" ON "ActivitySession"("workspaceId", "startedAt");
CREATE INDEX "ActivitySession_workspaceId_userId_startedAt_idx" ON "ActivitySession"("workspaceId", "userId", "startedAt");
CREATE INDEX "ActivitySession_workspaceId_projectId_startedAt_idx" ON "ActivitySession"("workspaceId", "projectId", "startedAt");
CREATE INDEX "ActivitySession_workspaceId_taskId_startedAt_idx" ON "ActivitySession"("workspaceId", "taskId", "startedAt");
CREATE INDEX "ActivitySession_workspaceId_categoryId_startedAt_idx" ON "ActivitySession"("workspaceId", "categoryId", "startedAt");
CREATE INDEX "ActivitySession_workspaceId_reviewStatus_startedAt_idx" ON "ActivitySession"("workspaceId", "reviewStatus", "startedAt");
CREATE INDEX "ActivitySession_workspaceId_deletedAt_idx" ON "ActivitySession"("workspaceId", "deletedAt");
CREATE INDEX "ActivitySession_workspaceId_actorKey_idx" ON "ActivitySession"("workspaceId", "actorKey");

CREATE UNIQUE INDEX "ActivitySessionContext_workspaceId_sessionId_contextType_contextId_key"
  ON "ActivitySessionContext"("workspaceId", "sessionId", "contextType", "contextId");
CREATE INDEX "ActivitySessionContext_workspaceId_contextType_contextId_idx"
  ON "ActivitySessionContext"("workspaceId", "contextType", "contextId");

CREATE INDEX "ActivitySessionEvent_workspaceId_sessionId_createdAt_idx"
  ON "ActivitySessionEvent"("workspaceId", "sessionId", "createdAt");
CREATE INDEX "ActivitySessionEvent_workspaceId_action_createdAt_idx"
  ON "ActivitySessionEvent"("workspaceId", "action", "createdAt");

CREATE UNIQUE INDEX "ActivityPresence_workspaceId_userId_contextType_contextId_key"
  ON "ActivityPresence"("workspaceId", "userId", "contextType", "contextId");
CREATE INDEX "ActivityPresence_workspaceId_userId_lastHeartbeatAt_idx"
  ON "ActivityPresence"("workspaceId", "userId", "lastHeartbeatAt");

CREATE UNIQUE INDEX "ActivityPreference_userId_key" ON "ActivityPreference"("userId");

ALTER TABLE "ActivityCategory" ADD CONSTRAINT "ActivityCategory_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ActivityCategory" ADD CONSTRAINT "ActivityCategory_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ActivitySession" ADD CONSTRAINT "ActivitySession_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ActivitySession" ADD CONSTRAINT "ActivitySession_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ActivitySession" ADD CONSTRAINT "ActivitySession_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ActivitySession" ADD CONSTRAINT "ActivitySession_deletedById_fkey"
  FOREIGN KEY ("deletedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ActivitySession" ADD CONSTRAINT "ActivitySession_confirmedById_fkey"
  FOREIGN KEY ("confirmedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ActivitySession" ADD CONSTRAINT "ActivitySession_categoryId_fkey"
  FOREIGN KEY ("categoryId") REFERENCES "ActivityCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ActivitySession" ADD CONSTRAINT "ActivitySession_workspaceId_projectId_fkey"
  FOREIGN KEY ("workspaceId", "projectId") REFERENCES "Project"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ActivitySession" ADD CONSTRAINT "ActivitySession_workspaceId_taskId_fkey"
  FOREIGN KEY ("workspaceId", "taskId") REFERENCES "ResearchTask"("workspaceId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ActivitySessionContext" ADD CONSTRAINT "ActivitySessionContext_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ActivitySessionContext" ADD CONSTRAINT "ActivitySessionContext_workspaceId_sessionId_fkey"
  FOREIGN KEY ("workspaceId", "sessionId") REFERENCES "ActivitySession"("workspaceId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ActivitySessionEvent" ADD CONSTRAINT "ActivitySessionEvent_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ActivitySessionEvent" ADD CONSTRAINT "ActivitySessionEvent_workspaceId_sessionId_fkey"
  FOREIGN KEY ("workspaceId", "sessionId") REFERENCES "ActivitySession"("workspaceId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ActivitySessionEvent" ADD CONSTRAINT "ActivitySessionEvent_actorId_fkey"
  FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ActivityPresence" ADD CONSTRAINT "ActivityPresence_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ActivityPresence" ADD CONSTRAINT "ActivityPresence_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ActivityPreference" ADD CONSTRAINT "ActivityPreference_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Session invariants.
ALTER TABLE "ActivitySession" ADD CONSTRAINT "ActivitySession_time_order_check"
  CHECK ("endedAt" IS NULL OR "endedAt" >= "startedAt");

ALTER TABLE "ActivitySession" ADD CONSTRAINT "ActivitySession_manual_is_completed_check"
  CHECK ("source" <> 'MANUAL' OR "endedAt" IS NOT NULL);

ALTER TABLE "ActivitySession" ADD CONSTRAINT "ActivitySession_manual_duration_check"
  CHECK ("source" <> 'MANUAL' OR "accumulatedSeconds" > 0);

ALTER TABLE "ActivitySession" ADD CONSTRAINT "ActivitySession_duration_nonnegative_check"
  CHECK ("accumulatedSeconds" >= 0);

ALTER TABLE "ActivitySession" ADD CONSTRAINT "ActivitySession_human_actor_check"
  CHECK ("actorType" <> 'HUMAN' OR "userId" IS NOT NULL);

ALTER TABLE "ActivitySession" ADD CONSTRAINT "ActivitySession_actor_key_check"
  CHECK ("actorType" <> 'HUMAN' OR "actorKey" = 'human:' || "userId");

-- Exactly one of: completed (no pause), running (resumedAt set), paused
-- (pausedAt set, resumedAt null).
ALTER TABLE "ActivitySession" ADD CONSTRAINT "ActivitySession_pause_state_check"
  CHECK (
    ("endedAt" IS NOT NULL AND "pausedAt" IS NULL)
    OR ("endedAt" IS NULL AND "pausedAt" IS NULL AND "resumedAt" IS NOT NULL)
    OR ("endedAt" IS NULL AND "pausedAt" IS NOT NULL AND "resumedAt" IS NULL)
  );

ALTER TABLE "ActivitySession" ADD CONSTRAINT "ActivitySession_confirmed_state_check"
  CHECK ("reviewStatus" <> 'CONFIRMED' OR "confirmedAt" IS NOT NULL);

ALTER TABLE "ActivitySession" ADD CONSTRAINT "ActivitySession_flagged_reason_check"
  CHECK ("flaggedReason" IS NULL OR char_length(btrim("flaggedReason")) > 0);

-- One open timer per actor.
CREATE UNIQUE INDEX "ActivitySession_one_active_per_actor"
  ON "ActivitySession" ("actorKey")
  WHERE "endedAt" IS NULL AND "deletedAt" IS NULL;

-- No overlapping completed sessions for the same actor. Half-open [start, end).
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "ActivitySession" ADD CONSTRAINT "ActivitySession_no_overlap"
  EXCLUDE USING gist (
    "actorKey" WITH =,
    tsrange("startedAt", "endedAt", '[)') WITH &&
  )
  WHERE ("endedAt" IS NOT NULL AND "deletedAt" IS NULL);

ALTER TABLE "ActivityPreference" ADD CONSTRAINT "ActivityPreference_idle_threshold_check"
  CHECK ("idleThresholdSeconds" BETWEEN 60 AND 86400);
ALTER TABLE "ActivityPreference" ADD CONSTRAINT "ActivityPreference_idle_grace_check"
  CHECK ("idleGraceSeconds" BETWEEN 0 AND 3600);

ALTER TABLE "ActivityPresence" ADD CONSTRAINT "ActivityPresence_observed_nonnegative_check"
  CHECK ("observedSeconds" >= 0);

-- A task-linked session must agree with the task's current Project when both
-- are supplied. The composite FKs already prove the Workspace.
CREATE OR REPLACE FUNCTION "activity_session_task_project_guard"() RETURNS trigger AS $$
DECLARE
  task_project TEXT;
BEGIN
  IF NEW."taskId" IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT "projectId" INTO task_project
    FROM "ResearchTask"
   WHERE "workspaceId" = NEW."workspaceId" AND "id" = NEW."taskId";

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ActivitySessionTaskNotFound' USING ERRCODE = '23503';
  END IF;

  IF NEW."projectId" IS NOT NULL AND task_project IS DISTINCT FROM NEW."projectId" THEN
    RAISE EXCEPTION 'ActivitySessionTaskProjectMismatch' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ActivitySession_task_project_guard"
BEFORE INSERT OR UPDATE OF "workspaceId", "taskId", "projectId" ON "ActivitySession"
FOR EACH ROW EXECUTE FUNCTION "activity_session_task_project_guard"();

-- Actor/workspace identity is immutable after creation.
CREATE OR REPLACE FUNCTION "activity_session_identity_immutable"() RETURNS trigger AS $$
BEGIN
  IF NEW."workspaceId" <> OLD."workspaceId"
     OR NEW."actorKey" <> OLD."actorKey"
     OR NEW."actorType" <> OLD."actorType"
     OR NEW."userId" IS DISTINCT FROM OLD."userId"
     OR NEW."source" <> OLD."source" THEN
    RAISE EXCEPTION 'ActivitySessionIdentityImmutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ActivitySession_identity_immutable"
BEFORE UPDATE ON "ActivitySession"
FOR EACH ROW EXECUTE FUNCTION "activity_session_identity_immutable"();

-- Context referential integrity. A polymorphic table cannot use ordinary FKs,
-- so a trigger proves the referenced row belongs to the same Workspace.
CREATE OR REPLACE FUNCTION "activity_context_guard"() RETURNS trigger AS $$
BEGIN
  IF NEW."contextType" = 'WORKSPACE' THEN
    IF NEW."contextId" <> NEW."workspaceId" THEN
      RAISE EXCEPTION 'ActivityContextWorkspaceMismatch' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW."contextType" = 'PROJECT' THEN
    IF NOT EXISTS (SELECT 1 FROM "Project" WHERE "workspaceId" = NEW."workspaceId" AND "id" = NEW."contextId") THEN
      RAISE EXCEPTION 'ActivityContextProjectNotFound' USING ERRCODE = '23503';
    END IF;
  ELSIF NEW."contextType" = 'TASK' THEN
    IF NOT EXISTS (SELECT 1 FROM "ResearchTask" WHERE "workspaceId" = NEW."workspaceId" AND "id" = NEW."contextId") THEN
      RAISE EXCEPTION 'ActivityContextTaskNotFound' USING ERRCODE = '23503';
    END IF;
  ELSIF NEW."contextType" = 'PAPER' THEN
    IF NOT EXISTS (SELECT 1 FROM "WorkspacePaper" WHERE "workspaceId" = NEW."workspaceId" AND "paperId" = NEW."contextId") THEN
      RAISE EXCEPTION 'ActivityContextPaperNotFound' USING ERRCODE = '23503';
    END IF;
  ELSIF NEW."contextType" = 'TOPIC' THEN
    IF NOT EXISTS (SELECT 1 FROM "Topic" WHERE "workspaceId" = NEW."workspaceId" AND "id" = NEW."contextId") THEN
      RAISE EXCEPTION 'ActivityContextTopicNotFound' USING ERRCODE = '23503';
    END IF;
  ELSIF NEW."contextType" = 'LIBRARY_RESOURCE' THEN
    IF NOT EXISTS (SELECT 1 FROM "LibraryResource" WHERE "workspaceId" = NEW."workspaceId" AND "id" = NEW."contextId") THEN
      RAISE EXCEPTION 'ActivityContextResourceNotFound' USING ERRCODE = '23503';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ActivitySessionContext_guard"
BEFORE INSERT OR UPDATE OF "workspaceId", "contextType", "contextId" ON "ActivitySessionContext"
FOR EACH ROW EXECUTE FUNCTION "activity_context_guard"();

-- ActivitySessionEvent is append-only.
CREATE OR REPLACE FUNCTION "activity_session_event_append_only"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'ActivitySessionEvent is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ActivitySessionEvent_no_update"
BEFORE UPDATE ON "ActivitySessionEvent"
FOR EACH ROW EXECUTE FUNCTION "activity_session_event_append_only"();

CREATE TRIGGER "ActivitySessionEvent_no_delete"
BEFORE DELETE ON "ActivitySessionEvent"
FOR EACH ROW EXECUTE FUNCTION "activity_session_event_append_only"();

CREATE TRIGGER "ActivitySessionEvent_no_truncate"
BEFORE TRUNCATE ON "ActivitySessionEvent"
FOR EACH STATEMENT EXECUTE FUNCTION "activity_session_event_append_only"();

-- Member-feed vocabulary.
ALTER TYPE "ActivityType" ADD VALUE 'ACTIVITY_SESSION_CREATED';
ALTER TYPE "ActivityType" ADD VALUE 'ACTIVITY_SESSION_UPDATED';
ALTER TYPE "ActivityType" ADD VALUE 'ACTIVITY_SESSION_DELETED';
ALTER TYPE "ActivityType" ADD VALUE 'ACTIVITY_SESSION_CONFIRMED';
ALTER TYPE "ActivityType" ADD VALUE 'ACTIVITY_TIMER_STARTED';
ALTER TYPE "ActivityType" ADD VALUE 'ACTIVITY_TIMER_STOPPED';
ALTER TYPE "AuditAction" ADD VALUE 'ACTIVITY_SESSION_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'ACTIVITY_SESSION_DELETED';
