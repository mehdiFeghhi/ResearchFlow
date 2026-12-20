import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  ACTIVITY_REVIEW_VALUES,
  ACTIVITY_SOURCE_VALUES,
  activityErrorResponse,
  manualSchema,
  parseDate,
  parseNumber,
  validationError
} from "@/lib/activity/api";
import { createManualActivity, listActivities } from "@/lib/activity/service";
import type { ActivityReviewStatusValue, ActivitySourceValue } from "@paper-viewer/core/activity-tracking";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string }> };

async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  const url = new URL(request.url);
  const source = url.searchParams.get("source");
  const reviewStatus = url.searchParams.get("reviewStatus");
  if (source && !(ACTIVITY_SOURCE_VALUES as readonly string[]).includes(source)) {
    return validationError("Invalid source filter.");
  }
  if (
    reviewStatus &&
    !(ACTIVITY_REVIEW_VALUES as readonly string[]).includes(reviewStatus)
  ) {
    return validationError("Invalid review status filter.");
  }
  try {
    const page = await listActivities({
      workspaceId,
      viewer: resolved.context.user,
      role: resolved.context.role,
      filters: {
        ...(parseDate(url.searchParams.get("from")) === undefined
          ? {}
          : { from: parseDate(url.searchParams.get("from"))! }),
        ...(parseDate(url.searchParams.get("to")) === undefined
          ? {}
          : { toExclusive: parseDate(url.searchParams.get("to"))! }),
        ...(url.searchParams.get("projectId")
          ? { projectId: url.searchParams.get("projectId")! }
          : {}),
        ...(url.searchParams.get("taskId")
          ? { taskId: url.searchParams.get("taskId")! }
          : {}),
        ...(url.searchParams.get("categoryId")
          ? { categoryId: url.searchParams.get("categoryId")! }
          : {}),
        ...(url.searchParams.get("userId")
          ? { userId: url.searchParams.get("userId")! }
          : {}),
        ...(source ? { source: source as ActivitySourceValue } : {}),
        ...(reviewStatus
          ? { reviewStatus: reviewStatus as ActivityReviewStatusValue }
          : {}),
        ...(url.searchParams.get("q") ? { q: url.searchParams.get("q")! } : {}),
        includeDeleted:
          url.searchParams.get("includeDeleted") === "true" ||
          url.searchParams.get("includeDeleted") === "1",
        ...(url.searchParams.get("cursor")
          ? { cursor: url.searchParams.get("cursor")! }
          : {}),
        limit: Math.min(Math.max(parseNumber(url.searchParams.get("limit")) ?? 25, 1), 100)
      }
    });
    return Response.json(page);
  } catch (error) {
    return activityErrorResponse(error);
  }
}

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = manualSchema.safeParse(jsonBody.value);
  if (!parsed.success) return validationError();
  const startedAt = new Date(parsed.data.startedAt);
  const endedAt = parsed.data.endedAt ? new Date(parsed.data.endedAt) : undefined;
  if (Number.isNaN(startedAt.getTime()) || (endedAt && Number.isNaN(endedAt.getTime()))) {
    return validationError("Invalid timestamp.");
  }
  try {
    return Response.json(
      await createManualActivity({
        workspaceId,
        actor: resolved.context.user,
        role: resolved.context.role,
        input: {
          mode: parsed.data.mode,
          startedAt,
          ...(endedAt ? { endedAt } : {}),
          ...(parsed.data.durationSeconds
            ? { durationSeconds: parsed.data.durationSeconds }
            : {}),
          description: parsed.data.description,
          categoryId: parsed.data.categoryId,
          projectId: parsed.data.projectId,
          taskId: parsed.data.taskId,
          ...(parsed.data.contexts ? { contexts: parsed.data.contexts } : {}),
          timezone: parsed.data.timezone
        }
      }),
      { status: 201 }
    );
  } catch (error) {
    return activityErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const POST = withApiCorrelation(POSTHandler);
