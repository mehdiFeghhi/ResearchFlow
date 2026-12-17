"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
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

/**
 * Start-activity dialog. Used by the shell timer and the Journal; route
 * context pre-fills the Project/Task anchor without silently switching.
 */
export function ActivityStartDialog({
  workspaceId,
  open,
  onClose
}: {
  workspaceId: string;
  open: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("activity");
  const { start, session } = useActivity();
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
  const firstFieldRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setUseContext(Boolean(routeContext));
    if (routeContext?.contextType === "TASK") setTaskId(routeContext.contextId);
    if (routeContext?.contextType === "PROJECT") setProjectId(routeContext.contextId);
    const timer = window.setTimeout(() => firstFieldRef.current?.focus(), 30);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, routeContext, onClose]);

  const selectedTask = tasks.find((item) => item.task.id === taskId) ?? null;
  const effectiveProjectId =
    selectedTask?.project?.id ??
    projectId ??
    (routeContext?.contextType === "PROJECT" ? routeContext.contextId : "");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (session) {
      setError(t("timerAlreadyRunning"));
      return;
    }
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

  if (!open || typeof document === "undefined") return null;

  const fieldClass =
    "mt-1 h-9 w-full rounded-md border border-control/60 bg-canvas/60 px-2.5 text-sm text-ink placeholder:text-muted/70 focus:border-accent/60";

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center bg-canvas/70 p-3 pt-[10vh] backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={t("startDialogTitle")}
      data-testid="activity-start-dialog"
    >
      <button
        aria-label={t("close")}
        className="absolute inset-0 cursor-default"
        onClick={onClose}
        tabIndex={-1}
        type="button"
      />
      <form
        className="relative w-full max-w-md space-y-3 rounded-xl border border-border bg-raised p-4 text-ink shadow-overlay"
        onSubmit={submit}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-ink">{t("startDialogTitle")}</h2>
            <p className="mt-0.5 text-[11px] text-muted">{t("startDialogHint")}</p>
          </div>
          <button
            aria-label={t("close")}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-raised-hover hover:text-ink"
            onClick={onClose}
            type="button"
          >
            ✕
          </button>
        </div>
        {routeContext ? (
          <p className="rounded-md border border-accent/25 bg-accent/[0.06] px-2.5 py-1.5 text-[11px] text-accent/90">
            {t("contextHint", { type: routeContext.contextType })}
          </p>
        ) : null}
        <label className="block text-[11px] text-muted">
          {t("descriptionLabel")}
          <input
            className={fieldClass}
            data-testid="activity-start-description"
            maxLength={2000}
            onChange={(event) => setDescription(event.target.value)}
            placeholder={t("descriptionPlaceholder")}
            ref={firstFieldRef}
            value={description}
          />
        </label>
        <label className="block text-[11px] text-muted">
          {t("assignedTaskLabel")}
          <select
            className={fieldClass}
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
        {tasks.length === 0 ? (
          <p className="text-[11px] text-muted">{t("noAssignedTasks")}</p>
        ) : null}
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-[11px] text-muted">
            {t("projectLabel")}
            <select
              className={fieldClass}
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
          <label className="block text-[11px] text-muted">
            {t("categoryLabel")}
            <select
              className={fieldClass}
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
        </div>
        {routeContext ? (
          <label className="flex items-center gap-2 text-[11px] text-muted">
            <input
              checked={useContext}
              className="accent-accent"
              onChange={(event) => setUseContext(event.target.checked)}
              type="checkbox"
            />
            {t("useContextLabel")}
          </label>
        ) : null}
        {error ? (
          <p className="rounded-md border border-danger-border bg-danger-surface px-2.5 py-1.5 text-xs text-danger" role="alert">
            {error}
          </p>
        ) : null}
        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            className="rounded-md px-3 py-2 text-xs text-muted hover:bg-raised-hover hover:text-ink"
            onClick={onClose}
            type="button"
          >
            {t("cancel")}
          </button>
          <button
            className="rounded-md bg-accent px-3 py-2 text-xs font-semibold text-accent-contrast hover:opacity-90 disabled:opacity-60"
            data-testid="activity-start-submit"
            disabled={busy || Boolean(session)}
            type="submit"
          >
            {busy ? t("starting") : t("startAction")}
          </button>
        </div>
      </form>
    </div>,
    document.body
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

  const contextLabel =
    session?.task?.title ??
    session?.project?.name ??
    session?.description ??
    t("untitled");

  return (
    <>
      <div className="flex items-center gap-1.5 text-xs">
        {session ? (
          <div
            className="flex max-w-[min(70vw,30rem)] items-center gap-1.5 rounded-full border border-accent/40 bg-surface/90 py-1 pe-1 ps-2.5 shadow-card"
            data-state={session.state}
            data-testid="activity-timer"
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 shrink-0 rounded-full ${
                session.state === "RUNNING"
                  ? "animate-pulse bg-accent"
                  : "bg-warning"
              }`}
            />
            <span
              className="shrink-0 font-mono text-xs tabular-nums text-ink"
              data-testid="activity-timer-elapsed"
            >
              {formatClock(elapsedSeconds)}
            </span>
            <span className="hidden min-w-0 max-w-[15rem] truncate text-[11px] text-muted sm:inline">
              {contextLabel}
            </span>
            {session.state === "RUNNING" ? (
              <button
                aria-label={t("pause")}
                className="inline-flex h-7 shrink-0 items-center justify-center rounded-full px-2 text-[11px] text-muted transition-colors hover:bg-raised-hover hover:text-ink disabled:opacity-50"
                disabled={busy}
                onClick={() => void run(pause)}
                title={t("pause")}
                type="button"
              >
                <span aria-hidden="true" className="sm:hidden">❚❚</span>
                <span className="hidden sm:inline">{t("pause")}</span>
              </button>
            ) : (
              <button
                aria-label={t("resume")}
                className="inline-flex h-7 shrink-0 items-center justify-center rounded-full px-2 text-[11px] text-muted transition-colors hover:bg-raised-hover hover:text-ink disabled:opacity-50"
                disabled={busy}
                onClick={() => void run(resume)}
                title={t("resume")}
                type="button"
              >
                <span aria-hidden="true" className="sm:hidden">▶</span>
                <span className="hidden sm:inline">{t("resume")}</span>
              </button>
            )}
            <button
              aria-label={t("stop")}
              className="inline-flex h-7 shrink-0 items-center justify-center rounded-full bg-danger-surface px-2 text-[11px] font-medium text-danger transition-colors hover:border-danger/50 disabled:opacity-50"
              disabled={busy}
              onClick={() => void run(() => stop())}
              title={t("stop")}
              type="button"
            >
              <span aria-hidden="true" className="sm:hidden">■</span>
              <span className="hidden sm:inline">{t("stop")}</span>
            </button>
            <Link
              aria-label={t("openJournal")}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-accent transition-colors hover:bg-raised-hover"
              href={`/w/${workspaceId}/activity`}
              title={t("openJournal")}
            >
              ↗
            </Link>
          </div>
        ) : (
          <button
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-accent/40 bg-accent/[0.08] px-3 text-xs font-semibold text-accent transition-colors hover:bg-accent/15"
            data-testid="activity-start-trigger"
            onClick={() => setDialogOpen(true)}
            type="button"
          >
            <span aria-hidden="true">▶</span>
            {t("startTimer")}
          </button>
        )}
      </div>

      {idlePrompt && typeof document !== "undefined"
        ? createPortal(
        <div
          className="fixed bottom-4 left-1/2 z-40 w-[min(92vw,28rem)] -translate-x-1/2 rounded-lg border border-warning-border bg-warning-surface p-3 text-xs text-warning shadow-overlay"
          role="status"
        >
          <p>{t("idlePrompt")}</p>
          <div className="mt-2 flex gap-2">
            <button
              className="rounded-md bg-warning px-2.5 py-1 font-semibold text-warning-contrast"
              onClick={() => void run(pause).then(dismissIdle)}
              type="button"
            >
              {t("idlePause")}
            </button>
            <button
              className="rounded-md border border-warning-border px-2.5 py-1"
              onClick={dismissIdle}
              type="button"
            >
              {t("idleContinue")}
            </button>
          </div>
        </div>,
        document.body
      )
        : null}

      {idleNotice && typeof document !== "undefined"
        ? createPortal(
            <p className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2 rounded-md border border-border bg-raised px-3 py-1.5 text-xs text-ink shadow-overlay">
              {idleNotice}
            </p>,
            document.body
          )
        : null}

      {contextSuggestion && session && typeof document !== "undefined"
        ? createPortal(
        <div
          className="fixed bottom-4 end-4 z-40 w-[min(92vw,22rem)] rounded-lg border border-border bg-raised p-3 text-xs text-ink shadow-overlay"
          data-testid="activity-context-suggestion"
          role="status"
        >
          <p className="text-ink">
            {t("contextSuggestion", {
              type: contextSuggestion.contextType,
              id: contextSuggestion.contextId
            })}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              className="rounded-md bg-accent px-2.5 py-1 font-semibold text-accent-contrast"
              onClick={() => void run(() => switchContext(contextSuggestion))}
              type="button"
            >
              {t("contextSwitch")}
            </button>
            {contextSuggestion.contextType === "PAPER" ||
            contextSuggestion.contextType === "TOPIC" ||
            contextSuggestion.contextType === "LIBRARY_RESOURCE" ? (
              <button
                className="rounded-md border border-border/70 px-2.5 py-1 text-muted hover:text-ink"
                onClick={() => void run(keepContext)}
                type="button"
              >
                {t("contextAttach")}
              </button>
            ) : null}
            <button
              className="rounded-md px-2.5 py-1 text-muted hover:bg-raised-hover hover:text-ink"
              onClick={dismissContext}
              type="button"
            >
              {t("dismiss")}
            </button>
          </div>
        </div>,
        document.body
      )
        : null}

      <ActivityStartDialog
        onClose={() => setDialogOpen(false)}
        open={dialogOpen}
        workspaceId={workspaceId}
      />
    </>
  );
}
