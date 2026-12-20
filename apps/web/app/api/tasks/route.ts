/** P1-T05 — create and list durable background tasks (workspace + creator scoped). */
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@paper-viewer/db";
import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import { getCurrentUser } from "@/lib/auth";
import { bindLogContext } from "@/lib/logging/context";
import { withApiCorrelation, withRequestLogging } from "@/lib/logging/http";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { canAccessPaperForUser, canUsePaperForEmbedding } from "@/lib/paper-access";
import { recordActivity } from "@/lib/background/activities";
import { findHandler } from "@/lib/background/handlers";
import { sanitizeMetadata } from "@/lib/background/sanitize";
import { createTask, listTasks } from "@/lib/background/store";
import { serializeTask, serializeTaskForViewer } from "@/lib/background/serialize";
import { listReadableLibraryPaperIds } from "@/lib/library-access";
import { TASK_STATUSES } from "@/lib/background/task-state";
import { EMBEDDING_HANDLERS, EMBEDDING_TASK_TYPE } from "@/lib/embedding/task-handler";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

const createSchema = z.object({
  type: z.string().min(1).max(100),
  payload: z.record(z.string(), z.unknown()).optional(),
  idempotencyKey: z.string().min(1).max(200).optional(),
  runAfter: z.string().datetime().optional(),
  paperId: z.string().min(1).max(200).optional(),
  maxAttempts: z.number().int().min(1).max(10).optional()
});

const listSchema = z.object({
  status: z.enum(TASK_STATUSES).optional(),
  type: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional()
});

const log = createLogger({ category: "TASKS_AND_BACKGROUND_JOBS", subsystem: "WORKER" });

async function createTaskHandler(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required" }, { status: 401 });
  bindLogContext({ userId: user.id, workspaceId: user.workspaceId, operation: "createBackgroundTask" });

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = createSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", details: parsed.error.issues }, { status: 400 });
  }
  const input = parsed.data;
  // Only registered task types can be enqueued; no arbitrary code execution.
  if (!findHandler(input.type, EMBEDDING_HANDLERS)) {
    return Response.json({ error: "Unknown task type" }, { status: 400 });
  }
  // Embedding tasks spend the workspace's paid provider quota and need a paper.
  if (input.type === EMBEDDING_TASK_TYPE) {
    if (!canManageWorkspaceSettings(user.role)) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }
    if (!input.paperId) {
      return Response.json({ error: "paperId is required for embedding tasks" }, { status: 400 });
    }
  }
  if (input.paperId) {
    // Embedding tasks must use the same workspace-owned relationship the
    // worker re-checks; other task types keep the broader access rule.
    const paperAllowed =
      input.type === EMBEDDING_TASK_TYPE
        ? await canUsePaperForEmbedding(user.id, user.workspaceId, input.paperId)
        : await canAccessPaperForUser(user.id, user.workspaceId, input.paperId);
    if (!paperAllowed) return Response.json({ error: "Paper not found" }, { status: 404 });
  }

  const sanitized = sanitizeMetadata(input.payload) ?? {};
  const payload = {
    ...sanitized,
    ...(input.paperId ? { paperId: input.paperId } : {})
  };
  const task = await createTask(prisma, {
    workspaceId: user.workspaceId,
    createdById: user.id,
    type: input.type,
    payload: payload as Prisma.InputJsonValue,
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    ...(input.runAfter ? { runAfter: new Date(input.runAfter) } : {}),
    ...(input.maxAttempts ? { maxAttempts: input.maxAttempts } : {})
  });
  log.info(LOG_EVENTS.JOB_CREATED, {
    message: "Background task created",
    jobId: task.id,
    workspaceId: user.workspaceId,
    userId: user.id,
    resourceType: "BackgroundTask",
    resourceId: task.id,
    metadata: { type: task.type, maxAttempts: task.maxAttempts }
  });
  await recordActivity(prisma, {
    workspaceId: user.workspaceId,
    actorId: user.id,
    type: "TASK_CREATED",
    resourceType: "task",
    resourceId: task.id,
    metadata: { type: task.type, ...(input.paperId ? { paperId: input.paperId } : {}) }
  });

  return Response.json({ task: serializeTask(task) }, { status: 201 });
}

export const POST = withRequestLogging(createTaskHandler, {
  route: "/api/tasks",
  operation: "createBackgroundTask"
});

async function GETHandler(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required" }, { status: 401 });

  const url = new URL(request.url);
  const parsed = listSchema.safeParse({
    status: url.searchParams.get("status") ?? undefined,
    type: url.searchParams.get("type") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined
  });
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", details: parsed.error.issues }, { status: 400 });
  }

  const admin = canManageWorkspaceSettings(user.role);
  const filters = parsed.data;
  const tasks = await listTasks(prisma, user.workspaceId, {
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.type ? { type: filters.type } : {}),
    ...(filters.limit ? { limit: filters.limit } : {}),
    ...(admin ? {} : { createdById: user.id })
  });
  const readablePaperIds = new Set(
    await listReadableLibraryPaperIds(user.id, user.workspaceId)
  );
  return Response.json({
    tasks: tasks.map((task) => serializeTaskForViewer(task, readablePaperIds))
  });
}

export const GET = withApiCorrelation(GETHandler);
