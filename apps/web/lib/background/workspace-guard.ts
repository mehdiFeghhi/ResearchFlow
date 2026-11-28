import { prisma } from "@paper-viewer/db";
import { taskWorkspacePolicy } from "./task-types";
import type { WorkspaceAuthorizationCheck } from "./worker";

/**
 * P1/D-09b + P1-T10-B — execution-time authorization. A task's workspaceId was
 * assigned server-side at creation; the worker never accepts a client-supplied
 * id. Before running, re-verify that:
 *
 *  1. the workspace still exists, is not deleted and is ACTIVE;
 *  2. the creator's membership is still ACTIVE for USER-owned tasks. The
 *     approved contract permits SYSTEM-owned tasks to run without a human
 *     creator; those are declared server-side in `task-types.ts` and a payload
 *     field can never opt a task out of the membership check;
 *  3. any referenced WorkspacePaper still belongs to the workspace AND is in
 *     the visible library state — an archived paper is no longer executable.
 */
export const verifyTaskWorkspace: WorkspaceAuthorizationCheck = async ({ workspaceId, task }) => {
  const workspace = await prisma.workspace.findUnique({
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
    const membership = await prisma.workspaceMembership.findUnique({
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
    const link = await prisma.workspacePaper.findUnique({
      where: { workspaceId_paperId: { workspaceId, paperId } },
      select: { state: true }
    });
    if (!link) {
      return { ok: false, reason: "resource no longer in workspace" };
    }
    if (link.state !== "visible") {
      return { ok: false, reason: "resource archived in workspace" };
    }
  }
  return { ok: true };
};

/**
 * P1-T10-B — execution-time guard for deferred (`after()`) writes and cron
 * work that is not represented by a BackgroundTask. The workspace and, when
 * supplied, the paper link must still be live at the moment the callback runs;
 * a context captured at request time is never sufficient.
 */
export async function canRunDeferredWorkspaceWrite(workspaceId: string, paperId?: string): Promise<boolean> {
  const workspace = await prisma.workspace.findFirst({
    where: { id: workspaceId, status: "ACTIVE", deletedAt: null },
    select: { id: true }
  });
  if (!workspace) return false;
  if (paperId) {
    const link = await prisma.workspacePaper.findFirst({
      where: { workspaceId, paperId, state: "visible" },
      select: { id: true }
    });
    return link !== null;
  }
  return true;
}
