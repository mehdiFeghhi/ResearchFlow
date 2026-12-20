import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import {
  TASK_DELIVERABLE_KINDS,
  canReadResearchTasks,
  canSubmitTaskDeliverable
} from "@paper-viewer/core/research-tasks";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  createTaskDeliverable,
  findResearchTaskForWrite,
  listResearchTaskDeliverables,
  researchTaskErrorResponse
} from "@/lib/research-tasks";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; taskId: string }> };

const deliverableSchema = z
  .object({
    kind: z.enum(TASK_DELIVERABLE_KINDS),
    paperId: z.string().min(1).max(200).optional(),
    annotationId: z.string().min(1).max(200).optional(),
    topicId: z.string().min(1).max(200).optional(),
    text: z.string().max(20_000).optional()
  })
  .strict()
  .superRefine((value, ctx) => {
    const reject = (message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, message });

    if (value.kind === "PAPER") {
      if (!value.paperId) reject("paperId is required for a PAPER deliverable");
      if (value.annotationId || value.topicId || value.text !== undefined) {
        reject("PAPER accepts only paperId");
      }
    } else if (value.kind === "ANNOTATION") {
      if (!value.paperId || !value.annotationId) {
        reject("paperId and annotationId are required for an ANNOTATION deliverable");
      }
      if (value.topicId || value.text !== undefined) {
        reject("ANNOTATION accepts only paperId and annotationId");
      }
    } else if (value.kind === "TOPIC") {
      if (!value.topicId) reject("topicId is required for a TOPIC deliverable");
      if (value.paperId || value.annotationId || value.text !== undefined) {
        reject("TOPIC accepts only topicId");
      }
    } else if (value.kind === "TEXT") {
      if (!value.text || value.text.trim() === "") {
        reject("text is required for a TEXT deliverable");
      }
      if (value.paperId || value.annotationId || value.topicId) {
        reject("TEXT accepts only text");
      }
    }
  });

const pageQuerySchema = z.object({
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional()
});

/** P4-T04/WF-3A — read one bounded deliverable page for a task. */
async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId, taskId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) {
    return resolved.error;
  }
  if (!canReadResearchTasks(resolved.context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const url = new URL(request.url);
  const parsed = pageQuerySchema.safeParse({
    cursor: url.searchParams.get("cursor") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined
  });
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }

  try {
    const page = await listResearchTaskDeliverables({
      workspaceId,
      taskId,
      ...(parsed.data.cursor === undefined ? {} : { cursor: parsed.data.cursor }),
      ...(parsed.data.limit === undefined ? {} : { limit: parsed.data.limit })
    });
    return Response.json(page);
  } catch (error) {
    return researchTaskErrorResponse(error);
  }
}

/**
 * P4-T04 — submit a typed deliverable.
 * Submission: task creator, current assignee, or OWNER/ADMIN.
 */
async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId, taskId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) {
    return resolved.error;
  }

  const existing = await findResearchTaskForWrite({ workspaceId, taskId });
  if (!existing) {
    return Response.json({ error: "Task not found", code: "TASK_NOT_FOUND" }, { status: 404 });
  }
  const isAssignee = existing.assignments.some(
    (assignment) => assignment.assigneeId === resolved.context.user.id
  );
  if (
    !canSubmitTaskDeliverable(
      resolved.context.role,
      existing.createdById === resolved.context.user.id,
      isAssignee
    )
  ) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  if (existing.archivedAt !== null) {
    return Response.json({ error: "Task is archived", code: "TASK_ARCHIVED" }, { status: 409 });
  }

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = deliverableSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }

  try {
    const task = await createTaskDeliverable({
      workspaceId,
      taskId,
      kind: parsed.data.kind,
      ...(parsed.data.paperId === undefined ? {} : { paperId: parsed.data.paperId }),
      ...(parsed.data.annotationId === undefined ? {} : { annotationId: parsed.data.annotationId }),
      ...(parsed.data.topicId === undefined ? {} : { topicId: parsed.data.topicId }),
      ...(parsed.data.text === undefined ? {} : { text: parsed.data.text }),
      actor: resolved.context.user
    });
    return Response.json({ task }, { status: 201 });
  } catch (error) {
    return researchTaskErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const POST = withApiCorrelation(POSTHandler);
