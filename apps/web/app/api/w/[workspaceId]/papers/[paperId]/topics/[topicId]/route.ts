import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { canAssociatePaperTopic } from "@paper-viewer/core/permissions";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { canMutatePaperForUser } from "@/lib/paper-access";
import { forbiddenError } from "@/lib/topic-api";
import { removePaperTopic, topicErrorResponse } from "@/lib/topic-service";

type Params = {
  params: Promise<{ workspaceId: string; paperId: string; topicId: string }>;
};

async function DELETEHandler(_request: Request, { params }: Params) {
  const { workspaceId, paperId, topicId } = await params;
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

  try {
    await removePaperTopic(prisma, { workspaceId, paperId, topicId });
    return Response.json({ ok: true });
  } catch (error) {
    return topicErrorResponse(error);
  }
}

export const DELETE = withApiCorrelation(DELETEHandler);
