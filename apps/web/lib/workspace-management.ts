import { prisma } from "@paper-viewer/db";
import type { AuditAction, Prisma, PrismaClient, Workspace, WorkspaceMembership, WorkspaceRole } from "@prisma/client";
import { buildAuditEventData } from "./audit";
import { recordResearchTaskActivity } from "./research-task-activity";

/**
 * P1/D-01, D-07 — workspace lifecycle and membership rules.
 *
 * All invariants are enforced inside a single transaction:
 *   - every non-deleted workspace has >= 1 ACTIVE OWNER;
 *   - ownership transfer is atomic (no zero-owner or double-owner gap);
 *   - removing a member never deletes their authored contributions.
 */

/** Minimal workspace identity needed by lifecycle rules (context.workspace). */
export type WorkspaceRef = Pick<Workspace, "id" | "name" | "status" | "deletedAt">;

export class WorkspaceRuleError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(code: string, message: string, status = 403) {
    super(message);
    this.name = "WorkspaceRuleError";
    this.code = code;
    this.status = status;
  }
}

type Actor = { id: string; name: string | null };

async function writeAudit(
  tx: Prisma.TransactionClient,
  params: {
    workspaceId: string | null;
    workspaceName: string;
    actor: Actor;
    action: AuditAction;
    targetType: string;
    targetId?: string | null;
    metadata?: unknown;
  }
): Promise<void> {
  await tx.auditEvent.create({
    data: buildAuditEventData({
      workspaceId: params.workspaceId,
      workspaceName: params.workspaceName,
      actor: params.actor,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId,
      metadata: params.metadata,
      subsystem: "AUTHORIZATION"
    })
  });
}

async function writeActivity(
  tx: Prisma.TransactionClient,
  params: {
    workspaceId: string;
    actorId: string;
    actorName: string | null;
    type: "WORKSPACE_CREATED" | "MEMBER_INVITED" | "MEMBER_JOINED" | "MEMBER_REMOVED" | "OWNERSHIP_TRANSFERRED";
    resourceType: string;
    resourceId: string;
  }
): Promise<void> {
  await tx.activity.create({
    data: {
      workspaceId: params.workspaceId,
      actorId: params.actorId,
      actorNameSnapshot: (params.actorName?.trim() || params.actorId).slice(0, 200),
      type: params.type,
      resourceType: params.resourceType.slice(0, 100),
      resourceId: params.resourceId.slice(0, 200)
    }
  });
}

export async function listWorkspacesForUser(userId: string) {
  const memberships = await prisma.workspaceMembership.findMany({
    where: { userId, status: "ACTIVE", workspace: { deletedAt: null, status: "ACTIVE" } },
    include: { workspace: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }]
  });
  return memberships.map((membership) => ({
    id: membership.workspace.id,
    name: membership.workspace.name,
    slug: membership.workspace.slug,
    status: membership.workspace.status,
    role: membership.role,
    isDefault: false
  }));
}

export async function countOwnedWorkspacesForUser(userId: string): Promise<number> {
  return prisma.workspaceMembership.count({
    where: { userId, role: "owner", status: "ACTIVE", workspace: { deletedAt: null } }
  });
}

/** Any authenticated user may create a workspace; no pre-existing membership is required. */
export async function createWorkspaceForUser(params: {
  actor: Actor;
  name: string;
  slug?: string | undefined;
}): Promise<{ workspace: Workspace; membership: WorkspaceMembership }> {
  const trimmed = params.name.trim();
  if (!trimmed || trimmed.length > 200) {
    throw new WorkspaceRuleError("INVALID_NAME", "Workspace name must be 1-200 characters", 400);
  }
  return prisma.$transaction(async (tx) => {
    const workspace = await tx.workspace.create({
      data: {
        name: trimmed,
        ...(params.slug ? { slug: params.slug } : {}),
        createdById: params.actor.id
      }
    });
    const membership = await tx.workspaceMembership.create({
      data: {
        workspaceId: workspace.id,
        userId: params.actor.id,
        role: "owner",
        status: "ACTIVE"
      }
    });
    await writeAudit(tx, {
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      actor: params.actor,
      action: "WORKSPACE_CREATED",
      targetType: "Workspace",
      targetId: workspace.id
    });
    await writeActivity(tx, {
      workspaceId: workspace.id,
      actorId: params.actor.id,
      actorName: params.actor.name,
      type: "WORKSPACE_CREATED",
      resourceType: "Workspace",
      resourceId: workspace.id
    });
    return { workspace, membership };
  });
}

async function countActiveOwners(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  excludeUserId?: string
): Promise<number> {
  return tx.workspaceMembership.count({
    where: {
      workspaceId,
      role: "owner",
      status: "ACTIVE",
      ...(excludeUserId ? { userId: { not: excludeUserId } } : {})
    }
  });
}

export async function changeMemberRole(params: {
  workspace: WorkspaceRef;
  actor: Actor;
  targetUserId: string;
  role: Extract<WorkspaceRole, "admin" | "member">;
}): Promise<WorkspaceMembership> {
  return prisma.$transaction(async (tx) => {
    const target = await tx.workspaceMembership.findUnique({
      where: {
        workspaceId_userId: { workspaceId: params.workspace.id, userId: params.targetUserId }
      }
    });
    if (!target || target.status !== "ACTIVE") {
      throw new WorkspaceRuleError("MEMBER_NOT_FOUND", "Member not found", 404);
    }
    // Demoting the last active OWNER is forbidden (D-01a).
    if (target.role === "owner" && (await countActiveOwners(tx, params.workspace.id)) <= 1) {
      throw new WorkspaceRuleError("LAST_OWNER", "The last active owner cannot be demoted");
    }
    const updated = await tx.workspaceMembership.update({
      where: { id: target.id },
      data: { role: params.role }
    });
    await writeAudit(tx, {
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.name,
      actor: params.actor,
      action: "MEMBER_ROLE_CHANGED",
      targetType: "User",
      targetId: params.targetUserId,
      metadata: { fromRole: target.role, toRole: params.role }
    });
    return updated;
  });
}

/** Atomic OWNER swap (D-01b): target becomes OWNER, transferor becomes ADMIN. */
export async function transferOwnership(params: {
  workspace: WorkspaceRef;
  actor: Actor;
  targetUserId: string;
}): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const target = await tx.workspaceMembership.findUnique({
      where: {
        workspaceId_userId: { workspaceId: params.workspace.id, userId: params.targetUserId }
      }
    });
    if (!target || target.status !== "ACTIVE") {
      throw new WorkspaceRuleError("MEMBER_NOT_FOUND", "Member not found", 404);
    }
    if (target.role === "owner") {
      throw new WorkspaceRuleError("ALREADY_OWNER", "Target is already an owner", 400);
    }
    const actorMembership = await tx.workspaceMembership.findUnique({
      where: {
        workspaceId_userId: { workspaceId: params.workspace.id, userId: params.actor.id }
      }
    });
    if (!actorMembership || actorMembership.role !== "owner" || actorMembership.status !== "ACTIVE") {
      throw new WorkspaceRuleError("NOT_OWNER", "Only an owner may transfer ownership");
    }
    await tx.workspaceMembership.update({ where: { id: actorMembership.id }, data: { role: "admin" } });
    await tx.workspaceMembership.update({ where: { id: target.id }, data: { role: "owner" } });
    await writeAudit(tx, {
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.name,
      actor: params.actor,
      action: "OWNERSHIP_TRANSFERRED",
      targetType: "User",
      targetId: params.targetUserId,
      metadata: { fromRole: "owner", toRole: "owner" }
    });
    await writeActivity(tx, {
      workspaceId: params.workspace.id,
      actorId: params.actor.id,
      actorName: params.actor.name,
      type: "OWNERSHIP_TRANSFERRED",
      resourceType: "WorkspaceMembership",
      resourceId: params.targetUserId
    });
  });
}

/** Removing a membership never deletes the user's authored content. */
export async function removeMember(
  params: {
    workspace: WorkspaceRef;
    actor: Actor;
    targetUserId: string;
  },
  db: PrismaClient = prisma
): Promise<void> {
  await db.$transaction(async (tx) => {
    const target = await tx.workspaceMembership.findUnique({
      where: {
        workspaceId_userId: { workspaceId: params.workspace.id, userId: params.targetUserId }
      }
    });
    if (!target) {
      throw new WorkspaceRuleError("MEMBER_NOT_FOUND", "Member not found", 404);
    }
    if (target.role === "owner" && target.status === "ACTIVE" && (await countActiveOwners(tx, params.workspace.id)) <= 1) {
      throw new WorkspaceRuleError("LAST_OWNER", "The last active owner cannot be removed");
    }

    // P4-T05: record assignment closure explicitly. The DB trigger closes the
    // rows, but only the application knows the removing actor.
    const activeAssignments = await tx.taskAssignment.findMany({
      where: {
        workspaceId: params.workspace.id,
        assigneeMembershipId: target.id,
        removedAt: null
      },
      select: { taskId: true, assigneeId: true }
    });

    await tx.workspaceMembership.delete({ where: { id: target.id } });
    for (const assignment of activeAssignments) {
      await recordResearchTaskActivity(tx, {
        workspaceId: params.workspace.id,
        actor: params.actor,
        type: "RESEARCH_TASK_UNASSIGNED",
        taskId: assignment.taskId,
        metadata: {
          ...(assignment.assigneeId ? { assigneeId: assignment.assigneeId } : {}),
          reason: "member_removed"
        }
      });
    }
    await writeAudit(tx, {
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.name,
      actor: params.actor,
      action: "MEMBER_REMOVED",
      targetType: "User",
      targetId: params.targetUserId
    });
    await writeActivity(tx, {
      workspaceId: params.workspace.id,
      actorId: params.actor.id,
      actorName: params.actor.name,
      type: "MEMBER_REMOVED",
      resourceType: "User",
      resourceId: params.targetUserId
    });
  });
}

export async function leaveWorkspace(
  params: {
    workspace: WorkspaceRef;
    actor: Actor;
  },
  db: PrismaClient = prisma
): Promise<void> {
  await removeMember(
    { workspace: params.workspace, actor: params.actor, targetUserId: params.actor.id },
    db
  );
}

export async function setWorkspaceStatus(params: {
  workspace: WorkspaceRef;
  actor: Actor;
  status: "ACTIVE" | "ARCHIVED";
}): Promise<WorkspaceRef> {
  if (params.status === "ACTIVE" && params.workspace.status === "ACTIVE") {
    return params.workspace;
  }
  if (params.status === "ARCHIVED" && (await countActiveOwners(prisma, params.workspace.id)) < 1) {
    throw new WorkspaceRuleError("NO_ACTIVE_OWNER", "Workspace has no active owner");
  }
  return prisma.$transaction(async (tx) => {
    const updated = await tx.workspace.update({
      where: { id: params.workspace.id },
      data: { status: params.status }
    });
    await writeAudit(tx, {
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.name,
      actor: params.actor,
      action: params.status === "ARCHIVED" ? "WORKSPACE_ARCHIVED" : "WORKSPACE_UNARCHIVED",
      targetType: "Workspace",
      targetId: params.workspace.id
    });
    return updated;
  });
}

export async function renameWorkspace(params: {
  workspace: WorkspaceRef;
  actor: Actor;
  name: string;
}): Promise<WorkspaceRef> {
  const trimmed = params.name.trim();
  if (!trimmed || trimmed.length > 200) {
    throw new WorkspaceRuleError("INVALID_NAME", "Workspace name must be 1-200 characters", 400);
  }
  return prisma.$transaction(async (tx) => {
    const updated = await tx.workspace.update({
      where: { id: params.workspace.id },
      data: { name: trimmed }
    });
    await writeAudit(tx, {
      workspaceId: params.workspace.id,
      workspaceName: trimmed,
      actor: params.actor,
      action: "WORKSPACE_UPDATED",
      targetType: "Workspace",
      targetId: params.workspace.id
    });
    return updated;
  });
}

export async function softDeleteWorkspace(params: {
  workspace: WorkspaceRef;
  actor: Actor;
  confirmation: string;
}): Promise<void> {
  if (params.confirmation !== params.workspace.name) {
    throw new WorkspaceRuleError("CONFIRMATION_MISMATCH", "Workspace name confirmation required", 400);
  }
  await prisma.$transaction(async (tx) => {
    await tx.workspace.update({
      where: { id: params.workspace.id },
      data: { deletedAt: new Date() }
    });
    await writeAudit(tx, {
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.name,
      actor: params.actor,
      action: "WORKSPACE_DELETED",
      targetType: "Workspace",
      targetId: params.workspace.id
    });
  });
}

export async function restoreWorkspace(params: {
  workspace: WorkspaceRef;
  actor: Actor;
}): Promise<WorkspaceRef> {
  return prisma.$transaction(async (tx) => {
    const restored = await tx.workspace.update({
      where: { id: params.workspace.id },
      data: { deletedAt: null }
    });
    await writeAudit(tx, {
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.name,
      actor: params.actor,
      action: "WORKSPACE_RESTORED",
      targetType: "Workspace",
      targetId: params.workspace.id
    });
    return restored;
  });
}
