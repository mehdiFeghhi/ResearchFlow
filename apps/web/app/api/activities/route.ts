import { withApiCorrelation } from "@/lib/logging/http";
/** P1-T05 — workspace activity feed (general application events, not an audit log). */
import { z } from "zod";
import { prisma } from "@paper-viewer/db";
import { getCurrentUser } from "@/lib/auth";
import { filterVisibleJourneyActivities } from "@/lib/journey";
import { listReadableLibraryPaperIds } from "@/lib/library-access";
import {
  ActivityValidationError,
  listActivities
} from "@/lib/background/activities";

const ACTIVITY_TYPES = [
  "PAPER_CREATED", "PAPER_UPDATED", "PAPER_DELETED", "PDF_UPLOADED",
  "PAPER_PROCESSED", "AI_ANALYSIS_REQUESTED", "AI_ANALYSIS_COMPLETED",
  "RESEARCH_COLLECTION_MODIFIED", "USER_SETTINGS_CHANGED",
  "TASK_CREATED", "TASK_COMPLETED", "TASK_FAILED", "TASK_CANCELLED",
  // P3-T04 contribution events. Copy/UI for these is T07; the feed itself is
  // unchanged and simply exposes the stored rows.
  "ANNOTATION_CREATED", "ANNOTATION_UPDATED", "ANNOTATION_DELETED",
  "COMMENT_CREATED", "COMMENT_UPDATED", "COMMENT_DELETED", "CONTENT_SHARED",
  // P4-T05 — human ResearchTask activity. Distinct from the machine TASK_* set.
  "RESEARCH_TASK_CREATED", "RESEARCH_TASK_UPDATED", "RESEARCH_TASK_STATUS_CHANGED",
  "RESEARCH_TASK_ASSIGNED", "RESEARCH_TASK_UNASSIGNED", "RESEARCH_TASK_ARCHIVED",
  "RESEARCH_TASK_DEPENDENCY_ADDED", "RESEARCH_TASK_DEPENDENCY_REMOVED",
  "RESEARCH_TASK_DELIVERABLE_SUBMITTED", "RESEARCH_TASK_DELIVERABLE_WITHDRAWN",
  // P5-T03 — discussion and explicit publication.
  "DISCUSSION_CREATED", "DISCUSSION_UPDATED", "DISCUSSION_DELETED", "CONTENT_PUBLISHED",
  // P5-T04 — WORKSPACE-visible reading-report/finding contribution events.
  "READING_REPORT_CREATED", "READING_REPORT_UPDATED", "READING_REPORT_ARCHIVED",
  "RESEARCH_FINDING_CREATED", "RESEARCH_FINDING_UPDATED", "RESEARCH_FINDING_ARCHIVED",
  // WF-1 — Journey path/node mutations. Rows are filtered below through the
  // Journey visibility helper before they leave the API.
  "JOURNEY_PATH_CREATED", "JOURNEY_PATH_UPDATED", "JOURNEY_PATH_ARCHIVED",
  "JOURNEY_PATH_RESTORED", "JOURNEY_NODE_ADDED", "JOURNEY_NODE_REMOVED",
  "JOURNEY_NODE_STATUS_CHANGED", "JOURNEY_NODE_MOVED"
] as const;

const querySchema = z.object({
  type: z.enum(ACTIVITY_TYPES).optional(),
  resourceType: z.string().max(100).optional(),
  resourceId: z.string().max(200).optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional()
});

async function GETHandler(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required" }, { status: 401 });

  const url = new URL(request.url);
  const parsed = querySchema.safeParse({
    type: url.searchParams.get("type") ?? undefined,
    resourceType: url.searchParams.get("resourceType") ?? undefined,
    resourceId: url.searchParams.get("resourceId") ?? undefined,
    cursor: url.searchParams.get("cursor") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined
  });
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", details: parsed.error.issues }, { status: 400 });
  }

  const filters = parsed.data;
  try {
    const page = await listActivities(prisma, user.workspaceId, {
      ...(filters.type ? { type: filters.type } : {}),
      ...(filters.resourceType ? { resourceType: filters.resourceType } : {}),
      ...(filters.resourceId ? { resourceId: filters.resourceId } : {}),
      ...(filters.cursor ? { cursor: filters.cursor } : {}),
      ...(filters.limit ? { limit: filters.limit } : {})
    });
    const readablePaperIds = new Set(
      await listReadableLibraryPaperIds(user.id, user.workspaceId)
    );
    const paperFiltered = page.activities.filter((activity) => {
      if (!activity || typeof activity !== "object") return true;
      const row = activity as {
        resourceType?: unknown;
        resourceId?: unknown;
        metadata?: unknown;
      };
      let paperId: unknown;
      if (row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)) {
        paperId = (row.metadata as Record<string, unknown>).paperId;
      }
      if (
        paperId === undefined &&
        typeof row.resourceType === "string" &&
        /paper/i.test(row.resourceType) &&
        typeof row.resourceId === "string"
      ) {
        paperId = row.resourceId;
      }
      return typeof paperId !== "string" || readablePaperIds.has(paperId);
    });
    const activities = await filterVisibleJourneyActivities({
      workspaceId: user.workspaceId,
      viewerId: user.id,
      activities: paperFiltered
    });
    return Response.json({ ...page, activities });
  } catch (error) {
    if (error instanceof ActivityValidationError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}

export const GET = withApiCorrelation(GETHandler);
