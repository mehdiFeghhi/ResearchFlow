import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { prisma } from "@paper-viewer/db";
import { canManageProjects } from "@paper-viewer/core/permissions";
import { ProjectActivity } from "@/components/project-activity";
import { ProjectActivitySummary } from "@/components/activity/project-activity-summary";
import { ProjectDetailActions } from "@/components/project-detail-actions";
import { InspectButton } from "@/components/shell/inspector";
import {
  getProjectOverview,
  getProjectPaperRefs,
  listProjectLeadCandidates,
  ProjectError
} from "@/lib/projects";
import { listResearchTasks } from "@/lib/research-tasks";
import { getWorkspaceContext } from "@/lib/workspace-context";

/**
 * Project Manager V1 — bounded Project home.
 *
 * Composes the canonical Project, a first page of canonical Tasks, visible
 * Papers, Project Lead and Project Activity. It does not create a second Task
 * detail surface: task rows link to the accepted Task Manager.
 */
export default async function WorkspaceProjectDetailPage({
  params
}: {
  params: Promise<{ workspaceId: string; projectId: string }>;
}) {
  const { workspaceId, projectId } = await params;
  const context = await getWorkspaceContext({
    routeWorkspaceId: workspaceId,
    allowSessionDefault: false
  });
  if (!context.ok) notFound();

  const t = await getTranslations("projects");
  const tStatus = await getTranslations("researchTaskStatus");

  let project;
  try {
    project = await getProjectOverview(prisma, {
      workspaceId,
      projectId,
      viewerId: context.user.id,
      role: context.role,
      writable: context.writable
    });
  } catch (error) {
    if (error instanceof ProjectError && error.status === 404) notFound();
    throw error;
  }

  const canManage = canManageProjects(context.role);
  const [taskPage, paperRefs, candidates] = await Promise.all([
    listResearchTasks({
      workspaceId,
      projectId,
      viewerId: context.user.id,
      includeArchived: false,
      limit: 20
    }),
    getProjectPaperRefs(prisma, {
      workspaceId,
      projectId,
      viewerId: context.user.id,
      limit: 20
    }),
    canManage
      ? listProjectLeadCandidates(prisma, workspaceId)
      : Promise.resolve([])
  ]);

  const taskBase = `/w/${workspaceId}/work/tasks`;
  const projectTaskHref = (taskId: string) =>
    `${taskBase}?project=${encodeURIComponent(project.id)}&task=${encodeURIComponent(taskId)}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold">{project.name}</h1>
            <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">
              {project.archived ? t("archivedBadge") : t("activeBadge")}
            </span>
            {project.lead ? (
              <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">
                {project.lead.state === "FORMER"
                  ? t("leadFormer", { name: project.lead.name })
                  : t("leadBadge", { name: project.lead.name })}
              </span>
            ) : (
              <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">
                {t("leadUnassigned")}
              </span>
            )}
          </div>
          {project.description ? (
            <p className="mt-1 max-w-3xl text-sm text-muted">{project.description}</p>
          ) : null}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <InspectButton id={project.id} type="PROJECT" />
            <span className="text-xs text-muted">
              {t("updatedAt", { date: project.updatedAt.slice(0, 10) })}
            </span>
          </div>
        </div>
        <Link
          className="rounded border border-border bg-white px-3 py-1.5 text-sm text-muted hover:text-ink"
          href={`/w/${workspaceId}/projects`}
        >
          {t("backToList")}
        </Link>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-4">
          <section className="rounded border border-border bg-white p-3 shadow-card">
            <h2 className="text-sm font-semibold text-ink">{t("progressHeading")}</h2>
            <dl className="mt-2 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              <div>
                <dt className="text-muted">{t("progressActive")}</dt>
                <dd className="text-lg font-semibold text-ink">{project.taskCounts.active}</dd>
              </div>
              <div>
                <dt className="text-muted">{t("progressCompleted")}</dt>
                <dd className="text-lg font-semibold text-ink">{project.taskCounts.completed}</dd>
              </div>
              <div>
                <dt className="text-muted">{t("progressOverdue")}</dt>
                <dd className="text-lg font-semibold text-ink">{project.taskCounts.overdue}</dd>
              </div>
              <div>
                <dt className="text-muted">{t("progressTotal")}</dt>
                <dd className="text-lg font-semibold text-ink">{project.taskCounts.total}</dd>
              </div>
            </dl>
            <p className="mt-2 text-[11px] text-muted">{t("derivedProgressHint")}</p>
          </section>

          <ProjectActivitySummary
            workspaceId={workspaceId}
            projectId={project.id}
            viewerId={context.user.id}
            role={context.role}
          />

          <section className="rounded border border-border bg-white p-3 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-ink">{t("tasksHeading")}</h2>
              <Link
                className="text-xs text-accent hover:underline"
                href={`${taskBase}?project=${encodeURIComponent(project.id)}`}
              >
                {t("openInTaskManager")}
              </Link>
            </div>
            {taskPage.items.length === 0 ? (
              <p className="mt-2 text-xs text-muted">{t("tasksEmpty")}</p>
            ) : (
              <div className="mt-2 overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="border-b border-border text-xs text-muted">
                    <tr>
                      <th className="py-1.5 pr-3 font-medium" scope="col">{t("taskColumnTask")}</th>
                      <th className="py-1.5 pr-3 font-medium" scope="col">{t("taskColumnStatus")}</th>
                      <th className="py-1.5 pr-3 font-medium" scope="col">{t("taskColumnDue")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {taskPage.items.map((task) => (
                      <tr key={task.id}>
                        <td className="py-1.5 pr-3">
                          <Link className="text-accent hover:underline" href={projectTaskHref(task.id)}>
                            {task.title}
                          </Link>
                        </td>
                        <td className="py-1.5 pr-3 text-xs text-muted">{tStatus(task.status)}</td>
                        <td className="py-1.5 pr-3 text-xs text-muted">
                          {task.dueAt ? task.dueAt.slice(0, 10) : t("noDue")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="rounded border border-border bg-white p-3 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-ink">{t("papersHeading")}</h2>
              <Link
                className="text-xs text-accent hover:underline"
                href={`/library?project=${encodeURIComponent(project.id)}`}
              >
                {t("openInLibrary")}
              </Link>
            </div>
            {!paperRefs || paperRefs.papers.length === 0 ? (
              <p className="mt-2 text-xs text-muted">{t("papersEmpty")}</p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm">
                {paperRefs.papers.map((paper) => (
                  <li key={paper.id}>
                    <Link className="text-accent hover:underline" href={`/papers/${paper.id}`}>
                      {paper.title}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <ProjectActivity workspaceId={workspaceId} projectId={project.id} />
        </div>

        <div className="space-y-4">
          <ProjectDetailActions
            workspaceId={workspaceId}
            project={project}
            canManage={canManage}
            canAssignLead={project.permissions.canAssignLead}
            writable={context.writable}
            members={candidates}
          />
        </div>
      </div>
    </div>
  );
}
