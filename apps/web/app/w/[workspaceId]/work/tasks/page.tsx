import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { prisma } from "@paper-viewer/db";
import { canAssignTasks } from "@paper-viewer/core/permissions";
import { ResearchTaskPanel } from "@/components/research-task-panel";
import { TaskDetail } from "@/components/task-detail";
import { TaskDetailLive } from "@/components/task-detail-live";
import {
  getResearchTask,
  listResearchTaskDeliverables,
  listResearchTaskDependencyPage,
  ResearchTaskError,
  type ResearchTaskDeliverablePage,
  type ResearchTaskDependencyPage,
  type ResearchTaskDto
} from "@/lib/research-tasks";
import {
  loadResearchTaskAnchorOptions,
  loadResearchTaskMemberOptions
} from "@/lib/research-task-anchors";
import { listProjects } from "@/lib/projects";
import { parseResearchTaskWorkState } from "@/lib/research-task-ui";
import { getWorkspaceContext } from "@/lib/workspace-context";

function toSearchParams(
  input: Record<string, string | string[] | undefined>
): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(input)) {
    if (typeof value === "string") params.set(key, value);
  }
  return params;
}

/**
 * WF-3A — Workspace-authoritative Task surface.
 *
 * The route Workspace is resolved on the server with no session fallback. The
 * list and progress are bounded, the selected task is re-read with the same
 * tenant predicate, and every mutation still goes through the canonical
 * ResearchTask routes.
 */
export default async function WorkspaceTasksPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId } = await params;
  const context = await getWorkspaceContext({
    routeWorkspaceId: workspaceId,
    allowSessionDefault: false
  });
  if (!context.ok) notFound();

  const state = parseResearchTaskWorkState(toSearchParams(await searchParams).toString());

  const canAssign = canAssignTasks(context.role);
  const [anchorOptions, members, projects] = await Promise.all([
    loadResearchTaskAnchorOptions({ workspaceId, viewerId: context.user.id }),
    canAssign ? loadResearchTaskMemberOptions(workspaceId) : Promise.resolve([]),
    listProjects(prisma, {
      workspaceId,
      viewerId: context.user.id,
      includeArchived: true,
      role: context.role
    })
  ]);
  const projectOptions = projects.map(({ id, name, archived }) => ({ id, name, archived }));

  let selectedTask: ResearchTaskDto | null = null;
  let selectedMissing = false;
  let deliverablePage: ResearchTaskDeliverablePage | null = null;
  let blockedByPage: ResearchTaskDependencyPage | null = null;
  let blocksPage: ResearchTaskDependencyPage | null = null;
  if (state.taskId) {
    try {
      selectedTask = await getResearchTask({
        workspaceId,
        taskId: state.taskId,
        includeArchived: true
      });
    } catch (error) {
      if (error instanceof ResearchTaskError && error.status === 404) {
        selectedMissing = true;
      } else {
        throw error;
      }
    }
  }

  if (selectedTask) {
    [deliverablePage, blockedByPage, blocksPage] = await Promise.all([
      listResearchTaskDeliverables({
        workspaceId,
        taskId: selectedTask.id,
        limit: 20
      }),
      listResearchTaskDependencyPage({
        workspaceId,
        taskId: selectedTask.id,
        direction: "blockedBy",
        limit: 20
      }),
      listResearchTaskDependencyPage({
        workspaceId,
        taskId: selectedTask.id,
        direction: "blocks",
        limit: 20
      })
    ]);
  }

  const t = await getTranslations("researchTasks");
  const taskBasePath = `/w/${workspaceId}/work/tasks`;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">{t("workspaceTitle")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{t("workspaceDescription")}</p>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0">
          <ResearchTaskPanel
            workspaceId={workspaceId}
            currentUserId={context.user.id}
            role={context.role}
            workspaceActive={context.writable}
            anchorOptions={anchorOptions}
            taskBasePath={taskBasePath}
            {...(state.taskId === undefined ? {} : { selectedTaskId: state.taskId })}
            defaultView="table"
            showHeader={false}
            initialMembers={members}
            projects={projectOptions}
            {...(state.filters.projectId === undefined
              ? {}
              : { defaultProjectId: state.filters.projectId })}
          />
        </div>

        <div className="min-w-0">
          {selectedTask && deliverablePage && blockedByPage && blocksPage ? (
            <TaskDetailLive>
              <TaskDetail
                workspaceId={workspaceId}
                viewerId={context.user.id}
                role={context.role}
                workspaceActive={context.writable}
                task={selectedTask}
                deliverablePage={deliverablePage}
                blockedByPage={blockedByPage}
                blocksPage={blocksPage}
                anchors={anchorOptions}
                members={members}
                taskBasePath={taskBasePath}
                projects={projectOptions}
              />
            </TaskDetailLive>
          ) : (
            <aside className="rounded border border-dashed border-border bg-white p-4 text-sm text-muted">
              <h2 className="text-sm font-semibold text-ink">
                {selectedMissing ? t("taskNotFound") : t("selectTaskHeading")}
              </h2>
              <p className="mt-1">
                {selectedMissing ? t("taskNotFoundDescription") : t("selectTaskDescription")}
              </p>
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}
