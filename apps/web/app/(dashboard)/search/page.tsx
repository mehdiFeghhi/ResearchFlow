import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { prisma } from "@paper-viewer/db";
import { RetrievalSearch } from "@/components/retrieval-search";
import { libraryResourceReadScopeWhere } from "@/lib/library-access";
import { listProjects } from "@/lib/projects";
import { getWorkspaceContext } from "@/lib/workspace-context";

/**
 * M6 — Workspace retrieval page.
 *
 * Tenancy is resolved server-side with the same session-Workspace rule as the
 * Library, Topics and Reports pages. The page only prepares bounded, already
 * authorized scope choices; every search request is re-authorized by
 * `POST /api/w/[workspaceId]/retrieval/v2`, which is the single retrieval
 * pipeline established in M1–M4. No second retrieval implementation lives here.
 */
export default async function SearchPage() {
  const context = await getWorkspaceContext({ allowSessionDefault: true });
  if (!context.ok) {
    if (context.reason === "UNAUTHENTICATED") redirect("/login");
    if (context.reason === "NO_WORKSPACE") redirect("/onboarding");
    redirect("/no-access");
  }

  const t = await getTranslations("search");

  const [projects, papers] = await Promise.all([
    listProjects(prisma, {
      workspaceId: context.workspaceId,
      viewerId: context.user.id
    }),
    prisma.workspacePaper.findMany({
      where: {
        workspaceId: context.workspaceId,
        state: "visible",
        libraryResource: { is: libraryResourceReadScopeWhere(context.user.id) }
      },
      select: { paperId: true, paper: { select: { title: true } } },
      orderBy: { createdAt: "desc" },
      take: 200
    })
  ]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{t("description")}</p>
      </div>
      <RetrievalSearch
        workspaceId={context.workspaceId}
        projects={projects
          .filter((project) => !project.archived)
          .map((project) => ({ id: project.id, name: project.name }))}
        papers={papers.map((row) => ({ id: row.paperId, title: row.paper.title }))}
      />
    </div>
  );
}
