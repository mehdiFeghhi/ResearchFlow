import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { prisma } from "@paper-viewer/db";
import { ProjectManager, type ProjectRow } from "@/components/project-manager";
import { LibraryReferenceOverview } from "@/components/library-reference-overview";
import { listProjects } from "@/lib/projects";
import { getWorkspaceContext } from "@/lib/workspace-context";

export default async function ProjectsPage() {
  const context = await getWorkspaceContext({ allowSessionDefault: true });
  if (!context.ok) {
    if (context.reason === "UNAUTHENTICATED") redirect("/login");
    if (context.reason === "NO_WORKSPACE") redirect("/onboarding");
    redirect("/no-access");
  }

  const t = await getTranslations("projects");
  const projects = await listProjects(prisma, {
    workspaceId: context.workspaceId,
    viewerId: context.user.id,
    includeArchived: true
  });
  const rows: ProjectRow[] = projects.map((project) => ({
    id: project.id,
    name: project.name,
    description: project.description,
    archived: project.archived,
    sortOrder: project.sortOrder,
    paperCount: project.paperCount
  }));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted">{t("description")}</p>
      </div>
      <ProjectManager
        workspaceId={context.workspaceId}
        role={context.role}
        writable={context.writable}
        initialProjects={rows}
      />
      <LibraryReferenceOverview
        workspaceId={context.workspaceId}
        viewerId={context.user.id}
        kind="project"
      />
    </div>
  );
}
