import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  ContributionValidationError,
  listContributions,
  parseContributionQuery
} from "@/lib/contributions";
import { topicErrorResponse } from "@/lib/topic-service";
import { TopicGraphError } from "@paper-viewer/db/topic-graph";

type Params = { params: Promise<{ workspaceId: string }> };

/**
 * P3-T06 — read-only, visibility-filtered Workspace Contribution View.
 * READ context: an ARCHIVED workspace remains readable (writes are rejected by
 * `resolveApiWorkspace(..., { writable: true })` elsewhere). A non-member gets
 * 404 from the resolver without any existence leak.
 */
async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) {
    return resolved.error;
  }

  try {
    const filters = parseContributionQuery(new URL(request.url));
    const page = await listContributions({
      ...filters,
      workspaceId,
      viewerId: resolved.context.user.id
    });
    return Response.json(page);
  } catch (error) {
    if (error instanceof ContributionValidationError) {
      return Response.json({ error: error.message, code: error.code }, { status: error.status });
    }
    if (error instanceof TopicGraphError) {
      return topicErrorResponse(error);
    }
    throw error;
  }
}

export const GET = withApiCorrelation(GETHandler);
