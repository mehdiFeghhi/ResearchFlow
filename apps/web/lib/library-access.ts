import { prisma } from "@paper-viewer/db";
import type { LibraryResource, Prisma, PrismaClient } from "@prisma/client";

/**
 * L1a-03 — authoritative LibraryResource access resolver.
 *
 * This is the single service-layer policy for Library read and management
 * authorization. It is deliberately not wired into Paper/Annotation/Topic/
 * Project/Retrieval/Activity/Task/File routes; that is L1a-04.
 *
 * The resolver:
 *   - requires an ACTIVE membership in the resource's own Workspace;
 *   - treats a deleted/missing Workspace or membership as 404;
 *   - enforces the approved L0 scope rules;
 *   - fails TASK_PARTICIPANTS closed in L1a;
 *   - returns one permissions matrix for read and management actions;
 *   - never trusts caller-supplied role, owner, workspace or scope claims.
 */

export type LibraryAccessDatabase = PrismaClient | Prisma.TransactionClient;

export type LibraryResourceAction =
  | "read"
  | "editDescription"
  | "editTopics"
  | "changeAccessScope"
  | "archive"
  | "restore"
  | "transferOwner";

export type LibraryResourcePermissions = {
  read: boolean;
  editDescription: boolean;
  editTopics: boolean;
  changeAccessScope: boolean;
  archive: boolean;
  restore: boolean;
  transferOwner: boolean;
};

export type LibraryAccessFailureReason =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "WORKSPACE_READ_ONLY"
  | "RESOURCE_READ_ONLY"
  | "INVALID_ACTION";

export interface LibraryAccessFailure {
  ok: false;
  status: 404 | 403;
  reason: LibraryAccessFailureReason;
  message: string;
}

export interface LibraryAccessResource {
  id: string;
  workspaceId: string;
  accessScope: string;
  state: string;
  ownerId: string | null;
}

export interface LibraryAccessMembership {
  id: string;
  workspaceId: string;
  userId: string;
  role: string;
  status: string;
}

export interface LibraryAccessWorkspace {
  id: string;
  status: string;
  deletedAt: Date | null;
}

export interface LibraryPolicyInput {
  resource: LibraryAccessResource;
  membership: LibraryAccessMembership;
  workspace: LibraryAccessWorkspace;
}

export interface LibraryPolicySuccess {
  ok: true;
  permissions: LibraryResourcePermissions;
}

export type LibraryPolicyResult = LibraryPolicySuccess | LibraryAccessFailure;

export interface LibraryResourceAccessInput {
  /** Server-resolved user id; never a client role/owner/scope. */
  userId: string;
  /** Server-resolved Workspace context; the route workspace id is authoritative. */
  workspaceId: string;
  resourceId: string;
  action?: LibraryResourceAction;
}

export interface LibraryPaperAccessInput {
  userId: string;
  workspaceId: string;
  paperId: string;
  action?: LibraryResourceAction;
}

export interface LibraryResourceAccessSuccess {
  ok: true;
  resource: LibraryResource;
  membership: LibraryAccessMembership;
  workspace: LibraryAccessWorkspace;
  permissions: LibraryResourcePermissions;
}

export type LibraryResourceAccessResult =
  | LibraryResourceAccessSuccess
  | LibraryAccessFailure;

export class LibraryAccessError extends Error {
  readonly status: 404 | 403;
  readonly reason: LibraryAccessFailureReason;

  constructor(failure: LibraryAccessFailure) {
    super(failure.message);
    this.name = "LibraryAccessError";
    this.status = failure.status;
    this.reason = failure.reason;
  }
}

/** Shared 404 message so every denial path is indistinguishable. */
export const LIBRARY_RESOURCE_NOT_FOUND_MESSAGE = "Library resource not found";

function notFound(): LibraryAccessFailure {
  return {
    ok: false,
    status: 404,
    reason: "NOT_FOUND",
    // Exactly the same result for missing, cross-Workspace, PRIVATE non-owner,
    // TASK_PARTICIPANTS and invalid-scope rows: no existence oracle.
    message: LIBRARY_RESOURCE_NOT_FOUND_MESSAGE
  };
}

/** Same denial shape for list/detail services that sit above the resolver. */
export function libraryResourceNotFoundFailure(): LibraryAccessFailure {
  return notFound();
}

function forbidden(reason: LibraryAccessFailureReason, message: string): LibraryAccessFailure {
  return { ok: false, status: 403, reason, message };
}

const ACTIONS: ReadonlySet<string> = new Set<LibraryResourceAction>([
  "read",
  "editDescription",
  "editTopics",
  "changeAccessScope",
  "archive",
  "restore",
  "transferOwner"
]);

const ROLES: ReadonlySet<string> = new Set(["owner", "admin", "member"]);

function isActiveMembership(membership: LibraryAccessMembership): boolean {
  return membership.status === "ACTIVE";
}

function isWorkspaceUsable(
  membership: LibraryAccessMembership,
  workspace: LibraryAccessWorkspace
): boolean {
  return (
    workspace.deletedAt === null &&
    workspace.id === membership.workspaceId &&
    (workspace.status === "ACTIVE" || workspace.status === "ARCHIVED")
  );
}

/**
 * Pure policy. Database adapters call this after loading the resource,
 * membership and Workspace; tests can exercise the matrix without PostgreSQL.
 */
export function evaluateLibraryResourcePolicy(input: LibraryPolicyInput): LibraryPolicyResult {
  const { resource, membership, workspace } = input;

  if (
    !isActiveMembership(membership) ||
    !isWorkspaceUsable(membership, workspace) ||
    !ROLES.has(membership.role) ||
    resource.workspaceId !== membership.workspaceId ||
    (resource.state !== "ACTIVE" && resource.state !== "ARCHIVED")
  ) {
    return notFound();
  }

  const isOwner = resource.ownerId !== null && resource.ownerId === membership.userId;
  const isWorkspaceAdmin = membership.role === "owner" || membership.role === "admin";

  let readAllowed = false;
  switch (resource.accessScope) {
    case "WORKSPACE":
      readAllowed = true;
      break;
    case "PRIVATE":
      // OWNER/ADMIN never override; only an active owner reaches this branch.
      readAllowed = isOwner;
      break;
    case "TASK_PARTICIPANTS":
      // Approved for L1b only. L1a always fails closed and never approximates
      // task creator/assignee/manager/reviewer/project eligibility.
      readAllowed = false;
      break;
    default:
      // Unknown/invalid scope is not a readable resource.
      readAllowed = false;
      break;
  }

  if (!readAllowed) {
    return notFound();
  }

  const workspaceWritable = workspace.status === "ACTIVE" && workspace.deletedAt === null;
  const resourceActive = resource.state === "ACTIVE";
  const canWrite = workspaceWritable && resourceActive;
  const workspaceScope = resource.accessScope === "WORKSPACE";
  const privateOwner = resource.accessScope === "PRIVATE" && isOwner;
  const unownedWorkspace = workspaceScope && resource.ownerId === null;

  // L0-02C management matrix (L1a-11R.1 correction):
  //   WORKSPACE: owner or OWNER/ADMIN for core metadata, Topics and archive;
  //              scope change is owner-only for an owned resource, but
  //              OWNER/ADMIN may change scope for an unowned WORKSPACE
  //              resource (the approved orphan-governance carve-out).
  //   PRIVATE:   owner only, with no OWNER/ADMIN override.
  // The eligibility set is exhaustive; Workspace role alone is not a PRIVATE
  // grant, and OWNER/ADMIN never gain scope authority over another member's
  // owned resource.
  const permissions: LibraryResourcePermissions = {
    read: true,
    editDescription: canWrite && (workspaceScope ? isOwner || isWorkspaceAdmin : privateOwner),
    editTopics: canWrite && (workspaceScope ? isOwner || isWorkspaceAdmin : privateOwner),
    changeAccessScope:
      canWrite &&
      (workspaceScope ? isOwner || (unownedWorkspace && isWorkspaceAdmin) : privateOwner),
    archive: canWrite && (workspaceScope ? isOwner || isWorkspaceAdmin : privateOwner),
    restore:
      workspaceWritable &&
      resource.state === "ARCHIVED" &&
      (workspaceScope ? isOwner || isWorkspaceAdmin : privateOwner),
    transferOwner:
      canWrite && (workspaceScope ? isOwner || (unownedWorkspace && isWorkspaceAdmin) : privateOwner)
  };

  return { ok: true, permissions };
}

export function isLibraryResourceActionAllowed(
  permissions: LibraryResourcePermissions,
  action: LibraryResourceAction
): boolean {
  switch (action) {
    case "read":
      return permissions.read;
    case "editDescription":
      return permissions.editDescription;
    case "editTopics":
      return permissions.editTopics;
    case "changeAccessScope":
      return permissions.changeAccessScope;
    case "archive":
      return permissions.archive;
    case "restore":
      return permissions.restore;
    case "transferOwner":
      return permissions.transferOwner;
    default:
      return false;
  }
}

function deniedForAction(
  action: LibraryResourceAction,
  resource: LibraryAccessResource,
  workspace: LibraryAccessWorkspace
): LibraryAccessFailure {
  if (workspace.status !== "ACTIVE" || workspace.deletedAt !== null) {
    return forbidden("WORKSPACE_READ_ONLY", "Workspace is archived and read-only");
  }
  if (resource.state === "ARCHIVED" && action !== "restore") {
    return forbidden("RESOURCE_READ_ONLY", "Library resource is archived and read-only");
  }
  return forbidden("FORBIDDEN", "You do not have permission to perform this action");
}

export interface LibraryWorkspaceAccess {
  membership: LibraryAccessMembership;
  workspace: LibraryAccessWorkspace;
}

/**
 * Load the ACTIVE membership and Workspace used by every Library read.
 *
 * List surfaces use this before running a predicate query; the single-resource
 * resolver uses it before loading the resource. Missing/inactive membership or
 * a deleted Workspace yields `null`, which callers must render as an empty list
 * or the shared 404 — never as a broader read.
 */
export async function resolveLibraryWorkspaceAccess(
  userId: string,
  workspaceId: string,
  db: LibraryAccessDatabase = prisma
): Promise<LibraryWorkspaceAccess | null> {
  const membershipRow = await db.workspaceMembership.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId,
        userId
      }
    },
    select: {
      id: true,
      workspaceId: true,
      userId: true,
      role: true,
      status: true,
      workspace: { select: { id: true, status: true, deletedAt: true } }
    }
  });

  if (
    !membershipRow ||
    membershipRow.status !== "ACTIVE" ||
    !membershipRow.workspace ||
    membershipRow.workspace.deletedAt !== null
  ) {
    return null;
  }

  return {
    membership: {
      id: membershipRow.id,
      workspaceId: membershipRow.workspaceId,
      userId: membershipRow.userId,
      role: membershipRow.role,
      status: membershipRow.status
    },
    workspace: {
      id: membershipRow.workspace.id,
      status: membershipRow.workspace.status,
      deletedAt: membershipRow.workspace.deletedAt
    }
  };
}

/**
 * Resolve a resource inside the caller's server-authorized Workspace context.
 *
 * The resource is loaded with `id + workspaceId`; a resource id from another
 * Workspace is indistinguishable from a missing id. Membership is re-read from
 * PostgreSQL on every call. The caller must supply the server-resolved user and
 * Workspace ids, never client role/owner/scope claims.
 */
export async function resolveLibraryResourceAccess(
  input: LibraryResourceAccessInput,
  db: LibraryAccessDatabase = prisma
): Promise<LibraryResourceAccessResult> {
  const action = input.action ?? "read";
  if (!ACTIONS.has(action)) {
    return forbidden("INVALID_ACTION", "Unknown Library action");
  }

  const access = await resolveLibraryWorkspaceAccess(input.userId, input.workspaceId, db);
  if (!access) {
    return notFound();
  }

  const resource = await db.libraryResource.findFirst({
    where: { id: input.resourceId, workspaceId: input.workspaceId }
  });
  if (!resource) {
    return notFound();
  }

  const { membership, workspace } = access;

  const policy = evaluateLibraryResourcePolicy({ resource, membership, workspace });
  if (!policy.ok) {
    return policy;
  }

  if (!isLibraryResourceActionAllowed(policy.permissions, action)) {
    return deniedForAction(action, resource, workspace);
  }

  return {
    ok: true,
    resource,
    membership,
    workspace,
    permissions: policy.permissions
  };
}

/**
 * Resolve a paper-backed LibraryResource by `(workspaceId, paperId)`.
 *
 * This is the composition entry point for existing Paper surfaces. A saved
 * WorkspacePaper with no LibraryResource fails closed: callers must not fall
 * back to `canAccessPaper` after a missing catalog row.
 */
export async function resolveLibraryResourceAccessForPaper(
  input: LibraryPaperAccessInput,
  db: LibraryAccessDatabase = prisma
): Promise<LibraryResourceAccessResult> {
  const resource = await db.libraryResource.findUnique({
    where: {
      workspaceId_paperId: {
        workspaceId: input.workspaceId,
        paperId: input.paperId
      }
    },
    select: { id: true }
  });
  if (!resource) {
    return notFound();
  }
  return resolveLibraryResourceAccess(
    {
      userId: input.userId,
      workspaceId: input.workspaceId,
      resourceId: resource.id,
      ...(input.action ? { action: input.action } : {})
    },
    db
  );
}

/** Boolean read check for existing Paper access predicates. */
export async function canReadLibraryResourceForPaper(
  userId: string,
  workspaceId: string,
  paperId: string,
  db: LibraryAccessDatabase = prisma
): Promise<boolean> {
  const result = await resolveLibraryResourceAccessForPaper(
    { userId, workspaceId, paperId, action: "read" },
    db
  );
  return result.ok;
}

/**
 * Prisma predicate for Library-readable paper resources.
 *
 * This is the query projection of the read policy for list/count surfaces:
 * WORKSPACE resources for active members, PRIVATE only when the viewer is the
 * owner, TASK_PARTICIPANTS excluded. Membership/Workspace status remains the
 * caller's existing workspace-context responsibility.
 */
export function libraryResourceReadScopeWhere(
  userId: string
): Prisma.LibraryResourceWhereInput {
  return {
    OR: [
      { accessScope: "WORKSPACE" },
      { accessScope: "PRIVATE", ownerId: userId }
    ]
  };
}

/** Authorized paper ids for list/activity/contribution composition. */
export async function listReadableLibraryPaperIds(
  userId: string,
  workspaceId: string,
  db: LibraryAccessDatabase = prisma
): Promise<string[]> {
  const rows = await db.libraryResource.findMany({
    where: {
      workspaceId,
      ...libraryResourceReadScopeWhere(userId)
    },
    select: { paperId: true }
  });
  return rows.map((row) => row.paperId);
}

/** Route-facing wrapper: throws a 404/403 LibraryAccessError instead of returning a union. */
export async function requireLibraryResourceAccess(
  input: LibraryResourceAccessInput,
  db: LibraryAccessDatabase = prisma
): Promise<LibraryResourceAccessSuccess> {
  const result = await resolveLibraryResourceAccess(input, db);
  if (!result.ok) {
    throw new LibraryAccessError(result);
  }
  return result;
}

/** Convert a resolver error into the existing JSON error-response convention. */
export function libraryAccessErrorResponse(error: unknown): Response {
  if (error instanceof LibraryAccessError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  throw error;
}
