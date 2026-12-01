import { prisma } from "@paper-viewer/db";
import { canReadTopics } from "@paper-viewer/core/permissions";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { forbiddenError } from "@/lib/topic-api";
import { listPapersForTopic, topicErrorResponse } from "@/lib/topic-service";

type Params = { params: Promise<{ workspaceId: string; topicId: string }> };

export async function GET(_request: Request, { params }: Params) {
  const { workspaceId, topicId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) {
    return resolved.error;
  }
  if (!canReadTopics(resolved.context.role)) {
    return forbiddenError();
  }

  try {
    return Response.json({
      papers: await listPapersForTopic(prisma, { workspaceId, topicId })
    });
  } catch (error) {
    return topicErrorResponse(error);
  }
}
