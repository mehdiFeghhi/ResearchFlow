import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { prisma } from "@paper-viewer/db";
import { canCreateTopicRelation, canReadTopics } from "@paper-viewer/core/permissions";
import { TOPIC_RELATION_TYPES } from "@paper-viewer/core/topic-graph";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  forbiddenError,
  integerParam,
  relationDirectionParam,
  relationTypesParam,
  topicIdParam,
  validationError
} from "@/lib/topic-api";
import {
  createTopicRelation,
  listTopicRelations,
  topicErrorResponse
} from "@/lib/topic-service";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string }> };

const createRelationSchema = z.object({
  sourceTopicId: z.string().min(1).max(200),
  targetTopicId: z.string().min(1).max(200),
  type: z.enum(TOPIC_RELATION_TYPES)
});

async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) {
    return resolved.error;
  }
  if (!canReadTopics(resolved.context.role)) {
    return forbiddenError();
  }

  const url = new URL(request.url);
  let types;
  let direction;
  try {
    types = relationTypesParam(url);
    direction = relationDirectionParam(url);
  } catch (error) {
    return validationError(error instanceof Error ? error.message : "Invalid relation filter");
  }

  try {
    const limit = integerParam(url, "limit", undefined);
    const topicId = topicIdParam(url);
    const relations = await listTopicRelations(prisma, {
      workspaceId,
      ...(topicId === undefined ? {} : { topicId }),
      direction,
      ...(types === undefined ? {} : { types }),
      ...(limit === undefined ? {} : { limit })
    });
    return Response.json({ relations });
  } catch (error) {
    return topicErrorResponse(error);
  }
}

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) {
    return resolved.error;
  }
  if (!canCreateTopicRelation(resolved.context.role)) {
    return forbiddenError();
  }

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = createRelationSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return validationError();
  }

  try {
    const relation = await createTopicRelation(prisma, {
      workspaceId,
      actorId: resolved.context.user.id,
      sourceTopicId: parsed.data.sourceTopicId,
      targetTopicId: parsed.data.targetTopicId,
      type: parsed.data.type
    });
    return Response.json({ relation }, { status: 201 });
  } catch (error) {
    return topicErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const POST = withApiCorrelation(POSTHandler);
