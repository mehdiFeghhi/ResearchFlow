import Link from "next/link";
import { getTranslations } from "next-intl/server";
import {
  canEditResearchTask,
  canManageTaskDependencies,
  canSubmitTaskDeliverable,
  canWithdrawTaskDeliverable
} from "@paper-viewer/core/research-tasks";
import { canAssignTasks, type WorkspaceRole } from "@paper-viewer/core/permissions";
import type { ResearchTaskDto } from "@/lib/research-tasks";
import type { DeliverableAnchorOptions } from "@/lib/research-task-ui";
import { DiscussionThread } from "./discussion-thread";
import { ResearchTaskActivity } from "./research-task-activity";
import { TaskDeliverableForm, WithdrawDeliverableButton } from "./task-deliverable-controls";
import { TaskDependencyEditor } from "./task-dependency-editor";
import { TaskDetailActions } from "./task-detail-actions";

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
  anchors,
  members,
  taskBasePath
}: {
  workspaceId: string;
  viewerId: string;
  role: WorkspaceRole;
  workspaceActive: boolean;
  task: ResearchTaskDto;
  anchors: DeliverableAnchorOptions;
  members: Array<{ userId: string; name: string }>;
  taskBasePath: string;
}) {
  const t = await getTranslations("researchTasks");
  const tStatus = await getTranslations("researchTaskStatus");
  const tPriority = await getTranslations("researchTaskPriority");
  const tKind = await getTranslations("deliverableKind");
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
      />

      <section className="space-y-2 border-t border-border pt-3" aria-labelledby="task-detail-work">
        <h3 id="task-detail-work" className="text-xs font-semibold text-ink">
          {t("detailDependencies")}
        </h3>
        <TaskDependencyEditor
          workspaceId={workspaceId}
          task={task}
          taskBasePath={taskBasePath}
          canManage={canManageDependencies}
          workspaceActive={workspaceActive}
        />
      </section>

      <section className="space-y-2 border-t border-border pt-3" aria-labelledby="task-detail-evidence">
        <h3 id="task-detail-evidence" className="text-xs font-semibold text-ink">
          {t("detailEvidence")}
        </h3>
        {task.deliverables.length === 0 ? (
          <p className="text-xs text-muted">{t("noDeliverables")}</p>
        ) : (
          <ul className="space-y-1.5">
            {task.deliverables.map((deliverable) => {
              const canWithdraw =
                deliverable.status === "ACTIVE" &&
                !readOnly &&
                canWithdrawTaskDeliverable(
                  role,
                  deliverable.submittedBy.id === viewerId,
                  isCreator
                );
              return (
                <li
                  className={`rounded border border-border p-2 text-xs ${
                    deliverable.status === "WITHDRAWN" ? "bg-surface text-muted" : ""
                  }`}
                  key={deliverable.id}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-sm bg-surface px-1 py-0.5 text-[10px] font-medium text-muted">
                      {tKind(deliverable.kind)}
                    </span>
                    {deliverable.status === "WITHDRAWN" ? (
                      <span className="text-[10px] text-muted">{t("withdrawn")}</span>
                    ) : null}
                    {canWithdraw ? (
                      <WithdrawDeliverableButton
                        workspaceId={workspaceId}
                        taskId={task.id}
                        deliverableId={deliverable.id}
                      />
                    ) : null}
                  </div>
                  {deliverable.text ? (
                    <p className="mt-1 whitespace-pre-line">{deliverable.text}</p>
                  ) : null}
                  {deliverable.paper ? (
                    <Link
                      className="mt-1 inline-block text-accent underline underline-offset-2"
                      href={`/papers/${encodeURIComponent(deliverable.paper.id)}?workspaceId=${encodeURIComponent(workspaceId)}`}
                    >
                      {deliverable.paper.title}
                    </Link>
                  ) : null}
                  {deliverable.annotation ? (
                    <p className="mt-1 text-muted">
                      {deliverable.annotation.paperTitle}
                      {deliverable.annotation.quotedText
                        ? ` · “${deliverable.annotation.quotedText.slice(0, 120)}”`
                        : ""}
                    </p>
                  ) : null}
                  {deliverable.topic ? (
                    <p className="mt-1 text-muted">{deliverable.topic.name}</p>
                  ) : null}
                  <p className="mt-1 text-[10px] text-muted">
                    {t("submittedBy", { name: deliverable.submittedBy.name })} ·{" "}
                    {deliverable.submittedAt.slice(0, 10)}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
        {canSubmit && !readOnly ? (
          <TaskDeliverableForm workspaceId={workspaceId} task={task} anchors={anchors} />
        ) : null}
      </section>

      <section className="space-y-2 border-t border-border pt-3" aria-labelledby="task-detail-discussion">
        <h3 id="task-detail-discussion" className="text-xs font-semibold text-ink">
          {t("detailDiscussion")}
        </h3>
        <DiscussionThread
          workspaceId={workspaceId}
          anchorType="TASK"
          anchorId={task.id}
          currentUserId={viewerId}
          role={role}
          parentVisibility="WORKSPACE"
          parentAuthorId={null}
          workspaceActive={workspaceActive && !archived}
        />
      </section>

      <section className="space-y-2 border-t border-border pt-3" aria-labelledby="task-detail-activity">
        <h3 id="task-detail-activity" className="text-xs font-semibold text-ink">
          {t("detailActivity")}
        </h3>
        <ResearchTaskActivity
          currentUserId={viewerId}
          workspaceId={workspaceId}
          taskId={task.id}
          title={tActivity("taskTitle")}
        />
      </section>
    </aside>
  );
}
