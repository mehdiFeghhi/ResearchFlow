import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { prisma } from "@paper-viewer/db";
import { canCreateTopic, canReadTopics } from "@paper-viewer/core/permissions";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { booleanParam, forbiddenError, validationError } from "@/lib/topic-api";
import { listTopics, createTopic, topicErrorResponse } from "@/lib/topic-service";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string }> };

const createTopicSchema = z.object({
  name: z.string().min(1).max(1_000),
  description: z.string().max(2_000).nullable().optional(),
  parentId: z.string().min(1).max(200).nullable().optional(),
  sortOrder: z.number().int().min(0).max(1_000_000).optional()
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
  const includeArchived = booleanParam(url, "includeArchived", false);
  const parentRaw = url.searchParams.get("parentId");
  const parentId =
    parentRaw === null ? undefined : parentRaw.trim() === "" ? null : parentRaw.trim();

  const topics = await listTopics(prisma, {
    workspaceId,
    includeArchived,
    ...(parentId === undefined ? {} : { parentId })
  });
  return Response.json({ topics });
}

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) {
    return resolved.error;
  }
  if (!canCreateTopic(resolved.context.role)) {
    return forbiddenError();
  }

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = createTopicSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return validationError();
  }

  try {
    const topic = await createTopic(prisma, {
      workspaceId,
      actorId: resolved.context.user.id,
      name: parsed.data.name,
      ...(parsed.data.description === undefined ? {} : { description: parsed.data.description }),
      ...(parsed.data.parentId === undefined ? {} : { parentId: parsed.data.parentId }),
      ...(parsed.data.sortOrder === undefined ? {} : { sortOrder: parsed.data.sortOrder })
    });
    return Response.json({ topic }, { status: 201 });
  } catch (error) {
    return topicErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const POST = withApiCorrelation(POSTHandler);
