import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { prisma } from "@paper-viewer/db";
import { canAssociatePaperTopic, canReadTopics } from "@paper-viewer/core/permissions";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { canAccessPaperForUser, canMutatePaperForUser } from "@/lib/paper-access";
import { booleanParam, forbiddenError, validationError } from "@/lib/topic-api";
import {
  associatePaperTopic,
  listTopicsForPaper,
  topicErrorResponse
} from "@/lib/topic-service";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; paperId: string }> };

const associateSchema = z.object({ topicId: z.string().min(1).max(200) });

async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId, paperId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) {
    return resolved.error;
  }
  if (!canReadTopics(resolved.context.role)) {
    return forbiddenError();
  }

  if (!(await canAccessPaperForUser(resolved.context.user.id, workspaceId, paperId))) {
    return Response.json({ error: "Paper not found" }, { status: 404 });
  }

  const includeArchived = booleanParam(new URL(request.url), "includeArchived", false);
  try {
    return Response.json({
      topics: await listTopicsForPaper(prisma, {
        workspaceId,
        paperId,
        includeArchived
      })
    });
  } catch (error) {
    return topicErrorResponse(error);
  }
}

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId, paperId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) {
    return resolved.error;
  }
  if (!canAssociatePaperTopic(resolved.context.role)) {
    return forbiddenError();
  }

  if (!(await canMutatePaperForUser(resolved.context.user.id, workspaceId, paperId))) {
    return Response.json({ error: "Paper not found" }, { status: 404 });
  }

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = associateSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return validationError();
  }

  try {
    const topic = await associatePaperTopic(prisma, {
      workspaceId,
      actorId: resolved.context.user.id,
      paperId,
      topicId: parsed.data.topicId
    });
    return Response.json({ topic }, { status: 201 });
  } catch (error) {
    return topicErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const POST = withApiCorrelation(POSTHandler);
