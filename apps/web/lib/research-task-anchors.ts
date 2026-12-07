import { prisma } from "@paper-viewer/db";
import { visibleAnnotationWhere } from "@paper-viewer/core/visibility";
import { libraryResourceReadScopeWhere } from "./library-access";
import type { DeliverableAnchorOptions } from "./research-task-ui";

/**
 * WF-3A — bounded, visibility-filtered anchors for task deliverables.
 *
 * This is the server-side composition used by both the legacy `/tasks` page and
 * the Workspace Task surface. A client is never trusted to supply paper,
 * topic, or annotation ids; the submit route re-authorizes each anchor again.
 */
export async function loadResearchTaskAnchorOptions(input: {
  workspaceId: string;
  viewerId: string;
  limit?: number;
}): Promise<DeliverableAnchorOptions> {
  const limit = Math.min(Math.max(input.limit ?? 200, 1), 500);
  const [papers, topics, annotations] = await Promise.all([
    prisma.workspacePaper.findMany({
      where: {
        workspaceId: input.workspaceId,
        state: "visible",
        libraryResource: { is: libraryResourceReadScopeWhere(input.viewerId) }
      },
      select: { paperId: true, paper: { select: { title: true } } },
      orderBy: { createdAt: "desc" },
      take: limit
    }),
    prisma.topic.findMany({
      where: { workspaceId: input.workspaceId, archivedAt: null },
      select: { id: true, name: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: limit
    }),
    prisma.annotation.findMany({
      where: {
        workspaceId: input.workspaceId,
        ...visibleAnnotationWhere(input.viewerId),
        workspacePaper: {
          libraryResource: { is: libraryResourceReadScopeWhere(input.viewerId) }
        }
      },
      select: {
        id: true,
        paperId: true,
        quotedText: true,
        workspacePaper: { select: { paper: { select: { title: true } } } }
      },
      orderBy: { updatedAt: "desc" },
      take: limit
    })
  ]);

  return {
    papers: papers.map((row) => ({ id: row.paperId, title: row.paper.title })),
    topics,
    annotations: annotations.map((row) => ({
      id: row.id,
      paperId: row.paperId,
      paperTitle: row.workspacePaper.paper.title,
      quotedText: row.quotedText
    }))
  };
}

export type ResearchTaskMemberOption = {
  userId: string;
  name: string;
};

/** Active members are only needed by OWNER/ADMIN assignment controls. */
export async function loadResearchTaskMemberOptions(
  workspaceId: string
): Promise<ResearchTaskMemberOption[]> {
  const rows = await prisma.workspaceMembership.findMany({
    where: { workspaceId, status: "ACTIVE" },
    select: { userId: true, user: { select: { name: true, email: true } } },
    orderBy: { createdAt: "asc" }
  });
  return rows.map((row) => ({
    userId: row.userId,
    name: row.user.name ?? row.user.email
  }));
}
