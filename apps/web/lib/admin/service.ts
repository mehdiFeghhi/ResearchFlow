import { prisma } from "@paper-viewer/db";
import { AuditAction, AuditOutcome, type EmailDeliveryKind, type Prisma } from "@prisma/client";
import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import { PROVIDER_CATALOG, isProviderKind } from "@paper-viewer/core/providers";
import { recordAuditInTransaction } from "@/lib/audit";
import { getAuditSpoolBacklog } from "@/lib/logging/audit-spool";
import { getLogSinkStatus } from "@/lib/logging/sink";
import { queryOperationalLogs, type LogQuery } from "@/lib/logging/query";
import { sanitizeLogRecord } from "@/lib/logging/tail";
import type { LogRecord } from "@/lib/logging/types";
import { createInvitation } from "@/lib/invitations";
import { configuredEmailProvider, sendTrackedEmail } from "@/lib/email";
import { renderInvitationEmail } from "@/lib/email-templates";
import { getEnv } from "@/lib/env";
import { getUsageDashboard } from "@/lib/usage/service";

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

const AUDIT_ACTIONS = new Set<string>(Object.values(AuditAction));
const AUDIT_OUTCOMES = new Set<string>(Object.values(AuditOutcome));

export function isAuditAction(value: unknown): value is AuditAction {
  return typeof value === "string" && AUDIT_ACTIONS.has(value);
}

export function isAuditOutcome(value: unknown): value is AuditOutcome {
  return typeof value === "string" && AUDIT_OUTCOMES.has(value);
}

export function clampPage(value: number | undefined, fallback = 1): number {
  return Number.isInteger(value) && (value ?? 0) > 0 ? (value as number) : fallback;
}

export function clampPageSize(value: number | undefined): number {
  if (!Number.isInteger(value) || (value ?? 0) <= 0) return DEFAULT_PAGE_SIZE;
  return Math.min(value as number, MAX_PAGE_SIZE);
}

export async function getAdminOverview() {
  const now = new Date();
  const [
    totalUsers,
    verifiedUsers,
    unverifiedUsers,
    suspendedUsers,
    platformAdmins,
    totalWorkspaces,
    activeWorkspaces,
    archivedWorkspaces,
    pendingInvitations,
    activeAgentRuns,
    failedAgentRuns,
    backgroundGroups,
    emailGroups,
    recentWorkspaces,
    recentAudit,
    providerGroups
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { emailVerifiedAt: { not: null } } }),
    prisma.user.count({ where: { emailVerifiedAt: null } }),
    prisma.user.count({ where: { disabledAt: { not: null } } }),
    prisma.user.count({ where: { platformRole: "PLATFORM_ADMIN" } }),
    prisma.workspace.count({ where: { deletedAt: null } }),
    prisma.workspace.count({ where: { deletedAt: null, status: "ACTIVE" } }),
    prisma.workspace.count({ where: { deletedAt: null, status: "ARCHIVED" } }),
    prisma.invitation.count({ where: { acceptedAt: null, revokedAt: null, expiresAt: { gt: now } } }),
    prisma.agentRun.count({ where: { status: "RUNNING" } }),
    prisma.agentRun.count({ where: { status: "FAILED" } }),
    prisma.backgroundTask.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.emailDelivery.groupBy({ by: ["kind", "status"], _count: { _all: true } }),
    prisma.workspace.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: "desc" },
      take: 8,
      select: { id: true, name: true, status: true, createdAt: true, createdBy: { select: { name: true, email: true } } }
    }),
    prisma.auditEvent.findMany({
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { id: true, workspaceName: true, actorName: true, action: true, outcome: true, createdAt: true, targetType: true }
    }),
    prisma.providerConnection.groupBy({ by: ["status"], where: { revokedAt: null }, _count: { _all: true } })
  ]);
  const background: Record<string, number> = {};
  for (const group of backgroundGroups) background[group.status] = group._count._all;
  const emailDeliveries = emailGroups.map((group) => ({
    kind: group.kind as EmailDeliveryKind,
    status: group.status,
    count: group._count._all
  }));
  const providers: Record<string, number> = {};
  for (const group of providerGroups) providers[group.status] = group._count._all;
  return {
    generatedAt: now.toISOString(),
    users: { total: totalUsers, verified: verifiedUsers, unverified: unverifiedUsers, suspended: suspendedUsers, platformAdmins },
    workspaces: { total: totalWorkspaces, active: activeWorkspaces, archived: archivedWorkspaces },
    invitations: { pending: pendingInvitations },
    agent: { activeRuns: activeAgentRuns, failedRuns: failedAgentRuns },
    backgroundTasks: background,
    emailDeliveries,
    providers,
    recentWorkspaces: recentWorkspaces.map((row) => ({
      id: row.id,
      name: row.name,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
      createdBy: row.createdBy?.name ?? row.createdBy?.email ?? null
    })),
    recentAudit: recentAudit.map((row) => ({
      id: row.id,
      workspaceName: row.workspaceName,
      actorName: row.actorName,
      action: row.action,
      outcome: row.outcome,
      targetType: row.targetType,
      createdAt: row.createdAt.toISOString()
    }))
  };
}

export async function listAdminUsers(input: {
  query?: string;
  status?: string;
  verification?: string;
  page?: number;
  pageSize?: number;
}) {
  const page = clampPage(input.page);
  const pageSize = clampPageSize(input.pageSize);
  const query = input.query?.trim().slice(0, 120);
  const where: Prisma.UserWhereInput = {
    ...(query
      ? { OR: [{ email: { contains: query, mode: "insensitive" } }, { name: { contains: query, mode: "insensitive" } }] }
      : {}),
    ...(input.status === "active" ? { disabledAt: null } : input.status === "suspended" ? { disabledAt: { not: null } } : {}),
    ...(input.verification === "verified"
      ? { emailVerifiedAt: { not: null } }
      : input.verification === "unverified"
        ? { emailVerifiedAt: null }
        : {})
  };
  const total = await prisma.user.count({ where });
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const rows = await prisma.user.findMany({
    where,
    orderBy: { createdAt: "desc" },
    skip: (safePage - 1) * pageSize,
    take: pageSize,
    select: {
      id: true,
      email: true,
      name: true,
      platformRole: true,
      disabledAt: true,
      emailVerifiedAt: true,
      createdAt: true,
      preferredLocale: true,
      _count: { select: { memberships: { where: { status: "ACTIVE", workspace: { deletedAt: null } } }, sessions: { where: { revokedAt: null, expiresAt: { gt: new Date() } } } } }
    }
  });
  return {
    users: rows.map((row) => ({
      id: row.id,
      email: row.email,
      name: row.name,
      platformRole: row.platformRole,
      disabledAt: row.disabledAt?.toISOString() ?? null,
      emailVerifiedAt: row.emailVerifiedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      preferredLocale: row.preferredLocale,
      activeWorkspaces: row._count.memberships,
      activeSessions: row._count.sessions
    })),
    total,
    page: safePage,
    pageSize,
    totalPages
  };
}

export async function getAdminUserDetail(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      bio: true,
      avatarUrl: true,
      preferredLocale: true,
      timezone: true,
      platformRole: true,
      disabledAt: true,
      emailVerifiedAt: true,
      createdAt: true,
      updatedAt: true,
      inferencePolicy: true
    }
  });
  if (!user) return null;
  const [memberships, invitations, deliveries, audit, lastSession] = await Promise.all([
    prisma.workspaceMembership.findMany({
      where: { userId },
      include: { workspace: { select: { id: true, name: true, status: true, deletedAt: true } } },
      orderBy: { createdAt: "asc" }
    }),
    prisma.invitation.findMany({
      where: { email: user.email.toLowerCase() },
      include: { workspace: { select: { id: true, name: true } } },
      orderBy: { createdAt: "desc" },
      take: 30
    }),
    prisma.emailDelivery.findMany({
      where: { OR: [{ recipientUserId: userId }, { recipientEmail: user.email.toLowerCase() }] },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: { id: true, kind: true, status: true, provider: true, subject: true, createdAt: true, sentAt: true, errorCode: true, invitationId: true }
    }),
    prisma.auditEvent.findMany({
      where: {
        OR: [
          { actorId: userId },
          { targetType: "User", targetId: userId },
          { targetType: "User", targetId: user.email }
        ]
      },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, workspaceName: true, actorName: true, action: true, outcome: true, targetType: true, metadata: true, createdAt: true }
    }),
    prisma.session.findFirst({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastSeenAt: "desc" },
      select: { lastSeenAt: true, createdAt: true }
    })
  ]);
  return {
    user: {
      ...user,
      disabledAt: user.disabledAt?.toISOString() ?? null,
      emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString()
    },
    lastActiveAt: lastSession?.lastSeenAt.toISOString() ?? null,
    memberships: memberships.map((row) => ({
      id: row.id,
      workspaceId: row.workspaceId,
      workspaceName: row.workspace.name,
      workspaceStatus: row.workspace.status,
      workspaceDeleted: row.workspace.deletedAt !== null,
      role: row.role,
      status: row.status,
      joinedAt: row.createdAt.toISOString()
    })),
    invitations: invitations.map((row) => ({
      id: row.id,
      workspaceName: row.workspace.name,
      role: row.role,
      acceptedAt: row.acceptedAt?.toISOString() ?? null,
      revokedAt: row.revokedAt?.toISOString() ?? null,
      expiresAt: row.expiresAt.toISOString(),
      createdAt: row.createdAt.toISOString()
    })),
    deliveries: deliveries.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      sentAt: row.sentAt?.toISOString() ?? null
    })),
    audit: audit.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }))
  };
}

export async function setUserSuspended(input: {
  actor: { id: string; name: string | null };
  targetUserId: string;
  suspended: boolean;
  reason?: string;
}) {
  const action = input.suspended ? ("USER_SUSPENDED" as const) : ("USER_REACTIVATED" as const);
  return prisma.$transaction(async (tx) => {
    // Serialize platform account mutations so last-admin checks, state
    // transitions and audit ordering cannot race across administrators.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('researchflow:platform-admin-account-mutations'))`;
    const target = await tx.user.findUnique({
      where: { id: input.targetUserId },
      select: { id: true, email: true, name: true, disabledAt: true, platformRole: true }
    });
    if (!target) return { ok: false as const, status: 404, error: "User not found" };
    if (target.id === input.actor.id && input.suspended) {
      await recordAuditInTransaction(tx, {
        workspaceId: null,
        workspaceName: "ResearchFlow Platform",
        actor: input.actor,
        action,
        targetType: "User",
        targetId: target.id,
        outcome: "DENIED",
        errorCode: "SELF_SUSPEND",
        subsystem: "PLATFORM_ADMINISTRATION"
      });
      return { ok: false as const, status: 400, error: "You cannot suspend your own platform administrator account" };
    }
    if (input.suspended && target.platformRole === "PLATFORM_ADMIN") {
      const otherAdmins = await tx.user.count({
        where: { platformRole: "PLATFORM_ADMIN", disabledAt: null, id: { not: target.id } }
      });
      if (otherAdmins === 0) {
        await recordAuditInTransaction(tx, {
          workspaceId: null,
          workspaceName: "ResearchFlow Platform",
          actor: input.actor,
          action,
          targetType: "User",
          targetId: target.id,
          outcome: "DENIED",
          errorCode: "LAST_PLATFORM_ADMIN",
          subsystem: "PLATFORM_ADMINISTRATION"
        });
        return { ok: false as const, status: 400, error: "The last active platform administrator cannot be suspended" };
      }
    }
    // Idempotent repeated/concurrent requests must not emit duplicate or
    // misleading audit events for a state that was already in effect.
    if (input.suspended ? target.disabledAt !== null : target.disabledAt === null) {
      return { ok: true as const, userId: target.id, suspended: input.suspended };
    }
    const now = new Date();
    await tx.user.update({
      where: { id: target.id },
      data: { disabledAt: input.suspended ? now : null }
    });
    if (input.suspended) {
      await tx.session.updateMany({
        where: { userId: target.id, revokedAt: null },
        data: { revokedAt: now, revokedReason: "platform-admin-suspension" }
      });
    }
    await recordAuditInTransaction(tx, {
      workspaceId: null,
      workspaceName: "ResearchFlow Platform",
      actor: input.actor,
      action,
      targetType: "User",
      targetId: target.id,
      ...(input.reason ? { metadata: { reason: input.reason.slice(0, 200) } } : {}),
      outcome: "SUCCESS",
      subsystem: "PLATFORM_ADMINISTRATION"
    });
    return { ok: true as const, userId: target.id, suspended: input.suspended };
  });
}

export async function revokeUserSessions(input: {
  actor: { id: string; name: string | null };
  targetUserId: string;
}) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('researchflow:platform-admin-account-mutations'))`;
    const target = await tx.user.findUnique({
      where: { id: input.targetUserId },
      select: { id: true, email: true, name: true, disabledAt: true }
    });
    if (!target) return { ok: false as const, status: 404, error: "User not found" };
    if (target.id === input.actor.id) {
      await recordAuditInTransaction(tx, {
        workspaceId: null,
        workspaceName: "ResearchFlow Platform",
        actor: input.actor,
        action: "USER_SESSIONS_REVOKED",
        targetType: "User",
        targetId: target.id,
        outcome: "DENIED",
        errorCode: "SELF_SESSION_REVOCATION",
        subsystem: "PLATFORM_ADMINISTRATION"
      });
      return {
        ok: false as const,
        status: 400,
        error: "Use Sign out to end your own session"
      };
    }
    const now = new Date();
    const result = await tx.session.updateMany({
      where: { userId: target.id, revokedAt: null },
      data: { revokedAt: now, revokedReason: "platform-admin-revocation" }
    });
    await recordAuditInTransaction(tx, {
      workspaceId: null,
      workspaceName: "ResearchFlow Platform",
      actor: input.actor,
      action: "USER_SESSIONS_REVOKED",
      targetType: "User",
      targetId: target.id,
      metadata: { revokedCount: result.count },
      outcome: "SUCCESS",
      subsystem: "PLATFORM_ADMINISTRATION"
    });
    return { ok: true as const, userId: target.id, revokedCount: result.count };
  });
}

export type AdminInvitationRow = Awaited<ReturnType<typeof listAdminInvitations>>["invitations"][number];

function invitationState(row: { acceptedAt: Date | null; revokedAt: Date | null; expiresAt: Date }): "accepted" | "revoked" | "expired" | "pending" {
  if (row.acceptedAt) return "accepted";
  if (row.revokedAt) return "revoked";
  if (row.expiresAt.getTime() <= Date.now()) return "expired";
  return "pending";
}

export async function listAdminInvitations(input: {
  query?: string;
  state?: string;
  page?: number;
  pageSize?: number;
}) {
  const page = clampPage(input.page);
  const pageSize = clampPageSize(input.pageSize);
  const query = input.query?.trim().slice(0, 120);
  const now = new Date();
  const where: Prisma.InvitationWhereInput = {
    ...(query
      ? {
          OR: [
            { email: { contains: query, mode: "insensitive" } },
            { workspace: { name: { contains: query, mode: "insensitive" } } }
          ]
        }
      : {}),
    ...(input.state === "accepted" ? { acceptedAt: { not: null } } : {}),
    ...(input.state === "revoked" ? { revokedAt: { not: null }, acceptedAt: null } : {}),
    ...(input.state === "expired" ? { acceptedAt: null, revokedAt: null, expiresAt: { lte: now } } : {}),
    ...(input.state === "pending" ? { acceptedAt: null, revokedAt: null, expiresAt: { gt: now } } : {})
  };
  const total = await prisma.invitation.count({ where });
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const rows = await prisma.invitation.findMany({
    where,
    orderBy: { createdAt: "desc" },
    skip: (safePage - 1) * pageSize,
    take: pageSize,
    include: {
      workspace: { select: { id: true, name: true, status: true, deletedAt: true } },
      invitedBy: { select: { name: true, email: true } }
    }
  });
  const ids = rows.map((row) => row.id);
  const deliveries = ids.length > 0
    ? await prisma.emailDelivery.findMany({
        where: { invitationId: { in: ids } },
        orderBy: { createdAt: "desc" },
        select: { id: true, invitationId: true, status: true, provider: true, createdAt: true, sentAt: true, errorCode: true }
      })
    : [];
  const latestDelivery = new Map<string, (typeof deliveries)[number]>();
  for (const delivery of deliveries) {
    if (delivery.invitationId && !latestDelivery.has(delivery.invitationId)) latestDelivery.set(delivery.invitationId, delivery);
  }
  return {
    invitations: rows.map((row) => {
      const delivery = latestDelivery.get(row.id);
      const state = invitationState(row);
      return {
        id: row.id,
        email: row.email,
        role: row.role,
        workspaceId: row.workspaceId,
        workspaceName: row.workspace.name,
        workspaceStatus: row.workspace.status,
        workspaceDeleted: row.workspace.deletedAt !== null,
        invitedBy: row.invitedBy?.name ?? row.invitedBy?.email ?? "Platform administrator",
        createdAt: row.createdAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
        acceptedAt: row.acceptedAt?.toISOString() ?? null,
        revokedAt: row.revokedAt?.toISOString() ?? null,
        state,
        delivery: delivery
          ? {
              id: delivery.id,
              status: delivery.status,
              provider: delivery.provider,
              createdAt: delivery.createdAt.toISOString(),
              sentAt: delivery.sentAt?.toISOString() ?? null,
              errorCode: delivery.errorCode
            }
          : null
      };
    }),
    total,
    page: safePage,
    pageSize,
    totalPages
  };
}

export async function createAdminInvitation(input: {
  actor: { id: string; name: string | null };
  workspaceId: string;
  email: string;
  role: "admin" | "member";
}) {
  const workspace = await prisma.workspace.findUnique({ where: { id: input.workspaceId } });
  if (!workspace || workspace.deletedAt !== null) {
    return { ok: false as const, status: 404, error: "Workspace not found" };
  }
  if (workspace.status !== "ACTIVE") {
    return { ok: false as const, status: 400, error: "Cannot invite into an archived workspace" };
  }
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false as const, status: 400, error: "Invalid email address" };
  }
  const created = await createInvitation(
    {
      workspace,
      actor: input.actor,
      email,
      role: input.role
    },
    {
      platformAudit: {
        actor: input.actor,
        metadata: { workspaceId: workspace.id, role: input.role }
      }
    }
  );
  const actionUrl = `${getEnv().APP_URL.replace(/\/+$/, "")}/invite/${created.token}`;
  const template = renderInvitationEmail({
    locale: "en",
    workspaceName: workspace.name,
    inviterName: input.actor.name ?? "ResearchFlow Platform",
    role: input.role,
    actionUrl
  });
  const delivery = await sendTrackedEmail({
    kind: "INVITATION",
    to: email,
    workspaceId: workspace.id,
    invitationId: created.id,
    locale: "en",
    subject: template.subject,
    html: template.html,
    text: template.text
  });
  return {
    ok: true as const,
    invitation: {
      id: created.id,
      email,
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      role: input.role,
      deliveryStatus: delivery.status
    }
  };
}

export async function revokeAdminInvitation(input: {
  actor: { id: string; name: string | null };
  invitationId: string;
}) {
  return prisma.$transaction(async (tx) => {
    const invitation = await tx.invitation.findUnique({
      where: { id: input.invitationId },
      include: { workspace: { select: { name: true } } }
    });
    if (!invitation) return { ok: false as const, status: 404, error: "Invitation not found" };
    if (invitation.acceptedAt) return { ok: false as const, status: 409, error: "Accepted invitations cannot be revoked" };
    if (invitation.revokedAt) return { ok: true as const, id: invitation.id };
    const now = new Date();
    const updated = await tx.invitation.updateMany({
      where: { id: invitation.id, acceptedAt: null, revokedAt: null },
      data: { revokedAt: now }
    });
    if (updated.count === 0) {
      const latest = await tx.invitation.findUnique({
        where: { id: invitation.id },
        select: { acceptedAt: true, revokedAt: true }
      });
      if (latest?.acceptedAt) return { ok: false as const, status: 409, error: "Accepted invitations cannot be revoked" };
      return { ok: true as const, id: invitation.id };
    }
    await recordAuditInTransaction(tx, {
      workspaceId: null,
      workspaceName: "ResearchFlow Platform",
      actor: input.actor,
      action: "PLATFORM_INVITATION_REVOKED",
      targetType: "Invitation",
      targetId: invitation.id,
      metadata: { workspaceId: invitation.workspaceId },
      outcome: "SUCCESS",
      subsystem: "PLATFORM_ADMINISTRATION"
    });
    return { ok: true as const, id: invitation.id };
  });
}

/**
 * Re-issue a pending or expired invitation. Only a token hash is stored, so a
 * resend necessarily issues a fresh token and revokes the previous link; the
 * new invitation row keeps the original address, role and Workspace.
 */
export async function resendAdminInvitation(input: {
  actor: { id: string; name: string | null };
  invitationId: string;
}) {
  const invitation = await prisma.invitation.findUnique({
    where: { id: input.invitationId },
    include: { workspace: { select: { id: true, name: true, status: true, deletedAt: true } } }
  });
  if (!invitation) return { ok: false as const, status: 404, error: "Invitation not found" };
  if (invitation.acceptedAt) {
    return { ok: false as const, status: 409, error: "Accepted invitations cannot be resent" };
  }
  if (invitation.revokedAt) {
    return {
      ok: false as const,
      status: 409,
      error: "Revoked invitations cannot be resent; create a new invitation instead"
    };
  }
  if (!invitation.workspace || invitation.workspace.deletedAt !== null) {
    return { ok: false as const, status: 404, error: "Workspace not found" };
  }
  if (invitation.workspace.status !== "ACTIVE") {
    return { ok: false as const, status: 400, error: "Cannot invite into an archived workspace" };
  }
  if (invitation.role !== "admin" && invitation.role !== "member") {
    return { ok: false as const, status: 400, error: "Invalid invitation role" };
  }
  const created = await createInvitation(
    {
      workspace: invitation.workspace,
      actor: input.actor,
      email: invitation.email,
      role: invitation.role
    },
    {
      platformAudit: {
        actor: input.actor,
        metadata: {
          workspaceId: invitation.workspace.id,
          role: invitation.role,
          resentFrom: invitation.id
        }
      }
    }
  );
  const actionUrl = `${getEnv().APP_URL.replace(/\/+$/, "")}/invite/${created.token}`;
  const template = renderInvitationEmail({
    locale: "en",
    workspaceName: invitation.workspace.name,
    inviterName: input.actor.name ?? "ResearchFlow Platform",
    role: invitation.role,
    actionUrl
  });
  const delivery = await sendTrackedEmail({
    kind: "INVITATION",
    to: created.email,
    workspaceId: invitation.workspace.id,
    invitationId: created.id,
    locale: "en",
    subject: template.subject,
    html: template.html,
    text: template.text
  });
  return {
    ok: true as const,
    invitation: {
      id: created.id,
      email: created.email,
      workspaceId: invitation.workspace.id,
      workspaceName: invitation.workspace.name,
      role: invitation.role,
      deliveryStatus: delivery.status
    }
  };
}

export async function listAdminWorkspaces(input: { query?: string; status?: string; page?: number; pageSize?: number }) {
  const page = clampPage(input.page);
  const pageSize = clampPageSize(input.pageSize);
  const query = input.query?.trim().slice(0, 120);
  const where: Prisma.WorkspaceWhereInput = {
    deletedAt: null,
    ...(query ? { name: { contains: query, mode: "insensitive" } } : {}),
    ...(input.status === "ACTIVE" || input.status === "ARCHIVED" ? { status: input.status } : {})
  };
  const total = await prisma.workspace.count({ where });
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const rows = await prisma.workspace.findMany({
    where,
    orderBy: { createdAt: "desc" },
    skip: (safePage - 1) * pageSize,
    take: pageSize,
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
      createdAt: true,
      createdBy: { select: { name: true, email: true } },
      _count: { select: { memberships: { where: { status: "ACTIVE" } }, projects: true, journeys: true, researchTasks: true } }
    }
  });
  return {
    workspaces: rows.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
      createdBy: row.createdBy?.name ?? row.createdBy?.email ?? null,
      members: row._count.memberships,
      projects: row._count.projects,
      journeys: row._count.journeys,
      tasks: row._count.researchTasks
    })),
    total,
    page: safePage,
    pageSize,
    totalPages
  };
}

export async function getAdminWorkspaceDetail(workspaceId: string) {
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
      deletedAt: true,
      createdAt: true,
      updatedAt: true,
      createdBy: { select: { id: true, name: true, email: true } }
    }
  });
  if (!workspace || workspace.deletedAt !== null) return null;
  const [
    activeMembers,
    memberships,
    projects,
    tasks,
    journeys,
    websites,
    libraryResources,
    audit
  ] = await Promise.all([
    prisma.workspaceMembership.count({ where: { workspaceId, status: "ACTIVE" } }),
    prisma.workspaceMembership.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "asc" },
      take: 200,
      include: { user: { select: { id: true, name: true, email: true } } }
    }),
    prisma.project.count({ where: { workspaceId } }),
    prisma.researchTask.count({ where: { workspaceId } }),
    prisma.journey.count({ where: { workspaceId } }),
    prisma.websiteResource.count({ where: { workspaceId } }),
    prisma.libraryResource.count({ where: { workspaceId, state: "ACTIVE" } }),
    prisma.auditEvent.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "desc" },
      take: 25,
      select: {
        id: true,
        action: true,
        event: true,
        outcome: true,
        actorName: true,
        targetType: true,
        targetId: true,
        createdAt: true
      }
    })
  ]);
  return {
    workspace: {
      id: workspace.id,
      name: workspace.name,
      slug: workspace.slug,
      status: workspace.status,
      createdAt: workspace.createdAt.toISOString(),
      updatedAt: workspace.updatedAt.toISOString(),
      createdBy: workspace.createdBy
        ? {
            id: workspace.createdBy.id,
            name: workspace.createdBy.name,
            email: workspace.createdBy.email
          }
        : null
    },
    counts: {
      activeMembers,
      projects,
      tasks,
      journeys,
      websites,
      libraryResources
    },
    memberships: memberships.map((membership) => ({
      id: membership.id,
      userId: membership.userId,
      name: membership.user.name,
      email: membership.user.email,
      role: membership.role,
      status: membership.status,
      joinedAt: membership.createdAt.toISOString()
    })),
    audit: audit.map((event) => ({
      id: event.id,
      action: event.action,
      event: event.event,
      outcome: event.outcome,
      actorName: event.actorName,
      targetType: event.targetType,
      targetId: event.targetId,
      createdAt: event.createdAt.toISOString()
    }))
  };
}

export async function listAdminAudit(input: {
  page?: number;
  pageSize?: number;
  action?: string;
  outcome?: string;
  query?: string;
  from?: string;
  to?: string;
}) {
  const page = clampPage(input.page);
  const pageSize = clampPageSize(input.pageSize);
  const query = input.query?.trim().slice(0, 120);
  const from = input.from && !Number.isNaN(Date.parse(input.from)) ? new Date(input.from) : null;
  const to = input.to && !Number.isNaN(Date.parse(input.to)) ? new Date(input.to) : null;
  const where: Prisma.AuditEventWhereInput = {
    // Never cast untrusted filter text into Prisma enums; invalid values are
    // ignored here (the API route rejects them with 400 before calling us).
    ...(isAuditAction(input.action) ? { action: input.action } : {}),
    ...(isAuditOutcome(input.outcome) ? { outcome: input.outcome } : {}),
    ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
    ...(query
      ? {
          OR: [
            { actorName: { contains: query, mode: "insensitive" } },
            { workspaceName: { contains: query, mode: "insensitive" } },
            { targetId: { contains: query, mode: "insensitive" } },
            { event: { contains: query, mode: "insensitive" } }
          ]
        }
      : {})
  };
  const total = await prisma.auditEvent.count({ where });
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const rows = await prisma.auditEvent.findMany({
    where,
    orderBy: { createdAt: "desc" },
    skip: (safePage - 1) * pageSize,
    take: pageSize
  });
  return {
    events: rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString()
    })),
    total,
    page: safePage,
    pageSize,
    totalPages
  };
}

export async function queryAdminLogs(input: {
  search?: string;
  level?: string;
  minLevel?: string;
  category?: string;
  subsystem?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}) {
  const from = input.from && !Number.isNaN(Date.parse(input.from)) ? new Date(input.from) : undefined;
  const query: LogQuery = {
    ...(input.search ? { search: input.search.slice(0, 200) } : {}),
    ...(input.level ? { level: input.level as NonNullable<LogQuery["level"]> } : {}),
    ...(input.minLevel ? { minLevel: input.minLevel as NonNullable<LogQuery["minLevel"]> } : {}),
    ...(input.category ? { category: input.category as NonNullable<LogQuery["category"]> } : {}),
    ...(input.subsystem ? { subsystem: input.subsystem as NonNullable<LogQuery["subsystem"]> } : {}),
    ...(from ? { from } : {}),
    ...(input.to ? { to: input.to } : {}),
    ...(input.limit ? { limit: input.limit } : { limit: 100 }),
    ...(input.offset ? { offset: input.offset } : {})
  };
  // Default range is one day; explicit from is honored but bounded by query layer.
  const result = await queryOperationalLogs(query);
  return {
    ...result,
    records: result.records.map(sanitizeLogRecord)
  };
}

export async function getAdminHealth() {
  const startedAt = Date.now();
  let databaseOk = false;
  let databaseLatencyMs: number | null = null;
  try {
    const dbStart = Date.now();
    await prisma.$queryRaw`SELECT 1`;
    databaseLatencyMs = Date.now() - dbStart;
    databaseOk = true;
  } catch {
    databaseOk = false;
  }
  let envOk = true;
  try {
    getEnv();
  } catch {
    envOk = false;
  }
  let storageCheck: {
    status: "ok" | "error" | "unconfigured";
    configured: boolean;
    backend: "s3" | "vercel-blob" | "none";
    latencyMs: number | null;
    source: string;
  } = {
    status: "unconfigured",
    configured: false,
    backend: "none",
    latencyMs: null,
    source: "No private object storage backend is configured (S3_* or BLOB_READ_WRITE_TOKEN)"
  };
  try {
    const mod = await import("@/lib/private-storage");
    const probe = await mod.probePrivateStorageHealth(3_000);
    storageCheck = {
      status: !probe.configured ? "unconfigured" : probe.reachable ? "ok" : "error",
      configured: probe.configured,
      backend: probe.backend,
      latencyMs: probe.latencyMs,
      source: probe.configured
        ? "Measured live connectivity probe (S3 HeadBucket or Blob list); no error details exposed"
        : "No private object storage backend is configured (S3_* or BLOB_READ_WRITE_TOKEN)"
    };
  } catch {
    storageCheck = {
      status: "error",
      configured: true,
      backend: "none",
      latencyMs: null,
      source: "Storage connectivity probe failed"
    };
  }
  let emailProvider: ReturnType<typeof configuredEmailProvider> = "none";
  try {
    emailProvider = configuredEmailProvider();
  } catch {
    emailProvider = "none";
  }
  let agentRuntimeEnabled = false;
  let agentRuntimeValid = true;
  try {
    const { getAgentConfig } = await import("@/lib/agent/config");
    agentRuntimeEnabled = getAgentConfig().enabled;
  } catch {
    agentRuntimeValid = false;
  }
  let staleAfterMs = 120_000;
  try {
    const { readWorkerConfig } = await import("@/lib/background/config");
    staleAfterMs = readWorkerConfig().staleAfterMs;
  } catch {
    // Invalid worker tuning env: keep default threshold and health remains measurable.
  }
  let qdrantCheck: {
    status: "ok" | "error" | "disabled";
    latencyMs?: number | null;
    errorCode?: string;
    source: string;
  };
  try {
    const { resolveQdrantConfig } = await import("@/lib/qdrant/config");
    const config = resolveQdrantConfig();
    if (!config) {
      qdrantCheck = {
        status: "disabled",
        source: "QDRANT_URL is not configured; Qdrant vector retrieval is disabled"
      };
    } else {
      const { createQdrantClient } = await import("@/lib/qdrant/client");
      const qdrantStartedAt = Date.now();
      const client = createQdrantClient(
        { ...config, timeoutMs: Math.min(config.timeoutMs, 3_000) },
        { retryDelaysMs: [] }
      );
      const reachable = await client.health().catch(() => false);
      qdrantCheck = {
        status: reachable ? "ok" : "error",
        latencyMs: Date.now() - qdrantStartedAt,
        source: "Measured live GET /collections probe against configured QDRANT_URL"
      };
    }
  } catch (error) {
    qdrantCheck = {
      status: "error",
      errorCode:
        error && typeof error === "object" && "code" in error
          ? String((error as { code: unknown }).code).slice(0, 80)
          : "QDRANT_CONFIGURATION_INVALID",
      source: "Qdrant configuration could not be resolved; see errorCode (no secrets logged)"
    };
  }
  const now = new Date();
  const staleBefore = new Date(now.getTime() - staleAfterMs);
  const [
    backgroundGroups,
    agentGroups,
    sandboxGroups,
    providerGroups,
    auditSpoolPending,
    logSink,
    staleRunningLeases,
    pendingDue,
    oldestPending
  ] = await Promise.all([
    prisma.backgroundTask.groupBy({ by: ["status"], _count: { _all: true } }).catch(() => []),
    prisma.agentRun.groupBy({ by: ["status"], _count: { _all: true } }).catch(() => []),
    prisma.agentSandbox.groupBy({ by: ["status"], _count: { _all: true } }).catch(() => []),
    prisma.providerConnection.groupBy({ by: ["status"], where: { revokedAt: null }, _count: { _all: true } }).catch(() => []),
    Promise.resolve().then(() => getAuditSpoolBacklog()).catch(() => 0),
    Promise.resolve().then(() => getLogSinkStatus()).catch(() => null),
    prisma.backgroundTask
      .count({
        where: {
          status: "RUNNING",
          OR: [{ lockedAt: { lt: staleBefore } }, { lockedAt: null, startedAt: { lt: staleBefore } }]
        }
      })
      .catch(() => 0),
    prisma.backgroundTask.count({ where: { status: "PENDING", runAfter: { lte: now } } }).catch(() => 0),
    prisma.backgroundTask
      .findFirst({
        where: { status: "PENDING", runAfter: { lte: now } },
        orderBy: { createdAt: "asc" },
        select: { createdAt: true }
      })
      .catch(() => null)
  ]);
  const toCountMap = (groups: Array<{ status: string; _count: { _all: number } }>) => {
    const map: Record<string, number> = {};
    for (const group of groups) map[group.status] = group._count._all;
    return map;
  };
  const background = toCountMap(backgroundGroups as Array<{ status: string; _count: { _all: number } }>);
  const agents = toCountMap(agentGroups as Array<{ status: string; _count: { _all: number } }>);
  const sandboxes = toCountMap(sandboxGroups as Array<{ status: string; _count: { _all: number } }>);
  const providers = toCountMap(providerGroups as Array<{ status: string; _count: { _all: number } }>);
  const oldestPendingAgeMs = oldestPending
    ? Math.max(0, now.getTime() - oldestPending.createdAt.getTime())
    : null;
  const overdueQueue = pendingDue > 0 && oldestPendingAgeMs !== null && oldestPendingAgeMs > staleAfterMs;
  const backgroundDegraded = (background.FAILED ?? 0) > 0 || staleRunningLeases > 0 || overdueQueue;
  return {
    generatedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    checks: {
      api: { status: "ok" as const, note: "Admin health handler responded" },
      environment: { status: envOk ? ("ok" as const) : ("error" as const), source: "getEnv() startup schema validation" },
      database: {
        status: databaseOk ? ("ok" as const) : ("error" as const),
        latencyMs: databaseLatencyMs,
        source: "SELECT 1 with in-process timing; sampled on page load"
      },
      storage: storageCheck,
      email: {
        status: emailProvider !== "none" ? ("configured" as const) : ("unconfigured" as const),
        provider: emailProvider,
        captureOnly: emailProvider === "file",
        source:
          "configuredEmailProvider(); reports adapter selection only, not external inbox deliverability. SENT vs DELIVERED remains visible in delivery records."
      },
      agentRuntime: {
        status: !agentRuntimeValid ? ("error" as const) : agentRuntimeEnabled ? ("enabled" as const) : ("disabled" as const),
        runs: agents,
        sandboxes,
        source: "AGENT_ENABLED config + AgentRun/AgentSandbox counts; sampled on page load"
      },
      backgroundProcessing: {
        status: backgroundDegraded ? ("degraded" as const) : ("ok" as const),
        tasks: background,
        pendingDue,
        oldestPendingAgeMs,
        staleRunningLeases,
        staleAfterMs,
        source:
          "Measured BackgroundTask counts, oldest due PENDING age, and RUNNING lease freshness; sampled on page load"
      },
      workers: {
        status: staleRunningLeases > 0 ? ("degraded" as const) : (background.RUNNING ?? 0) > 0 ? ("active" as const) : ("idle" as const),
        runningTasks: background.RUNNING ?? 0,
        staleLeases: staleRunningLeases,
        source:
          "Inferred from BackgroundTask leases; ResearchFlow has no separate worker heartbeat table, so an idle worker cannot be positively confirmed"
      },
      queue: {
        status: overdueQueue ? ("degraded" as const) : ("ok" as const),
        pending: background.PENDING ?? 0,
        pendingDue,
        oldestPendingAgeMs,
        source: "PostgreSQL is the durable task queue; no Redis dependency exists in this architecture"
      },
      redis: {
        status: "not-used" as const,
        source: "PostgreSQL is the durable task queue; no Redis client or Redis configuration is used"
      },
      qdrant: qdrantCheck,
      eventStream: {
        status: logSink?.file === "ok" ? ("ok" as const) : logSink?.file === "degraded" ? ("degraded" as const) : ("in-process-only" as const),
        fileSink: logSink?.file ?? "unknown",
        auditSpoolPending,
        source: "Log sink status and audit spool backlog; sampled on page load"
      },
      providers: {
        status: (providers.FAILED ?? 0) > 0 ? ("degraded" as const) : ("ok" as const),
        connections: providers,
        source: "Last recorded ProviderConnection test statuses; not a live network probe"
      }
    },
    metricSources: [
      "API/DB/background/worker/queue/agent/provider statuses are measured server-side per request with no cache.",
      "Storage reports configuration and probes connectivity when a backend is configured; email reports adapter configuration only (no deliverability claim).",
      "Qdrant is probed live only when configured; disabled means QDRANT_URL is unset.",
      "Redis is not part of the current architecture; PostgreSQL is the durable task queue.",
      "Workers have no separate heartbeat table; liveness is inferred from RUNNING lease freshness and due PENDING age.",
      "Event stream uses the process log ring plus optional durable JSONL sink (LOG_DIR)."
    ]
  };
}

export async function getAdminProviderOperations(input: { page?: number; pageSize?: number } = {}) {
  const page = clampPage(input.page);
  const pageSize = clampPageSize(input.pageSize);
  const connectionsTotal = await prisma.providerConnection.count();
  const connectionsTotalPages = Math.max(1, Math.ceil(connectionsTotal / pageSize));
  const safePage = Math.min(page, connectionsTotalPages);
  const [connections, activeGroups, revokedGroups, usage] = await Promise.all([
    prisma.providerConnection.findMany({
      orderBy: [{ revokedAt: "asc" }, { updatedAt: "desc" }],
      skip: (safePage - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        ownerType: true,
        provider: true,
        name: true,
        baseUrl: true,
        defaultModel: true,
        isDefault: true,
        status: true,
        lastTestedAt: true,
        lastTestError: true,
        revokedAt: true,
        createdAt: true,
        workspace: { select: { name: true } }
      }
    }),
    prisma.providerConnection.groupBy({
      by: ["provider", "status"],
      where: { revokedAt: null },
      _count: { _all: true }
    }),
    prisma.providerConnection.groupBy({
      by: ["provider"],
      where: { revokedAt: { not: null } },
      _count: { _all: true }
    }),
    getUsageDashboard({ range: "30d", includeUsers: true })
  ]);
  const counts = new Map<
    string,
    { provider: string; total: number; healthy: number; failed: number; untested: number; revoked: number }
  >();
  const ensure = (provider: string) => {
    let entry = counts.get(provider);
    if (!entry) {
      entry = { provider, total: 0, healthy: 0, failed: 0, untested: 0, revoked: 0 };
      counts.set(provider, entry);
    }
    return entry;
  };
  for (const group of activeGroups) {
    const entry = ensure(group.provider);
    const count = group._count._all;
    entry.total += count;
    if (group.status === "HEALTHY") entry.healthy += count;
    else if (group.status === "FAILED") entry.failed += count;
    else entry.untested += count;
  }
  for (const group of revokedGroups) {
    const entry = ensure(group.provider);
    const count = group._count._all;
    entry.total += count;
    entry.revoked += count;
  }
  return {
    generatedAt: new Date().toISOString(),
    usage,
    summary: [...counts.values()]
      .sort((a, b) => a.provider.localeCompare(b.provider))
      .map((entry) => ({
        ...entry,
        label: isProviderKind(entry.provider) ? PROVIDER_CATALOG[entry.provider].label : entry.provider,
        executable: isProviderKind(entry.provider) ? PROVIDER_CATALOG[entry.provider].executable : false
      })),
    connections: connections.map((row) => ({
      id: row.id,
      ownerType: row.ownerType,
      ownerLabel: row.ownerType === "WORKSPACE" ? row.workspace?.name ?? "Workspace" : "Personal",
      provider: row.provider,
      providerLabel: isProviderKind(row.provider) ? PROVIDER_CATALOG[row.provider].label : row.provider,
      name: row.name,
      // Least privilege: personal endpoint destinations are private configuration.
      baseUrl: row.ownerType === "WORKSPACE" ? row.baseUrl : null,
      defaultModel: row.defaultModel,
      isDefault: row.isDefault,
      status: row.revokedAt ? "REVOKED" : row.status,
      lastTestedAt: row.lastTestedAt?.toISOString() ?? null,
      lastTestError: row.lastTestError,
      createdAt: row.createdAt.toISOString()
    })),
    connectionsTotal,
    connectionsPage: safePage,
    connectionsPageSize: pageSize,
    connectionsTotalPages
  };
}

export function canAdminManageWorkspace(role: string): boolean {
  return canManageWorkspaceSettings(role as "owner" | "admin" | "member");
}

export type AdminLogFilter = {
  search?: string;
  level?: string;
  minLevel?: string;
  category?: string;
  subsystem?: string;
  from?: string;
  to?: string;
};
