import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { canReadTopics } from "@paper-viewer/core/permissions";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { booleanParam, forbiddenError } from "@/lib/topic-api";
import { getWorkspaceHierarchy } from "@/lib/topic-service";

type Params = { params: Promise<{ workspaceId: string }> };

/** Flat hierarchy view: every node keeps an explicit parentId and cached depth. */
async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) {
    return resolved.error;
  }
  if (!canReadTopics(resolved.context.role)) {
    return forbiddenError();
  }

  const includeArchived = booleanParam(new URL(request.url), "includeArchived", false);
  const hierarchy = await getWorkspaceHierarchy(prisma, { workspaceId, includeArchived });
  return Response.json(hierarchy);
}

export const GET = withApiCorrelation(GETHandler);
