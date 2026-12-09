import { prisma } from "@paper-viewer/db";
import type { PrismaClient } from "@prisma/client";
import { taskWorkspacePolicy } from "./task-types";
import type { WorkspaceAuthorizationCheck } from "./worker";
import {
  DOCUMENT_CHUNK_TASK_TYPE,
  DOCUMENT_EXTRACT_TASK_TYPE
} from "../documents/document-task-types";

/**
 * P1/D-09b + P1-T10-B + L1a-09 — execution-time authorization.
 *
 * A task's workspaceId was assigned server-side at creation; the worker never
 * accepts a client-supplied id. Before running, re-verify that:
 *
 *  1. the workspace still exists, is not deleted and is ACTIVE;
 *  2. the creator's membership is still ACTIVE for USER-owned tasks. The
 *     approved contract permits SYSTEM-owned tasks to run without a human
 *     creator; those are declared server-side in `task-types.ts` and a payload
 *     field can never opt a task out of the membership check;
 *  3. any referenced WorkspacePaper still belongs to the workspace, is visible,
 *     has a catalog row, and that row is an ACTIVE WORKSPACE resource. This
 *     closes the L1a-04 scope-narrowing gap for the current WORKSPACE-only
 *     release and fails closed if a narrower/archived resource is encountered.
 */
export function createTaskWorkspaceVerifier(
  db: PrismaClient = prisma
): WorkspaceAuthorizationCheck {
  return async ({ workspaceId, task }) => {
    const workspace = await db.workspace.findUnique({
      where: { id: workspaceId },
      select: { status: true, deletedAt: true }
    });
    if (!workspace || workspace.deletedAt !== null) {
      return { ok: false, reason: "workspace unavailable" };
    }
    if (workspace.status !== "ACTIVE") {
      return { ok: false, reason: "workspace archived" };
    }

    const policy = taskWorkspacePolicy(task.type);
    if (policy.ownership === "USER") {
      const membership = await db.workspaceMembership.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: task.createdById } },
        select: { status: true }
      });
      if (!membership || membership.status !== "ACTIVE") {
        return { ok: false, reason: "creator membership no longer active" };
      }
    }

    const payload =
      typeof task.payload === "object" && task.payload !== null && !Array.isArray(task.payload)
        ? (task.payload as Record<string, unknown>)
        : {};
    const paperId = payload.paperId;
    if (typeof paperId === "string" && paperId.length > 0) {
      const link = await db.workspacePaper.findUnique({
        where: { workspaceId_paperId: { workspaceId, paperId } },
        select: {
          state: true,
          libraryResource: { select: { accessScope: true, state: true, ownerId: true } }
        }
      });
      if (!link) {
        return { ok: false, reason: "resource no longer in workspace" };
      }
      if (link.state !== "visible") {
        return { ok: false, reason: "resource archived in workspace" };
      }

      const workspaceReadable =
        link.libraryResource !== null &&
        link.libraryResource.accessScope === "WORKSPACE" &&
        link.libraryResource.state === "ACTIVE";

      // T3-6/D-T36-06 — Document Intelligence may process a PRIVATE resource
      // only for that resource's owner. The task creator is the server-resolved
      // actor; a payload field can never grant this. WORKSPACE behavior above
      // is unchanged.
      const isDocumentProcessingTask =
        task.type === DOCUMENT_EXTRACT_TASK_TYPE || task.type === DOCUMENT_CHUNK_TASK_TYPE;
      const privateOwnerReadable =
        isDocumentProcessingTask &&
        link.libraryResource !== null &&
        link.libraryResource.accessScope === "PRIVATE" &&
        link.libraryResource.state === "ACTIVE" &&
        link.libraryResource.ownerId !== null &&
        link.libraryResource.ownerId === task.createdById;

      if (!workspaceReadable && !privateOwnerReadable) {
        return { ok: false, reason: "resource no longer readable under the current scope" };
      }
    }
    return { ok: true };
  };
}

export const verifyTaskWorkspace: WorkspaceAuthorizationCheck = createTaskWorkspaceVerifier();

/**
 * P1-T10-B + L1a-09 — execution-time guard for deferred (`after()`) writes and
 * cron work that is not represented by a BackgroundTask. The workspace, the
 * requesting member (when supplied), the paper link and the current catalog
 * scope must all still be live at the moment the callback runs.
 *
 * `userId` is optional only for genuinely system-owned callers; every
 * user-triggered `after()` path passes the original requester so membership
 * revocation cannot leave an authorized-looking callback behind.
 */
export function createDeferredWorkspaceGuard(
  db: PrismaClient = prisma
): (workspaceId: string, paperId?: string, userId?: string) => Promise<boolean> {
  return async (workspaceId, paperId, userId) => {
    const workspace = await db.workspace.findFirst({
      where: { id: workspaceId, status: "ACTIVE", deletedAt: null },
      select: { id: true }
    });
    if (!workspace) return false;

    if (userId) {
      const membership = await db.workspaceMembership.findUnique({
        where: { workspaceId_userId: { workspaceId, userId } },
        select: { status: true }
      });
      if (!membership || membership.status !== "ACTIVE") return false;
    }

    if (paperId) {
      const link = await db.workspacePaper.findFirst({
        where: { workspaceId, paperId, state: "visible" },
        select: {
          id: true,
          libraryResource: { select: { accessScope: true, state: true } }
        }
      });
      if (!link) return false;
      if (
        !link.libraryResource ||
        link.libraryResource.accessScope !== "WORKSPACE" ||
        link.libraryResource.state !== "ACTIVE"
      ) {
        return false;
      }
    }
    return true;
  };
}

export const canRunDeferredWorkspaceWrite = createDeferredWorkspaceGuard();
