"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  RESEARCH_TASK_PRIORITIES,
  researchTaskTransitionsFrom,
  type ResearchTaskPriorityValue
} from "@paper-viewer/core/research-tasks";
import {
  dueDateInputToIso,
  isoToDueDateInput,
  type ResearchTaskItem
} from "@/lib/research-task-ui";
import { emitResearchTasksChanged } from "@/lib/research-task-events";

/**
 * WF-3A — permission-aware detail actions for one ResearchTask.
 *
 * All authority is already decided on the server. This component only offers
 * the actions the viewer may perform and calls the existing canonical routes.
 */
export function TaskDetailActions({
  workspaceId,
  task,
  canEdit,
  canTransition,
  canAssign,
  workspaceActive,
  members
}: {
  workspaceId: string;
  task: ResearchTaskItem;
  canEdit: boolean;
  canTransition: boolean;
  canAssign: boolean;
  workspaceActive: boolean;
  members: Array<{ userId: string; name: string }>;
}) {
  const t = useTranslations("researchTasks");
  const tAction = useTranslations("researchTaskAction");
  const tStatus = useTranslations("researchTaskStatus");
  const tPriority = useTranslations("researchTaskPriority");
  const router = useRouter();

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description ?? "");
  const [priority, setPriority] = useState<ResearchTaskPriorityValue>(task.priority);
  const [dueDate, setDueDate] = useState(isoToDueDateInput(task.dueAt));

  const archived = task.archivedAt !== null;
  const readOnly = archived || !workspaceActive;
  const transitions = researchTaskTransitionsFrom(task.status);

  // The inspector is a server component refreshed in place. Keep the edit form
  // in sync when the selected task changes or a refresh brings new values.
  useEffect(() => {
    if (editing) return;
    setTitle(task.title);
    setDescription(task.description ?? "");
    setPriority(task.priority);
    setDueDate(isoToDueDateInput(task.dueAt));
  }, [editing, task.description, task.dueAt, task.id, task.priority, task.title]);

  useEffect(() => {
    if (readOnly) setEditing(false);
  }, [readOnly]);
  const assigneeOptions =
    task.assignee && !members.some((member) => member.userId === task.assignee!.id)
      ? [...members, { userId: task.assignee.id ?? "", name: task.assignee.name }]
      : members;

  function refreshed() {
    emitResearchTasksChanged();
    router.refresh();
  }

  async function mutate(path: "transition" | "archive", body?: unknown) {
    if (busy || readOnly) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/research-tasks/${encodeURIComponent(task.id)}/${path}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body ?? {})
        }
      );
      if (!response.ok) {
        setError(t("taskError"));
        return;
      }
      refreshed();
    } catch {
      setError(t("taskError"));
    } finally {
      setBusy(false);
    }
  }

  async function assign(assigneeId: string) {
    if (busy || readOnly) return;
    setBusy(true);
    setError(null);
    try {
      const response = assigneeId
        ? await fetch(
            `/api/w/${encodeURIComponent(workspaceId)}/research-tasks/${encodeURIComponent(task.id)}/assignment`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ assigneeId })
            }
          )
        : await fetch(
            `/api/w/${encodeURIComponent(workspaceId)}/research-tasks/${encodeURIComponent(task.id)}/assignment`,
            { method: "DELETE" }
          );
      if (!response.ok) {
        setError(t("taskError"));
        return;
      }
      refreshed();
    } catch {
      setError(t("taskError"));
    } finally {
      setBusy(false);
    }
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || readOnly || title.trim() === "") return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/research-tasks/${encodeURIComponent(task.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: title.trim(),
            description: description.trim() === "" ? null : description,
            priority,
            dueAt: dueDate === "" ? null : dueDateInputToIso(dueDate)
          })
        }
      );
      if (!response.ok) {
        setError(t("editError"));
        return;
      }
      setEditing(false);
      refreshed();
    } catch {
      setError(t("editError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3" data-testid="task-detail-actions">
      {readOnly ? (
        <p className="rounded border border-border bg-surface px-2.5 py-2 text-xs text-muted">
          {archived ? t("archivedTask") : t("workspaceReadOnly")}
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : null}

      <div className="space-y-2 rounded border border-border p-2.5">
        <h3 className="text-xs font-semibold text-muted">{t("detailActions")}</h3>
        <div className="flex flex-wrap gap-1.5">
          <span className="rounded-sm bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink">
            {tStatus(task.status)}
          </span>
          {canTransition && !readOnly
            ? transitions.map((next) => (
                <button
                  key={next}
                  type="button"
                  disabled={busy}
                  onClick={() => void mutate("transition", { status: next })}
                  className="rounded border border-control bg-white px-2 py-1 text-[11px] text-ink transition-colors hover:bg-surface disabled:opacity-60"
                >
                  {tAction(next)}
                </button>
              ))
            : null}
          {canEdit && !readOnly ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void mutate("archive")}
              className="rounded border border-control bg-white px-2 py-1 text-[11px] text-muted transition-colors hover:bg-surface disabled:opacity-60"
            >
              {t("archive")}
            </button>
          ) : null}
        </div>

        {canAssign ? (
          <label className="flex items-center gap-2 text-[11px] text-muted">
            {t("assignee")}
            <select
              value={task.assignee?.id ?? ""}
              disabled={busy || readOnly}
              onChange={(event) => void assign(event.target.value)}
              className="min-w-0 flex-1 rounded border border-control px-1.5 py-1 text-[11px] text-ink"
            >
              <option value="">{t("unassigned")}</option>
              {assigneeOptions
                .filter((member) => member.userId !== "")
                .map((member) => (
                  <option key={member.userId} value={member.userId}>
                    {member.name}
                  </option>
                ))}
            </select>
          </label>
        ) : null}

        {canEdit && !readOnly ? (
          <button
            type="button"
            onClick={() => setEditing((value) => !value)}
            className="text-[11px] font-medium text-accent underline underline-offset-2"
          >
            {editing ? t("cancelEdit") : t("editTask")}
          </button>
        ) : null}
      </div>

      {editing && canEdit && !readOnly ? (
        <form onSubmit={save} className="space-y-2 rounded border border-border p-2.5">
          <label className="block text-[11px] text-muted">
            {t("taskTitle")}
            <input
              required
              maxLength={300}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              className="mt-1 w-full rounded border border-control px-2 py-1 text-xs text-ink"
            />
          </label>
          <label className="block text-[11px] text-muted">
            {t("taskDescription")}
            <textarea
              value={description}
              maxLength={20_000}
              rows={4}
              onChange={(event) => setDescription(event.target.value)}
              className="mt-1 w-full rounded border border-control px-2 py-1 text-xs text-ink"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-[11px] text-muted">
              {t("priority")}
              <select
                value={priority}
                onChange={(event) =>
                  setPriority(event.target.value as ResearchTaskPriorityValue)
                }
                className="mt-1 w-full rounded border border-control px-1.5 py-1 text-xs text-ink"
              >
                {RESEARCH_TASK_PRIORITIES.map((value) => (
                  <option key={value} value={value}>
                    {tPriority(value)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-[11px] text-muted">
              {t("dueDate")}
              <input
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
                className="mt-1 w-full rounded border border-control px-1.5 py-1 text-xs text-ink"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="rounded border border-control bg-white px-2 py-1 text-[11px] font-medium text-ink disabled:opacity-60"
          >
            {busy ? t("saving") : t("save")}
          </button>
        </form>
      ) : null}
    </div>
  );
}
