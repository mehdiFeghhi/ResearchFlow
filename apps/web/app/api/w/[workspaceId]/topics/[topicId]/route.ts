import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { prisma } from "@paper-viewer/db";
import { canManageTopicStructure, canReadTopics } from "@paper-viewer/core/permissions";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { forbiddenError, validationError } from "@/lib/topic-api";
import { getTopic, topicErrorResponse, updateTopic } from "@/lib/topic-service";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; topicId: string }> };

const updateTopicSchema = z
  .object({
    name: z.string().min(1).max(1_000).optional(),
    description: z.string().max(2_000).nullable().optional(),
    sortOrder: z.number().int().min(0).max(1_000_000).optional(),
    archived: z.boolean().optional()
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.description !== undefined ||
      data.sortOrder !== undefined ||
      data.archived !== undefined,
    { message: "Nothing to update" }
  );

async function GETHandler(_request: Request, { params }: Params) {
  const { workspaceId, topicId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) {
    return resolved.error;
  }
  if (!canReadTopics(resolved.context.role)) {
    return forbiddenError();
  }

  try {
    return Response.json({ topic: await getTopic(prisma, { workspaceId, topicId }) });
  } catch (error) {
    return topicErrorResponse(error);
  }
}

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
  const parsed = updateTopicSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return validationError();
  }

  try {
    const result = await updateTopic(prisma, {
      workspaceId,
      topicId,
      ...(parsed.data.name === undefined ? {} : { name: parsed.data.name }),
      ...(parsed.data.description === undefined
        ? {}
        : { description: parsed.data.description }),
      ...(parsed.data.sortOrder === undefined ? {} : { sortOrder: parsed.data.sortOrder }),
      ...(parsed.data.archived === undefined ? {} : { archived: parsed.data.archived })
    });
    return Response.json(result);
  } catch (error) {
    return topicErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const PATCH = withApiCorrelation(PATCHHandler);
