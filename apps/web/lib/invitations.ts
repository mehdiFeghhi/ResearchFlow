import { randomBytes, createHash } from "node:crypto";
import { prisma } from "@paper-viewer/db";
import type { PrismaClient, WorkspaceRole } from "@prisma/client";
import { buildAuditEventData } from "./audit";
import { WorkspaceRuleError, type WorkspaceRef } from "./workspace-management";

/**
 * P1/D-07 — invitation lifecycle. An invitation never grants access by itself;
 * access begins only when it is accepted and a membership row is created.
 */

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const INVITATION_CREATE_MAX_ATTEMPTS = 3;

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}

export function hashInvitationToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export type PlatformInvitationAudit = {
  actor: { id: string; name: string | null };
  metadata: Record<string, unknown>;
};

export async function createInvitation(
  params: {
    workspace: WorkspaceRef;
    actor: { id: string; name: string | null };
    email: string;
    role: Extract<WorkspaceRole, "admin" | "member">;
  },
  options: { db?: PrismaClient; platformAudit?: PlatformInvitationAudit } = {}
): Promise<{ id: string; token: string; email: string }> {
  const db = options.db ?? prisma;
  const email = params.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new WorkspaceRuleError("INVALID_EMAIL", "Invalid email address", 400);
  }
  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashInvitationToken(token);
  const lockKey = `researchflow:invitation:${params.workspace.id}:${email}`;
  let invitationId: string | undefined;
  for (let attempt = 1; attempt <= INVITATION_CREATE_MAX_ATTEMPTS; attempt += 1) {
    try {
      invitationId = await db.$transaction(async (tx) => {
        // Serialize same-(workspace,email) invitation writes so revoke-then-create
        // is atomic under concurrency. The partial unique index from migration
        // 20261220090000 is the database-level invariant behind this lock.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
        // Re-inviting the same address invalidates outstanding tokens.
        await tx.invitation.updateMany({
          where: { workspaceId: params.workspace.id, email, acceptedAt: null, revokedAt: null },
          data: { revokedAt: new Date() }
        });
        const invitation = await tx.invitation.create({
          data: {
            workspaceId: params.workspace.id,
            email,
            role: params.role,
            tokenHash,
            expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
            invitedById: params.actor.id
          }
        });
        await tx.auditEvent.create({
          data: buildAuditEventData({
            workspaceId: params.workspace.id,
            workspaceName: params.workspace.name,
            actor: params.actor,
            action: "MEMBER_INVITED",
            targetType: "Invitation",
            targetId: email,
            metadata: { role: params.role },
            subsystem: "AUTHORIZATION"
          })
        });
        await tx.activity.create({
          data: {
            workspaceId: params.workspace.id,
            actorId: params.actor.id,
            type: "MEMBER_INVITED",
            resourceType: "Invitation",
            resourceId: email
          }
        });
        if (options.platformAudit) {
          await tx.auditEvent.create({
            data: buildAuditEventData({
              workspaceId: null,
              workspaceName: "ResearchFlow Platform",
              actor: options.platformAudit.actor,
              action: "PLATFORM_INVITATION_CREATED",
              targetType: "Invitation",
              targetId: invitation.id,
              metadata: options.platformAudit.metadata,
              subsystem: "PLATFORM_ADMINISTRATION"
            })
          });
        }
        return invitation.id;
      });
      break;
    } catch (error) {
      if (isUniqueViolation(error) && attempt < INVITATION_CREATE_MAX_ATTEMPTS) {
        continue;
      }
      throw error;
    }
  }
  if (!invitationId) {
    throw new Error("Invitation could not be created after concurrent retries");
  }
  return { id: invitationId, token, email };
}

export type InvitationAcceptResult =
  | { ok: true; workspaceId: string; userId: string; alreadyMember: boolean }
  | { ok: false; reason: "invalid" | "taken" };

/**
 * Validate a token and create the membership. Callers create accounts for new
 * users separately; this function handles the existing-user case atomically.
 */
export async function acceptInvitationForUser(params: {
  token: string;
  user: { id: string };
}): Promise<InvitationAcceptResult> {
  const tokenHash = hashInvitationToken(params.token);
  const invitation = await prisma.invitation.findUnique({
    where: { tokenHash },
    include: { workspace: { select: { status: true, deletedAt: true } } }
  });
  if (
    !invitation ||
    invitation.acceptedAt ||
    invitation.revokedAt ||
    invitation.expiresAt.getTime() <= Date.now() ||
    // An archived workspace is read-only and a deleted workspace is gone; an
    // invitation into either must not create a membership that can never be used.
    invitation.workspace.deletedAt !== null ||
    invitation.workspace.status !== "ACTIVE"
  ) {
    return { ok: false, reason: "invalid" };
  }

  const existing = await prisma.workspaceMembership.findUnique({
    where: {
      workspaceId_userId: { workspaceId: invitation.workspaceId, userId: params.user.id }
    }
  });
  if (existing) {
    return { ok: false, reason: "taken" };
  }

  await prisma.$transaction(async (tx) => {
    await tx.workspaceMembership.create({
      data: {
        workspaceId: invitation.workspaceId,
        userId: params.user.id,
        role: invitation.role,
        status: "ACTIVE"
      }
    });
    await tx.invitation.update({
      where: { id: invitation.id },
      data: { acceptedAt: new Date() }
    });
    const workspace = await tx.workspace.findUnique({ where: { id: invitation.workspaceId } });
    await tx.auditEvent.create({
      data: buildAuditEventData({
        workspaceId: invitation.workspaceId,
        workspaceName: workspace?.name ?? invitation.workspaceId,
        actor: { id: params.user.id, name: params.user.id },
        action: "INVITATION_ACCEPTED",
        targetType: "Invitation",
        targetId: invitation.id,
        subsystem: "AUTHORIZATION"
      })
    });
    await tx.activity.create({
      data: {
        workspaceId: invitation.workspaceId,
        actorId: params.user.id,
        type: "MEMBER_JOINED",
        resourceType: "Workspace",
        resourceId: invitation.workspaceId
      }
    });
  });
  return { ok: true, workspaceId: invitation.workspaceId, userId: params.user.id, alreadyMember: false };
}
