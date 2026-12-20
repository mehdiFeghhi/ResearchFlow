import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { prisma } from "@paper-viewer/db";
import {
  canModifyTopicRelation,
  canReadTopics
} from "@paper-viewer/core/permissions";
import { TOPIC_RELATION_TYPES } from "@paper-viewer/core/topic-graph";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { forbiddenError, validationError } from "@/lib/topic-api";
import {
  deleteTopicRelation,
  getTopicRelation,
  topicErrorResponse,
  updateTopicRelation
} from "@/lib/topic-service";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; relationId: string }> };

const updateRelationSchema = z
  .object({
    type: z.enum(TOPIC_RELATION_TYPES),
    /**
     * Explicit direction for a symmetric → directional conversion. Both
     * endpoints must be supplied together and must equal the existing edge.
     */
    sourceTopicId: z.string().min(1).max(200).optional(),
    targetTopicId: z.string().min(1).max(200).optional()
  })
  .superRefine((data, ctx) => {
    if ((data.sourceTopicId === undefined) !== (data.targetTopicId === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "sourceTopicId and targetTopicId must be provided together",
        path: ["sourceTopicId", "targetTopicId"]
      });
    }
    if (
      data.sourceTopicId !== undefined &&
      data.sourceTopicId === data.targetTopicId
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "A relationship cannot have the same source and target",
        path: ["targetTopicId"]
      });
    }
  });

async function GETHandler(_request: Request, { params }: Params) {
  const { workspaceId, relationId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) {
    return resolved.error;
  }
  if (!canReadTopics(resolved.context.role)) {
    return forbiddenError();
  }

  try {
    return Response.json({
      relation: await getTopicRelation(prisma, { workspaceId, relationId })
    });
  } catch (error) {
    return topicErrorResponse(error);
  }
}

async function PATCHHandler(request: Request, { params }: Params) {
  const { workspaceId, relationId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) {
    return resolved.error;
  }

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = updateRelationSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return validationError();
  }

  try {
    const current = await getTopicRelation(prisma, { workspaceId, relationId });
    if (
      !canModifyTopicRelation(
        resolved.context.role,
        current.createdById === resolved.context.user.id
      )
    ) {
      return forbiddenError();
    }
    return Response.json({
      relation: await updateTopicRelation(prisma, {
        workspaceId,
        relationId,
        type: parsed.data.type,
        ...(parsed.data.sourceTopicId === undefined
          ? {}
          : { sourceTopicId: parsed.data.sourceTopicId }),
        ...(parsed.data.targetTopicId === undefined
          ? {}
          : { targetTopicId: parsed.data.targetTopicId })
      })
    });
  } catch (error) {
    return topicErrorResponse(error);
  }
}

async function DELETEHandler(_request: Request, { params }: Params) {
  const { workspaceId, relationId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) {
    return resolved.error;
  }

  try {
    const current = await getTopicRelation(prisma, { workspaceId, relationId });
    if (
      !canModifyTopicRelation(
        resolved.context.role,
        current.createdById === resolved.context.user.id
      )
    ) {
      return forbiddenError();
    }
    await deleteTopicRelation(prisma, { workspaceId, relationId });
    return Response.json({ ok: true });
  } catch (error) {
    return topicErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const PATCH = withApiCorrelation(PATCHHandler);
export const DELETE = withApiCorrelation(DELETEHandler);
