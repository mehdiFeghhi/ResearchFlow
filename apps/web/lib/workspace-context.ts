import { prisma } from "@paper-viewer/db";
import type { WorkspaceRole } from "@paper-viewer/core/permissions";
import type { MembershipStatus, Workspace, WorkspaceMembership, WorkspaceStatus } from "@prisma/client";
import { getSessionPayload, type SessionPayload } from "./session";

/**
 * P1/D-09 — the single tenancy resolver for the application.
 *
 * The route workspace id is authoritative. A signed-session default is only a
 * navigation hint and is always re-verified against a live ACTIVE membership
 * and an ACTIVE, non-deleted Workspace. Body/query `workspaceId` values are
 * never considered here, so a client cannot override server authorization.
 *
 * There is deliberately no cross-request caching: role and membership are
 * re-read on every call.
 */

export type ContextFailure =
  | "UNAUTHENTICATED"
  | "NO_WORKSPACE"
  | "WORKSPACE_INACCESSIBLE"
  | "WORKSPACE_DELETED"
  | "WORKSPACE_ARCHIVED"
  | "EMAIL_UNVERIFIED"
  | "CONTEXT_NOT_PERMITTED";

export type WorkspaceContextSuccess = {
  ok: true;
  user: { id: string; email: string; name: string | null; emailVerifiedAt?: Date | null; platformRole?: string };
  workspaceId: string;
  workspace: { id: string; name: string; status: WorkspaceStatus; deletedAt: Date | null };
  role: WorkspaceRole;
  membership: { id: string; workspaceId: string; userId: string; role: WorkspaceRole; status: MembershipStatus };
  /** false for ARCHIVED workspaces: reads are allowed, all writes are rejected. */
  writable: boolean;
  source: "route" | "session" | "deterministic-default";
};

export type WorkspaceContext = WorkspaceContextSuccess | { ok: false; reason: ContextFailure };

export type WorkspaceContextInput = {
  /** From /w/[workspaceId]/… or /api/w/[workspaceId]/… — authoritative. */
  routeWorkspaceId?: string;
  /** Legacy routes without a workspace segment may use the session default. */
  allowSessionDefault?: boolean;
  /** Test seam; production callers leave this undefined. */
  session?: SessionPayload | null;
};

type MembershipWithWorkspace = WorkspaceMembership & { workspace: Workspace };

function toSuccess(
  membership: MembershipWithWorkspace,
  user: { id: string; email: string; name: string | null; emailVerifiedAt?: Date | null; platformRole?: string },
  source: WorkspaceContextSuccess["source"]
): WorkspaceContextSuccess {
  return {
    ok: true,
    user,
    workspaceId: membership.workspaceId,
    workspace: {
      id: membership.workspace.id,
      name: membership.workspace.name,
      status: membership.workspace.status,
      deletedAt: membership.workspace.deletedAt
    },
    role: membership.role as WorkspaceRole,
    membership: {
      id: membership.id,
      workspaceId: membership.workspaceId,
      userId: membership.userId,
      role: membership.role as WorkspaceRole,
      status: membership.status
    },
    writable: membership.workspace.status === "ACTIVE" && membership.workspace.deletedAt === null,
    source
  };
}

/** Session-only identity for endpoints that must work before any workspace exists. */
export async function getAuthenticatedUser(
  session?: SessionPayload | null
): Promise<{ id: string; email: string; name: string | null; emailVerifiedAt: Date | null; platformRole: string } | null> {
  const payload = session === undefined ? await getSessionPayload() : session;
  if (!payload?.userId) {
    return null;
  }
  return prisma.user.findUnique({
    where: { id: payload.userId },
    select: { id: true, email: true, name: true, emailVerifiedAt: true, platformRole: true }
  });
}

export async function getWorkspaceContext(input: WorkspaceContextInput = {}): Promise<WorkspaceContext> {
  const payload = input.session === undefined ? await getSessionPayload() : input.session;
  if (!payload?.userId) {
    return { ok: false, reason: "UNAUTHENTICATED" };
  }

  const user = await prisma.user.findUnique({
    where: { id: payload.userId },
    select: { id: true, email: true, name: true, emailVerifiedAt: true, platformRole: true }
  });
  if (!user) {
    return { ok: false, reason: "UNAUTHENTICATED" };
  }
  if (user.emailVerifiedAt === null) {
    return { ok: false, reason: "EMAIL_UNVERIFIED" };
  }

  const routeWorkspaceId =
    typeof input.routeWorkspaceId === "string" && input.routeWorkspaceId.length > 0
      ? input.routeWorkspaceId
      : undefined;
  const allowSessionDefault = input.allowSessionDefault !== false;

  if (!routeWorkspaceId && !allowSessionDefault) {
    return { ok: false, reason: "CONTEXT_NOT_PERMITTED" };
  }

  // Route value is authoritative: a non-member gets 404 with no fallback.
  if (routeWorkspaceId) {
    const membership = await prisma.workspaceMembership.findUnique({
      where: { workspaceId_userId: { workspaceId: routeWorkspaceId, userId: user.id } },
      include: { workspace: true }
    });
    if (
      !membership ||
      membership.status !== "ACTIVE" ||
      !membership.workspace ||
      membership.workspace.deletedAt !== null
    ) {
      return { ok: false, reason: "WORKSPACE_INACCESSIBLE" };
    }
    return toSuccess(membership, user, "route");
  }

  // Default path: ACTIVE memberships ordered deterministically (createdAt asc,
  // then id) with the signed hint preferred. Deleted/archived workspaces and
  // disabled memberships are skipped; a stale hint can never grant access.
  const memberships = await prisma.workspaceMembership.findMany({
    where: { userId: user.id, status: "ACTIVE" },
    include: { workspace: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }]
  });

  // Sort explicitly rather than trusting caller/DB order: the deterministic
  // fallback must be stable even if a mock or a replica returns rows unordered.
  const ordered = [...memberships]
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
    .sort((a, b) => {
      const aPreferred = a.workspaceId === payload.defaultWorkspaceId ? 0 : 1;
      const bPreferred = b.workspaceId === payload.defaultWorkspaceId ? 0 : 1;
      return aPreferred - bPreferred; // stable sort keeps createdAt order inside each group
    });

  const selected = ordered.find(
    (m) => m.workspace && m.workspace.deletedAt === null && m.workspace.status === "ACTIVE"
  );
  if (!selected) {
    return { ok: false, reason: "NO_WORKSPACE" };
  }

  return toSuccess(
    selected,
    user,
    selected.workspaceId === payload.defaultWorkspaceId ? "session" : "deterministic-default"
  );
}

export function statusForContextFailure(reason: ContextFailure): number {
  switch (reason) {
    case "UNAUTHENTICATED":
      return 401;
    case "WORKSPACE_ARCHIVED":
    case "EMAIL_UNVERIFIED":
      return 403;
    case "CONTEXT_NOT_PERMITTED":
      return 400;
    case "NO_WORKSPACE":
    case "WORKSPACE_INACCESSIBLE":
    case "WORKSPACE_DELETED":
    default:
      return 404;
  }
}

export function messageForContextFailure(reason: ContextFailure): string {
  switch (reason) {
    case "UNAUTHENTICATED":
      return "Authentication required";
    case "NO_WORKSPACE":
      return "No workspace context";
    case "CONTEXT_NOT_PERMITTED":
      return "Workspace context not permitted";
    case "WORKSPACE_ARCHIVED":
      return "Workspace is archived and read-only";
    case "EMAIL_UNVERIFIED":
      return "Email verification is required";
    case "WORKSPACE_DELETED":
    case "WORKSPACE_INACCESSIBLE":
    default:
      return "Workspace not found";
  }
}

export class WorkspaceContextError extends Error {
  readonly status: number;
  readonly reason: ContextFailure;

  constructor(reason: ContextFailure) {
    super(messageForContextFailure(reason));
    this.name = "WorkspaceContextError";
    this.reason = reason;
    this.status = statusForContextFailure(reason);
  }
}

export async function requireWorkspaceContext(
  input: WorkspaceContextInput = {}
): Promise<WorkspaceContextSuccess> {
  const context = await getWorkspaceContext(input);
  if (!context.ok) {
    throw new WorkspaceContextError(context.reason);
  }
  return context;
}

/** For mutations: an ARCHIVED workspace is readable but never writable. */
export async function requireWritableWorkspaceContext(
  input: WorkspaceContextInput = {}
): Promise<WorkspaceContextSuccess> {
  const context = await requireWorkspaceContext(input);
  if (!context.writable) {
    // A member sees 403 for an archived workspace (the workspace exists and
    // they may read it); non-members still get 404 from requireWorkspaceContext.
    throw new WorkspaceContextError(
      context.workspace.status === "ARCHIVED" ? "WORKSPACE_ARCHIVED" : "WORKSPACE_INACCESSIBLE"
    );
  }
  return context;
}
