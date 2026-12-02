import { prisma } from "@paper-viewer/db";
import { Prisma, type PrismaClient } from "@prisma/client";
import { canTransitionResearchTaskAsActor } from "@paper-viewer/core/research-tasks";
import { sanitizeAuditMetadata } from "./audit";
import {
  LIBRARY_RESOURCE_NOT_FOUND_MESSAGE,
  libraryResourceReadScopeWhere,
  resolveLibraryResourceAccess,
  resolveLibraryWorkspaceAccess,
  type LibraryAccessFailure
} from "./library-access";

/**
 * L1a-08 — Task/Project references to Library resources.
 *
 * A reference is an association, never an access grant. Every operation:
 *   - resolves the resource through the L1a-03 resolver;
 *   - resolves the Task/Project inside the same Workspace;
 *   - checks the endpoint's own write authority (task editor for Task;
 *     any active member for Project);
 *   - requires the resource and target to be active;
 *   - writes the new/removed row and its audit event in one transaction.
 *
 * The L1a-01 tables already enforce composite Workspace FKs and a partial
 * unique index for the active pair. This module adds the application policy.
 */

export type LibraryReferenceDb = PrismaClient | Prisma.TransactionClient;

export type LibraryReferenceKind = "task" | "project";

export class LibraryReferenceError extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409,
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "LibraryReferenceError";
  }
}

export function libraryReferenceErrorResponse(error: unknown): Response {
  if (error instanceof LibraryReferenceError) {
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  }
  throw error;
}

function fromAccessFailure(failure: LibraryAccessFailure): LibraryReferenceError {
  return new LibraryReferenceError(failure.status, failure.reason, failure.message);
}

export interface LibraryReferenceTaskDto {
  referenceId: string;
  id: string;
  title: string;
  status: string;
  archived: boolean;
  canRemove: boolean;
  createdAt: Date;
}

export interface LibraryReferenceProjectDto {
  referenceId: string;
  id: string;
  name: string;
  archived: boolean;
  canRemove: boolean;
  createdAt: Date;
}

export interface LibraryReferenceResourceDto {
  resourceId: string;
  paperId: string;
  title: string;
  state: "ACTIVE" | "ARCHIVED";
}

export interface LibraryResourceReferencesDto {
  tasks: LibraryReferenceTaskDto[];
  projects: LibraryReferenceProjectDto[];
}

export interface LibraryReferenceTaskOption {
  id: string;
  title: string;
}

export interface LibraryReferenceProjectOption {
  id: string;
  name: string;
}

export interface LibraryReferenceManagementData {
  references: LibraryResourceReferencesDto;
  availableTasks: LibraryReferenceTaskOption[];
  availableProjects: LibraryReferenceProjectOption[];
  canAddTask: boolean;
  canAddProject: boolean;
  canRemoveTask: boolean;
  canRemoveProject: boolean;
  resourceState: "ACTIVE" | "ARCHIVED";
}

export interface WorkspaceLibraryReferenceGroup {
  id: string;
  label: string;
  archived: boolean;
  resources: LibraryReferenceResourceDto[];
}

export interface CreateLibraryReferenceInput {
  userId: string;
  workspaceId: string;
  resourceId: string;
  targetId: string;
}

export interface RemoveLibraryReferenceInput {
  userId: string;
  workspaceId: string;
  resourceId: string;
  targetId: string;
}

export interface LibraryReferenceMutationResult<T> {
  created: boolean;
  reference: T;
}

export interface LibraryReferenceRemovalResult {
  removed: boolean;
}

interface ResolvedResource {
  id: string;
  paperId: string;
  title: string;
  state: string;
  accessScope: string;
  workspaceId: string;
  role: string;
}

async function resolveResource(
  db: LibraryReferenceDb,
  input: { userId: string; workspaceId: string; resourceId: string },
  options: { requireActive: boolean }
): Promise<ResolvedResource> {
  const access = await resolveLibraryResourceAccess(
    {
      userId: input.userId,
      workspaceId: input.workspaceId,
      resourceId: input.resourceId,
      action: "read"
    },
    db
  );
  if (!access.ok) throw fromAccessFailure(access);
  if (access.resource.accessScope !== "WORKSPACE") {
    // PRIVATE and TASK_PARTICIPANTS are not enabled L1a surfaces.
    throw new LibraryReferenceError(404, "NOT_FOUND", LIBRARY_RESOURCE_NOT_FOUND_MESSAGE);
  }
  if (options.requireActive && access.resource.state !== "ACTIVE") {
    throw new LibraryReferenceError(
      409,
      "RESOURCE_ARCHIVED",
      "Archived Library resources are read-only."
    );
  }
  if (options.requireActive && access.workspace.status !== "ACTIVE") {
    throw new LibraryReferenceError(
      403,
      "WORKSPACE_READ_ONLY",
      "Archived Workspaces are read-only."
    );
  }
  return {
    id: access.resource.id,
    paperId: access.resource.paperId,
    title: access.resource.title,
    state: access.resource.state,
    accessScope: access.resource.accessScope,
    workspaceId: access.resource.workspaceId,
    role: access.membership.role
  };
}

interface ResolvedTask {
  id: string;
  title: string;
  status: string;
  archived: boolean;
  createdById: string | null;
}

async function resolveTaskForReference(
  db: LibraryReferenceDb,
  input: { userId: string; workspaceId: string; resourceRole: string; targetId: string },
  options: { requireActive: boolean }
): Promise<ResolvedTask> {
  const task = await db.researchTask.findUnique({
    where: { workspaceId_id: { workspaceId: input.workspaceId, id: input.targetId } },
    select: {
      id: true,
      title: true,
      status: true,
      createdById: true,
      archivedAt: true
    }
  });
  if (!task) {
    // A cross-Workspace task id is indistinguishable from a missing id.
    throw new LibraryReferenceError(404, "TARGET_NOT_FOUND", "Task not found");
  }
  if (options.requireActive && task.archivedAt !== null) {
    throw new LibraryReferenceError(409, "TASK_ARCHIVED", "Archived tasks are read-only.");
  }

  const assignment = await db.taskAssignment.findFirst({
    where: {
      workspaceId: input.workspaceId,
      taskId: task.id,
      assigneeId: input.userId,
      assigneeMembershipId: { not: null },
      removedAt: null
    },
    select: { id: true }
  });
  const canManage = canTransitionResearchTaskAsActor(
    input.resourceRole as "owner" | "admin" | "member",
    task.createdById === input.userId,
    assignment !== null
  );
  if (!canManage) {
    throw new LibraryReferenceError(
      403,
      "FORBIDDEN",
      "Only the task creator, an active assignee, or a Workspace OWNER/ADMIN may manage task references."
    );
  }

  return {
    id: task.id,
    title: task.title,
    status: task.status,
    archived: task.archivedAt !== null,
    createdById: task.createdById
  };
}

interface ResolvedProject {
  id: string;
  name: string;
  archived: boolean;
}

async function resolveProjectForReference(
  db: LibraryReferenceDb,
  input: { workspaceId: string; targetId: string },
  options: { requireActive: boolean }
): Promise<ResolvedProject> {
  const project = await db.project.findUnique({
    where: { workspaceId_id: { workspaceId: input.workspaceId, id: input.targetId } },
    select: { id: true, name: true, archived: true }
  });
  if (!project) {
    // Project access is Workspace membership; a foreign id is a missing id.
    throw new LibraryReferenceError(404, "TARGET_NOT_FOUND", "Project not found");
  }
  if (options.requireActive && project.archived) {
    throw new LibraryReferenceError(409, "PROJECT_ARCHIVED", "Archived projects are read-only.");
  }
  return project;
}

async function resolveActorName(db: LibraryReferenceDb, userId: string): Promise<string> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { name: true } });
  return (user?.name?.trim() || "Member").slice(0, 200);
}

async function writeReferenceAudit(
  tx: Prisma.TransactionClient,
  input: {
    workspaceId: string;
    actorId: string;
    actorName: string;
    action: "LIBRARY_REFERENCE_CREATED" | "LIBRARY_REFERENCE_REMOVED";
    kind: LibraryReferenceKind;
    referenceId: string;
    resourceId: string;
    targetId: string;
  }
): Promise<void> {
  const workspace = await tx.workspace.findUnique({
    where: { id: input.workspaceId },
    select: { name: true }
  });
  if (!workspace) {
    throw new LibraryReferenceError(404, "NOT_FOUND", LIBRARY_RESOURCE_NOT_FOUND_MESSAGE);
  }
  const metadata = sanitizeAuditMetadata({
    referenceId: input.referenceId,
    resourceId: input.resourceId,
    targetId: input.targetId,
    kind: input.kind
  });
  await tx.auditEvent.create({
    data: {
      workspaceId: input.workspaceId,
      workspaceName: workspace.name.slice(0, 200),
      actorId: input.actorId,
      actorName: input.actorName,
      action: input.action,
      targetType:
        input.kind === "task" ? "LibraryResourceTask" : "LibraryResourceProject",
      targetId: input.referenceId.slice(0, 200),
      ...(metadata ? { metadata } : {})
    }
  });
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/** Active Task references for one resource, access-filtered by the resource read predicate. */
export async function listLibraryTaskReferencesForResource(
  input: { userId: string; workspaceId: string; resourceId: string },
  db: LibraryReferenceDb = prisma
): Promise<LibraryReferenceTaskDto[]> {
  const rows = await db.libraryResourceTask.findMany({
    where: { workspaceId: input.workspaceId, resourceId: input.resourceId, removedAt: null },
    include: {
      task: {
        select: { id: true, title: true, status: true, createdById: true, archivedAt: true }
      }
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 200
  });
  const resource = await resolveResource(db, input, { requireActive: false });
  const assignments = await db.taskAssignment.findMany({
    where: {
      workspaceId: input.workspaceId,
      taskId: { in: rows.map((row) => row.task.id) },
      assigneeId: input.userId,
      assigneeMembershipId: { not: null },
      removedAt: null
    },
    select: { taskId: true }
  });
  const assignedTaskIds = new Set(assignments.map((row) => row.taskId));
  const isAdmin = resource.role === "owner" || resource.role === "admin";
  return rows.map((row) => ({
    referenceId: row.id,
    id: row.task.id,
    title: row.task.title,
    status: row.task.status,
    archived: row.task.archivedAt !== null,
    canRemove:
      resource.state === "ACTIVE" &&
      row.task.archivedAt === null &&
      (isAdmin ||
        row.task.createdById === input.userId ||
        assignedTaskIds.has(row.task.id)),
    createdAt: row.createdAt
  }));
}

/** Active Project references for one resource. */
export async function listLibraryProjectReferencesForResource(
  input: { userId: string; workspaceId: string; resourceId: string },
  db: LibraryReferenceDb = prisma
): Promise<LibraryReferenceProjectDto[]> {
  const resource = await resolveResource(db, input, { requireActive: false });
  const rows = await db.libraryResourceProject.findMany({
    where: { workspaceId: input.workspaceId, resourceId: input.resourceId, removedAt: null },
    include: { project: { select: { id: true, name: true, archived: true } } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 200
  });
  return rows.map((row) => ({
    referenceId: row.id,
    id: row.project.id,
    name: row.project.name,
    archived: row.project.archived,
    canRemove: resource.state === "ACTIVE" && !row.project.archived,
    createdAt: row.createdAt
  }));
}

export async function listLibraryResourceReferences(
  input: { userId: string; workspaceId: string; resourceId: string },
  db: LibraryReferenceDb = prisma
): Promise<LibraryResourceReferencesDto> {
  const [tasks, projects] = await Promise.all([
    listLibraryTaskReferencesForResource(input, db),
    listLibraryProjectReferencesForResource(input, db)
  ]);
  return { tasks, projects };
}

/**
 * Management data for the Library management page.
 *
 * Available Tasks are limited to those the viewer can edit (creator, active
 * assignee, OWNER/ADMIN); available Projects follow the existing
 * "any active member may curate" project rule. Archived resources can list
 * their historical references but cannot add/remove.
 */
export async function getLibraryReferenceManagementData(
  input: { userId: string; workspaceId: string; resourceId: string },
  db: LibraryReferenceDb = prisma
): Promise<LibraryReferenceManagementData> {
  const resource = await resolveResource(db, input, { requireActive: false });
  const references = await listLibraryResourceReferences(input, db);
  const canMutate = resource.state === "ACTIVE";

  const [taskRows, projectRows] = await Promise.all([
    canMutate
      ? db.researchTask.findMany({
          where: { workspaceId: input.workspaceId, archivedAt: null },
          select: {
            id: true,
            title: true,
            createdById: true,
            assignments: {
              where: {
                assigneeId: input.userId,
                assigneeMembershipId: { not: null },
                removedAt: null
              },
              select: { id: true },
              take: 1
            }
          },
          orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
          take: 200
        })
      : Promise.resolve([]),
    canMutate
      ? db.project.findMany({
          where: { workspaceId: input.workspaceId, archived: false },
          select: { id: true, name: true },
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }, { id: "asc" }],
          take: 200
        })
      : Promise.resolve([])
  ]);

  const isAdmin = resource.role === "owner" || resource.role === "admin";
  const availableTasks = taskRows
    .filter(
      (task) =>
        isAdmin || task.createdById === input.userId || task.assignments.length > 0
    )
    .map((task) => ({ id: task.id, title: task.title }));

  return {
    references,
    availableTasks,
    availableProjects: projectRows.map((project) => ({ id: project.id, name: project.name })),
    canAddTask: canMutate && availableTasks.length > 0,
    canAddProject: canMutate && projectRows.length > 0,
    canRemoveTask: canMutate,
    canRemoveProject: canMutate,
    resourceState: resource.state as "ACTIVE" | "ARCHIVED"
  };
}

export async function createLibraryTaskReference(
  input: CreateLibraryReferenceInput,
  db: PrismaClient = prisma
): Promise<LibraryReferenceMutationResult<LibraryReferenceTaskDto>> {
  try {
    return await db.$transaction(async (tx) => {
      const resource = await resolveResource(tx, input, { requireActive: true });
      const task = await resolveTaskForReference(
        tx,
        { ...input, resourceRole: resource.role },
        { requireActive: true }
      );

      const existing = await tx.libraryResourceTask.findFirst({
        where: {
          workspaceId: input.workspaceId,
          resourceId: input.resourceId,
          taskId: task.id,
          removedAt: null
        }
      });
      if (existing) {
        return {
          created: false,
          reference: {
            referenceId: existing.id,
            id: task.id,
            title: task.title,
            status: task.status,
            archived: task.archived,
            canRemove: true,
            createdAt: existing.createdAt
          }
        };
      }

      const actorName = await resolveActorName(tx, input.userId);
      const row = await tx.libraryResourceTask.create({
        data: {
          workspaceId: input.workspaceId,
          resourceId: input.resourceId,
          taskId: task.id,
          createdById: input.userId,
          createdByNameSnapshot: actorName
        }
      });

      await writeReferenceAudit(tx, {
        workspaceId: input.workspaceId,
        actorId: input.userId,
        actorName,
        action: "LIBRARY_REFERENCE_CREATED",
        kind: "task",
        referenceId: row.id,
        resourceId: resource.id,
        targetId: task.id
      });
      return {
        created: true,
        reference: {
          referenceId: row.id,
          id: task.id,
          title: task.title,
          status: task.status,
          archived: task.archived,
          canRemove: true,
          createdAt: row.createdAt
        }
      };
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const existing = await db.libraryResourceTask.findFirst({
      where: {
        workspaceId: input.workspaceId,
        resourceId: input.resourceId,
        taskId: input.targetId,
        removedAt: null
      },
      include: {
        task: { select: { id: true, title: true, status: true, archivedAt: true } }
      }
    });
    if (!existing) throw error;
    return {
      created: false,
      reference: {
        referenceId: existing.id,
        id: existing.task.id,
        title: existing.task.title,
        status: existing.task.status,
        archived: existing.task.archivedAt !== null,
        canRemove: true,
        createdAt: existing.createdAt
      }
    };
  }
}

export async function removeLibraryTaskReference(
  input: RemoveLibraryReferenceInput,
  db: PrismaClient = prisma
): Promise<LibraryReferenceRemovalResult> {
  return db.$transaction(async (tx) => {
    const resource = await resolveResource(tx, input, { requireActive: true });
    const task = await resolveTaskForReference(
      tx,
      { ...input, resourceRole: resource.role },
      { requireActive: true }
    );
    const existing = await tx.libraryResourceTask.findFirst({
      where: {
        workspaceId: input.workspaceId,
        resourceId: input.resourceId,
        taskId: task.id,
        removedAt: null
      }
    });
    if (!existing) return { removed: false };

    const actorName = await resolveActorName(tx, input.userId);
    const removed = await tx.libraryResourceTask.updateMany({
      where: { id: existing.id, removedAt: null },
      data: {
        removedAt: new Date(),
        removedById: input.userId,
        removedByNameSnapshot: actorName
      }
    });
    if (removed.count === 0) return { removed: false };

    await writeReferenceAudit(tx, {
      workspaceId: input.workspaceId,
      actorId: input.userId,
      actorName,
      action: "LIBRARY_REFERENCE_REMOVED",
      kind: "task",
      referenceId: existing.id,
      resourceId: resource.id,
      targetId: task.id
    });
    return { removed: true };
  });
}

export async function createLibraryProjectReference(
  input: CreateLibraryReferenceInput,
  db: PrismaClient = prisma
): Promise<LibraryReferenceMutationResult<LibraryReferenceProjectDto>> {
  try {
    return await db.$transaction(async (tx) => {
      const resource = await resolveResource(tx, input, { requireActive: true });
      // Project access is Workspace membership; the resolver already proved an
      // ACTIVE membership and the project is loaded with the same workspace id.
      const project = await resolveProjectForReference(
        tx,
        input,
        { requireActive: true }
      );

      const existing = await tx.libraryResourceProject.findFirst({
        where: {
          workspaceId: input.workspaceId,
          resourceId: input.resourceId,
          projectId: project.id,
          removedAt: null
        }
      });
      if (existing) {
        return {
          created: false,
          reference: {
            referenceId: existing.id,
            id: project.id,
            name: project.name,
            archived: project.archived,
            canRemove: true,
            createdAt: existing.createdAt
          }
        };
      }

      const actorName = await resolveActorName(tx, input.userId);
      const row = await tx.libraryResourceProject.create({
        data: {
          workspaceId: input.workspaceId,
          resourceId: input.resourceId,
          projectId: project.id,
          createdById: input.userId,
          createdByNameSnapshot: actorName
        }
      });

      await writeReferenceAudit(tx, {
        workspaceId: input.workspaceId,
        actorId: input.userId,
        actorName,
        action: "LIBRARY_REFERENCE_CREATED",
        kind: "project",
        referenceId: row.id,
        resourceId: resource.id,
        targetId: project.id
      });
      return {
        created: true,
        reference: {
          referenceId: row.id,
          id: project.id,
          name: project.name,
          archived: project.archived,
          canRemove: true,
          createdAt: row.createdAt
        }
      };
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const existing = await db.libraryResourceProject.findFirst({
      where: {
        workspaceId: input.workspaceId,
        resourceId: input.resourceId,
        projectId: input.targetId,
        removedAt: null
      },
      include: { project: { select: { id: true, name: true, archived: true } } }
    });
    if (!existing) throw error;
    return {
      created: false,
      reference: {
        referenceId: existing.id,
        id: existing.project.id,
        name: existing.project.name,
        archived: existing.project.archived,
        canRemove: true,
        createdAt: existing.createdAt
      }
    };
  }
}

export async function removeLibraryProjectReference(
  input: RemoveLibraryReferenceInput,
  db: PrismaClient = prisma
): Promise<LibraryReferenceRemovalResult> {
  return db.$transaction(async (tx) => {
    const resource = await resolveResource(tx, input, { requireActive: true });
    const project = await resolveProjectForReference(tx, input, { requireActive: true });
    const existing = await tx.libraryResourceProject.findFirst({
      where: {
        workspaceId: input.workspaceId,
        resourceId: input.resourceId,
        projectId: project.id,
        removedAt: null
      }
    });
    if (!existing) return { removed: false };

    const actorName = await resolveActorName(tx, input.userId);
    const removed = await tx.libraryResourceProject.updateMany({
      where: { id: existing.id, removedAt: null },
      data: {
        removedAt: new Date(),
        removedById: input.userId,
        removedByNameSnapshot: actorName
      }
    });
    if (removed.count === 0) return { removed: false };

    await writeReferenceAudit(tx, {
      workspaceId: input.workspaceId,
      actorId: input.userId,
      actorName,
      action: "LIBRARY_REFERENCE_REMOVED",
      kind: "project",
      referenceId: existing.id,
      resourceId: resource.id,
      targetId: project.id
    });
    return { removed: true };
  });
}

/**
 * Read-only Library-resource lists for the Task and Project pages.
 *
 * The resource relation applies the L1a-03 read predicate plus the L1a-05
 * WORKSPACE release gate, so inaccessible/PRIVATE/TASK rows and their counts
 * never reach these views. Archived resources are included with their state so
 * the UI can show the L1a-07 archived badge.
 */
async function listWorkspaceReferences(
  db: LibraryReferenceDb,
  input: {
    workspaceId: string;
    viewerId: string;
    kind: LibraryReferenceKind;
    limit: number;
  }
): Promise<WorkspaceLibraryReferenceGroup[]> {
  const access = await resolveLibraryWorkspaceAccess(
    input.viewerId,
    input.workspaceId,
    db
  );
  if (!access) {
    throw new LibraryReferenceError(404, "NOT_FOUND", LIBRARY_RESOURCE_NOT_FOUND_MESSAGE);
  }
  const resourceFilter = {
    is: {
      AND: [libraryResourceReadScopeWhere(input.viewerId), { accessScope: "WORKSPACE" as const }]
    }
  };

  if (input.kind === "task") {
    const rows = await db.libraryResourceTask.findMany({
      where: {
        workspaceId: input.workspaceId,
        removedAt: null,
        resource: resourceFilter,
        task: { archivedAt: null }
      },
      include: {
        task: { select: { id: true, title: true, archivedAt: true } },
        resource: { select: { id: true, paperId: true, title: true, state: true } }
      },
      orderBy: [{ taskId: "asc" }, { createdAt: "asc" }],
      take: input.limit
    });
    const groups = new Map<string, WorkspaceLibraryReferenceGroup>();
    for (const row of rows) {
      const group =
        groups.get(row.task.id) ??
        {
          id: row.task.id,
          label: row.task.title,
          archived: row.task.archivedAt !== null,
          resources: []
        };
      groups.set(row.task.id, group);
      group.resources.push({
        resourceId: row.resource.id,
        paperId: row.resource.paperId,
        title: row.resource.title,
        state: row.resource.state as "ACTIVE" | "ARCHIVED"
      });
    }
    return [...groups.values()];
  }

  const rows = await db.libraryResourceProject.findMany({
    where: {
      workspaceId: input.workspaceId,
      removedAt: null,
      resource: resourceFilter
    },
    include: {
      project: { select: { id: true, name: true, archived: true } },
      resource: { select: { id: true, paperId: true, title: true, state: true } }
    },
    orderBy: [{ projectId: "asc" }, { createdAt: "asc" }],
    take: input.limit
  });
  const groups = new Map<string, WorkspaceLibraryReferenceGroup>();
  for (const row of rows) {
    const group =
      groups.get(row.project.id) ??
      {
        id: row.project.id,
        label: row.project.name,
        archived: row.project.archived,
        resources: []
      };
    groups.set(row.project.id, group);
    group.resources.push({
      resourceId: row.resource.id,
      paperId: row.resource.paperId,
      title: row.resource.title,
      state: row.resource.state as "ACTIVE" | "ARCHIVED"
    });
  }
  return [...groups.values()];
}

export const WORKSPACE_REFERENCE_LIST_LIMIT = 200;

export function listWorkspaceTaskReferences(
  input: { workspaceId: string; viewerId: string; limit?: number },
  db: LibraryReferenceDb = prisma
): Promise<WorkspaceLibraryReferenceGroup[]> {
  return listWorkspaceReferences(db, {
    workspaceId: input.workspaceId,
    viewerId: input.viewerId,
    kind: "task",
    limit: Math.min(input.limit ?? WORKSPACE_REFERENCE_LIST_LIMIT, WORKSPACE_REFERENCE_LIST_LIMIT)
  });
}

export function listWorkspaceProjectReferences(
  input: { workspaceId: string; viewerId: string; limit?: number },
  db: LibraryReferenceDb = prisma
): Promise<WorkspaceLibraryReferenceGroup[]> {
  return listWorkspaceReferences(db, {
    workspaceId: input.workspaceId,
    viewerId: input.viewerId,
    kind: "project",
    limit: Math.min(input.limit ?? WORKSPACE_REFERENCE_LIST_LIMIT, WORKSPACE_REFERENCE_LIST_LIMIT)
  });
}
