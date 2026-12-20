import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { canReadTopics } from "@paper-viewer/core/permissions";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { forbiddenError } from "@/lib/topic-api";
import { listReadableLibraryPaperIds } from "@/lib/library-access";
import { listPapersForTopic, topicErrorResponse } from "@/lib/topic-service";

type Params = { params: Promise<{ workspaceId: string; topicId: string }> };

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
    const readable = new Set(
      await listReadableLibraryPaperIds(resolved.context.user.id, workspaceId)
    );
    const papers = await listPapersForTopic(prisma, { workspaceId, topicId });
    return Response.json({
      papers: papers.filter((paper) => readable.has(paper.paperId))
    });
  } catch (error) {
    return topicErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
