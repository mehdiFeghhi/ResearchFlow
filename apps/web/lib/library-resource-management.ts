import { prisma } from "@paper-viewer/db";
import type { Prisma, PrismaClient } from "@prisma/client";
import {
  LIBRARY_RESOURCE_NOT_FOUND_MESSAGE,
  resolveLibraryResourceAccess,
  type LibraryAccessDatabase,
  type LibraryAccessFailure,
  type LibraryResourcePermissions
} from "./library-access";
import { buildAuditEventData } from "./audit";

/**
 * L1a-06 — ownership, metadata and access-scope management for one
 * `LibraryResource`.
 *
 * All reads and mutations go through the L1a-03 authoritative resolver. This
 * module adds the L1a-06 domain rules on top:
 *
 *   - description is the only editable metadata in L1 (paper-backed title and
 *     category stay derived from `Paper` / the L1 CHECK);
 *   - ownership transfer must target an ACTIVE member of the same Workspace;
 *   - scope changes are owner-only and rejected while the target scope is not
 *     enabled by the release gate;
 *   - every successful mutation writes its audit row in the same transaction
 *     as the data change, with a compare-and-set guard against stale writes.
 *
 * PRIVATE activation and TASK_PARTICIPANTS remain unavailable. This module
 * never converts a PRIVATE/TASK row to WORKSPACE and never creates one.
 */

export const LIBRARY_DESCRIPTION_MAX_LENGTH = 5000;

/**
 * Scopes the running release will actually mutate to. PRIVATE stays here only
 * after both L1a-04 background re-authorization gaps are fixed and verified;
 * TASK_PARTICIPANTS waits for L1b. Keeping the gate in this module means the
 * UI and API cannot disagree, and a direct request fails server-side too.
 */
export const ENABLED_LIBRARY_SCOPES = ["WORKSPACE"] as const;
export type EnabledLibraryScope = (typeof ENABLED_LIBRARY_SCOPES)[number];

export const LIBRARY_SCOPE_PRIVATE_GATED_MESSAGE =
  "PRIVATE is not available in this release until background authorization is verified.";
export const LIBRARY_SCOPE_TASK_UNAVAILABLE_MESSAGE =
  "TASK_PARTICIPANTS is not available in L1a.";

export type LibraryAccessScopeValue = "WORKSPACE" | "PRIVATE" | "TASK_PARTICIPANTS";

export interface LibraryManagementActor {
  id: string;
  name: string | null;
}

export interface LibraryManagementOwnerOption {
  id: string;
  label: string;
}

export interface LibraryScopeBlock {
  scope: Exclude<LibraryAccessScopeValue, EnabledLibraryScope>;
  reason: "PRIVATE_GATED" | "TASK_PARTICIPANTS_UNAVAILABLE";
  message: string;
}

export interface LibraryResourceManagementView {
  resourceId: string;
  paperId: string;
  title: string;
  description: string | null;
  ownerId: string | null;
  ownerName: string;
  ownerIsActiveMember: boolean;
  accessScope: LibraryAccessScopeValue;
  state: "ACTIVE" | "ARCHIVED";
  archivedAt: Date | null;
  permissions: LibraryResourcePermissions;
  canEditDescription: boolean;
  canTransferOwner: boolean;
  canChangeScope: boolean;
  canArchive: boolean;
  canRestore: boolean;
  scopeChangeBlockedBy: "RELEASE_GATE" | "OWNER_ONLY" | null;
  enabledScopes: readonly EnabledLibraryScope[];
  disabledScopes: readonly LibraryScopeBlock[];
  eligibleOwners: LibraryManagementOwnerOption[];
  impact: {
    activeTaskReferences: number;
    activeProjectReferences: number;
    copiedContentCaveat: boolean;
  };
}

export type LibraryManagementErrorCode =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "WORKSPACE_READ_ONLY"
  | "RESOURCE_READ_ONLY"
  | "INVALID_ACTION"
  | "INVALID_INPUT"
  | "INVALID_OWNER"
  | "NO_CHANGE"
  | "CONFIRMATION_REQUIRED"
  | "SCOPE_UNAVAILABLE"
  | "CONFLICT";

export class LibraryManagementError extends Error {
  readonly status: 400 | 403 | 404 | 409 | 422;
  readonly code: LibraryManagementErrorCode;

  constructor(
    status: 400 | 403 | 404 | 409 | 422,
    code: LibraryManagementErrorCode,
    message: string
  ) {
    super(message);
    this.name = "LibraryManagementError";
    this.status = status;
    this.code = code;
  }
}

export function libraryManagementErrorResponse(error: unknown): Response {
  if (error instanceof LibraryManagementError) {
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  }
  throw error;
}

function fromAccessFailure(failure: LibraryAccessFailure): LibraryManagementError {
  return new LibraryManagementError(failure.status, failure.reason, failure.message);
}

function isAdminRole(role: string): boolean {
  return role === "owner" || role === "admin";
}

function actorName(actor: LibraryManagementActor): string {
  return (actor.name?.trim() || actor.id).slice(0, 200);
}

async function writeLibraryAudit(
  tx: Prisma.TransactionClient,
  input: {
    workspaceId: string;
    actor: LibraryManagementActor;
    action:
      | "OWNERSHIP_TRANSFERRED"
      | "LIBRARY_METADATA_UPDATED"
      | "LIBRARY_SCOPE_CHANGED"
      | "LIBRARY_RESOURCE_ARCHIVED"
      | "LIBRARY_RESOURCE_RESTORED";
    resourceId: string;
    metadata: unknown;
  }
): Promise<void> {
  const workspace = await tx.workspace.findUnique({
    where: { id: input.workspaceId },
    select: { name: true }
  });
  if (!workspace) {
    throw new LibraryManagementError(404, "NOT_FOUND", LIBRARY_RESOURCE_NOT_FOUND_MESSAGE);
  }
  await tx.auditEvent.create({
    data: buildAuditEventData({
      workspaceId: input.workspaceId,
      workspaceName: workspace.name,
      actor: { id: input.actor.id, name: actorName(input.actor) },
      action: input.action,
      targetType: "LibraryResource",
      targetId: input.resourceId,
      metadata: input.metadata,
      subsystem: "AUTHORIZATION"
    })
  });
}

async function resolveActor(
  db: LibraryAccessDatabase,
  userId: string
): Promise<LibraryManagementActor> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true }
  });
  if (!user) {
    throw new LibraryManagementError(404, "NOT_FOUND", LIBRARY_RESOURCE_NOT_FOUND_MESSAGE);
  }
  return user;
}

async function ownerIsActiveMember(
  db: LibraryAccessDatabase,
  workspaceId: string,
  ownerId: string | null
): Promise<boolean> {
  if (!ownerId) return false;
  const membership = await db.workspaceMembership.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: ownerId } },
    select: { status: true }
  });
  return membership?.status === "ACTIVE";
}

/**
 * Read the authorized management view.
 *
 * A PRIVATE/TASK row is treated as not found here: those scopes are not a
 * functional product surface in L1a, so no management UI is exposed for them.
 */
export async function getLibraryResourceManagementView(
  input: { userId: string; workspaceId: string; resourceId: string },
  db: LibraryAccessDatabase = prisma
): Promise<LibraryResourceManagementView> {
  const access = await resolveLibraryResourceAccess(
    {
      userId: input.userId,
      workspaceId: input.workspaceId,
      resourceId: input.resourceId,
      action: "read"
    },
    db
  );
  if (!access.ok) {
    throw fromAccessFailure(access);
  }
  if (access.resource.accessScope !== "WORKSPACE") {
    throw new LibraryManagementError(404, "NOT_FOUND", LIBRARY_RESOURCE_NOT_FOUND_MESSAGE);
  }

  const ownerActive = await ownerIsActiveMember(
    db,
    input.workspaceId,
    access.resource.ownerId
  );
  const effectivelyUnowned = access.resource.ownerId === null || !ownerActive;
  const governanceTransfer =
    access.resource.accessScope === "WORKSPACE" &&
    access.resource.state === "ACTIVE" &&
    effectivelyUnowned &&
    isAdminRole(access.membership.role);

  const canTransferOwner = access.permissions.transferOwner || governanceTransfer;
  const [activeTaskReferences, activeProjectReferences, ownerRows] = await Promise.all([
    db.libraryResourceTask.count({
      where: {
        workspaceId: input.workspaceId,
        resourceId: access.resource.id,
        removedAt: null
      }
    }),
    db.libraryResourceProject.count({
      where: {
        workspaceId: input.workspaceId,
        resourceId: access.resource.id,
        removedAt: null
      }
    }),
    canTransferOwner
      ? db.workspaceMembership.findMany({
          where: { workspaceId: input.workspaceId, status: "ACTIVE" },
          select: {
            userId: true,
            user: { select: { name: true, email: true } }
          },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }]
        })
      : Promise.resolve([])
  ]);

  const scopeTransitionEnabled = false;
  const canChangeScope = access.permissions.changeAccessScope && scopeTransitionEnabled;
  const scopeChangeBlockedBy = access.permissions.changeAccessScope
    ? scopeTransitionEnabled
      ? null
      : "RELEASE_GATE"
    : "OWNER_ONLY";

  return {
    resourceId: access.resource.id,
    paperId: access.resource.paperId,
    title: access.resource.title,
    description: access.resource.description,
    ownerId: access.resource.ownerId,
    ownerName: access.resource.ownerNameSnapshot,
    ownerIsActiveMember: ownerActive,
    accessScope: access.resource.accessScope as LibraryAccessScopeValue,
    state: access.resource.state as "ACTIVE" | "ARCHIVED",
    archivedAt: access.resource.archivedAt,
    permissions: access.permissions,
    canEditDescription: access.permissions.editDescription,
    canTransferOwner,
    canChangeScope,
    canArchive: access.permissions.archive,
    canRestore: access.permissions.restore,
    scopeChangeBlockedBy,
    enabledScopes: ENABLED_LIBRARY_SCOPES,
    disabledScopes: [
      {
        scope: "PRIVATE",
        reason: "PRIVATE_GATED",
        message: LIBRARY_SCOPE_PRIVATE_GATED_MESSAGE
      },
      {
        scope: "TASK_PARTICIPANTS",
        reason: "TASK_PARTICIPANTS_UNAVAILABLE",
        message: LIBRARY_SCOPE_TASK_UNAVAILABLE_MESSAGE
      }
    ],
    eligibleOwners: ownerRows.map((row) => ({
      id: row.userId,
      label: row.user.name?.trim() || row.user.email
    })),
    impact: {
      activeTaskReferences,
      activeProjectReferences,
      copiedContentCaveat: true
    }
  };
}

/**
 * Compare-and-set update. A concurrent metadata/scope/owner change bumps
 * `updatedAt`; the stale writer then matches zero rows and must retry against a
 * fresh view instead of overwriting the newer decision.
 */
export async function updateLibraryResourceWithVersionGuard(
  db: Pick<Prisma.TransactionClient, "libraryResource">,
  resource: { id: string; workspaceId: string; state: string; updatedAt: Date },
  data: Prisma.LibraryResourceUncheckedUpdateManyInput
): Promise<void> {
  const updated = await db.libraryResource.updateMany({
    where: {
      id: resource.id,
      workspaceId: resource.workspaceId,
      state: resource.state as "ACTIVE" | "ARCHIVED",
      updatedAt: resource.updatedAt
    },
    data
  });
  if (updated.count !== 1) {
    throw new LibraryManagementError(
      409,
      "CONFLICT",
      "The Library resource changed; reload and try again."
    );
  }
}

export interface UpdateLibraryDescriptionInput {
  userId: string;
  workspaceId: string;
  resourceId: string;
  description: string;
}

/** Update the L1 editable description. Owner/OWNER/ADMIN per the resolver. */
export async function updateLibraryResourceDescription(
  input: UpdateLibraryDescriptionInput,
  db: PrismaClient = prisma
): Promise<LibraryResourceManagementView> {
  const normalized = input.description.trim();
  if (normalized.length > LIBRARY_DESCRIPTION_MAX_LENGTH) {
    throw new LibraryManagementError(
      400,
      "INVALID_INPUT",
      `Description must be at most ${LIBRARY_DESCRIPTION_MAX_LENGTH} characters.`
    );
  }
  const nextDescription = normalized.length > 0 ? normalized : null;

  return db.$transaction(async (tx) => {
    const access = await resolveLibraryResourceAccess(
      {
        userId: input.userId,
        workspaceId: input.workspaceId,
        resourceId: input.resourceId,
        action: "read"
      },
      tx
    );
    if (!access.ok) throw fromAccessFailure(access);
    if (access.resource.accessScope !== "WORKSPACE") {
      throw new LibraryManagementError(404, "NOT_FOUND", LIBRARY_RESOURCE_NOT_FOUND_MESSAGE);
    }
    if (!access.permissions.editDescription) {
      throw new LibraryManagementError(
        403,
        "FORBIDDEN",
        "You do not have permission to edit this Library resource."
      );
    }

    if (access.resource.description === nextDescription) {
      return getLibraryResourceManagementView(input, tx);
    }

    const actor = await resolveActor(tx, input.userId);
    await updateLibraryResourceWithVersionGuard(tx, access.resource, { description: nextDescription });
    await writeLibraryAudit(tx, {
      workspaceId: input.workspaceId,
      actor,
      action: "LIBRARY_METADATA_UPDATED",
      resourceId: access.resource.id,
      metadata: {
        resourceId: access.resource.id,
        paperId: access.resource.paperId,
        field: "description",
        fromLength: access.resource.description?.length ?? 0,
        toLength: nextDescription?.length ?? 0
      }
    });
    return getLibraryResourceManagementView(input, tx);
  });
}

export interface TransferLibraryOwnerInput {
  userId: string;
  workspaceId: string;
  resourceId: string;
  ownerId: string;
}

/**
 * Transfer stewardship to another ACTIVE member of the same Workspace.
 *
 * The current owner may transfer. For a WORKSPACE resource whose owner is
 * missing/inactive (not silently re-assigned on departure), OWNER/ADMIN may
 * assign a new steward. PRIVATE never gets an admin override, and
 * TASK_PARTICIPANTS is outside the enabled surface.
 */
export async function transferLibraryResourceOwner(
  input: TransferLibraryOwnerInput,
  db: PrismaClient = prisma
): Promise<LibraryResourceManagementView> {
  return db.$transaction(async (tx) => {
    const access = await resolveLibraryResourceAccess(
      {
        userId: input.userId,
        workspaceId: input.workspaceId,
        resourceId: input.resourceId,
        action: "read"
      },
      tx
    );
    if (!access.ok) throw fromAccessFailure(access);
    if (access.resource.accessScope !== "WORKSPACE") {
      throw new LibraryManagementError(404, "NOT_FOUND", LIBRARY_RESOURCE_NOT_FOUND_MESSAGE);
    }

    const currentOwnerActive = await ownerIsActiveMember(
      tx,
      input.workspaceId,
      access.resource.ownerId
    );
    const effectivelyUnowned = access.resource.ownerId === null || !currentOwnerActive;
    const governanceTransfer =
      access.resource.state === "ACTIVE" &&
      effectivelyUnowned &&
      isAdminRole(access.membership.role);
    if (!access.permissions.transferOwner && !governanceTransfer) {
      throw new LibraryManagementError(
        403,
        "FORBIDDEN",
        "Only the resource owner may transfer ownership."
      );
    }

    if (input.ownerId === access.resource.ownerId) {
      throw new LibraryManagementError(400, "NO_CHANGE", "That member already owns the resource.");
    }

    const targetMembership = await tx.workspaceMembership.findUnique({
      where: {
        workspaceId_userId: { workspaceId: input.workspaceId, userId: input.ownerId }
      },
      select: { status: true, user: { select: { id: true, name: true, email: true } } }
    });
    if (!targetMembership || targetMembership.status !== "ACTIVE") {
      throw new LibraryManagementError(
        400,
        "INVALID_OWNER",
        "The new owner must be an active member of this Workspace."
      );
    }

    const actor = await resolveActor(tx, input.userId);
    const nextOwnerName = (targetMembership.user.name?.trim() || "Member").slice(0, 200);
    await updateLibraryResourceWithVersionGuard(tx, access.resource, {
      ownerId: targetMembership.user.id,
      ownerNameSnapshot: nextOwnerName
    });
    await writeLibraryAudit(tx, {
      workspaceId: input.workspaceId,
      actor,
      action: "OWNERSHIP_TRANSFERRED",
      resourceId: access.resource.id,
      metadata: {
        resourceId: access.resource.id,
        paperId: access.resource.paperId,
        fromOwnerId: access.resource.ownerId,
        toOwnerId: targetMembership.user.id,
        fromOwnerName: access.resource.ownerNameSnapshot,
        toOwnerName: nextOwnerName
      }
    });
    return getLibraryResourceManagementView(input, tx);
  });
}

export interface ChangeLibraryScopeInput {
  userId: string;
  workspaceId: string;
  resourceId: string;
  accessScope: LibraryAccessScopeValue;
  confirm: boolean;
}

/**
 * Validate and apply an access-scope transition.
 *
 * While the L1a-04 background gaps remain open, PRIVATE is not an enabled
 * target and TASK_PARTICIPANTS is L1b-only. We reject both explicitly rather
 * than pretending the UI disabled them. WORKSPACE is the only enabled scope,
 * so no transition is currently possible; the guarded mutation remains here
 * for the later, separately verified enablement.
 */
export async function changeLibraryResourceAccessScope(
  input: ChangeLibraryScopeInput,
  db: PrismaClient = prisma
): Promise<LibraryResourceManagementView> {
  if (!["WORKSPACE", "PRIVATE", "TASK_PARTICIPANTS"].includes(input.accessScope)) {
    throw new LibraryManagementError(400, "INVALID_INPUT", "Unsupported access scope.");
  }

  return db.$transaction(async (tx) => {
    const access = await resolveLibraryResourceAccess(
      {
        userId: input.userId,
        workspaceId: input.workspaceId,
        resourceId: input.resourceId,
        action: "read"
      },
      tx
    );
    if (!access.ok) throw fromAccessFailure(access);
    if (access.resource.accessScope !== "WORKSPACE") {
      throw new LibraryManagementError(404, "NOT_FOUND", LIBRARY_RESOURCE_NOT_FOUND_MESSAGE);
    }
    if (!access.permissions.changeAccessScope) {
      throw new LibraryManagementError(
        403,
        "FORBIDDEN",
        "Only the resource owner may change its access scope."
      );
    }

    if (!(ENABLED_LIBRARY_SCOPES as readonly string[]).includes(input.accessScope)) {
      const message =
        input.accessScope === "PRIVATE"
          ? LIBRARY_SCOPE_PRIVATE_GATED_MESSAGE
          : LIBRARY_SCOPE_TASK_UNAVAILABLE_MESSAGE;
      throw new LibraryManagementError(409, "SCOPE_UNAVAILABLE", message);
    }
    if (input.accessScope === access.resource.accessScope) {
      throw new LibraryManagementError(400, "NO_CHANGE", "The resource already has that scope.");
    }
    if (!input.confirm) {
      throw new LibraryManagementError(
        400,
        "CONFIRMATION_REQUIRED",
        "Access-scope changes require explicit confirmation."
      );
    }

    // Unreachable while WORKSPACE is the only enabled scope, but kept complete
    // so enabling another scope cannot skip the audit/atomicity requirements.
    const actor = await resolveActor(tx, input.userId);
    await updateLibraryResourceWithVersionGuard(tx, access.resource, {
      accessScope: input.accessScope
    });
    await writeLibraryAudit(tx, {
      workspaceId: input.workspaceId,
      actor,
      action: "LIBRARY_SCOPE_CHANGED",
      resourceId: access.resource.id,
      metadata: {
        resourceId: access.resource.id,
        paperId: access.resource.paperId,
        fromScope: access.resource.accessScope,
        toScope: input.accessScope,
        confirmed: true
      }
    });
    return getLibraryResourceManagementView(input, tx);
  });
}

export interface LibraryLifecycleInput {
  userId: string;
  workspaceId: string;
  resourceId: string;
  /** Lifecycle changes are explicit; the UI confirmation is re-checked here. */
  confirm: boolean;
}

/**
 * Archive or restore one WORKSPACE resource.
 *
 * Archive is reversible retirement: the row and every dependent record stay,
 * the stored scope is unchanged, and the WorkspacePaper state is synchronized
 * in the same transaction so the legacy paper surface cannot disagree.
 * Restore returns both flags to their active values. Repeated requests are
 * deterministic no-ops and do not emit a second audit row.
 */
async function transitionLibraryResourceLifecycle(
  input: LibraryLifecycleInput,
  target: "ARCHIVED" | "ACTIVE",
  db: PrismaClient
): Promise<LibraryResourceManagementView> {
  return db.$transaction(async (tx) => {
    const access = await resolveLibraryResourceAccess(
      {
        userId: input.userId,
        workspaceId: input.workspaceId,
        resourceId: input.resourceId,
        action: "read"
      },
      tx
    );
    if (!access.ok) throw fromAccessFailure(access);
    if (access.resource.accessScope !== "WORKSPACE") {
      throw new LibraryManagementError(404, "NOT_FOUND", LIBRARY_RESOURCE_NOT_FOUND_MESSAGE);
    }

    const isArchive = target === "ARCHIVED";
    const alreadyInTarget = access.resource.state === target;

    // A reader who can neither archive nor restore must not be able to probe
    // or replay lifecycle requests. For an already-transitioned row the owner
    // still has the opposite permission, which makes repeats idempotent.
    if (!access.permissions.archive && !access.permissions.restore) {
      throw new LibraryManagementError(
        403,
        "FORBIDDEN",
        isArchive
          ? "You do not have permission to archive this Library resource."
          : "You do not have permission to restore this Library resource."
      );
    }
    if (!alreadyInTarget) {
      if (isArchive && !access.permissions.archive) {
        throw new LibraryManagementError(
          403,
          "FORBIDDEN",
          "You do not have permission to archive this Library resource."
        );
      }
      if (!isArchive && !access.permissions.restore) {
        throw new LibraryManagementError(
          403,
          "FORBIDDEN",
          "You do not have permission to restore this Library resource."
        );
      }
      if (!input.confirm) {
        throw new LibraryManagementError(
          400,
          "CONFIRMATION_REQUIRED",
          "Archive and restore require explicit confirmation."
        );
      }
    }

    if (alreadyInTarget) {
      return getLibraryResourceManagementView(input, tx);
    }

    const actor = await resolveActor(tx, input.userId);
    const workspacePaperState = isArchive ? "archived" : "visible";
    const archivedAt = isArchive ? new Date() : null;

    // Match the existing save/remove write order (WorkspacePaper first, then
    // LibraryResource) to avoid opposite-order row-lock deadlocks. If the
    // version guard fails, the whole transaction rolls the WorkspacePaper back.
    const workspacePaper = await tx.workspacePaper.updateMany({
      where: {
        workspaceId: input.workspaceId,
        paperId: access.resource.paperId
      },
      data: { state: workspacePaperState }
    });
    if (workspacePaper.count !== 1) {
      throw new LibraryManagementError(
        409,
        "CONFLICT",
        "The Library resource changed; reload and try again."
      );
    }

    await updateLibraryResourceWithVersionGuard(
      tx,
      access.resource,
      isArchive
        ? { state: "ARCHIVED", archivedAt }
        : { state: "ACTIVE", archivedAt: null }
    );
    await writeLibraryAudit(tx, {
      workspaceId: input.workspaceId,
      actor,
      action: isArchive ? "LIBRARY_RESOURCE_ARCHIVED" : "LIBRARY_RESOURCE_RESTORED",
      resourceId: access.resource.id,
      metadata: {
        resourceId: access.resource.id,
        paperId: access.resource.paperId,
        fromState: access.resource.state,
        toState: target,
        workspacePaperState,
        archivedAt: archivedAt ? archivedAt.toISOString() : null,
        confirmed: true
      }
    });
    return getLibraryResourceManagementView(input, tx);
  });
}

export async function archiveLibraryResource(
  input: LibraryLifecycleInput,
  db: PrismaClient = prisma
): Promise<LibraryResourceManagementView> {
  return transitionLibraryResourceLifecycle(input, "ARCHIVED", db);
}

export async function restoreLibraryResource(
  input: LibraryLifecycleInput,
  db: PrismaClient = prisma
): Promise<LibraryResourceManagementView> {
  return transitionLibraryResourceLifecycle(input, "ACTIVE", db);
}

/**
 * Remove one document from the current Workspace Library.
 *
 * "Removal" is the established L1a-07 soft-retirement transition, not a hard
 * delete: the catalog row moves to ARCHIVED, the WorkspacePaper is archived in
 * the same transaction, and the global Paper, PaperFile/blob reference,
 * Document, annotations, comments, readings, Task references and Project
 * references are all retained. Physical PDF deletion is a separate operation
 * and is never implied by a Library removal.
 *
 * Authorization, confirmation, optimistic-concurrency guard and the
 * `LIBRARY_RESOURCE_ARCHIVED` audit event are the same as `archive`: the
 * L1a-03 resolver decides (WORKSPACE owner or OWNER/ADMIN), and PRIVATE /
 * TASK_PARTICIPANTS / cross-Workspace rows stay outside the enabled surface.
 * Repeating the request is an idempotent no-op.
 */
export async function removeLibraryResource(
  input: LibraryLifecycleInput,
  db: PrismaClient = prisma
): Promise<LibraryResourceManagementView> {
  return transitionLibraryResourceLifecycle(input, "ARCHIVED", db);
}

/**
 * Paper-id entry point for the existing remove/archive surface. The service
 * still re-resolves ownership and permissions; the lookup only translates the
 * legacy paper route to the canonical resource id.
 */
export async function archiveLibraryResourceForPaper(
  input: { userId: string; workspaceId: string; paperId: string; confirm?: boolean },
  db: PrismaClient = prisma
): Promise<LibraryResourceManagementView> {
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
    throw new LibraryManagementError(404, "NOT_FOUND", LIBRARY_RESOURCE_NOT_FOUND_MESSAGE);
  }
  return archiveLibraryResource(
    {
      userId: input.userId,
      workspaceId: input.workspaceId,
      resourceId: resource.id,
      confirm: input.confirm ?? true
    },
    db
  );
}
