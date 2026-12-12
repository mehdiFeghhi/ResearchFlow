import { redirect } from "next/navigation";
import { prisma } from "@paper-viewer/db";
import { ResearchOutputsPanel } from "@/components/research-outputs-panel";
import { getWorkspaceContext } from "@/lib/workspace-context";
import { libraryResourceReadScopeWhere } from "@/lib/library-access";

/**
 * P5-T01 — reading reports and findings. Workspace tenancy is resolved
 * server-side; paper anchors are loaded bounded and visibility-scoped.
 */
export default async function ReportsPage({
  searchParams
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const routeWorkspaceId = (await searchParams)?.workspaceId;
  const context = await getWorkspaceContext(
    typeof routeWorkspaceId === "string" && routeWorkspaceId
      ? { routeWorkspaceId, allowSessionDefault: false }
      : { allowSessionDefault: true }
  );
  if (!context.ok) {
    if (context.reason === "UNAUTHENTICATED") redirect("/login");
    if (context.reason === "NO_WORKSPACE") redirect("/onboarding");
    redirect("/no-access");
  }

  const papers = await prisma.workspacePaper.findMany({
    where: {
      workspaceId: context.workspaceId,
      state: "visible",
      libraryResource: { is: libraryResourceReadScopeWhere(context.user.id) }
    },
    select: { paperId: true, paper: { select: { title: true } } },
    orderBy: { createdAt: "desc" },
    take: 200
  });

  return (
    <ResearchOutputsPanel
      workspaceId={context.workspaceId}
      currentUserId={context.user.id}
      role={context.role}
      workspaceActive={context.writable}
      anchors={{
        papers: papers.map((row) => ({ id: row.paperId, title: row.paper.title })),
        reports: []
      }}
    />
  );
}
