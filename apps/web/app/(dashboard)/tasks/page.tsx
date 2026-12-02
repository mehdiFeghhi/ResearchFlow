import { redirect } from "next/navigation";
import { prisma } from "@paper-viewer/db";
import { visibleAnnotationWhere } from "@paper-viewer/core/visibility";
import { ResearchTaskActivity } from "@/components/research-task-activity";
import { ResearchTaskPanel } from "@/components/research-task-panel";
import { LibraryReferenceOverview } from "@/components/library-reference-overview";
import { getWorkspaceContext } from "@/lib/workspace-context";
import { libraryResourceReadScopeWhere } from "@/lib/library-access";

/**
 * P4-T01/T04 — human research tasks. Tenancy is resolved server-side; the
 * client receives only the authoritative workspace id, user id and role.
 *
 * P4-T04 anchor options are loaded here (bounded, visibility-filtered) rather
 * than trusting a client-supplied paper/topic/annotation id or adding a new
 * options endpoint.
 */
export default async function TasksPage() {
  const context = await getWorkspaceContext({ allowSessionDefault: true });
  if (!context.ok) {
    if (context.reason === "UNAUTHENTICATED") redirect("/login");
    if (context.reason === "NO_WORKSPACE") redirect("/onboarding");
    redirect("/no-access");
  }

  const [papers, topics, annotations] = await Promise.all([
    prisma.workspacePaper.findMany({
      where: {
        workspaceId: context.workspaceId,
        state: "visible",
        libraryResource: { is: libraryResourceReadScopeWhere(context.user.id) }
      },
      select: { paperId: true, paper: { select: { title: true } } },
      orderBy: { createdAt: "desc" },
      take: 200
    }),
    prisma.topic.findMany({
      where: { workspaceId: context.workspaceId, archivedAt: null },
      select: { id: true, name: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: 200
    }),
    prisma.annotation.findMany({
      where: {
        workspaceId: context.workspaceId,
        ...visibleAnnotationWhere(context.user.id),
        workspacePaper: {
          libraryResource: { is: libraryResourceReadScopeWhere(context.user.id) }
        }
      },
      select: {
        id: true,
        paperId: true,
        quotedText: true,
        workspacePaper: { select: { paper: { select: { title: true } } } }
      },
      orderBy: { updatedAt: "desc" },
      take: 200
    })
  ]);

  return (
    <div className="space-y-4">
      <ResearchTaskActivity currentUserId={context.user.id} />
      <ResearchTaskPanel
        workspaceId={context.workspaceId}
        currentUserId={context.user.id}
        role={context.role}
        workspaceActive={context.writable}
        anchorOptions={{
          papers: papers.map((row) => ({ id: row.paperId, title: row.paper.title })),
          topics,
          annotations: annotations.map((row) => ({
            id: row.id,
            paperId: row.paperId,
            paperTitle: row.workspacePaper.paper.title,
            quotedText: row.quotedText
          }))
        }}
      />
      <LibraryReferenceOverview
        workspaceId={context.workspaceId}
        viewerId={context.user.id}
        kind="task"
      />
    </div>
  );
}
