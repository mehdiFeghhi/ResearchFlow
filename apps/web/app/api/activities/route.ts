/** P1-T05 — workspace activity feed (general application events, not an audit log). */
import { z } from "zod";
import { prisma } from "@paper-viewer/db";
import { getCurrentUser } from "@/lib/auth";
import { listActivities } from "@/lib/background/activities";

const ACTIVITY_TYPES = [
  "PAPER_CREATED", "PAPER_UPDATED", "PAPER_DELETED", "PDF_UPLOADED",
  "PAPER_PROCESSED", "AI_ANALYSIS_REQUESTED", "AI_ANALYSIS_COMPLETED",
  "RESEARCH_COLLECTION_MODIFIED", "USER_SETTINGS_CHANGED",
  "TASK_CREATED", "TASK_COMPLETED", "TASK_FAILED", "TASK_CANCELLED",
  // P3-T04 contribution events. Copy/UI for these is T07; the feed itself is
  // unchanged and simply exposes the stored rows.
  "ANNOTATION_CREATED", "ANNOTATION_UPDATED", "ANNOTATION_DELETED",
  "COMMENT_CREATED", "COMMENT_UPDATED", "COMMENT_DELETED", "CONTENT_SHARED"
] as const;

const querySchema = z.object({
  type: z.enum(ACTIVITY_TYPES).optional(),
  resourceType: z.string().max(100).optional(),
  resourceId: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional()
});

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required" }, { status: 401 });

  const url = new URL(request.url);
  const parsed = querySchema.safeParse({
    type: url.searchParams.get("type") ?? undefined,
    resourceType: url.searchParams.get("resourceType") ?? undefined,
    resourceId: url.searchParams.get("resourceId") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined
  });
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", details: parsed.error.issues }, { status: 400 });
  }

  const filters = parsed.data;
  const activities = await listActivities(prisma, user.workspaceId, {
    ...(filters.type ? { type: filters.type } : {}),
    ...(filters.resourceType ? { resourceType: filters.resourceType } : {}),
    ...(filters.resourceId ? { resourceId: filters.resourceId } : {}),
    ...(filters.limit ? { limit: filters.limit } : {})
  });
  return Response.json({ activities });
}
