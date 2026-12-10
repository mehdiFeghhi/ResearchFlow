import { prisma } from "@paper-viewer/db";
import type { Prisma, PrismaClient } from "@prisma/client";
import type { ActivityContextTypeValue } from "@paper-viewer/core/activity-tracking";
import { ActivityError } from "./types";

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * M8 — server-side context validation.
 *
 * The client may name a context, but the server proves the referenced row
 * belongs to the resolved Workspace before it is persisted. A Paper is proven
 * through `WorkspacePaper`, so a global Paper outside the library cannot be
 * attached.
 */
export async function resolveContextLabel(
  db: Db,
  workspaceId: string,
  contextType: ActivityContextTypeValue,
  contextId: string
): Promise<string> {
  if (contextType === "WORKSPACE") {
    if (contextId !== workspaceId) {
      throw new ActivityError("CONTEXT_NOT_FOUND", "Workspace context not found", 404);
    }
    const workspace = await db.workspace.findUnique({
      where: { id: workspaceId },
      select: { name: true }
    });
    if (!workspace) {
      throw new ActivityError("CONTEXT_NOT_FOUND", "Workspace context not found", 404);
    }
    return workspace.name;
  }

  if (contextType === "PROJECT") {
    const project = await db.project.findUnique({
      where: { workspaceId_id: { workspaceId, id: contextId } },
      select: { name: true }
    });
    if (!project) {
      throw new ActivityError("CONTEXT_NOT_FOUND", "Project context not found", 404);
    }
    return project.name;
  }

  if (contextType === "TASK") {
    const task = await db.researchTask.findUnique({
      where: { workspaceId_id: { workspaceId, id: contextId } },
      select: { title: true }
    });
    if (!task) {
      throw new ActivityError("CONTEXT_NOT_FOUND", "Task context not found", 404);
    }
    return task.title;
  }

  if (contextType === "PAPER") {
    const paper = await db.workspacePaper.findUnique({
      where: { workspaceId_paperId: { workspaceId, paperId: contextId } },
      select: { paper: { select: { title: true } } }
    });
    if (!paper) {
      throw new ActivityError("CONTEXT_NOT_FOUND", "Paper context not found", 404);
    }
    return paper.paper.title;
  }

  if (contextType === "TOPIC") {
    const topic = await db.topic.findUnique({
      where: { id: contextId },
      select: { name: true, workspaceId: true }
    });
    if (!topic || topic.workspaceId !== workspaceId) {
      throw new ActivityError("CONTEXT_NOT_FOUND", "Topic context not found", 404);
    }
    return topic.name;
  }

  const resource = await db.libraryResource.findUnique({
    where: { id: contextId },
    select: { title: true, workspaceId: true }
  });
  if (!resource || resource.workspaceId !== workspaceId) {
    throw new ActivityError("CONTEXT_NOT_FOUND", "Library resource context not found", 404);
  }
  return resource.title;
}

export type ContextInput = {
  contextType: ActivityContextTypeValue;
  contextId: string;
  label?: string | null | undefined;
  source?: "EXPLICIT" | "INFERRED" | undefined;
  isPrimary?: boolean | undefined;
};
