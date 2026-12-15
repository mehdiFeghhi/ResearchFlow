import { getTranslations } from "next-intl/server";
import {
  canEditResearchTask,
  canManageTaskDependencies,
  canSubmitTaskDeliverable
} from "@paper-viewer/core/research-tasks";
import { canAssignTasks, type WorkspaceRole } from "@paper-viewer/core/permissions";
import type {
  ResearchTaskDeliverablePage,
  ResearchTaskDependencyPage,
  ResearchTaskDto
} from "@/lib/research-tasks";
import type { DeliverableAnchorOptions } from "@/lib/research-task-ui";
import { TaskActivitySummary } from "./activity/task-activity-summary";
import { TaskTimerControl } from "./activity/task-timer-control";
import { DiscussionThread } from "./discussion-thread";
import { ResearchTaskActivity } from "./research-task-activity";
import { TaskDeliverables } from "./task-deliverables";
import { TaskDependencyEditor } from "./task-dependency-editor";
import { TaskDetailActions } from "./task-detail-actions";
import { InspectButton } from "./shell/inspector";

/**
 * WF-3A — focused, server-rendered task detail surface.
 *
 * The canonical task DTO has already been re-read with the Workspace predicate.
 * Permissions are derived from the existing pure predicates; every client
 * action calls the canonical route again.
 */
export async function TaskDetail({
  workspaceId,
  viewerId,
  role,
  workspaceActive,
  task,
  deliverablePage,
  blockedByPage,
  blocksPage,
  anchors,
  members,
  taskBasePath,
  projects
}: {
  workspaceId: string;
  viewerId: string;
  role: WorkspaceRole;
  workspaceActive: boolean;
  task: ResearchTaskDto;
  deliverablePage: ResearchTaskDeliverablePage;
  blockedByPage: ResearchTaskDependencyPage;
  blocksPage: ResearchTaskDependencyPage;
  anchors: DeliverableAnchorOptions;
  members: Array<{ userId: string; name: string }>;
  taskBasePath: string;
  projects: Array<{ id: string; name: string; archived: boolean }>;
}) {
  const t = await getTranslations("researchTasks");
  const tStatus = await getTranslations("researchTaskStatus");
  const tPriority = await getTranslations("researchTaskPriority");
  const tActivity = await getTranslations("researchTaskActivity");

  const isCreator = task.createdBy.id === viewerId;
  const isAssignee = task.assignee?.id === viewerId;
  const canEdit = canEditResearchTask(role, isCreator);
  const canTransition = canEdit || isAssignee;
  const canAssign = canAssignTasks(role);
  const canManageDependencies = canManageTaskDependencies(role, isCreator);
  const canSubmit = canSubmitTaskDeliverable(role, isCreator, isAssignee);
  const archived = task.archivedAt !== null;
  const readOnly = archived || !workspaceActive;

  return (
    <aside
      aria-label={t("detailHeading")}
      data-testid="task-detail"
      data-task-id={task.id}
      className="space-y-3 rounded border border-border bg-white p-4 shadow-card xl:sticky xl:top-16"
    >
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <InspectButton id={task.id} type="TASK" />
          <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink">
            {tStatus(task.status)}
          </span>
          <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] font-medium text-muted">
            {tPriority(task.priority)}
          </span>
          {task.overdue ? (
            <span className="rounded bg-danger-surface px-1.5 py-0.5 text-[10px] font-medium text-danger-deep">
              {t("overdue")}
            </span>
          ) : null}
          {archived ? (
            <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] font-medium text-muted">
              {t("archived")}
            </span>
          ) : null}
        </div>
        <h2 className="text-base font-semibold text-ink">{task.title}</h2>
        <p className="text-[11px] text-muted">
          {t("createdBy", { name: task.createdBy.name })}
          {task.createdBy.formerMember ? ` (${t("formerMember")})` : ""} ·{" "}
          {task.dueAt ? t("due", { date: task.dueAt.slice(0, 10) }) : t("noDue")}
        </p>
      </header>

      {task.description ? (
        <p className="whitespace-pre-line text-xs text-muted">{task.description}</p>
      ) : null}

      <TaskDetailActions
        workspaceId={workspaceId}
        task={task}
        canEdit={canEdit}
        canTransition={canTransition}
        canAssign={canAssign}
        workspaceActive={workspaceActive}
        members={members}
        projects={projects}
      />

      <TaskTimerControl
        canTrack={!readOnly && (isAssignee || canEdit || canAssign)}
        taskId={task.id}
        taskTitle={task.title}
        workspaceId={workspaceId}
      />

      <TaskActivitySummary
        workspaceId={workspaceId}
        taskId={task.id}
        viewerId={viewerId}
        role={role}
      />

      <section className="space-y-2 border-t border-border pt-3" aria-labelledby="task-detail-work">
        <h3 id="task-detail-work" className="text-xs font-semibold text-ink">
          {t("detailDependencies")}
        </h3>
        <TaskDependencyEditor
          key={`dependencies-${task.id}`}
          workspaceId={workspaceId}
          task={task}
          taskBasePath={taskBasePath}
          blockedByPage={blockedByPage}
          blocksPage={blocksPage}
          canManage={canManageDependencies}
          workspaceActive={workspaceActive}
        />
      </section>

      <section className="space-y-2 border-t border-border pt-3" aria-labelledby="task-detail-evidence">
        <h3 id="task-detail-evidence" className="text-xs font-semibold text-ink">
          {t("detailEvidence")}
        </h3>
        <TaskDeliverables
          key={`deliverables-${task.id}`}
          workspaceId={workspaceId}
          task={task}
          viewerId={viewerId}
          role={role}
          anchors={anchors}
          initialPage={deliverablePage}
          canSubmit={canSubmit}
          readOnly={readOnly}
          isCreator={isCreator}
        />
      </section>

      <section className="space-y-2 border-t border-border pt-3" aria-labelledby="task-detail-discussion">
        <h3 id="task-detail-discussion" className="text-xs font-semibold text-ink">
          {t("detailDiscussion")}
        </h3>
        {archived ? (
          <p className="rounded border border-border bg-surface px-2.5 py-2 text-xs text-muted">
            {t("archivedDiscussionUnavailable")}
          </p>
        ) : (
          <DiscussionThread
            key={`discussion-${task.id}`}
            workspaceId={workspaceId}
            anchorType="TASK"
            anchorId={task.id}
            currentUserId={viewerId}
            role={role}
            parentVisibility="WORKSPACE"
            parentAuthorId={null}
            workspaceActive={workspaceActive}
          />
        )}
      </section>

      <section className="space-y-2 border-t border-border pt-3" aria-labelledby="task-detail-activity">
        <h3 id="task-detail-activity" className="text-xs font-semibold text-ink">
          {t("detailActivity")}
        </h3>
        <ResearchTaskActivity
          key={`activity-${task.id}`}
          currentUserId={viewerId}
          workspaceId={workspaceId}
          taskId={task.id}
          title={tActivity("taskTitle")}
        />
      </section>
    </aside>
  );
}
