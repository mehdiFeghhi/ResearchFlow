import { prisma } from "@paper-viewer/db";
import { createHash } from "node:crypto";
import {
  bankRunningSegment,
  canConfirmActivity,
  canDeleteActivity,
  canEditActivity,
  canMergeActivity,
  canRestoreActivity,
  canSplitActivity,
  canViewAllActivity,
  computeElapsedSeconds,
  DEFAULT_ACTIVITY_CATEGORIES,
  humanActorKey,
  initialReviewStatus,
  resolveTimeZone,
  activityState,
  validateManualEntry,
  validateMerge,
  validateSplit,
  type ActivityContextTypeValue,
  type ActivityIdleActionValue,
  type ActivityReviewStatusValue,
  type ActivitySourceValue
} from "@paper-viewer/core/activity-tracking";
import type { WorkspaceRole } from "@paper-viewer/core/permissions";
import { Prisma, type PrismaClient } from "@prisma/client";
import { recordAuditSafe } from "@/lib/audit";
import { resolveContextLabel, type ContextInput } from "./context";
import { recordActivityFeed } from "./feed";
import {
  ActivityError,
  type ActivityCategoryDto,
  type ActivityDashboardDto,
  type ActivityPreferenceDto,
  type ActivityReportDto,
  type ActivitySessionDto,
  type ActivitySessionPage,
  type ActiveActivityDto,
  type AssignedTaskDto
} from "./types";
import { getActivityReport } from "./reports";

type Db = PrismaClient | Prisma.TransactionClient;

export type ActivityActor = { id: string; name: string | null; email: string };

const sessionInclude = {
  user: { select: { id: true, name: true, email: true } },
  category: {
    select: {
      id: true,
      name: true,
      color: true,
      archived: true,
      isDefault: true,
      sortOrder: true
    }
  },
  project: { select: { id: true, name: true, archived: true } },
  task: {
    select: {
      id: true,
      title: true,
      status: true,
      archivedAt: true,
      projectId: true,
      dueAt: true
    }
  },
  contexts: {
    orderBy: { createdAt: "asc" },
    select: {
      contextType: true,
      contextId: true,
      labelSnapshot: true,
      source: true,
      isPrimary: true
    }
  }
} satisfies Prisma.ActivitySessionInclude;

export type ActivitySessionRow = Prisma.ActivitySessionGetPayload<{
  include: typeof sessionInclude;
}>;

function errorCode(error: unknown): string {
  return error && typeof error === "object" && "code" in error
    ? String((error as { code?: unknown }).code)
    : "";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "";
}

function isUniqueViolation(error: unknown): boolean {
  const code = errorCode(error);
  const message = errorMessage(error);
  return (
    code === "P2002" ||
    code === "23505" ||
    message.includes("ActivitySession_one_active_per_actor") ||
    message.includes("duplicate key value")
  );
}

function isExclusionViolation(error: unknown): boolean {
  const code = errorCode(error);
  const message = errorMessage(error);
  return (
    code === "23P01" ||
    message.includes("ActivitySession_no_overlap") ||
    message.includes("conflicting key value violates exclusion")
  );
}

function mapWriteError(error: unknown): never {
  if (isUniqueViolation(error)) {
    throw new ActivityError(
      "TIMER_ALREADY_RUNNING",
      "A timer is already running. Stop it before starting another.",
      409
    );
  }
  if (isExclusionViolation(error)) {
    throw new ActivityError(
      "SESSION_OVERLAP",
      "This time range overlaps another session for the same person.",
      409
    );
  }
  const message = errorMessage(error);
  if (message.includes("ActivitySessionTaskProjectMismatch")) {
    throw new ActivityError(
      "TASK_PROJECT_MISMATCH",
      "The selected task does not belong to the selected project.",
      409
    );
  }
  throw error;
}

function actorName(actor: { name: string | null; email: string }): string {
  return (actor.name?.trim() || actor.email).slice(0, 200);
}

export function toActivitySessionDto(
  row: ActivitySessionRow,
  viewer: { id: string },
  role: WorkspaceRole,
  now: Date = new Date()
): ActivitySessionDto {
  const isOwner = row.userId === viewer.id;
  const completed = row.endedAt !== null;
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    actorType: row.actorType,
    actor: {
      id: row.user?.id ?? row.userId,
      name: row.user?.name ?? row.userNameSnapshot,
      email: row.user?.email ?? row.userEmailSnapshot,
      formerMember: row.user === null
    },
    description: row.description,
    category: row.category
      ? {
          id: row.category.id,
          name: row.category.name,
          color: row.category.color,
          archived: row.category.archived,
          isDefault: row.category.isDefault,
          sortOrder: row.category.sortOrder
        }
      : null,
    startedAt: row.startedAt.toISOString(),
    endedAt: row.endedAt?.toISOString() ?? null,
    pausedAt: row.pausedAt?.toISOString() ?? null,
    resumedAt: row.resumedAt?.toISOString() ?? null,
    state: activityState(row),
    durationSeconds: computeElapsedSeconds(row, now),
    accumulatedSeconds: row.accumulatedSeconds,
    source: row.source,
    reviewStatus: row.reviewStatus,
    confirmedAt: row.confirmedAt?.toISOString() ?? null,
    flaggedReason: row.flaggedReason,
    timezone: row.timezone,
    project: row.project
      ? { id: row.project.id, name: row.project.name, archived: row.project.archived }
      : null,
    task: row.task
      ? {
          id: row.task.id,
          title: row.task.title,
          status: row.task.status,
          archived: row.task.archivedAt !== null,
          projectId: row.task.projectId,
          dueAt: row.task.dueAt?.toISOString() ?? null
        }
      : null,
    contexts: row.contexts.map((context) => ({
      contextType: context.contextType,
      contextId: context.contextId,
      label: context.labelSnapshot,
      source: context.source,
      isPrimary: context.isPrimary
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt?.toISOString() ?? null,
    version: row.version,
    permissions: {
      isOwner,
      canEdit: canEditActivity(role, isOwner),
      canDelete: canDeleteActivity(role, isOwner),
      canRestore: canRestoreActivity(role, isOwner),
      canConfirm: canConfirmActivity(role, isOwner) && completed,
      canSplit: canSplitActivity(role, isOwner) && completed,
      canMerge: canMergeActivity(role, isOwner) && completed
    }
  };
}

async function loadSession(
  db: Db,
  workspaceId: string,
  sessionId: string
): Promise<ActivitySessionRow> {
  const row = await db.activitySession.findFirst({
    where: { workspaceId, id: sessionId },
    include: sessionInclude
  });
  if (!row) {
    throw new ActivityError("SESSION_NOT_FOUND", "Activity session not found", 404);
  }
  return row;
}

/* ------------------------------------------------------------------------- *
 * Categories and preferences
 * ------------------------------------------------------------------------- */

export async function ensureDefaultCategories(workspaceId: string): Promise<void> {
  await prisma.activityCategory.createMany({
    data: DEFAULT_ACTIVITY_CATEGORIES.map((category) => ({
      workspaceId,
      name: category.name,
      color: category.color,
      sortOrder: category.sortOrder,
      isDefault: true
    })),
    skipDuplicates: true
  });
}

export async function listCategories(params: {
  workspaceId: string;
  includeArchived?: boolean;
}): Promise<ActivityCategoryDto[]> {
  await ensureDefaultCategories(params.workspaceId);
  const rows = await prisma.activityCategory.findMany({
    where: {
      workspaceId: params.workspaceId,
      ...(params.includeArchived ? {} : { archived: false })
    },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }]
  });
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    color: row.color,
    archived: row.archived,
    isDefault: row.isDefault,
    sortOrder: row.sortOrder
  }));
}

export async function createCategory(params: {
  workspaceId: string;
  actor: ActivityActor;
  name: string;
  color?: string | null | undefined;
}): Promise<ActivityCategoryDto> {
  const name = params.name.trim();
  if (!name || name.length > 80) {
    throw new ActivityError("INVALID_INPUT", "Category name is required.", 400);
  }
  try {
    const row = await prisma.activityCategory.create({
      data: {
        workspaceId: params.workspaceId,
        name,
        color: params.color?.trim() || null,
        createdById: params.actor.id,
        sortOrder: 200
      }
    });
    return {
      id: row.id,
      name: row.name,
      color: row.color,
      archived: row.archived,
      isDefault: row.isDefault,
      sortOrder: row.sortOrder
    };
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ActivityError("CATEGORY_DUPLICATE", "That category already exists.", 409);
    }
    throw error;
  }
}

function toPreferenceDto(row: {
  idleAction: ActivityIdleActionValue;
  idleThresholdSeconds: number;
  idleGraceSeconds: number;
  contextAssistEnabled: boolean;
  autoSwitchContext: boolean;
}): ActivityPreferenceDto {
  return {
    idleAction: row.idleAction,
    idleThresholdSeconds: row.idleThresholdSeconds,
    idleGraceSeconds: row.idleGraceSeconds,
    contextAssistEnabled: row.contextAssistEnabled,
    autoSwitchContext: row.autoSwitchContext
  };
}

export async function getPreference(userId: string): Promise<ActivityPreferenceDto> {
  const row = await prisma.activityPreference.upsert({
    where: { userId },
    update: {},
    create: { userId }
  });
  return toPreferenceDto(row);
}

export async function updatePreference(params: {
  userId: string;
  input: {
    idleAction?: ActivityIdleActionValue | undefined;
    idleThresholdSeconds?: number | undefined;
    idleGraceSeconds?: number | undefined;
    contextAssistEnabled?: boolean | undefined;
    autoSwitchContext?: boolean | undefined;
  };
}): Promise<ActivityPreferenceDto> {
  const { input } = params;
  if (
    input.idleThresholdSeconds !== undefined &&
    (!Number.isInteger(input.idleThresholdSeconds) ||
      input.idleThresholdSeconds < 60 ||
      input.idleThresholdSeconds > 86_400)
  ) {
    throw new ActivityError("INVALID_INPUT", "Idle threshold must be 60–86400 seconds.", 400);
  }
  if (
    input.idleGraceSeconds !== undefined &&
    (!Number.isInteger(input.idleGraceSeconds) ||
      input.idleGraceSeconds < 0 ||
      input.idleGraceSeconds > 3_600)
  ) {
    throw new ActivityError("INVALID_INPUT", "Idle grace must be 0–3600 seconds.", 400);
  }
  const row = await prisma.activityPreference.upsert({
    where: { userId: params.userId },
    update: {
      ...(input.idleAction === undefined ? {} : { idleAction: input.idleAction }),
      ...(input.idleThresholdSeconds === undefined
        ? {}
        : { idleThresholdSeconds: input.idleThresholdSeconds }),
      ...(input.idleGraceSeconds === undefined
        ? {}
        : { idleGraceSeconds: input.idleGraceSeconds }),
      ...(input.contextAssistEnabled === undefined
        ? {}
        : { contextAssistEnabled: input.contextAssistEnabled }),
      ...(input.autoSwitchContext === undefined
        ? {}
        : { autoSwitchContext: input.autoSwitchContext })
    },
    create: { userId: params.userId }
  });
  return toPreferenceDto(row);
}

/* ------------------------------------------------------------------------- *
 * Association validation
 * ------------------------------------------------------------------------- */

async function resolveProject(
  db: Db,
  workspaceId: string,
  projectId: string
): Promise<{ id: string; name: string; archived: boolean }> {
  const project = await db.project.findUnique({
    where: { workspaceId_id: { workspaceId, id: projectId } },
    select: { id: true, name: true, archived: true }
  });
  if (!project) {
    throw new ActivityError("PROJECT_NOT_FOUND", "Project not found", 404);
  }
  if (project.archived) {
    throw new ActivityError(
      "PROJECT_ARCHIVED",
      "Archived projects cannot receive new activity.",
      409
    );
  }
  return project;
}

async function resolveTask(
  db: Db,
  workspaceId: string,
  taskId: string
): Promise<{
  id: string;
  title: string;
  projectId: string | null;
  archived: boolean;
  status: string;
}> {
  const task = await db.researchTask.findUnique({
    where: { workspaceId_id: { workspaceId, id: taskId } },
    select: { id: true, title: true, projectId: true, archivedAt: true, status: true }
  });
  if (!task) {
    throw new ActivityError("TASK_NOT_FOUND", "Task not found", 404);
  }
  if (task.archivedAt !== null) {
    throw new ActivityError(
      "TASK_ARCHIVED",
      "Archived tasks cannot receive new activity.",
      409
    );
  }
  if (task.status === "CANCELLED") {
    throw new ActivityError(
      "TASK_CANCELLED",
      "Cancelled tasks cannot receive new activity.",
      409
    );
  }
  return {
    id: task.id,
    title: task.title,
    projectId: task.projectId,
    archived: task.archivedAt !== null,
    status: task.status
  };
}

async function resolveAssociations(
  db: Db,
  workspaceId: string,
  input: { projectId?: string | null; taskId?: string | null }
): Promise<{ projectId: string | null; taskId: string | null }> {
  const taskId = input.taskId ?? null;
  let projectId = input.projectId ?? null;

  if (taskId) {
    const task = await resolveTask(db, workspaceId, taskId);
    // A task determines its Project. Only an explicit conflicting Project is
    // rejected; omitting the Project simply derives it from the Task.
    if (projectId !== null && projectId !== task.projectId) {
      throw new ActivityError(
        "TASK_PROJECT_MISMATCH",
        "The selected task does not belong to the selected project.",
        409
      );
    }
    projectId = task.projectId;
  }

  if (projectId) {
    await resolveProject(db, workspaceId, projectId);
  }

  return { projectId, taskId };
}

async function resolveCategory(
  db: Db,
  workspaceId: string,
  categoryId: string | null | undefined
): Promise<string | null> {
  if (!categoryId) return null;
  const category = await db.activityCategory.findFirst({
    where: { id: categoryId, workspaceId, archived: false },
    select: { id: true }
  });
  if (!category) {
    throw new ActivityError("CATEGORY_NOT_FOUND", "Activity category not found", 404);
  }
  return category.id;
}

type PreparedContext = {
  contextType: ActivityContextTypeValue;
  contextId: string;
  label: string;
  source: "EXPLICIT" | "INFERRED";
  isPrimary: boolean;
};

async function prepareContexts(
  db: Db,
  workspaceId: string,
  contexts: ContextInput[] | undefined,
  primary: { projectId: string | null; taskId: string | null }
): Promise<PreparedContext[]> {
  if (!contexts || contexts.length === 0) return [];
  const prepared: PreparedContext[] = [];
  const seen = new Set<string>();
  for (const context of contexts.slice(0, 10)) {
    if (
      context.contextType === "PROJECT" &&
      primary.projectId === context.contextId
    ) {
      continue; // represented by the primary FK
    }
    if (context.contextType === "TASK" && primary.taskId === context.contextId) {
      continue;
    }
    if (context.contextType === "WORKSPACE" && (primary.projectId || primary.taskId)) {
      continue;
    }
    const key = `${context.contextType}:${context.contextId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const label = await resolveContextLabel(
      db,
      workspaceId,
      context.contextType,
      context.contextId
    );
    prepared.push({
      contextType: context.contextType,
      contextId: context.contextId,
      label: (context.label?.trim() || label).slice(0, 200),
      source: context.source ?? "EXPLICIT",
      isPrimary: context.isPrimary ?? false
    });
  }
  return prepared;
}

/* ------------------------------------------------------------------------- *
 * Cursor
 * ------------------------------------------------------------------------- */

function encodeCursor(startedAt: Date, id: string): string {
  return Buffer.from(`${startedAt.toISOString()}|${id}`, "utf8").toString("base64url");
}

function decodeCursor(cursor: string | undefined): { startedAt: Date; id: string } | null {
  if (!cursor) return null;
  try {
    const decoded = Buffer.from(cursor, "base64url").toString("utf8");
    const separator = decoded.indexOf("|");
    if (separator < 0) return null;
    const startedAt = new Date(decoded.slice(0, separator));
    const id = decoded.slice(separator + 1);
    if (Number.isNaN(startedAt.getTime()) || !id) return null;
    return { startedAt, id };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------------- *
 * Timer
 * ------------------------------------------------------------------------- */

export async function getActiveActivity(params: {
  workspaceId: string;
  viewer: { id: string };
  role: WorkspaceRole;
}): Promise<ActiveActivityDto> {
  const [row, preference] = await Promise.all([
    prisma.activitySession.findFirst({
      where: {
        workspaceId: params.workspaceId,
        actorKey: humanActorKey(params.viewer.id),
        endedAt: null,
        deletedAt: null
      },
      include: sessionInclude
    }),
    getPreference(params.viewer.id)
  ]);
  const now = new Date();
  return {
    session: row ? toActivitySessionDto(row, params.viewer, params.role, now) : null,
    serverNow: now.toISOString(),
    preference
  };
}

export async function startActivity(params: {
  workspaceId: string;
  actor: ActivityActor;
  role: WorkspaceRole;
  input: {
    description?: string | null | undefined;
    categoryId?: string | null | undefined;
    projectId?: string | null | undefined;
    taskId?: string | null | undefined;
    contexts?: ContextInput[] | undefined;
    timezone?: string | null | undefined;
    userTimezone?: string | null | undefined;
    source?: "TIMER" | "CONTEXT_ASSISTED" | undefined;
  };
}): Promise<ActivitySessionDto> {
  const { workspaceId, actor, role, input } = params;
  const contexts = input.contexts ?? [];
  let projectId = input.projectId ?? null;
  let taskId = input.taskId ?? null;
  for (const context of contexts) {
    if (context.contextType === "PROJECT" && !projectId) projectId = context.contextId;
    if (context.contextType === "TASK" && !taskId) taskId = context.contextId;
  }

  const associations = await resolveAssociations(prisma, workspaceId, {
    projectId,
    taskId
  });
  const categoryId = await resolveCategory(prisma, workspaceId, input.categoryId);
  const preparedContexts = await prepareContexts(
    prisma,
    workspaceId,
    contexts,
    associations
  );
  const source: ActivitySourceValue = input.source ?? "TIMER";
  const timezone = resolveTimeZone(input.timezone, input.userTimezone);
  const now = new Date();

  let createdId: string;
  try {
    createdId = await prisma.$transaction(async (tx) => {
      const row = await tx.activitySession.create({
        data: {
          workspaceId,
          actorType: "HUMAN",
          actorKey: humanActorKey(actor.id),
          userId: actor.id,
          userNameSnapshot: actorName(actor),
          userEmailSnapshot: actor.email,
          createdById: actor.id,
          createdByNameSnapshot: actorName(actor),
          description: (input.description ?? "").trim(),
          categoryId,
          startedAt: now,
          endedAt: null,
          pausedAt: null,
          resumedAt: now,
          accumulatedSeconds: 0,
          timezone,
          source,
          reviewStatus: initialReviewStatus(source),
          projectId: associations.projectId,
          taskId: associations.taskId
        }
      });
      if (preparedContexts.length > 0) {
        await tx.activitySessionContext.createMany({
          data: preparedContexts.map((context) => ({
            workspaceId,
            sessionId: row.id,
            contextType: context.contextType,
            contextId: context.contextId,
            labelSnapshot: context.label,
            source: context.source,
            isPrimary: context.isPrimary
          }))
        });
      }
      await tx.activitySessionEvent.create({
        data: {
          workspaceId,
          sessionId: row.id,
          action: "STARTED",
          actorId: actor.id,
          actorNameSnapshot: actorName(actor),
          changes: {
            source,
            projectId: associations.projectId,
            taskId: associations.taskId,
            categoryId,
            timezone
          }
        }
      });
      return row.id;
    });
  } catch (error) {
    mapWriteError(error);
  }

  const row = await loadSession(prisma, workspaceId, createdId);
  await recordActivityFeed(prisma, {
    workspaceId,
    actor,
    type: "ACTIVITY_TIMER_STARTED",
    sessionId: row.id,
    metadata: {
      sessionId: row.id,
      projectId: row.projectId,
      taskId: row.taskId,
      source
    }
  });
  return toActivitySessionDto(row, actor, role);
}

async function mutateOpenTimer(params: {
  workspaceId: string;
  actor: ActivityActor;
  role: WorkspaceRole;
  action: "PAUSED" | "RESUMED";
}): Promise<ActivitySessionDto> {
  const { workspaceId, actor, role, action } = params;
  const open = await prisma.activitySession.findFirst({
    where: {
      workspaceId,
      actorKey: humanActorKey(actor.id),
      endedAt: null,
      deletedAt: null
    },
    include: sessionInclude
  });
  if (!open) {
    throw new ActivityError("TIMER_NOT_RUNNING", "No timer is running.", 409);
  }

  const now = new Date();
  const isPausing = action === "PAUSED";
  if (isPausing && open.pausedAt !== null) {
    return toActivitySessionDto(open, actor, role, now);
  }
  if (!isPausing && open.pausedAt === null) {
    return toActivitySessionDto(open, actor, role, now);
  }

  const accumulatedSeconds = isPausing
    ? bankRunningSegment(open, now)
    : open.accumulatedSeconds;

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.activitySession.updateMany({
      where: {
        id: open.id,
        workspaceId,
        endedAt: null,
        deletedAt: null,
        version: open.version
      },
      data: {
        accumulatedSeconds,
        pausedAt: isPausing ? now : null,
        resumedAt: isPausing ? null : now,
        version: { increment: 1 }
      }
    });
    if (result.count === 0) return null;
    await tx.activitySessionEvent.create({
      data: {
        workspaceId,
        sessionId: open.id,
        action,
        actorId: actor.id,
        actorNameSnapshot: actorName(actor),
        changes: { accumulatedSeconds }
      }
    });
    return tx.activitySession.findFirst({
      where: { id: open.id },
      include: sessionInclude
    });
  });

  if (!updated) {
    throw new ActivityError(
      "TIMER_STATE_CONFLICT",
      "The timer changed in another request. Reload and try again.",
      409
    );
  }
  return toActivitySessionDto(updated, actor, role, now);
}

export function pauseActivity(params: {
  workspaceId: string;
  actor: ActivityActor;
  role: WorkspaceRole;
}): Promise<ActivitySessionDto> {
  return mutateOpenTimer({ ...params, action: "PAUSED" });
}

export function resumeActivity(params: {
  workspaceId: string;
  actor: ActivityActor;
  role: WorkspaceRole;
}): Promise<ActivitySessionDto> {
  return mutateOpenTimer({ ...params, action: "RESUMED" });
}

export async function stopActivity(params: {
  workspaceId: string;
  actor: ActivityActor;
  role: WorkspaceRole;
  /** Optional explicit idle marker recorded by the client. */
  idleDetected?: boolean;
}): Promise<ActivitySessionDto> {
  const { workspaceId, actor, role } = params;
  const open = await prisma.activitySession.findFirst({
    where: {
      workspaceId,
      actorKey: humanActorKey(actor.id),
      endedAt: null,
      deletedAt: null
    },
    include: sessionInclude
  });
  if (!open) {
    throw new ActivityError("TIMER_NOT_RUNNING", "No timer is running.", 409);
  }

  const now = new Date();
  const accumulatedSeconds = bankRunningSegment(open, now);

  let updated: ActivitySessionRow | null;
  try {
    updated = await prisma.$transaction(async (tx) => {
      const result = await tx.activitySession.updateMany({
        where: {
          id: open.id,
          workspaceId,
          endedAt: null,
          deletedAt: null,
          version: open.version
        },
        data: {
          endedAt: now,
          pausedAt: null,
          resumedAt: null,
          accumulatedSeconds,
          version: { increment: 1 }
        }
      });
      if (result.count === 0) return null;
      await tx.activitySessionEvent.create({
        data: {
          workspaceId,
          sessionId: open.id,
          action: "COMPLETED",
          actorId: actor.id,
          actorNameSnapshot: actorName(actor),
          changes: { accumulatedSeconds }
        }
      });
      if (params.idleDetected) {
        await tx.activitySessionEvent.create({
          data: {
            workspaceId,
            sessionId: open.id,
            action: "IDLE_DETECTED",
            actorId: actor.id,
            actorNameSnapshot: actorName(actor),
            changes: { accumulatedSeconds }
          }
        });
      }
      return tx.activitySession.findFirst({
        where: { id: open.id },
        include: sessionInclude
      });
    });
  } catch (error) {
    mapWriteError(error);
  }

  if (!updated) {
    const current = await prisma.activitySession.findFirst({
      where: { workspaceId, id: open.id },
      include: sessionInclude
    });
    if (current && current.endedAt !== null) {
      return toActivitySessionDto(current, actor, role, now);
    }
    throw new ActivityError(
      "TIMER_STATE_CONFLICT",
      "The timer changed in another request. Reload and try again.",
      409
    );
  }

  await recordActivityFeed(prisma, {
    workspaceId,
    actor,
    type: "ACTIVITY_TIMER_STOPPED",
    sessionId: updated.id,
    metadata: {
      sessionId: updated.id,
      projectId: updated.projectId,
      taskId: updated.taskId,
      source: updated.source,
      durationSeconds: updated.accumulatedSeconds
    }
  });
  return toActivitySessionDto(updated, actor, role, now);
}

export async function updateActiveActivity(params: {
  workspaceId: string;
  actor: ActivityActor;
  role: WorkspaceRole;
  input: {
    description?: string | null | undefined;
    categoryId?: string | null | undefined;
    projectId?: string | null | undefined;
    taskId?: string | null | undefined;
    contexts?: ContextInput[] | undefined;
  };
}): Promise<ActivitySessionDto> {
  const { workspaceId, actor, role, input } = params;
  const open = await prisma.activitySession.findFirst({
    where: {
      workspaceId,
      actorKey: humanActorKey(actor.id),
      endedAt: null,
      deletedAt: null
    },
    include: sessionInclude
  });
  if (!open) {
    throw new ActivityError("TIMER_NOT_RUNNING", "No timer is running.", 409);
  }

  const associations = await resolveAssociations(prisma, workspaceId, {
    projectId: input.projectId === undefined ? open.projectId : input.projectId,
    taskId: input.taskId === undefined ? open.taskId : input.taskId
  });
  const categoryId =
    input.categoryId === undefined
      ? open.categoryId
      : await resolveCategory(prisma, workspaceId, input.categoryId);
  const preparedContexts = await prepareContexts(
    prisma,
    workspaceId,
    input.contexts,
    associations
  );

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.activitySession.updateMany({
      where: {
        id: open.id,
        workspaceId,
        endedAt: null,
        deletedAt: null,
        version: open.version
      },
      data: {
        ...(input.description === undefined
          ? {}
          : { description: (input.description ?? "").trim() }),
        categoryId,
        projectId: associations.projectId,
        taskId: associations.taskId,
        version: { increment: 1 }
      }
    });
    if (result.count === 0) return null;
    if (preparedContexts.length > 0) {
      await tx.activitySessionContext.createMany({
        data: preparedContexts.map((context) => ({
          workspaceId,
          sessionId: open.id,
          contextType: context.contextType,
          contextId: context.contextId,
          labelSnapshot: context.label,
          source: context.source,
          isPrimary: context.isPrimary
        })),
        skipDuplicates: true
      });
    }
    await tx.activitySessionEvent.create({
      data: {
        workspaceId,
        sessionId: open.id,
        action: "DESCRIPTION_UPDATED",
        actorId: actor.id,
        actorNameSnapshot: actorName(actor),
        changes: {
          fields: [
            ...(input.description === undefined ? [] : ["description"]),
            "categoryId",
            "projectId",
            "taskId"
          ]
        }
      }
    });
    return tx.activitySession.findFirst({
      where: { id: open.id },
      include: sessionInclude
    });
  });

  if (!updated) {
    throw new ActivityError(
      "TIMER_STATE_CONFLICT",
      "The timer changed in another request. Reload and try again.",
      409
    );
  }
  return toActivitySessionDto(updated, actor, role);
}

/* ------------------------------------------------------------------------- *
 * Manual sessions
 * ------------------------------------------------------------------------- */

export async function createManualActivity(params: {
  workspaceId: string;
  actor: ActivityActor;
  role: WorkspaceRole;
  input: {
    mode: "range" | "duration";
    startedAt: Date;
    endedAt?: Date;
    durationSeconds?: number;
    description?: string | null | undefined;
    categoryId?: string | null | undefined;
    projectId?: string | null | undefined;
    taskId?: string | null | undefined;
    contexts?: ContextInput[] | undefined;
    timezone?: string | null | undefined;
    userTimezone?: string | null | undefined;
  };
}): Promise<ActivitySessionDto> {
  const { workspaceId, actor, role, input } = params;

  let endedAt: Date;
  if (input.mode === "range") {
    if (!input.endedAt) {
      throw new ActivityError("INVALID_INPUT", "An end time is required.", 400);
    }
    endedAt = input.endedAt;
  } else {
    if (
      !input.durationSeconds ||
      !Number.isInteger(input.durationSeconds) ||
      input.durationSeconds < 1 ||
      input.durationSeconds > 24 * 60 * 60
    ) {
      throw new ActivityError(
        "INVALID_INPUT",
        "Duration must be between 1 second and 24 hours.",
        400
      );
    }
    endedAt = new Date(input.startedAt.getTime() + input.durationSeconds * 1000);
  }

  const validation = validateManualEntry(input.startedAt, endedAt);
  if (!validation.ok) {
    throw new ActivityError(
      "INVALID_INPUT",
      validation.code === "TIME_ORDER"
        ? "The end time must be after the start time."
        : validation.code === "DURATION_TOO_LONG"
          ? "A single entry cannot exceed 24 hours."
          : "The entry must be at least one second long.",
      400
    );
  }

  const contexts = input.contexts ?? [];
  let projectId = input.projectId ?? null;
  let taskId = input.taskId ?? null;
  for (const context of contexts) {
    if (context.contextType === "PROJECT" && !projectId) projectId = context.contextId;
    if (context.contextType === "TASK" && !taskId) taskId = context.contextId;
  }

  const associations = await resolveAssociations(prisma, workspaceId, {
    projectId,
    taskId
  });
  const categoryId = await resolveCategory(prisma, workspaceId, input.categoryId);
  const preparedContexts = await prepareContexts(
    prisma,
    workspaceId,
    contexts,
    associations
  );
  const timezone = resolveTimeZone(input.timezone, input.userTimezone);

  let createdId: string;
  try {
    createdId = await prisma.$transaction(async (tx) => {
      const row = await tx.activitySession.create({
        data: {
          workspaceId,
          actorType: "HUMAN",
          actorKey: humanActorKey(actor.id),
          userId: actor.id,
          userNameSnapshot: actorName(actor),
          userEmailSnapshot: actor.email,
          createdById: actor.id,
          createdByNameSnapshot: actorName(actor),
          description: (input.description ?? "").trim(),
          categoryId,
          startedAt: input.startedAt,
          endedAt,
          pausedAt: null,
          resumedAt: null,
          accumulatedSeconds: validation.seconds,
          timezone,
          source: "MANUAL",
          reviewStatus: "CONFIRMED",
          confirmedAt: new Date(),
          confirmedById: actor.id,
          projectId: associations.projectId,
          taskId: associations.taskId
        }
      });
      if (preparedContexts.length > 0) {
        await tx.activitySessionContext.createMany({
          data: preparedContexts.map((context) => ({
            workspaceId,
            sessionId: row.id,
            contextType: context.contextType,
            contextId: context.contextId,
            labelSnapshot: context.label,
            source: context.source,
            isPrimary: context.isPrimary
          }))
        });
      }
      await tx.activitySessionEvent.create({
        data: {
          workspaceId,
          sessionId: row.id,
          action: "CREATED",
          actorId: actor.id,
          actorNameSnapshot: actorName(actor),
          changes: {
            source: "MANUAL",
            mode: input.mode,
            projectId: associations.projectId,
            taskId: associations.taskId,
            categoryId,
            seconds: validation.seconds
          }
        }
      });
      return row.id;
    });
  } catch (error) {
    mapWriteError(error);
  }

  const row = await loadSession(prisma, workspaceId, createdId);
  await recordActivityFeed(prisma, {
    workspaceId,
    actor,
    type: "ACTIVITY_SESSION_CREATED",
    sessionId: row.id,
    metadata: {
      sessionId: row.id,
      projectId: row.projectId,
      taskId: row.taskId,
      categoryId: row.categoryId,
      source: "MANUAL",
      durationSeconds: row.accumulatedSeconds
    }
  });
  return toActivitySessionDto(row, actor, role);
}

export type AgentWorkRecord = {
  sessionId: string;
  created: boolean;
  startedAt: string;
  endedAt: string;
  durationSeconds: number;
  reviewStatus: ActivityReviewStatusValue;
};

/**
 * M9-D — record an Agent's actual execution interval against an assigned task.
 *
 * This writes the same canonical `ActivitySession` journal as human tracking,
 * but with `actorType=AGENT` and `actorKey=agent:<agentId>`. It never starts an
 * open timer, never fabricates a duration, and is idempotent per run + task via
 * a deterministic id. Manual human entries remain distinguishable by actor and
 * source, and the entry stays PENDING_REVIEW until a human confirms it.
 */
export async function recordAgentWork(params: {
  workspaceId: string;
  actor: ActivityActor;
  agentId: string;
  runId: string;
  taskId: string;
  description: string;
  startedAt: Date;
  endedAt: Date;
}): Promise<AgentWorkRecord> {
  const description = params.description.trim().slice(0, 2_000);
  if (!description) {
    throw new ActivityError("INVALID_INPUT", "A work description is required.", 400);
  }
  const task = await prisma.researchTask.findFirst({
    where: { id: params.taskId, workspaceId: params.workspaceId, archivedAt: null },
    select: {
      id: true,
      status: true,
      projectId: true,
      assignments: {
        where: { removedAt: null, assigneeMembershipId: { not: null } },
        select: { assigneeId: true },
        take: 1
      }
    }
  });
  if (!task) {
    throw new ActivityError("TASK_NOT_FOUND", "Task not found.", 404);
  }
  if (task.status === "CANCELLED") {
    throw new ActivityError("TASK_CANCELLED", "The task is cancelled.", 409);
  }
  if (!task.assignments.some((assignment) => assignment.assigneeId === params.actor.id)) {
    throw new ActivityError("TASK_NOT_ASSIGNED", "Work can only be recorded on your assigned task.", 403);
  }

  const startedAt = params.startedAt;
  const endedAt = params.endedAt;
  if (!(endedAt.getTime() > startedAt.getTime())) {
    throw new ActivityError("INVALID_INPUT", "The execution interval is empty.", 400);
  }
  const seconds = Math.max(1, Math.round((endedAt.getTime() - startedAt.getTime()) / 1000));
  if (seconds > 24 * 60 * 60) {
    throw new ActivityError("INVALID_INPUT", "A single entry cannot exceed 24 hours.", 400);
  }

  const sessionId = `agent-${createHash("sha256")
    .update(`agent-work:v1:${params.runId}:${params.taskId}`)
    .digest("hex")
    .slice(0, 24)}`;
  const existing = await prisma.activitySession.findUnique({
    where: { id: sessionId },
    select: { id: true, reviewStatus: true, startedAt: true, endedAt: true, accumulatedSeconds: true }
  });
  if (existing) {
    if (existing.reviewStatus === "CONFIRMED") {
      return {
        sessionId: existing.id,
        created: false,
        startedAt: existing.startedAt.toISOString(),
        endedAt: (existing.endedAt ?? endedAt).toISOString(),
        durationSeconds: existing.accumulatedSeconds,
        reviewStatus: existing.reviewStatus
      };
    }
    const updated = await prisma.activitySession.update({
      where: { id: existing.id },
      data: {
        description,
        endedAt,
        accumulatedSeconds: seconds,
        projectId: task.projectId,
        taskId: task.id,
        version: { increment: 1 }
      }
    });
    return {
      sessionId: updated.id,
      created: false,
      startedAt: updated.startedAt.toISOString(),
      endedAt: endedAt.toISOString(),
      durationSeconds: updated.accumulatedSeconds,
      reviewStatus: updated.reviewStatus
    };
  }

  const created = await prisma.$transaction(async (tx) => {
    const row = await tx.activitySession.create({
      data: {
        id: sessionId,
        workspaceId: params.workspaceId,
        actorType: "AGENT",
        actorKey: `agent:${params.agentId}`,
        userId: params.actor.id,
        userNameSnapshot: (params.actor.name ?? params.actor.id).slice(0, 200),
        userEmailSnapshot: params.actor.email,
        createdById: params.actor.id,
        createdByNameSnapshot: (params.actor.name ?? params.actor.id).slice(0, 200),
        description,
        startedAt,
        endedAt,
        pausedAt: null,
        resumedAt: null,
        accumulatedSeconds: seconds,
        timezone: "UTC",
        source: "TIMER",
        reviewStatus: "PENDING_REVIEW",
        projectId: task.projectId,
        taskId: task.id
      }
    });
    await tx.activitySessionEvent.create({
      data: {
        workspaceId: params.workspaceId,
        sessionId: row.id,
        action: "CREATED",
        actorId: params.actor.id,
        actorNameSnapshot: (params.actor.name ?? params.actor.id).slice(0, 200),
        changes: {
          source: "AGENT",
          actorType: "AGENT",
          agentId: params.agentId,
          runId: params.runId,
          taskId: task.id,
          projectId: task.projectId,
          seconds
        } as Prisma.InputJsonValue
      }
    });
    return row;
  });
  return {
    sessionId: created.id,
    created: true,
    startedAt: startedAt.toISOString(),
    endedAt: endedAt.toISOString(),
    durationSeconds: seconds,
    reviewStatus: created.reviewStatus
  };
}

/* ------------------------------------------------------------------------- *
 * Journal
 * ------------------------------------------------------------------------- */
export type ActivitySessionFilters = {
  from?: Date;
  toExclusive?: Date;
  projectId?: string;
  taskId?: string;
  categoryId?: string;
  userId?: string;
  source?: ActivitySourceValue;
  reviewStatus?: ActivityReviewStatusValue;
  q?: string;
  includeDeleted?: boolean;
  cursor?: string;
  limit: number;
};

export async function listActivities(params: {
  workspaceId: string;
  viewer: { id: string };
  role: WorkspaceRole;
  filters: ActivitySessionFilters;
}): Promise<ActivitySessionPage> {
  const { workspaceId, viewer, role, filters } = params;
  const canSeeAll = canViewAllActivity(role);
  const effectiveUserId = canSeeAll ? filters.userId : viewer.id;
  const includeDeleted = canSeeAll && filters.includeDeleted === true;
  const cursor = decodeCursor(filters.cursor);
  const now = new Date();

  const where: Prisma.ActivitySessionWhereInput = {
    workspaceId,
    ...(includeDeleted ? {} : { deletedAt: null }),
    ...(effectiveUserId ? { userId: effectiveUserId } : {}),
    ...(filters.projectId ? { projectId: filters.projectId } : {}),
    ...(filters.taskId ? { taskId: filters.taskId } : {}),
    ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
    ...(filters.source ? { source: filters.source } : {}),
    ...(filters.reviewStatus ? { reviewStatus: filters.reviewStatus } : {}),
    ...(filters.q
      ? { description: { contains: filters.q, mode: "insensitive" } }
      : {}),
    ...(filters.from || filters.toExclusive
      ? {
          startedAt: {
            ...(filters.from ? { gte: filters.from } : {}),
            ...(filters.toExclusive ? { lt: filters.toExclusive } : {})
          }
        }
      : {}),
    ...(cursor
      ? {
          OR: [
            { startedAt: { lt: cursor.startedAt } },
            { startedAt: cursor.startedAt, id: { lt: cursor.id } }
          ]
        }
      : {})
  };

  const rows = await prisma.activitySession.findMany({
    where,
    include: sessionInclude,
    orderBy: [{ startedAt: "desc" }, { id: "desc" }],
    take: filters.limit + 1
  });

  const hasMore = rows.length > filters.limit;
  const pageRows = hasMore ? rows.slice(0, filters.limit) : rows;
  const last = pageRows[pageRows.length - 1];

  return {
    items: pageRows.map((row) => toActivitySessionDto(row, viewer, role, now)),
    nextCursor: hasMore && last ? encodeCursor(last.startedAt, last.id) : null,
    limit: filters.limit
  };
}

export async function getActivity(params: {
  workspaceId: string;
  viewer: { id: string };
  role: WorkspaceRole;
  sessionId: string;
}): Promise<ActivitySessionDto> {
  const row = await loadSession(prisma, params.workspaceId, params.sessionId);
  const isOwner = row.userId === params.viewer.id;
  if (!isOwner && !canViewAllActivity(params.role)) {
    throw new ActivityError("SESSION_NOT_FOUND", "Activity session not found", 404);
  }
  return toActivitySessionDto(row, params.viewer, params.role);
}

export async function getActivityEvents(params: {
  workspaceId: string;
  viewer: { id: string };
  role: WorkspaceRole;
  sessionId: string;
}) {
  const row = await loadSession(prisma, params.workspaceId, params.sessionId);
  const isOwner = row.userId === params.viewer.id;
  if (!isOwner && !canViewAllActivity(params.role)) {
    throw new ActivityError("SESSION_NOT_FOUND", "Activity session not found", 404);
  }
  const events = await prisma.activitySessionEvent.findMany({
    where: { workspaceId: params.workspaceId, sessionId: params.sessionId },
    orderBy: { createdAt: "asc" },
    take: 200,
    include: { actor: { select: { name: true } } }
  });
  return events.map((event) => ({
    id: event.id,
    action: event.action,
    actorName: event.actor?.name ?? event.actorNameSnapshot,
    createdAt: event.createdAt.toISOString(),
    changes: event.changes
  }));
}

/* ------------------------------------------------------------------------- *
 * Correction, confirmation, deletion
 * ------------------------------------------------------------------------- */

export async function updateActivity(params: {
  workspaceId: string;
  viewer: { id: string; name: string | null };
  role: WorkspaceRole;
  sessionId: string;
  version?: number;
  input: {
    description?: string | null | undefined;
    startedAt?: Date | undefined;
    endedAt?: Date | undefined;
    categoryId?: string | null | undefined;
    projectId?: string | null | undefined;
    taskId?: string | null | undefined;
    flaggedReason?: string | null | undefined;
  };
}): Promise<ActivitySessionDto> {
  const { workspaceId, viewer, role, sessionId, input } = params;
  const current = await loadSession(prisma, workspaceId, sessionId);
  const isOwner = current.userId === viewer.id;
  if (!canEditActivity(role, isOwner)) {
    throw new ActivityError("SESSION_NOT_FOUND", "Activity session not found", 404);
  }
  if (current.deletedAt !== null) {
    throw new ActivityError(
      "SESSION_NOT_FOUND",
      "This session is deleted; restore it before editing.",
      404
    );
  }
  if (params.version !== undefined && params.version !== current.version) {
    throw new ActivityError(
      "SESSION_VERSION_CONFLICT",
      "This session changed in another request. Reload and try again.",
      409
    );
  }

  if (current.endedAt === null) {
    if (current.userId !== viewer.id) {
      throw new ActivityError(
        "TIMER_RUNNING_EDIT",
        "Only the timer owner can change a running timer.",
        409
      );
    }
    if (input.startedAt !== undefined || input.endedAt !== undefined) {
      throw new ActivityError(
        "TIMER_RUNNING_EDIT",
        "Stop the timer before editing its start or end time.",
        409
      );
    }
    return updateActiveActivity({
      workspaceId,
      actor: { id: viewer.id, name: viewer.name, email: "" },
      role,
      input
    });
  }

  const nextStart = input.startedAt ?? current.startedAt;
  const nextEnd = input.endedAt ?? current.endedAt;
  const validation = validateManualEntry(nextStart, nextEnd);
  if (!validation.ok) {
    throw new ActivityError(
      "INVALID_INPUT",
      validation.code === "TIME_ORDER"
        ? "The end time must be after the start time."
        : validation.code === "DURATION_TOO_LONG"
          ? "A single entry cannot exceed 24 hours."
          : "The entry must be at least one second long.",
      400
    );
  }

  const desiredProjectId =
    input.projectId === undefined ? current.projectId : input.projectId;
  const desiredTaskId = input.taskId === undefined ? current.taskId : input.taskId;
  const associations =
    desiredProjectId === current.projectId && desiredTaskId === current.taskId
      ? { projectId: current.projectId, taskId: current.taskId }
      : await resolveAssociations(prisma, workspaceId, {
          projectId: desiredProjectId,
          taskId: desiredTaskId
        });
  const categoryId =
    input.categoryId === undefined
      ? current.categoryId
      : await resolveCategory(prisma, workspaceId, input.categoryId);

  const changedFields: string[] = [];
  if (input.description !== undefined) changedFields.push("description");
  if (input.startedAt !== undefined || input.endedAt !== undefined) changedFields.push("times");
  if (desiredProjectId !== current.projectId) changedFields.push("projectId");
  if (desiredTaskId !== current.taskId) changedFields.push("taskId");
  if (categoryId !== current.categoryId) changedFields.push("categoryId");
  if (input.flaggedReason !== undefined) changedFields.push("flaggedReason");

  let updated: ActivitySessionRow | null;
  try {
    updated = await prisma.$transaction(async (tx) => {
      const result = await tx.activitySession.updateMany({
        where: { id: current.id, workspaceId, version: current.version, deletedAt: null },
        data: {
          ...(input.description === undefined
            ? {}
            : { description: (input.description ?? "").trim() }),
          startedAt: nextStart,
          endedAt: nextEnd,
          accumulatedSeconds: validation.seconds,
          categoryId,
          projectId: associations.projectId,
          taskId: associations.taskId,
          ...(input.flaggedReason === undefined
            ? {}
            : { flaggedReason: input.flaggedReason?.trim() || null }),
          version: { increment: 1 }
        }
      });
      if (result.count === 0) return null;
      await tx.activitySessionEvent.create({
        data: {
          workspaceId,
          sessionId: current.id,
          action:
            desiredTaskId !== current.taskId || desiredProjectId !== current.projectId
              ? "REASSIGNED"
              : "CORRECTED",
          actorId: viewer.id,
          actorNameSnapshot: (viewer.name?.trim() || viewer.id).slice(0, 200),
          changes: { fields: changedFields }
        }
      });
      return tx.activitySession.findFirst({
        where: { id: current.id },
        include: sessionInclude
      });
    });
  } catch (error) {
    mapWriteError(error);
  }

  if (!updated) {
    throw new ActivityError(
      "SESSION_VERSION_CONFLICT",
      "This session changed in another request. Reload and try again.",
      409
    );
  }

  if (!isOwner) {
    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: { name: true }
    });
    await recordAuditSafe({
      workspaceName: workspace?.name ?? "",
      actor: { id: viewer.id, name: viewer.name },
      action: "ACTIVITY_SESSION_UPDATED",
      targetType: "activity_session",
      targetId: current.id,
      workspaceId,
      outcome: "SUCCESS",
      metadata: { fields: changedFields.join(",") }
    });
  }
  await recordActivityFeed(prisma, {
    workspaceId,
    actor: viewer,
    type: "ACTIVITY_SESSION_UPDATED",
    sessionId: current.id,
    metadata: {
      sessionId: current.id,
      projectId: updated.projectId,
      taskId: updated.taskId,
      categoryId: updated.categoryId,
      durationSeconds: updated.accumulatedSeconds
    }
  });
  return toActivitySessionDto(updated, viewer, role);
}

export async function confirmActivity(params: {
  workspaceId: string;
  viewer: { id: string; name: string | null };
  role: WorkspaceRole;
  sessionId: string;
}): Promise<ActivitySessionDto> {
  const { workspaceId, viewer, role, sessionId } = params;
  const current = await loadSession(prisma, workspaceId, sessionId);
  const isOwner = current.userId === viewer.id;
  if (!canConfirmActivity(role, isOwner)) {
    throw new ActivityError("SESSION_NOT_FOUND", "Activity session not found", 404);
  }
  if (current.deletedAt !== null) {
    throw new ActivityError("SESSION_NOT_FOUND", "Activity session not found", 404);
  }
  if (current.endedAt === null) {
    throw new ActivityError(
      "TIMER_STATE_CONFLICT",
      "Stop the timer before confirming the session.",
      409
    );
  }
  if (current.reviewStatus === "CONFIRMED") {
    return toActivitySessionDto(current, viewer, role);
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.activitySession.updateMany({
      where: { id: current.id, workspaceId, reviewStatus: "PENDING_REVIEW", deletedAt: null },
      data: {
        reviewStatus: "CONFIRMED",
        confirmedAt: now,
        confirmedById: viewer.id,
        flaggedReason: null,
        version: { increment: 1 }
      }
    });
    if (result.count === 0) return null;
    await tx.activitySessionEvent.create({
      data: {
        workspaceId,
        sessionId: current.id,
        action: "CONFIRMED",
        actorId: viewer.id,
        actorNameSnapshot: (viewer.name?.trim() || viewer.id).slice(0, 200)
      }
    });
    return tx.activitySession.findFirst({
      where: { id: current.id },
      include: sessionInclude
    });
  });

  if (!updated) {
    const latest = await loadSession(prisma, workspaceId, current.id);
    return toActivitySessionDto(latest, viewer, role);
  }
  await recordActivityFeed(prisma, {
    workspaceId,
    actor: viewer,
    type: "ACTIVITY_SESSION_CONFIRMED",
    sessionId: current.id,
    metadata: {
      sessionId: current.id,
      projectId: updated.projectId,
      taskId: updated.taskId,
      source: updated.source,
      durationSeconds: updated.accumulatedSeconds
    }
  });
  return toActivitySessionDto(updated, viewer, role);
}

export async function confirmActivitiesBulk(params: {
  workspaceId: string;
  viewer: { id: string; name: string | null };
  role: WorkspaceRole;
  sessionIds: string[];
}): Promise<{ confirmed: number; skipped: number }> {
  const unique = [...new Set(params.sessionIds)].slice(0, 100);
  let confirmed = 0;
  let skipped = 0;
  for (const sessionId of unique) {
    try {
      const current = await loadSession(prisma, params.workspaceId, sessionId);
      const isOwner = current.userId === params.viewer.id;
      if (!canConfirmActivity(params.role, isOwner) || current.endedAt === null) {
        skipped += 1;
        continue;
      }
      await confirmActivity({ ...params, sessionId });
      confirmed += 1;
    } catch {
      skipped += 1;
    }
  }
  return { confirmed, skipped };
}

export async function reopenActivity(params: {
  workspaceId: string;
  viewer: { id: string; name: string | null };
  role: WorkspaceRole;
  sessionId: string;
}): Promise<ActivitySessionDto> {
  const { workspaceId, viewer, role, sessionId } = params;
  const current = await loadSession(prisma, workspaceId, sessionId);
  const isOwner = current.userId === viewer.id;
  if (!canConfirmActivity(role, isOwner)) {
    throw new ActivityError("SESSION_NOT_FOUND", "Activity session not found", 404);
  }
  if (current.reviewStatus === "PENDING_REVIEW") {
    return toActivitySessionDto(current, viewer, role);
  }
  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.activitySession.updateMany({
      where: { id: current.id, workspaceId, reviewStatus: "CONFIRMED", deletedAt: null },
      data: {
        reviewStatus: "PENDING_REVIEW",
        confirmedAt: null,
        confirmedById: null,
        version: { increment: 1 }
      }
    });
    if (result.count === 0) return null;
    await tx.activitySessionEvent.create({
      data: {
        workspaceId,
        sessionId: current.id,
        action: "REOPENED",
        actorId: viewer.id,
        actorNameSnapshot: (viewer.name?.trim() || viewer.id).slice(0, 200)
      }
    });
    return tx.activitySession.findFirst({
      where: { id: current.id },
      include: sessionInclude
    });
  });
  if (!updated) {
    const latest = await loadSession(prisma, workspaceId, current.id);
    return toActivitySessionDto(latest, viewer, role);
  }
  return toActivitySessionDto(updated, viewer, role);
}

export async function flagActivity(params: {
  workspaceId: string;
  viewer: { id: string; name: string | null };
  role: WorkspaceRole;
  sessionId: string;
  reason: string;
}): Promise<ActivitySessionDto> {
  const { workspaceId, viewer, role, sessionId } = params;
  const current = await loadSession(prisma, workspaceId, sessionId);
  const isOwner = current.userId === viewer.id;
  if (!canEditActivity(role, isOwner)) {
    throw new ActivityError("SESSION_NOT_FOUND", "Activity session not found", 404);
  }
  const reason = params.reason.trim().slice(0, 500);
  if (!reason) {
    throw new ActivityError("INVALID_INPUT", "A flag reason is required.", 400);
  }
  const updated = await prisma.$transaction(async (tx) => {
    await tx.activitySession.updateMany({
      where: { id: current.id, workspaceId, deletedAt: null },
      data: { flaggedReason: reason, reviewStatus: "PENDING_REVIEW", confirmedAt: null, confirmedById: null, version: { increment: 1 } }
    });
    await tx.activitySessionEvent.create({
      data: {
        workspaceId,
        sessionId: current.id,
        action: "FLAGGED",
        actorId: viewer.id,
        actorNameSnapshot: (viewer.name?.trim() || viewer.id).slice(0, 200),
        changes: { reason }
      }
    });
    return tx.activitySession.findFirst({
      where: { id: current.id },
      include: sessionInclude
    });
  });
  if (!updated) {
    throw new ActivityError("SESSION_NOT_FOUND", "Activity session not found", 404);
  }
  return toActivitySessionDto(updated, viewer, role);
}

export async function deleteActivity(params: {
  workspaceId: string;
  viewer: { id: string; name: string | null };
  role: WorkspaceRole;
  sessionId: string;
  version?: number;
}): Promise<void> {
  const { workspaceId, viewer, role, sessionId } = params;
  const current = await loadSession(prisma, workspaceId, sessionId);
  const isOwner = current.userId === viewer.id;
  if (!canDeleteActivity(role, isOwner)) {
    throw new ActivityError("SESSION_NOT_FOUND", "Activity session not found", 404);
  }
  if (current.deletedAt !== null) return;
  if (current.endedAt === null) {
    throw new ActivityError(
      "TIMER_RUNNING_DELETE",
      "Stop the timer before deleting it.",
      409
    );
  }
  if (params.version !== undefined && params.version !== current.version) {
    throw new ActivityError(
      "SESSION_VERSION_CONFLICT",
      "This session changed in another request. Reload and try again.",
      409
    );
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const result = await tx.activitySession.updateMany({
      where: { id: current.id, workspaceId, version: current.version, deletedAt: null },
      data: {
        deletedAt: now,
        deletedById: viewer.id,
        deletedByNameSnapshot: (viewer.name?.trim() || viewer.id).slice(0, 200),
        version: { increment: 1 }
      }
    });
    if (result.count === 0) {
      throw new ActivityError(
        "SESSION_VERSION_CONFLICT",
        "This session changed in another request. Reload and try again.",
        409
      );
    }
    await tx.activitySessionEvent.create({
      data: {
        workspaceId,
        sessionId: current.id,
        action: "DELETED",
        actorId: viewer.id,
        actorNameSnapshot: (viewer.name?.trim() || viewer.id).slice(0, 200)
      }
    });
  });

  if (!isOwner) {
    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: { name: true }
    });
    await recordAuditSafe({
      workspaceName: workspace?.name ?? "",
      actor: { id: viewer.id, name: viewer.name },
      action: "ACTIVITY_SESSION_DELETED",
      targetType: "activity_session",
      targetId: current.id,
      workspaceId,
      outcome: "SUCCESS",
      metadata: { ownerUserId: current.userId ?? "unknown" }
    });
  }
  await recordActivityFeed(prisma, {
    workspaceId,
    actor: viewer,
    type: "ACTIVITY_SESSION_DELETED",
    sessionId: current.id,
    metadata: { sessionId: current.id, source: current.source }
  });
}

export async function restoreActivity(params: {
  workspaceId: string;
  viewer: { id: string; name: string | null };
  role: WorkspaceRole;
  sessionId: string;
}): Promise<ActivitySessionDto> {
  const { workspaceId, viewer, role, sessionId } = params;
  const current = await loadSession(prisma, workspaceId, sessionId);
  const isOwner = current.userId === viewer.id;
  if (!canRestoreActivity(role, isOwner)) {
    throw new ActivityError("SESSION_NOT_FOUND", "Activity session not found", 404);
  }
  if (current.deletedAt === null) {
    return toActivitySessionDto(current, viewer, role);
  }

  let updated: ActivitySessionRow | null;
  try {
    updated = await prisma.$transaction(async (tx) => {
      const result = await tx.activitySession.updateMany({
        where: { id: current.id, workspaceId, version: current.version },
        data: {
          deletedAt: null,
          deletedById: null,
          deletedByNameSnapshot: null,
          version: { increment: 1 }
        }
      });
      if (result.count === 0) return null;
      await tx.activitySessionEvent.create({
        data: {
          workspaceId,
          sessionId: current.id,
          action: "RESTORED",
          actorId: viewer.id,
          actorNameSnapshot: (viewer.name?.trim() || viewer.id).slice(0, 200)
        }
      });
      return tx.activitySession.findFirst({
        where: { id: current.id },
        include: sessionInclude
      });
    });
  } catch (error) {
    mapWriteError(error);
  }

  if (!updated) {
    throw new ActivityError(
      "SESSION_VERSION_CONFLICT",
      "This session changed in another request. Reload and try again.",
      409
    );
  }
  return toActivitySessionDto(updated, viewer, role);
}

/* ------------------------------------------------------------------------- *
 * Split and merge
 * ------------------------------------------------------------------------- */

export async function splitActivity(params: {
  workspaceId: string;
  viewer: { id: string; name: string | null };
  role: WorkspaceRole;
  sessionId: string;
  splitAt: Date;
}): Promise<{ original: ActivitySessionDto; created: ActivitySessionDto }> {
  const { workspaceId, viewer, role, sessionId, splitAt } = params;
  const current = await loadSession(prisma, workspaceId, sessionId);
  const isOwner = current.userId === viewer.id;
  if (!canSplitActivity(role, isOwner)) {
    throw new ActivityError("SESSION_NOT_FOUND", "Activity session not found", 404);
  }
  if (current.deletedAt !== null || current.endedAt === null) {
    throw new ActivityError("SPLIT_INVALID", "Only completed sessions can be split.", 409);
  }
  const split = validateSplit(current.startedAt, current.endedAt, splitAt);
  if (!split.ok) {
    throw new ActivityError(
      "SPLIT_INVALID",
      split.code === "OUT_OF_RANGE"
        ? "The split time must be inside the session."
        : "Both parts must be at least one second long.",
      400
    );
  }

  const created = await prisma.$transaction(async (tx) => {
    const originalEnd = current.endedAt!;
    await tx.activitySession.updateMany({
      where: { id: current.id, workspaceId, version: current.version, deletedAt: null },
      data: {
        endedAt: splitAt,
        accumulatedSeconds: split.firstSeconds,
        reviewStatus: "PENDING_REVIEW",
        confirmedAt: null,
        confirmedById: null,
        version: { increment: 1 }
      }
    });
    const row = await tx.activitySession.create({
      data: {
        workspaceId,
        actorType: current.actorType,
        actorKey: current.actorKey,
        userId: current.userId,
        userNameSnapshot: current.userNameSnapshot,
        userEmailSnapshot: current.userEmailSnapshot,
        createdById: viewer.id,
        createdByNameSnapshot: (viewer.name?.trim() || viewer.id).slice(0, 200),
        description: current.description,
        categoryId: current.categoryId,
        startedAt: splitAt,
        endedAt: originalEnd,
        pausedAt: null,
        resumedAt: null,
        accumulatedSeconds: split.secondSeconds,
        timezone: current.timezone,
        source: current.source,
        reviewStatus: "PENDING_REVIEW",
        projectId: current.projectId,
        taskId: current.taskId
      }
    });
    if (current.contexts.length > 0) {
      await tx.activitySessionContext.createMany({
        data: current.contexts.map((context) => ({
          workspaceId,
          sessionId: row.id,
          contextType: context.contextType,
          contextId: context.contextId,
          labelSnapshot: context.labelSnapshot,
          source: context.source,
          isPrimary: context.isPrimary
        })),
        skipDuplicates: true
      });
    }
    await tx.activitySessionEvent.createMany({
      data: [
        {
          workspaceId,
          sessionId: current.id,
          action: "SPLIT",
          actorId: viewer.id,
          actorNameSnapshot: (viewer.name?.trim() || viewer.id).slice(0, 200),
          changes: { createdSessionId: row.id }
        },
        {
          workspaceId,
          sessionId: row.id,
          action: "SPLIT",
          actorId: viewer.id,
          actorNameSnapshot: (viewer.name?.trim() || viewer.id).slice(0, 200),
          changes: { originalSessionId: current.id }
        }
      ]
    });
    return row.id;
  });

  const [original, newRow] = await Promise.all([
    loadSession(prisma, workspaceId, current.id),
    loadSession(prisma, workspaceId, created)
  ]);
  return {
    original: toActivitySessionDto(original, viewer, role),
    created: toActivitySessionDto(newRow, viewer, role)
  };
}

export async function mergeActivities(params: {
  workspaceId: string;
  viewer: { id: string; name: string | null };
  role: WorkspaceRole;
  primaryId: string;
  otherId: string;
}): Promise<ActivitySessionDto> {
  const { workspaceId, viewer, role, primaryId, otherId } = params;
  const [a, b] = await Promise.all([
    loadSession(prisma, workspaceId, primaryId),
    loadSession(prisma, workspaceId, otherId)
  ]);
  const isOwner = a.userId === viewer.id && b.userId === viewer.id;
  if (!canMergeActivity(role, isOwner)) {
    throw new ActivityError("SESSION_NOT_FOUND", "Activity session not found", 404);
  }
  const merge = validateMerge(
    {
      id: a.id,
      userId: a.userId,
      projectId: a.projectId,
      taskId: a.taskId,
      categoryId: a.categoryId,
      source: a.source,
      startedAt: a.startedAt,
      endedAt: a.endedAt,
      deletedAt: a.deletedAt
    },
    {
      id: b.id,
      userId: b.userId,
      projectId: b.projectId,
      taskId: b.taskId,
      categoryId: b.categoryId,
      source: b.source,
      startedAt: b.startedAt,
      endedAt: b.endedAt,
      deletedAt: b.deletedAt
    }
  );
  if (!merge.ok) {
    throw new ActivityError(
      "MERGE_INVALID",
      merge.code === "NOT_ADJACENT"
        ? "Only directly adjacent sessions can be merged."
        : "The sessions do not share the same owner and context.",
      409
    );
  }

  const { earlier, later } = merge;
  const earlierRow = earlier.id === a.id ? a : b;
  const laterRow = later.id === a.id ? a : b;
  const now = new Date();
  const totalSeconds = earlierRow.accumulatedSeconds + laterRow.accumulatedSeconds;

  const mergedId = await prisma.$transaction(async (tx) => {
    // Soft-delete the later row first so the extended range does not collide
    // with the exclusion constraint while both rows are still live.
    await tx.activitySession.updateMany({
      where: { id: laterRow.id, workspaceId, version: laterRow.version, deletedAt: null },
      data: {
        deletedAt: now,
        deletedById: viewer.id,
        deletedByNameSnapshot: (viewer.name?.trim() || viewer.id).slice(0, 200),
        version: { increment: 1 }
      }
    });
    await tx.activitySession.updateMany({
      where: { id: earlierRow.id, workspaceId, version: earlierRow.version, deletedAt: null },
      data: {
        endedAt: laterRow.endedAt,
        accumulatedSeconds: totalSeconds,
        reviewStatus: "PENDING_REVIEW",
        confirmedAt: null,
        confirmedById: null,
        version: { increment: 1 }
      }
    });
    if (laterRow.contexts.length > 0) {
      await tx.activitySessionContext.createMany({
        data: laterRow.contexts.map((context) => ({
          workspaceId,
          sessionId: earlierRow.id,
          contextType: context.contextType,
          contextId: context.contextId,
          labelSnapshot: context.labelSnapshot,
          source: context.source,
          isPrimary: context.isPrimary
        })),
        skipDuplicates: true
      });
    }
    await tx.activitySessionEvent.createMany({
      data: [
        {
          workspaceId,
          sessionId: earlierRow.id,
          action: "MERGED",
          actorId: viewer.id,
          actorNameSnapshot: (viewer.name?.trim() || viewer.id).slice(0, 200),
          changes: { mergedSessionId: laterRow.id, totalSeconds }
        },
        {
          workspaceId,
          sessionId: laterRow.id,
          action: "MERGED",
          actorId: viewer.id,
          actorNameSnapshot: (viewer.name?.trim() || viewer.id).slice(0, 200),
          changes: { mergedIntoSessionId: earlierRow.id }
        }
      ]
    });
    return earlierRow.id;
  });

  const merged = await loadSession(prisma, workspaceId, mergedId);
  return toActivitySessionDto(merged, viewer, role);
}

/* ------------------------------------------------------------------------- *
 * Context attachment and presence
 * ------------------------------------------------------------------------- */

export async function addSessionContext(params: {
  workspaceId: string;
  viewer: { id: string; name: string | null };
  role: WorkspaceRole;
  sessionId: string;
  context: ContextInput;
}): Promise<ActivitySessionDto> {
  const { workspaceId, viewer, role, sessionId, context } = params;
  const current = await loadSession(prisma, workspaceId, sessionId);
  const isOwner = current.userId === viewer.id;
  if (!canEditActivity(role, isOwner)) {
    throw new ActivityError("SESSION_NOT_FOUND", "Activity session not found", 404);
  }
  const label = await resolveContextLabel(
    prisma,
    workspaceId,
    context.contextType,
    context.contextId
  );
  await prisma.$transaction(async (tx) => {
    await tx.activitySessionContext.upsert({
      where: {
        workspaceId_sessionId_contextType_contextId: {
          workspaceId,
          sessionId,
          contextType: context.contextType,
          contextId: context.contextId
        }
      },
      update: {
        labelSnapshot: (context.label?.trim() || label).slice(0, 200),
        source: context.source ?? "EXPLICIT"
      },
      create: {
        workspaceId,
        sessionId,
        contextType: context.contextType,
        contextId: context.contextId,
        labelSnapshot: (context.label?.trim() || label).slice(0, 200),
        source: context.source ?? "EXPLICIT",
        isPrimary: context.isPrimary ?? false
      }
    });
    await tx.activitySessionEvent.create({
      data: {
        workspaceId,
        sessionId,
        action: "CONTEXT_ADDED",
        actorId: viewer.id,
        actorNameSnapshot: (viewer.name?.trim() || viewer.id).slice(0, 200),
        changes: { contextType: context.contextType, contextId: context.contextId }
      }
    });
  });
  const updated = await loadSession(prisma, workspaceId, sessionId);
  return toActivitySessionDto(updated, viewer, role);
}

export async function removeSessionContext(params: {
  workspaceId: string;
  viewer: { id: string; name: string | null };
  role: WorkspaceRole;
  sessionId: string;
  contextType: ActivityContextTypeValue;
  contextId: string;
}): Promise<ActivitySessionDto> {
  const { workspaceId, viewer, role, sessionId } = params;
  const current = await loadSession(prisma, workspaceId, sessionId);
  const isOwner = current.userId === viewer.id;
  if (!canEditActivity(role, isOwner)) {
    throw new ActivityError("SESSION_NOT_FOUND", "Activity session not found", 404);
  }
  await prisma.$transaction(async (tx) => {
    await tx.activitySessionContext.deleteMany({
      where: {
        workspaceId,
        sessionId,
        contextType: params.contextType,
        contextId: params.contextId
      }
    });
    await tx.activitySessionEvent.create({
      data: {
        workspaceId,
        sessionId,
        action: "CONTEXT_REMOVED",
        actorId: viewer.id,
        actorNameSnapshot: (viewer.name?.trim() || viewer.id).slice(0, 200),
        changes: { contextType: params.contextType, contextId: params.contextId }
      }
    });
  });
  const updated = await loadSession(prisma, workspaceId, sessionId);
  return toActivitySessionDto(updated, viewer, role);
}

/**
 * Observed context presence. The client sends a heartbeat while the tab is
 * visible; the server banks at most 120 seconds per heartbeat so a sleeping tab
 * cannot inflate presence. Observed seconds never change a session duration.
 */
export async function recordPresence(params: {
  workspaceId: string;
  userId: string;
  contextType: ActivityContextTypeValue;
  contextId: string;
  route?: string | null;
  visible: boolean;
}): Promise<{ observedSeconds: number }> {
  const label = await resolveContextLabel(
    prisma,
    params.workspaceId,
    params.contextType,
    params.contextId
  );
  void label;
  const now = new Date();
  const existing = await prisma.activityPresence.findUnique({
    where: {
      workspaceId_userId_contextType_contextId: {
        workspaceId: params.workspaceId,
        userId: params.userId,
        contextType: params.contextType,
        contextId: params.contextId
      }
    }
  });
  if (!existing) {
    const row = await prisma.activityPresence.create({
      data: {
        workspaceId: params.workspaceId,
        userId: params.userId,
        contextType: params.contextType,
        contextId: params.contextId,
        route: params.route?.slice(0, 500) ?? null,
        visible: params.visible,
        observedSeconds: 0,
        lastHeartbeatAt: now
      }
    });
    return { observedSeconds: row.observedSeconds };
  }
  const delta = Math.max(
    0,
    Math.min(120, Math.floor((now.getTime() - existing.lastHeartbeatAt.getTime()) / 1000))
  );
  const increment = params.visible && existing.visible ? delta : 0;
  const row = await prisma.activityPresence.update({
    where: { id: existing.id },
    data: {
      observedSeconds: { increment },
      lastHeartbeatAt: now,
      visible: params.visible,
      route: params.route?.slice(0, 500) ?? existing.route
    }
  });
  return { observedSeconds: row.observedSeconds };
}

/* ------------------------------------------------------------------------- *
 * Assigned tasks and dashboard
 * ------------------------------------------------------------------------- */

export async function listAssignedTasks(params: {
  workspaceId: string;
  viewer: { id: string };
  role: WorkspaceRole;
  limit?: number;
}): Promise<AssignedTaskDto[]> {
  const limit = Math.min(Math.max(params.limit ?? 100, 1), 100);
  const assignments = await prisma.taskAssignment.findMany({
    where: {
      workspaceId: params.workspaceId,
      assigneeId: params.viewer.id,
      removedAt: null,
      task: { archivedAt: null }
    },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      createdAt: true,
      assignedByNameSnapshot: true,
      task: {
        select: {
          id: true,
          title: true,
          status: true,
          priority: true,
          dueAt: true,
          archivedAt: true,
          projectId: true,
          project: { select: { id: true, name: true, archived: true } }
        }
      }
    }
  });
  if (assignments.length === 0) return [];

  const taskIds = assignments.map((assignment) => assignment.task.id);
  const [sums, recent] = await Promise.all([
    prisma.activitySession.groupBy({
      by: ["taskId", "reviewStatus"],
      where: {
        workspaceId: params.workspaceId,
        userId: params.viewer.id,
        deletedAt: null,
        taskId: { in: taskIds }
      },
      _sum: { accumulatedSeconds: true }
    }),
    prisma.activitySession.findMany({
      where: {
        workspaceId: params.workspaceId,
        userId: params.viewer.id,
        deletedAt: null,
        taskId: { in: taskIds }
      },
      include: sessionInclude,
      orderBy: [{ startedAt: "desc" }, { id: "desc" }],
      take: 300
    })
  ]);

  const byTask = new Map<
    string,
    { confirmed: number; pending: number; recent: ActivitySessionRow[] }
  >();
  for (const id of taskIds) byTask.set(id, { confirmed: 0, pending: 0, recent: [] });
  for (const sum of sums) {
    if (!sum.taskId) continue;
    const bucket = byTask.get(sum.taskId);
    if (!bucket) continue;
    const seconds = sum._sum.accumulatedSeconds ?? 0;
    if (sum.reviewStatus === "CONFIRMED") bucket.confirmed += seconds;
    else bucket.pending += seconds;
  }
  for (const row of recent) {
    if (!row.taskId) continue;
    const bucket = byTask.get(row.taskId);
    if (bucket && bucket.recent.length < 3) bucket.recent.push(row);
  }

  return assignments.map((assignment) => {
    const bucket = byTask.get(assignment.task.id)!;
    return {
      task: {
        id: assignment.task.id,
        title: assignment.task.title,
        status: assignment.task.status,
        priority: assignment.task.priority,
        dueAt: assignment.task.dueAt?.toISOString() ?? null,
        archived: assignment.task.archivedAt !== null
      },
      project: assignment.task.project
        ? {
            id: assignment.task.project.id,
            name: assignment.task.project.name,
            archived: assignment.task.project.archived
          }
        : null,
      assignment: {
        assignedAt: assignment.createdAt.toISOString(),
        assignedByName: assignment.assignedByNameSnapshot
      },
      mySeconds: bucket.confirmed + bucket.pending,
      confirmedSeconds: bucket.confirmed,
      pendingSeconds: bucket.pending,
      recentSessions: bucket.recent.map((row) =>
        toActivitySessionDto(row, params.viewer, params.role)
      )
    };
  });
}

export async function getDashboard(params: {
  workspaceId: string;
  viewer: { id: string };
  role: WorkspaceRole;
  timezone: string;
  now?: Date;
}): Promise<ActivityDashboardDto> {
  const now = params.now ?? new Date();
  const [report, weekReport] = await Promise.all([
    getActivityReport({
      workspaceId: params.workspaceId,
      viewer: params.viewer,
      role: params.role,
      scope: "personal",
      preset: "today",
      timezone: params.timezone,
      now
    }),
    getActivityReport({
      workspaceId: params.workspaceId,
      viewer: params.viewer,
      role: params.role,
      scope: "personal",
      preset: "this_week",
      timezone: params.timezone,
      now
    })
  ]);
  const canSeeAll = canViewAllActivity(params.role);
  const [activeRows, pendingCount, recentRows, totalRows] = await Promise.all([
    prisma.activitySession.findMany({
      where: {
        workspaceId: params.workspaceId,
        endedAt: null,
        deletedAt: null,
        ...(canSeeAll ? {} : { userId: params.viewer.id })
      },
      include: sessionInclude,
      orderBy: { startedAt: "desc" },
      take: 20
    }),
    prisma.activitySession.count({
      where: {
        workspaceId: params.workspaceId,
        reviewStatus: "PENDING_REVIEW",
        deletedAt: null,
        ...(canSeeAll ? {} : { userId: params.viewer.id })
      }
    }),
    prisma.activitySession.findMany({
      where: {
        workspaceId: params.workspaceId,
        deletedAt: null,
        ...(canSeeAll ? {} : { userId: params.viewer.id })
      },
      include: sessionInclude,
      orderBy: [{ startedAt: "desc" }, { id: "desc" }],
      take: 8
    }),
    prisma.$queryRaw<Array<{ total: bigint | number }>>(Prisma.sql`
      SELECT COALESCE(SUM(CASE
        WHEN e."endedAt" IS NOT NULL THEN e."accumulatedSeconds"
        WHEN e."pausedAt" IS NULL AND e."resumedAt" IS NOT NULL
          THEN e."accumulatedSeconds" + GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (${now}::timestamptz - e."resumedAt"))))::int
        ELSE e."accumulatedSeconds"
      END), 0)::bigint AS total
      FROM "ActivitySession" e
      WHERE e."workspaceId" = ${params.workspaceId}
        AND e."userId" = ${params.viewer.id}
        AND e."deletedAt" IS NULL
    `)
  ]);
  const totalRaw = totalRows[0]?.total ?? 0;

  return {
    serverNow: now.toISOString(),
    active: activeRows.map((row) => toActivitySessionDto(row, params.viewer, params.role, now)),
    pendingReviewCount: pendingCount,
    todaySeconds: report.totals.recordedSeconds,
    todayConfirmedSeconds: report.totals.confirmedSeconds,
    todayPendingSeconds: report.totals.pendingSeconds,
    weekSeconds: weekReport.totals.recordedSeconds,
    weekConfirmedSeconds: weekReport.totals.confirmedSeconds,
    totalSeconds: typeof totalRaw === "bigint" ? Number(totalRaw) : Number(totalRaw),
    unassignedSeconds: report.totals.unassignedSeconds,
    byProject: report.byProject,
    weekByProject: weekReport.byProject,
    byCategory: report.byCategory,
    recent: recentRows.map((row) => toActivitySessionDto(row, params.viewer, params.role, now))
  };
}

export { resolveTimeZone };
