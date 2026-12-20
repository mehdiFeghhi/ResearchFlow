import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { getAgentConfig } from "@/lib/agent/config";
import { agentErrorResponse } from "@/lib/agent/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ workspaceId: string }> };

function canonicalPath(
  workspaceId: string,
  type: string | null,
  id: string | null,
  taskId: string | null
): string | null {
  if (!id) return null;
  switch (type) {
    case "reading_report":
    case "research_finding":
      return `/reports?workspaceId=${encodeURIComponent(workspaceId)}`;
    case "research_task":
      return `/w/${encodeURIComponent(workspaceId)}/work/tasks?task=${encodeURIComponent(id)}`;
    case "discussion":
      return taskId
        ? `/w/${encodeURIComponent(workspaceId)}/work/tasks?task=${encodeURIComponent(taskId)}`
        : null;
    case "activity_session":
      return `/w/${encodeURIComponent(workspaceId)}/activity`;
    default:
      return null;
  }
}

async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  if (!getAgentConfig().enabled) {
    return Response.json(
      { enabled: false, error: { code: "AGENT_DISABLED", message: "The Agent is not enabled" } },
      { status: 404 }
    );
  }
  const limitRaw = Number(new URL(request.url).searchParams.get("limit") ?? "20");
  const limit = Number.isInteger(limitRaw) ? Math.min(Math.max(limitRaw, 1), 50) : 20;
  try {
    const artifacts = await prisma.agentArtifact.findMany({
      where: {
        run: {
          workspaceId: resolved.context.workspaceId,
          runAsUserId: resolved.context.user.id
        }
      },
      orderBy: [{ updatedAt: "desc" }],
      take: limit,
      select: {
        id: true,
        runId: true,
        kind: true,
        status: true,
        canonicalType: true,
        canonicalId: true,
        errorCode: true,
        createdAt: true,
        updatedAt: true
      }
    });
    const discussionIds = artifacts
      .filter((artifact) => artifact.canonicalType === "discussion" && artifact.canonicalId)
      .map((artifact) => artifact.canonicalId as string);
    const discussions = discussionIds.length
      ? await prisma.discussion.findMany({
          where: { workspaceId: resolved.context.workspaceId, id: { in: discussionIds } },
          select: { id: true, anchorTaskId: true }
        })
      : [];
    const taskByDiscussion = new Map(discussions.map((row) => [row.id, row.anchorTaskId] as const));
    return Response.json({
      artifacts: artifacts.map((artifact) => ({
        ...artifact,
        createdAt: artifact.createdAt.toISOString(),
        updatedAt: artifact.updatedAt.toISOString(),
        link: canonicalPath(
          resolved.context.workspaceId,
          artifact.canonicalType,
          artifact.canonicalId,
          artifact.canonicalId ? taskByDiscussion.get(artifact.canonicalId) ?? null : null
        )
      }))
    });
  } catch (error) {
    return agentErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
