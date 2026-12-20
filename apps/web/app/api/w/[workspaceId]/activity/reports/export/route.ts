import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  ACTIVITY_PRESETS,
  ACTIVITY_REVIEW_VALUES,
  ACTIVITY_SCOPES,
  ACTIVITY_SOURCE_VALUES,
  activityErrorResponse,
  validationError
} from "@/lib/activity/api";
import { exportActivityReportCsv } from "@/lib/activity/reports";
import type {
  ActivityReviewStatusValue,
  ActivitySourceValue,
  TimeReportPreset,
  TimeReportScope
} from "@paper-viewer/core/activity-tracking";

type Params = { params: Promise<{ workspaceId: string }> };

async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  const url = new URL(request.url);
  const scope = url.searchParams.get("scope") ?? "personal";
  const preset = url.searchParams.get("preset") ?? "this_week";
  if (!(ACTIVITY_SCOPES as readonly string[]).includes(scope)) {
    return validationError("Invalid report scope.");
  }
  if (!(ACTIVITY_PRESETS as readonly string[]).includes(preset)) {
    return validationError("Invalid report preset.");
  }
  const source = url.searchParams.get("source");
  const reviewStatus = url.searchParams.get("reviewStatus");
  if (source && !(ACTIVITY_SOURCE_VALUES as readonly string[]).includes(source)) {
    return validationError("Invalid source filter.");
  }
  if (
    reviewStatus &&
    !(ACTIVITY_REVIEW_VALUES as readonly string[]).includes(reviewStatus)
  ) {
    return validationError("Invalid review filter.");
  }
  try {
    const csv = await exportActivityReportCsv({
      workspaceId,
      viewer: resolved.context.user,
      role: resolved.context.role,
      scope: scope as TimeReportScope,
      preset: preset as TimeReportPreset,
      ...(url.searchParams.get("from") ? { fromKey: url.searchParams.get("from")! } : {}),
      ...(url.searchParams.get("to") ? { toKey: url.searchParams.get("to")! } : {}),
      timezone: url.searchParams.get("timezone"),
      filters: {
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
          : {})
      }
    });
    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="research-activity.csv"',
        "Cache-Control": "private, no-store"
      }
    });
  } catch (error) {
    return activityErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
