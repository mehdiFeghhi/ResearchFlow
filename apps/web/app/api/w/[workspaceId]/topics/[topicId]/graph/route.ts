import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { canReadTopicGraph } from "@paper-viewer/core/permissions";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  booleanParam,
  forbiddenError,
  integerParam,
  relationTypesParam,
  validationError
} from "@/lib/topic-api";
import { getTopicGraph, topicErrorResponse } from "@/lib/topic-service";

type Params = { params: Promise<{ workspaceId: string; topicId: string }> };

/**
 * Bounded Topic-centered graph.
 *
 * `depth` and `nodeLimit` bound this response only. They are not domain caps:
 * the stored hierarchy and semantic graph may be deeper/larger.
 */
async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId, topicId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) {
    return resolved.error;
  }
  if (!canReadTopicGraph(resolved.context.role)) {
    return forbiddenError();
  }

  const url = new URL(request.url);
  let types;
  try {
    types = relationTypesParam(url);
  } catch (error) {
    return validationError(error instanceof Error ? error.message : "Invalid relation type");
  }

  try {
    const depth = integerParam(url, "depth", undefined);
    const nodeLimit = integerParam(url, "limit", undefined);
    const graph = await getTopicGraph(prisma, {
      workspaceId,
      rootTopicId: topicId,
      ...(depth === undefined ? {} : { depth }),
      ...(nodeLimit === undefined ? {} : { nodeLimit }),
      includeHierarchy: booleanParam(url, "includeHierarchy", true),
      includeArchived: booleanParam(url, "includeArchived", false),
      ...(types === undefined ? {} : { types })
    });
    return Response.json({ graph });
  } catch (error) {
    return topicErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
