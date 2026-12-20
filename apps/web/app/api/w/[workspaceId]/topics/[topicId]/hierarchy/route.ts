import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { prisma } from "@paper-viewer/db";
import { canManageTopicStructure, canReadTopics } from "@paper-viewer/core/permissions";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { booleanParam, forbiddenError, validationError } from "@/lib/topic-api";
import {
  getTopicHierarchy,
  moveTopic,
  topicErrorResponse
} from "@/lib/topic-service";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; topicId: string }> };

const moveSchema = z.object({ parentId: z.string().min(1).max(200).nullable() });

/** Ancestors, parent and direct children for one Topic. */
async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId, topicId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) {
    return resolved.error;
  }
  if (!canReadTopics(resolved.context.role)) {
    return forbiddenError();
  }

  const includeArchived = booleanParam(new URL(request.url), "includeArchived", false);
  try {
    return Response.json(
      await getTopicHierarchy(prisma, { workspaceId, topicId, includeArchived })
    );
  } catch (error) {
    return topicErrorResponse(error);
  }
}

/** Assign, remove (`parentId: null`) or move a Topic's hierarchical parent. */
async function PATCHHandler(request: Request, { params }: Params) {
  const { workspaceId, topicId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) {
    return resolved.error;
  }
  if (!canManageTopicStructure(resolved.context.role)) {
    return forbiddenError();
  }

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = moveSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return validationError();
  }

  try {
    const topic = await moveTopic(prisma, {
      workspaceId,
      topicId,
      parentId: parsed.data.parentId
    });
    return Response.json({ topic });
  } catch (error) {
    return topicErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const PATCH = withApiCorrelation(PATCHHandler);
