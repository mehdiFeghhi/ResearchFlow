"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { formatClock, resolveRouteContext } from "@paper-viewer/core/activity-tracking";
import type { ActivityCategoryDto, AssignedTaskDto } from "@/lib/activity/types";
import { activityFetch, wsPath } from "./activity-client";
import { useActivity } from "./activity-provider";

type ProjectOption = { id: string; name: string; archived: boolean };

function useStartOptions(workspaceId: string, open: boolean) {
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [tasks, setTasks] = useState<AssignedTaskDto[]>([]);
  const [categories, setCategories] = useState<ActivityCategoryDto[]>([]);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void Promise.all([
      activityFetch<{ projects: ProjectOption[] }>(
        `/api/w/${encodeURIComponent(workspaceId)}/projects?limit=100`
      ),
      activityFetch<AssignedTaskDto[]>(wsPath(workspaceId, "/assigned-tasks")),
      activityFetch<ActivityCategoryDto[]>(wsPath(workspaceId, "/categories"))
    ])
      .then(([projectPage, assigned, categoryList]) => {
        if (cancelled) return;
        setProjects(projectPage.projects.filter((project) => !project.archived));
        setTasks(assigned);
        setCategories(categoryList);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, workspaceId]);
  return { projects, tasks, categories };
}

function StartDialog({
  workspaceId,
  open,
  onClose
}: {
  workspaceId: string;
  open: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("activity");
  const { start } = useActivity();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { projects, tasks, categories } = useStartOptions(workspaceId, open);
  const routeContext = useMemo(
    () =>
      resolveRouteContext({
        pathname,
        search: searchParams.toString(),
        workspaceId
      }),
    [pathname, searchParams, workspaceId]
  );
  const initialTaskId =
    routeContext?.contextType === "TASK" ? routeContext.contextId : "";
  const initialProjectId =
    routeContext?.contextType === "PROJECT" ? routeContext.contextId : "";
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [useContext, setUseContext] = useState(Boolean(routeContext));
  const [taskId, setTaskId] = useState(initialTaskId);
  const [projectId, setProjectId] = useState(initialProjectId);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setUseContext(Boolean(routeContext));
    if (routeContext?.contextType === "TASK") setTaskId(routeContext.contextId);
    if (routeContext?.contextType === "PROJECT") setProjectId(routeContext.contextId);
  }, [open, routeContext]);

  const selectedTask = tasks.find((item) => item.task.id === taskId) ?? null;
  const effectiveProjectId =
    selectedTask?.project?.id ??
    projectId ??
    (routeContext?.contextType === "PROJECT" ? routeContext.contextId : "");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await start({
        description: description.trim() || null,
        categoryId: categoryId || null,
        projectId: effectiveProjectId || null,
        taskId: taskId || null,
        source: useContext ? "CONTEXT_ASSISTED" : "TIMER",
        contexts:
          routeContext &&
          (routeContext.contextType === "PAPER" ||
            routeContext.contextType === "TOPIC" ||
            routeContext.contextType === "LIBRARY_RESOURCE")
            ? [
                {
                  contextType: routeContext.contextType,
                  contextId: routeContext.contextId,
                  label: routeContext.label ?? null,
                  source: routeContext.source
                }
              ]
            : undefined
      });
      setDescription("");
      setTaskId("");
      setProjectId("");
      setCategoryId("");
      onClose();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : t("startFailed"));
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/20 p-4 pt-20"
      role="dialog"
      aria-modal="true"
      aria-label={t("startDialogTitle")}
    >
      <form
        className="w-full max-w-md space-y-3 rounded-lg border border-border bg-white p-4 shadow-overlay"
        onSubmit={submit}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-ink">{t("startDialogTitle")}</h2>
          <button
            className="rounded px-2 py-1 text-xs text-muted hover:bg-surface"
            onClick={onClose}
            type="button"
          >
            {t("close")}
          </button>
        </div>
        {routeContext ? (
          <p className="rounded bg-surface px-2 py-1 text-[11px] text-muted">
            {t("contextHint", { type: routeContext.contextType })}
          </p>
        ) : null}
        <label className="block text-xs text-muted">
          {t("descriptionLabel")}
          <input
            className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
            data-testid="activity-start-description"
            maxLength={2000}
            onChange={(event) => setDescription(event.target.value)}
            placeholder={t("descriptionPlaceholder")}
            value={description}
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-xs text-muted">
            {t("categoryLabel")}
            <select
              className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
              onChange={(event) => setCategoryId(event.target.value)}
              value={categoryId}
            >
              <option value="">{t("noCategory")}</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs text-muted">
            {t("projectLabel")}
            <select
              className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
              data-testid="activity-start-project"
              disabled={Boolean(selectedTask?.project)}
              onChange={(event) => setProjectId(event.target.value)}
              value={effectiveProjectId}
            >
              <option value="">{t("noProject")}</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="block text-xs text-muted">
          {t("assignedTaskLabel")}
          <select
            className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
            data-testid="activity-start-task"
            onChange={(event) => setTaskId(event.target.value)}
            value={taskId}
          >
            <option value="">{t("noTask")}</option>
            {tasks.map((item) => (
              <option key={item.task.id} value={item.task.id}>
                {item.task.title}
                {item.project ? ` · ${item.project.name}` : ""}
              </option>
            ))}
          </select>
        </label>
        {routeContext ? (
          <label className="flex items-center gap-2 text-xs text-muted">
            <input
              checked={useContext}
              onChange={(event) => setUseContext(event.target.checked)}
              type="checkbox"
            />
            {t("useContextLabel")}
          </label>
        ) : null}
        {tasks.length === 0 ? (
          <p className="text-[11px] text-muted">{t("noAssignedTasks")}</p>
        ) : null}
        {error ? <p className="text-xs text-danger-deep">{error}</p> : null}
        <button
          className="w-full rounded bg-accent px-3 py-2 text-sm font-medium text-white disabled:opacity-60"
          data-testid="activity-start-submit"
          disabled={busy}
          type="submit"
        >
          {busy ? t("starting") : t("startAction")}
        </button>
      </form>
    </div>
  );
}

export function ActivityTimerBar() {
  const t = useTranslations("activity");
  const {
    workspaceId,
    session,
    elapsedSeconds,
    loading,
    idlePrompt,
    idleNotice,
    contextSuggestion,
    pause,
    resume,
    stop,
    dismissIdle,
    dismissContext,
    keepContext,
    switchContext
  } = useActivity();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  }

  if (loading) return null;

  return (
    <>
      <div className="flex items-center gap-2 text-xs">
        {session ? (
          <div
            className="flex items-center gap-2 rounded-full border border-border bg-surface px-2.5 py-1"
            data-testid="activity-timer"
            data-state={session.state}
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full ${
                session.state === "RUNNING" ? "bg-emerald-500" : "bg-amber-500"
              }`}
            />
            <span className="font-mono tabular-nums text-ink" data-testid="activity-timer-elapsed">
              {formatClock(elapsedSeconds)}
            </span>
            <span className="hidden max-w-[16rem] truncate text-muted sm:inline">
              {(session.task?.title ?? session.project?.name ?? session.description) ||
                t("untitled")}
            </span>
            {session.state === "RUNNING" ? (
              <button
                className="rounded px-1.5 py-0.5 text-muted hover:bg-white hover:text-ink"
                disabled={busy}
                onClick={() => void run(pause)}
                type="button"
              >
                {t("pause")}
              </button>
            ) : (
              <button
                className="rounded px-1.5 py-0.5 text-muted hover:bg-white hover:text-ink"
                disabled={busy}
                onClick={() => void run(resume)}
                type="button"
              >
                {t("resume")}
              </button>
            )}
            <button
              className="rounded px-1.5 py-0.5 text-muted hover:bg-white hover:text-ink"
              disabled={busy}
              onClick={() => void run(() => stop())}
              type="button"
            >
              {t("stop")}
            </button>
            <Link
              className="hidden rounded px-1.5 py-0.5 text-accent hover:underline sm:inline"
              href={`/w/${workspaceId}/activity`}
            >
              {t("journal")}
            </Link>
          </div>
        ) : (
          <button
            className="rounded-full border border-border bg-white px-3 py-1 text-xs font-medium text-accent hover:bg-surface"
            onClick={() => setDialogOpen(true)}
            type="button"
          >
            {t("startTimer")}
          </button>
        )}
      </div>

      {idlePrompt ? (
        <div
          className="fixed bottom-4 left-1/2 z-40 w-[min(92vw,28rem)] -translate-x-1/2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 shadow-overlay"
          role="status"
        >
          <p>{t("idlePrompt")}</p>
          <div className="mt-2 flex gap-2">
            <button
              className="rounded bg-amber-600 px-2 py-1 text-white"
              onClick={() => void run(pause).then(dismissIdle)}
              type="button"
            >
              {t("idlePause")}
            </button>
            <button
              className="rounded border border-amber-300 px-2 py-1"
              onClick={dismissIdle}
              type="button"
            >
              {t("idleContinue")}
            </button>
          </div>
        </div>
      ) : null}

      {idleNotice ? (
        <p className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2 rounded bg-ink px-3 py-1.5 text-xs text-white shadow-overlay">
          {idleNotice}
        </p>
      ) : null}

      {contextSuggestion && session ? (
        <div
          className="fixed bottom-4 right-4 z-40 w-[min(92vw,22rem)] rounded-lg border border-border bg-white p-3 text-xs shadow-overlay"
          role="status"
          data-testid="activity-context-suggestion"
        >
          <p className="text-ink">
            {t("contextSuggestion", {
              type: contextSuggestion.contextType,
              id: contextSuggestion.contextId
            })}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              className="rounded bg-accent px-2 py-1 text-white"
              onClick={() => void run(() => switchContext(contextSuggestion))}
              type="button"
            >
              {t("contextSwitch")}
            </button>
            {contextSuggestion.contextType === "PAPER" ||
            contextSuggestion.contextType === "TOPIC" ||
            contextSuggestion.contextType === "LIBRARY_RESOURCE" ? (
              <button
                className="rounded border border-border px-2 py-1"
                onClick={() => void run(keepContext)}
                type="button"
              >
                {t("contextAttach")}
              </button>
            ) : null}
            <button
              className="rounded px-2 py-1 text-muted hover:bg-surface"
              onClick={dismissContext}
              type="button"
            >
              {t("dismiss")}
            </button>
          </div>
        </div>
      ) : null}

      <StartDialog
        onClose={() => setDialogOpen(false)}
        open={dialogOpen}
        workspaceId={workspaceId}
      />
    </>
  );
}
