import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { prisma } from "@paper-viewer/db";
import { ProjectManager } from "@/components/project-manager";
import { listProjectPage } from "@/lib/projects";
import { getWorkspaceContext } from "@/lib/workspace-context";

/**
 * Project Manager V1 — Workspace-authoritative Project list.
 *
 * The route Workspace is resolved on the server with no session fallback. The
 * list is bounded, searchable and cursor-paginated through the canonical API.
 */
export default async function WorkspaceProjectsPage({
  params
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const context = await getWorkspaceContext({
    routeWorkspaceId: workspaceId,
    allowSessionDefault: false
  });
  if (!context.ok) notFound();

  const t = await getTranslations("projects");
  const page = await listProjectPage(prisma, {
    workspaceId,
    viewerId: context.user.id,
    role: context.role,
    limit: 25
  });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">{t("workspaceTitle")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{t("workspaceDescription")}</p>
      </div>
      <ProjectManager
        workspaceId={workspaceId}
        role={context.role}
        writable={context.writable}
        initialPage={page}
      />
    </div>
  );
}
