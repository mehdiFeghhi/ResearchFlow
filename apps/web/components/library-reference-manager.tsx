"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "./toast";
import type { LibraryReferenceManagementData } from "@/lib/library-references";

/**
 * L1a-08 — Task/Project reference management for one Library resource.
 *
 * The server sends only references the viewer may read and only Task/Project
 * options the viewer may modify. The API re-checks both endpoint policies.
 */
export function LibraryReferenceManager({
  workspaceId,
  resourceId,
  initial
}: {
  workspaceId: string;
  resourceId: string;
  initial: LibraryReferenceManagementData;
}) {
  const t = useTranslations("library");
  const tStatus = useTranslations("researchTaskStatus");
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [taskId, setTaskId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [busy, setBusy] = useState<"task" | "project" | null>(null);

  useEffect(() => {
    setData(initial);
  }, [initial]);

  async function reload() {
    const response = await fetch(`/api/w/${workspaceId}/library/${resourceId}/references`);
    if (response.ok) setData((await response.json()) as LibraryReferenceManagementData);
    router.refresh();
  }

  async function addTask() {
    if (!taskId || busy) return;
    setBusy("task");
    try {
      const response = await fetch(
        `/api/w/${workspaceId}/library/${resourceId}/references/tasks`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ taskId })
        }
      );
      if (!response.ok) {
        toast.error(t("referenceSaveFailed"));
        return;
      }
      setTaskId("");
      toast.success(t("referenceTaskAdded"));
      await reload();
    } catch {
      toast.error(t("referenceSaveFailed"));
    } finally {
      setBusy(null);
    }
  }

  async function addProject() {
    if (!projectId || busy) return;
    setBusy("project");
    try {
      const response = await fetch(
        `/api/w/${workspaceId}/library/${resourceId}/references/projects`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectId })
        }
      );
      if (!response.ok) {
        toast.error(t("referenceSaveFailed"));
        return;
      }
      setProjectId("");
      toast.success(t("referenceProjectAdded"));
      await reload();
    } catch {
      toast.error(t("referenceSaveFailed"));
    } finally {
      setBusy(null);
    }
  }

  async function remove(kind: "tasks" | "projects", targetId: string) {
    if (busy) return;
    setBusy(kind === "tasks" ? "task" : "project");
    try {
      const response = await fetch(
        `/api/w/${workspaceId}/library/${resourceId}/references/${kind}/${targetId}`,
        { method: "DELETE" }
      );
      if (!response.ok) {
        toast.error(t("referenceRemoveFailed"));
        return;
      }
      toast.success(t("referenceRemoved"));
      await reload();
    } catch {
      toast.error(t("referenceRemoveFailed"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      {data.resourceState === "ARCHIVED" ? (
        <p className="rounded border border-border bg-surface px-3 py-2 text-xs text-muted">
          {t("referenceArchivedHint")}
        </p>
      ) : null}
      <section className="rounded border border-border bg-white p-4 shadow-card">
        <h2 className="text-sm font-semibold">{t("referenceTasksHeading")}</h2>
        {data.references.tasks.length === 0 ? (
          <p className="mt-2 text-xs text-muted">{t("referenceTasksEmpty")}</p>
        ) : (
          <ul className="mt-2 divide-y divide-border">
            {data.references.tasks.map((reference) => (
              <li key={reference.referenceId} className="flex flex-wrap items-center gap-2 py-2">
                <Link className="text-sm text-accent hover:underline" href="/tasks">
                  {reference.title}
                </Link>
                <span className="text-[11px] text-muted">{tStatus(reference.status)}</span>
                {reference.archived ? (
                  <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">
                    {t("archivedBadge")}
                  </span>
                ) : null}
                {reference.canRemove ? (
                  <button
                    type="button"
                    className="ml-auto rounded border border-border px-2 py-0.5 text-xs text-muted hover:bg-surface hover:text-ink disabled:opacity-60"
                    disabled={busy !== null}
                    onClick={() => void remove("tasks", reference.id)}
                  >
                    {t("referenceRemove")}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {data.canAddTask ? (
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="text-xs font-medium text-muted">
              {t("referenceTaskSelect")}
              <select
                className="mt-1 block min-w-56 rounded border border-control bg-white px-2 py-1.5 text-sm"
                value={taskId}
                aria-label={t("referenceTaskSelect")}
                disabled={busy !== null}
                onChange={(event) => setTaskId(event.target.value)}
              >
                <option value="">{t("referenceChooseTask")}</option>
                {data.availableTasks.map((task) => (
                  <option key={task.id} value={task.id}>
                    {task.title}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="rounded border border-border bg-white px-3 py-1.5 text-sm text-muted hover:bg-surface hover:text-ink disabled:opacity-60"
              disabled={!taskId || busy !== null}
              onClick={() => void addTask()}
            >
              {t("referenceAddTask")}
            </button>
          </div>
        ) : null}
      </section>

      <section className="rounded border border-border bg-white p-4 shadow-card">
        <h2 className="text-sm font-semibold">{t("referenceProjectsHeading")}</h2>
        {data.references.projects.length === 0 ? (
          <p className="mt-2 text-xs text-muted">{t("referenceProjectsEmpty")}</p>
        ) : (
          <ul className="mt-2 divide-y divide-border">
            {data.references.projects.map((reference) => (
              <li key={reference.referenceId} className="flex flex-wrap items-center gap-2 py-2">
                <Link className="text-sm text-accent hover:underline" href="/projects">
                  {reference.name}
                </Link>
                {reference.archived ? (
                  <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">
                    {t("archivedBadge")}
                  </span>
                ) : null}
                {reference.canRemove ? (
                  <button
                    type="button"
                    className="ml-auto rounded border border-border px-2 py-0.5 text-xs text-muted hover:bg-surface hover:text-ink disabled:opacity-60"
                    disabled={busy !== null}
                    onClick={() => void remove("projects", reference.id)}
                  >
                    {t("referenceRemove")}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {data.canAddProject ? (
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="text-xs font-medium text-muted">
              {t("referenceProjectSelect")}
              <select
                className="mt-1 block min-w-56 rounded border border-control bg-white px-2 py-1.5 text-sm"
                value={projectId}
                aria-label={t("referenceProjectSelect")}
                disabled={busy !== null}
                onChange={(event) => setProjectId(event.target.value)}
              >
                <option value="">{t("referenceChooseProject")}</option>
                {data.availableProjects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="rounded border border-border bg-white px-3 py-1.5 text-sm text-muted hover:bg-surface hover:text-ink disabled:opacity-60"
              disabled={!projectId || busy !== null}
              onClick={() => void addProject()}
            >
              {t("referenceAddProject")}
            </button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
