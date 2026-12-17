"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import type { WorkspaceRole } from "@paper-viewer/core/permissions";
import {
  formatClock,
  formatDuration,
  type ActivitySourceValue
} from "@paper-viewer/core/activity-tracking";
import type {
  ActivityCategoryDto,
  ActivityDashboardDto,
  ActivitySessionDto,
  ActivitySessionPage,
  AssignedTaskDto
} from "@/lib/activity/types";
import { activityFetch, dateInputValue, localInputValue, toIso, wsPath } from "./activity-client";
import { useActivity } from "./activity-provider";
import { ActivityStartDialog } from "./activity-timer-bar";

type ProjectOption = { id: string; name: string; archived: boolean };

type Filters = {
  from: string;
  to: string;
  projectId: string;
  taskId: string;
  categoryId: string;
  source: "" | ActivitySourceValue;
  reviewStatus: "" | "PENDING_REVIEW" | "CONFIRMED";
  q: string;
};

const EMPTY_FILTERS: Filters = {
  from: "",
  to: "",
  projectId: "",
  taskId: "",
  categoryId: "",
  source: "",
  reviewStatus: "",
  q: ""
};

function filtersToQuery(filters: Filters, cursor?: string): string {
  const params = new URLSearchParams({ limit: "25" });
  if (filters.from) params.set("from", `${filters.from}T00:00:00.000Z`);
  if (filters.to) params.set("to", `${filters.to}T23:59:59.999Z`);
  if (filters.projectId) params.set("projectId", filters.projectId);
  if (filters.taskId) params.set("taskId", filters.taskId);
  if (filters.categoryId) params.set("categoryId", filters.categoryId);
  if (filters.source) params.set("source", filters.source);
  if (filters.reviewStatus) params.set("reviewStatus", filters.reviewStatus);
  if (filters.q) params.set("q", filters.q);
  if (cursor) params.set("cursor", cursor);
  return params.toString();
}

function stateBadgeClass(state: ActivitySessionDto["state"]): string {
  if (state === "RUNNING") return "bg-accent/10 text-accent";
  if (state === "PAUSED") return "bg-warning-surface text-warning";
  return "bg-surface text-muted";
}

export function ActivityWorkspace({
  workspaceId,
  currentUserId,
  role,
  writable,
  initialCategories,
  initialProjects,
  initialAssignedTasks,
  initialPage,
  initialDashboard,
  initialFilters
}: {
  workspaceId: string;
  currentUserId: string;
  role: WorkspaceRole;
  writable: boolean;
  initialCategories: ActivityCategoryDto[];
  initialProjects: ProjectOption[];
  initialAssignedTasks: AssignedTaskDto[];
  initialPage: ActivitySessionPage;
  initialDashboard: ActivityDashboardDto;
  initialFilters?: Partial<Filters>;
}) {
  const t = useTranslations("activity");
  const {
    session,
    elapsedSeconds,
    preference,
    pause,
    resume,
    stop,
    update,
    refresh
  } = useActivity();

  const [page, setPage] = useState(initialPage);
  const [dashboard, setDashboard] = useState(initialDashboard);
  const [categories, setCategories] = useState(initialCategories);
  const [projects] = useState(initialProjects);
  const [tasks, setTasks] = useState(initialAssignedTasks);
  const [filters, setFilters] = useState<Filters>({
    ...EMPTY_FILTERS,
    ...(initialFilters ?? {})
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [startDialogOpen, setStartDialogOpen] = useState(false);

  // Timer card edits
  const [timerDescription, setTimerDescription] = useState("");
  const [timerCategory, setTimerCategory] = useState("");
  const [timerTask, setTimerTask] = useState("");
  const [timerProject, setTimerProject] = useState("");
  useEffect(() => {
    if (!session) return;
    setTimerDescription(session.description);
    setTimerCategory(session.category?.id ?? "");
    setTimerTask(session.task?.id ?? "");
    setTimerProject(session.project?.id ?? "");
  }, [session]);

  // Manual entry
  const [manualMode, setManualMode] = useState<"duration" | "range">("duration");
  const [manualDate, setManualDate] = useState(dateInputValue(new Date()));
  const [manualStart, setManualStart] = useState("09:00");
  const [manualEnd, setManualEnd] = useState("10:00");
  const [manualHours, setManualHours] = useState("1");
  const [manualMinutes, setManualMinutes] = useState("0");
  const [manualDescription, setManualDescription] = useState("");
  const [manualCategory, setManualCategory] = useState("");
  const [manualTask, setManualTask] = useState("");
  const [manualProject, setManualProject] = useState("");

  // Edit dialog
  const [editTarget, setEditTarget] = useState<ActivitySessionDto | null>(null);
  const [editDescription, setEditDescription] = useState("");
  const [editStart, setEditStart] = useState("");
  const [editEnd, setEditEnd] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editTask, setEditTask] = useState("");
  const [editProject, setEditProject] = useState("");
  const [editFlag, setEditFlag] = useState("");

  // Split dialog
  const [splitTarget, setSplitTarget] = useState<ActivitySessionDto | null>(null);
  const [splitAt, setSplitAt] = useState("");

  // Settings
  const [idleAction, setIdleAction] = useState(preference.idleAction);
  const [idleThreshold, setIdleThreshold] = useState(String(preference.idleThresholdSeconds));
  const [idleGrace, setIdleGrace] = useState(String(preference.idleGraceSeconds));
  const [contextAssist, setContextAssist] = useState(preference.contextAssistEnabled);
  const [autoSwitch, setAutoSwitch] = useState(preference.autoSwitchContext);
  useEffect(() => {
    setIdleAction(preference.idleAction);
    setIdleThreshold(String(preference.idleThresholdSeconds));
    setIdleGrace(String(preference.idleGraceSeconds));
    setContextAssist(preference.contextAssistEnabled);
    setAutoSwitch(preference.autoSwitchContext);
  }, [preference]);

  const timezone = useMemo(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    []
  );

  const reloadDashboard = useCallback(async () => {
    const [nextDashboard, nextTasks] = await Promise.all([
      activityFetch<ActivityDashboardDto>(
        wsPath(workspaceId, `/dashboard?timezone=${encodeURIComponent(timezone)}`)
      ),
      activityFetch<AssignedTaskDto[]>(wsPath(workspaceId, "/assigned-tasks"))
    ]);
    setDashboard(nextDashboard);
    setTasks(nextTasks);
  }, [timezone, workspaceId]);

  const load = useCallback(
    async (reset: boolean, cursor?: string) => {
      setLoading(true);
      setError(null);
      try {
        const next = await activityFetch<ActivitySessionPage>(
          `${wsPath(workspaceId, "/sessions")}?${filtersToQuery(filters, cursor)}`
        );
        setPage((current) =>
          reset
            ? next
            : { ...next, items: [...current.items, ...next.items] }
        );
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : t("loadFailed"));
      } finally {
        setLoading(false);
      }
    },
    [filters, t, workspaceId]
  );

  async function afterMutation() {
    await Promise.all([load(true), reloadDashboard(), refresh()]);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : t("actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function createManual(event: React.FormEvent) {
    event.preventDefault();
    if (!writable) return;
    const startedAt = new Date(`${manualDate}T${manualStart}:00`);
    const payload: Record<string, unknown> = {
      mode: manualMode,
      startedAt: startedAt.toISOString(),
      description: manualDescription.trim() || null,
      categoryId: manualCategory || null,
      projectId: manualTask ? null : manualProject || null,
      taskId: manualTask || null,
      timezone
    };
    if (manualMode === "duration") {
      const seconds =
        Math.max(0, Number(manualHours) || 0) * 3600 +
        Math.max(0, Number(manualMinutes) || 0) * 60;
      if (seconds < 1) {
        setError(t("durationRequired"));
        return;
      }
      payload.durationSeconds = seconds;
    } else {
      payload.endedAt = new Date(`${manualDate}T${manualEnd}:00`).toISOString();
    }
    await run(async () => {
      await activityFetch(wsPath(workspaceId, "/sessions"), {
        method: "POST",
        body: JSON.stringify(payload)
      });
      setManualDescription("");
      setManualTask("");
      setManualProject("");
      setManualCategory("");
      await afterMutation();
    });
  }

  function openEdit(item: ActivitySessionDto) {
    setEditTarget(item);
    setEditDescription(item.description);
    setEditStart(item.startedAt ? localInputValue(new Date(item.startedAt)) : "");
    setEditEnd(item.endedAt ? localInputValue(new Date(item.endedAt)) : "");
    setEditCategory(item.category?.id ?? "");
    setEditTask(item.task?.id ?? "");
    setEditProject(item.project?.id ?? "");
    setEditFlag(item.flaggedReason ?? "");
  }

  async function saveEdit(event: React.FormEvent) {
    event.preventDefault();
    if (!editTarget) return;
    const payload: Record<string, unknown> = {
      version: editTarget.version,
      description: editDescription.trim() || null,
      categoryId: editCategory || null,
      projectId: editTask ? null : editProject || null,
      taskId: editTask || null,
      flaggedReason: editFlag.trim() || null
    };
    if (editTarget.state === "COMPLETED") {
      payload.startedAt = toIso(editStart);
      payload.endedAt = toIso(editEnd);
    }
    await run(async () => {
      await activityFetch(wsPath(workspaceId, `/sessions/${editTarget.id}`), {
        method: "PATCH",
        body: JSON.stringify(payload)
      });
      setEditTarget(null);
      await afterMutation();
    });
  }

  async function confirmSession(item: ActivitySessionDto) {
    await run(async () => {
      await activityFetch(wsPath(workspaceId, `/sessions/${item.id}/confirm`), {
        method: "POST"
      });
      await afterMutation();
    });
  }

  async function reopenSession(item: ActivitySessionDto) {
    await run(async () => {
      await activityFetch(wsPath(workspaceId, `/sessions/${item.id}/reopen`), {
        method: "POST"
      });
      await afterMutation();
    });
  }

  async function confirmAllPending() {
    const ids = page.items
      .filter((item) => item.reviewStatus === "PENDING_REVIEW" && item.state === "COMPLETED")
      .map((item) => item.id);
    if (ids.length === 0) return;
    await run(async () => {
      await activityFetch(wsPath(workspaceId, "/sessions/confirm-bulk"), {
        method: "POST",
        body: JSON.stringify({ sessionIds: ids })
      });
      await afterMutation();
    });
  }

  async function deleteSession(item: ActivitySessionDto) {
    await run(async () => {
      await activityFetch(
        `${wsPath(workspaceId, `/sessions/${item.id}`)}?version=${item.version}`,
        { method: "DELETE" }
      );
      await afterMutation();
    });
  }

  async function doSplit(event: React.FormEvent) {
    event.preventDefault();
    if (!splitTarget) return;
    await run(async () => {
      await activityFetch(wsPath(workspaceId, `/sessions/${splitTarget.id}/split`), {
        method: "POST",
        body: JSON.stringify({ splitAt: toIso(splitAt) })
      });
      setSplitTarget(null);
      await afterMutation();
    });
  }

  async function mergeNext(item: ActivitySessionDto) {
    const ascending = [...page.items].sort(
      (a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime()
    );
    const index = ascending.findIndex((row) => row.id === item.id);
    const next = ascending[index + 1];
    if (!next) return;
    const primary = new Date(item.startedAt).getTime() <= new Date(next.startedAt).getTime() ? item : next;
    const other = primary.id === item.id ? next : item;
    await run(async () => {
      await activityFetch(wsPath(workspaceId, `/sessions/${primary.id}/merge`), {
        method: "POST",
        body: JSON.stringify({ otherId: other.id })
      });
      await afterMutation();
    });
  }

  async function saveTimer() {
    await run(async () => {
      await update({
        description: timerDescription.trim() || null,
        categoryId: timerCategory || null,
        projectId: timerTask ? null : timerProject || null,
        taskId: timerTask || null
      });
    });
  }

  async function saveSettings(event: React.FormEvent) {
    event.preventDefault();
    await run(async () => {
      await activityFetch(wsPath(workspaceId, "/preferences"), {
        method: "PATCH",
        body: JSON.stringify({
          idleAction,
          idleThresholdSeconds: Number(idleThreshold),
          idleGraceSeconds: Number(idleGrace),
          contextAssistEnabled: contextAssist,
          autoSwitchContext: autoSwitch
        })
      });
      await refresh();
    });
  }

  const pendingItems = page.items.filter(
    (item) => item.reviewStatus === "PENDING_REVIEW" && item.state === "COMPLETED"
  );

  const weekMax = Math.max(...dashboard.weekByProject.map((row) => row.recordedSeconds), 1);

  return (
    <div className="space-y-4" data-testid="activity-workspace">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-accent">
            {t("eyebrow")}
          </p>
          <h1 className="mt-0.5 text-2xl font-semibold">{t("title")}</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted">{t("description")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {session ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/35 bg-accent/[0.06] px-2.5 py-1.5 text-[11px] text-accent">
              <span aria-hidden="true" className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />
              {t("timerActivePill")} {formatClock(elapsedSeconds)}
            </span>
          ) : (
            <button
              className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-sm font-semibold text-accent-contrast hover:opacity-90"
              data-testid="activity-open-start"
              onClick={() => setStartDialogOpen(true)}
              type="button"
            >
              <span aria-hidden="true">▶</span>
              {t("startTimer")}
            </button>
          )}
          <Link
            className="rounded-md border border-border bg-white px-3 py-1.5 text-sm text-muted hover:text-ink"
            href={`/w/${workspaceId}/activity/reports`}
          >
            {t("reports")}
          </Link>
        </div>
      </div>

      {!writable ? (
        <p className="rounded border border-warning-border bg-warning-surface p-3 text-xs text-warning">
          {t("readOnlyWorkspace")}
        </p>
      ) : null}
      {error ? (
        <p className="rounded border border-danger/40 bg-danger-surface p-3 text-xs text-danger-deep" role="alert">
          {error}
        </p>
      ) : null}

      <section
        aria-label={t("dashboardHeading")}
        className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6"
        data-testid="activity-dashboard"
      >
        <Metric label={t("todayRecorded")} value={formatDuration(dashboard.todaySeconds)} tone="accent" />
        <Metric label={t("todayConfirmed")} value={formatDuration(dashboard.todayConfirmedSeconds)} />
        <Metric label={t("thisWeek")} value={formatDuration(dashboard.weekSeconds)} />
        <Metric label={t("totalTracked")} value={formatDuration(dashboard.totalSeconds)} />
        <Metric label={t("pendingReview")} value={String(dashboard.pendingReviewCount)} />
        <Metric label={t("unassigned")} value={formatDuration(dashboard.unassignedSeconds)} />
      </section>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.45fr)_minmax(280px,1fr)]">
      <div className="space-y-3">

      <section
        aria-label={t("timerHeading")}
        className="rounded-lg border border-border bg-white p-3.5 shadow-card"
        data-testid="activity-timer-card"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink">{t("timerHeading")}</h2>
          {session ? (
            <span className="text-[10px] uppercase tracking-[0.14em] text-muted">
              {session.project?.name ?? t("noProject")}
            </span>
          ) : null}
        </div>
        {session ? (
          <div className="mt-2 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono text-3xl tabular-nums text-ink" data-testid="activity-workspace-elapsed">
                {formatClock(elapsedSeconds)}
              </span>
              <span className={`rounded px-1.5 py-0.5 text-[11px] ${stateBadgeClass(session.state)}`}>
                {t(`state_${session.state}`)}
              </span>
              <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">
                {t(`source_${session.source}`)}
              </span>
              <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">
                {session.reviewStatus === "CONFIRMED" ? t("confirmed") : t("awaitingReview")}
              </span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block text-xs text-muted">
                {t("descriptionLabel")}
                <input
                  className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
                  maxLength={2000}
                  onChange={(event) => setTimerDescription(event.target.value)}
                  value={timerDescription}
                />
              </label>
              <label className="block text-xs text-muted">
                {t("categoryLabel")}
                <select
                  className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
                  onChange={(event) => setTimerCategory(event.target.value)}
                  value={timerCategory}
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
                  disabled={Boolean(timerTask)}
                  onChange={(event) => setTimerProject(event.target.value)}
                  value={timerTask ? session.project?.id ?? "" : timerProject}
                >
                  <option value="">{t("noProject")}</option>
                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs text-muted">
                {t("assignedTaskLabel")}
                <select
                  className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
                  onChange={(event) => setTimerTask(event.target.value)}
                  value={timerTask}
                >
                  <option value="">{t("noTask")}</option>
                  {tasks.map((item) => (
                    <option key={item.task.id} value={item.task.id}>
                      {item.task.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                className="rounded-md border border-border px-2.5 py-1.5 text-xs text-muted hover:bg-surface hover:text-ink"
                disabled={busy}
                onClick={() => void run(saveTimer)}
                type="button"
              >
                {t("saveTimer")}
              </button>
              {session.state === "RUNNING" ? (
                <button
                  className="rounded-md border border-border px-2.5 py-1.5 text-xs text-ink hover:bg-surface"
                  disabled={busy}
                  data-testid="activity-workspace-pause"
                  onClick={() => void run(pause)}
                  type="button"
                >
                  {t("pause")}
                </button>
              ) : (
                <button
                  className="rounded-md border border-border px-2.5 py-1.5 text-xs text-ink hover:bg-surface"
                  disabled={busy}
                  data-testid="activity-workspace-resume"
                  onClick={() => void run(resume)}
                  type="button"
                >
                  {t("resume")}
                </button>
              )}
              <button
                className="rounded-md bg-accent px-3 py-1.5 text-xs font-semibold text-accent-contrast disabled:opacity-60"
                disabled={busy}
                data-testid="activity-workspace-stop"
                onClick={() => void run(() => stop())}
                type="button"
              >
                {t("stop")}
              </button>
            </div>
            {session.contexts.length > 0 ? (
              <div className="flex flex-wrap gap-1 text-[11px] text-muted">
                {session.contexts.map((context) => (
                  <span
                    className="rounded bg-surface px-1.5 py-0.5"
                    key={`${context.contextType}:${context.contextId}`}
                  >
                    {context.contextType}: {context.label ?? context.contextId}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-dashed border-border/70 bg-surface/40 px-3 py-3">
            <div>
              <p className="text-xs text-ink">{t("noActiveTimer")}</p>
              <p className="mt-0.5 text-[11px] text-muted">{t("timerEmptyHint")}</p>
            </div>
            <button
              className="rounded-md border border-accent/40 bg-accent/[0.06] px-2.5 py-1.5 text-xs font-medium text-accent hover:bg-accent/10"
              onClick={() => setStartDialogOpen(true)}
              type="button"
            >
              {t("startTimer")}
            </button>
          </div>
        )}
      </section>

      <section
        aria-label={t("manualHeading")}
        className="rounded-lg border border-border bg-white p-3.5 shadow-card"
      >
        <h2 className="text-sm font-semibold text-ink">{t("manualHeading")}</h2>
        <form className="mt-2 space-y-2" data-testid="manual-entry-form" onSubmit={createManual}>
          <div className="flex gap-2 text-xs">
            <button
              className={`rounded px-2 py-1 ${manualMode === "duration" ? "bg-accent text-white" : "border border-border"}`}
              onClick={() => setManualMode("duration")}
              type="button"
            >
              {t("modeDuration")}
            </button>
            <button
              className={`rounded px-2 py-1 ${manualMode === "range" ? "bg-accent text-white" : "border border-border"}`}
              onClick={() => setManualMode("range")}
              type="button"
            >
              {t("modeRange")}
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block text-xs text-muted">
              {t("dateLabel")}
              <input
                className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
                onChange={(event) => setManualDate(event.target.value)}
                type="date"
                value={manualDate}
              />
            </label>
            <label className="block text-xs text-muted">
              {t("startLabel")}
              <input
                className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
                onChange={(event) => setManualStart(event.target.value)}
                type="time"
                value={manualStart}
              />
            </label>
            {manualMode === "duration" ? (
              <>
                <label className="block text-xs text-muted">
                  {t("hoursLabel")}
                  <input
                    className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
                    min="0"
                    onChange={(event) => setManualHours(event.target.value)}
                    type="number"
                    value={manualHours}
                  />
                </label>
                <label className="block text-xs text-muted">
                  {t("minutesLabel")}
                  <input
                    className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
                    max="59"
                    min="0"
                    onChange={(event) => setManualMinutes(event.target.value)}
                    type="number"
                    value={manualMinutes}
                  />
                </label>
              </>
            ) : (
              <label className="block text-xs text-muted">
                {t("endLabel")}
                <input
                  className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
                  onChange={(event) => setManualEnd(event.target.value)}
                  type="time"
                  value={manualEnd}
                />
              </label>
            )}
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block text-xs text-muted lg:col-span-2">
              {t("descriptionLabel")}
              <input
                className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
                maxLength={2000}
                onChange={(event) => setManualDescription(event.target.value)}
                placeholder={t("descriptionPlaceholder")}
                value={manualDescription}
              />
            </label>
            <label className="block text-xs text-muted">
              {t("categoryLabel")}
              <select
                className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
                onChange={(event) => setManualCategory(event.target.value)}
                value={manualCategory}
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
              {t("assignedTaskLabel")}
              <select
                className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
                onChange={(event) => setManualTask(event.target.value)}
                value={manualTask}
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
            {!manualTask ? (
              <label className="block text-xs text-muted">
                {t("projectLabel")}
                <select
                  className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
                  onChange={(event) => setManualProject(event.target.value)}
                  value={manualProject}
                >
                  <option value="">{t("noProject")}</option>
                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
          <button
            className="rounded bg-accent px-3 py-1.5 text-sm font-medium text-white disabled:opacity-60"
            disabled={busy || !writable}
            type="submit"
          >
            {t("addManual")}
          </button>
        </form>
      </section>

      </div>

      <aside className="space-y-3" aria-label={t("insightsHeading")}>
        <section className="rounded-lg border border-border bg-white p-3.5 shadow-card">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-ink">{t("weekByProject")}</h2>
            <Link className="text-[11px] text-accent hover:underline" href={`/w/${workspaceId}/activity/reports`}>
              {t("reports")}
            </Link>
          </div>
          {dashboard.weekByProject.length === 0 ? (
            <p className="mt-2 text-xs text-muted">{t("noWeekActivity")}</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {dashboard.weekByProject.slice(0, 5).map((row) => (
                <li key={row.key ?? "none"}>
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="min-w-0 truncate text-ink">{row.label}</span>
                    <span className="shrink-0 font-mono tabular-nums text-muted">
                      {formatDuration(row.recordedSeconds)}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface">
                    <div
                      className="h-full rounded-full bg-accent/80"
                      style={{ width: `${Math.max(6, Math.round((row.recordedSeconds / weekMax) * 100))}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-lg border border-border bg-white p-3.5 shadow-card">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-ink">{t("recentSessionsHeading")}</h2>
            <span className="text-[10px] text-muted">{t("recentSessionsHint")}</span>
          </div>
          {dashboard.recent.length === 0 ? (
            <p className="mt-2 text-xs text-muted">{t("journalEmpty")}</p>
          ) : (
            <ul className="mt-2 divide-y divide-border/60">
              {dashboard.recent.slice(0, 6).map((item) => (
                <li className="flex items-start gap-2 py-2 text-[11px]" key={item.id}>
                  <span
                    aria-hidden="true"
                    className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${
                      item.state === "RUNNING"
                        ? "bg-accent"
                        : item.state === "PAUSED"
                          ? "bg-warning"
                          : "bg-muted/60"
                    }`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-ink">
                      {item.task?.title ?? (item.description || t("untitled"))}
                    </span>
                    <span className="mt-0.5 block text-[10px] text-muted">
                      {item.project?.name ?? t("noProject")} · {t(`source_${item.source}`)} ·{" "}
                      {item.state === "COMPLETED"
                        ? formatDuration(item.durationSeconds)
                        : formatClock(item.durationSeconds)}
                    </span>
                  </span>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] ${
                      item.reviewStatus === "CONFIRMED"
                        ? "bg-success-surface text-success"
                        : "bg-warning-surface text-warning"
                    }`}
                  >
                    {item.reviewStatus === "CONFIRMED" ? t("confirmed") : t("awaitingReview")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>
      </div>

      {pendingItems.length > 0 ? (
        <section
          aria-label={t("reviewHeading")}
          className="rounded-lg border border-warning-border bg-warning-surface p-3"
          data-testid="activity-pending-review"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-warning">{t("reviewHeading")}</h2>
            <button
              className="rounded-md bg-warning px-2.5 py-1 text-xs font-semibold text-warning-contrast"
              disabled={busy}
              onClick={() => void confirmAllPending()}
              type="button"
            >
              {t("confirmAll")}
            </button>
          </div>
          <p className="mt-1 text-[11px] text-warning/90">{t("reviewHint")}</p>
          <ul className="mt-2 space-y-1">
            {pendingItems.slice(0, 5).map((item) => (
              <li className="flex flex-wrap items-center justify-between gap-2 text-xs" key={item.id}>
                <span className="text-ink">
                  {item.description || t("untitled")} · {formatDuration(item.durationSeconds)}
                </span>
                <button
                  className="rounded-md border border-warning-border px-2 py-0.5 text-warning hover:bg-warning/10"
                  disabled={busy}
                  onClick={() => void confirmSession(item)}
                  type="button"
                >
                  {t("confirm")}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section
        aria-label={t("journalHeading")}
        className="rounded-lg border border-border bg-white p-3.5 shadow-card"
        data-testid="activity-journal"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink">{t("journalHeading")}</h2>
          <span className="text-[11px] text-muted">{t("journalHint")}</span>
        </div>
        <form
          className="mt-2 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4"
          data-testid="activity-filters"
          onSubmit={(event) => {
            event.preventDefault();
            void load(true);
          }}
        >
          <label className="block text-muted">
            {t("fromLabel")}
            <input
              className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
              onChange={(event) => setFilters({ ...filters, from: event.target.value })}
              type="date"
              value={filters.from}
            />
          </label>
          <label className="block text-muted">
            {t("toLabel")}
            <input
              className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
              onChange={(event) => setFilters({ ...filters, to: event.target.value })}
              type="date"
              value={filters.to}
            />
          </label>
          <label className="block text-muted">
            {t("projectLabel")}
            <select
              className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
              onChange={(event) => setFilters({ ...filters, projectId: event.target.value })}
              value={filters.projectId}
            >
              <option value="">{t("allProjects")}</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-muted">
            {t("categoryLabel")}
            <select
              className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
              onChange={(event) => setFilters({ ...filters, categoryId: event.target.value })}
              value={filters.categoryId}
            >
              <option value="">{t("allCategories")}</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-muted">
            {t("sourceLabel")}
            <select
              className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
              onChange={(event) =>
                setFilters({ ...filters, source: event.target.value as Filters["source"] })
              }
              value={filters.source}
            >
              <option value="">{t("allSources")}</option>
              <option value="TIMER">{t("source_TIMER")}</option>
              <option value="MANUAL">{t("source_MANUAL")}</option>
              <option value="CONTEXT_ASSISTED">{t("source_CONTEXT_ASSISTED")}</option>
            </select>
          </label>
          <label className="block text-muted">
            {t("reviewLabel")}
            <select
              className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
              onChange={(event) =>
                setFilters({
                  ...filters,
                  reviewStatus: event.target.value as Filters["reviewStatus"]
                })
              }
              value={filters.reviewStatus}
            >
              <option value="">{t("allReview")}</option>
              <option value="PENDING_REVIEW">{t("awaitingReview")}</option>
              <option value="CONFIRMED">{t("confirmed")}</option>
            </select>
          </label>
          <label className="block text-muted lg:col-span-2">
            {t("searchLabel")}
            <input
              className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
              onChange={(event) => setFilters({ ...filters, q: event.target.value })}
              placeholder={t("searchPlaceholder")}
              value={filters.q}
            />
          </label>
          <div className="flex items-end gap-2">
            <button
              className="rounded bg-accent px-3 py-1.5 text-sm text-white"
              disabled={loading}
              type="submit"
            >
              {t("applyFilters")}
            </button>
            <button
              className="rounded border border-border px-3 py-1.5 text-sm"
              onClick={() => {
                setFilters(EMPTY_FILTERS);
                void load(true);
              }}
              type="button"
            >
              {t("clearFilters")}
            </button>
          </div>
        </form>

        {page.items.length === 0 ? (
          <p className="mt-3 text-xs text-muted">{t("journalEmpty")}</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-[960px] text-left text-sm">
              <thead className="border-b border-border text-xs text-muted">
                <tr>
                  <th className="py-1.5 pr-3 font-medium" scope="col">{t("columnDate")}</th>
                  <th className="py-1.5 pr-3 font-medium" scope="col">{t("columnDescription")}</th>
                  <th className="py-1.5 pr-3 font-medium" scope="col">{t("columnProject")}</th>
                  <th className="py-1.5 pr-3 font-medium" scope="col">{t("columnTask")}</th>
                  <th className="py-1.5 pr-3 font-medium" scope="col">{t("columnCategory")}</th>
                  <th className="py-1.5 pr-3 font-medium" scope="col">{t("columnDuration")}</th>
                  <th className="py-1.5 pr-3 font-medium" scope="col">{t("columnSource")}</th>
                  <th className="py-1.5 pr-3 font-medium" scope="col">{t("columnReview")}</th>
                  <th className="py-1.5 pr-3 font-medium" scope="col">{t("columnActions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {page.items.map((item) => (
                  <tr data-testid="activity-row" key={item.id}>
                    <td className="whitespace-nowrap py-1.5 pe-3 text-xs text-muted">
                      {item.startedAt.slice(0, 10)}
                      <br />
                      {item.startedAt.slice(11, 16)}
                      {item.endedAt ? `–${item.endedAt.slice(11, 16)}` : ""}
                    </td>
                    <td className="max-w-[16rem] truncate py-1.5 pr-3" title={item.description}>
                      {item.description || t("untitled")}
                    </td>
                    <td className="py-1.5 pr-3 text-xs text-muted">{item.project?.name ?? "—"}</td>
                    <td className="py-1.5 pr-3 text-xs text-muted">{item.task?.title ?? "—"}</td>
                    <td className="py-1.5 pr-3 text-xs text-muted">{item.category?.name ?? "—"}</td>
                    <td className="py-1.5 pr-3 text-xs text-ink">{formatDuration(item.durationSeconds)}</td>
                    <td className="py-1.5 pr-3 text-xs text-muted">
                      <span>{t(`source_${item.source}`)}</span>
                      {item.actorType === "AGENT" ? (
                        <span className="ms-1 rounded bg-accent/10 px-1.5 py-0.5 text-[11px] text-accent">
                          {t("actorAgent")}
                        </span>
                      ) : null}
                    </td>
                    <td className="py-1.5 pr-3 text-xs">
                      <span
                        className={`rounded px-1.5 py-0.5 ${
                          item.reviewStatus === "CONFIRMED"
                            ? "bg-success-surface text-success"
                            : "bg-warning-surface text-warning"
                        }`}
                      >
                        {item.reviewStatus === "CONFIRMED" ? t("confirmed") : t("awaitingReview")}
                      </span>
                    </td>
                    <td className="py-1.5 pr-3">
                      <div className="flex flex-wrap gap-1 text-[11px]">
                        {item.reviewStatus === "PENDING_REVIEW" && item.state === "COMPLETED" ? (
                          <button
                            className="rounded border border-border px-1.5 py-0.5"
                            disabled={busy}
                            onClick={() => void confirmSession(item)}
                            type="button"
                          >
                            {t("confirm")}
                          </button>
                        ) : null}
                        {item.reviewStatus === "CONFIRMED" ? (
                          <button
                            className="rounded border border-border px-1.5 py-0.5"
                            disabled={busy}
                            onClick={() => void reopenSession(item)}
                            type="button"
                          >
                            {t("reopen")}
                          </button>
                        ) : null}
                        <button
                          className="rounded border border-border px-1.5 py-0.5"
                          disabled={busy || !item.permissions.canEdit}
                          onClick={() => openEdit(item)}
                          type="button"
                        >
                          {t("edit")}
                        </button>
                        {item.state === "COMPLETED" ? (
                          <button
                            className="rounded border border-border px-1.5 py-0.5"
                            disabled={busy}
                            onClick={() => {
                              setSplitTarget(item);
                              setSplitAt(
                                localInputValue(
                                  new Date(
                                    (new Date(item.startedAt).getTime() +
                                      new Date(item.endedAt!).getTime()) /
                                      2
                                  )
                                )
                              );
                            }}
                            type="button"
                          >
                            {t("split")}
                          </button>
                        ) : null}
                        <button
                          className="rounded border border-border px-1.5 py-0.5"
                          disabled={busy}
                          onClick={() => void mergeNext(item)}
                          type="button"
                        >
                          {t("merge")}
                        </button>
                        <button
                          className="rounded border border-danger/40 px-1.5 py-0.5 text-danger-deep"
                          disabled={busy || !item.permissions.canDelete}
                          onClick={() => void deleteSession(item)}
                          type="button"
                        >
                          {t("delete")}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {page.nextCursor ? (
          <button
            className="mt-2 rounded border border-border px-3 py-1.5 text-xs"
            disabled={loading}
            onClick={() => void load(false, page.nextCursor ?? undefined)}
            type="button"
          >
            {t("loadMore")}
          </button>
        ) : null}
      </section>

      <section
        aria-label={t("settingsHeading")}
        className="rounded border border-border bg-white p-3 shadow-card"
        data-testid="activity-settings"
      >
        <h2 className="text-sm font-semibold text-ink">{t("settingsHeading")}</h2>
        <p className="mt-1 text-[11px] text-muted">{t("settingsHint")}</p>
        <form className="mt-2 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4" onSubmit={saveSettings}>
          <label className="block text-muted">
            {t("idleActionLabel")}
            <select
              className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
              onChange={(event) => setIdleAction(event.target.value as typeof idleAction)}
              value={idleAction}
            >
              <option value="OFF">{t("idleAction_OFF")}</option>
              <option value="ASK">{t("idleAction_ASK")}</option>
              <option value="PAUSE">{t("idleAction_PAUSE")}</option>
            </select>
          </label>
          <label className="block text-muted">
            {t("idleThresholdLabel")}
            <input
              className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
              max="86400"
              min="60"
              onChange={(event) => setIdleThreshold(event.target.value)}
              type="number"
              value={idleThreshold}
            />
          </label>
          <label className="block text-muted">
            {t("idleGraceLabel")}
            <input
              className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
              max="3600"
              min="0"
              onChange={(event) => setIdleGrace(event.target.value)}
              type="number"
              value={idleGrace}
            />
          </label>
          <label className="flex items-center gap-2 pt-5 text-muted">
            <input
              checked={contextAssist}
              onChange={(event) => setContextAssist(event.target.checked)}
              type="checkbox"
            />
            {t("contextAssistLabel")}
          </label>
          <label className="flex items-center gap-2 text-muted">
            <input
              checked={autoSwitch}
              onChange={(event) => setAutoSwitch(event.target.checked)}
              type="checkbox"
            />
            {t("autoAttachLabel")}
          </label>
          <div className="flex items-end">
            <button
              className="rounded bg-accent px-3 py-1.5 text-sm text-white"
              disabled={busy || !writable}
              type="submit"
            >
              {t("saveSettings")}
            </button>
          </div>
        </form>
      </section>

      {editTarget ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-scrim/35 p-4 pt-16" role="dialog" aria-modal="true">
          <form
            className="w-full max-w-lg space-y-2 rounded-lg border border-border bg-white p-4 shadow-overlay"
            onSubmit={saveEdit}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">{t("editHeading")}</h2>
              <button className="text-xs text-muted" onClick={() => setEditTarget(null)} type="button">
                {t("close")}
              </button>
            </div>
            <label className="block text-xs text-muted">
              {t("descriptionLabel")}
              <input
                className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
                onChange={(event) => setEditDescription(event.target.value)}
                value={editDescription}
              />
            </label>
            {editTarget.state === "COMPLETED" ? (
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs text-muted">
                  {t("startLabel")}
                  <input
                    className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
                    onChange={(event) => setEditStart(event.target.value)}
                    type="datetime-local"
                    value={editStart}
                  />
                </label>
                <label className="block text-xs text-muted">
                  {t("endLabel")}
                  <input
                    className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
                    onChange={(event) => setEditEnd(event.target.value)}
                    type="datetime-local"
                    value={editEnd}
                  />
                </label>
              </div>
            ) : null}
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs text-muted">
                {t("categoryLabel")}
                <select
                  className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
                  onChange={(event) => setEditCategory(event.target.value)}
                  value={editCategory}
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
                {t("assignedTaskLabel")}
                <select
                  className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
                  onChange={(event) => setEditTask(event.target.value)}
                  value={editTask}
                >
                  <option value="">{t("noTask")}</option>
                  {tasks.map((item) => (
                    <option key={item.task.id} value={item.task.id}>
                      {item.task.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {!editTask ? (
              <label className="block text-xs text-muted">
                {t("projectLabel")}
                <select
                  className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
                  onChange={(event) => setEditProject(event.target.value)}
                  value={editProject}
                >
                  <option value="">{t("noProject")}</option>
                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label className="block text-xs text-muted">
              {t("flagLabel")}
              <input
                className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
                onChange={(event) => setEditFlag(event.target.value)}
                placeholder={t("flagPlaceholder")}
                value={editFlag}
              />
            </label>
            <button
              className="rounded bg-accent px-3 py-1.5 text-sm text-white disabled:opacity-60"
              disabled={busy}
              type="submit"
            >
              {t("saveChanges")}
            </button>
          </form>
        </div>
      ) : null}

      {splitTarget ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-scrim/35 p-4 pt-16" role="dialog" aria-modal="true">
          <form
            className="w-full max-w-sm space-y-2 rounded-lg border border-border bg-white p-4 shadow-overlay"
            onSubmit={doSplit}
          >
            <h2 className="text-sm font-semibold">{t("splitHeading")}</h2>
            <label className="block text-xs text-muted">
              {t("splitAtLabel")}
              <input
                className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
                onChange={(event) => setSplitAt(event.target.value)}
                type="datetime-local"
                value={splitAt}
              />
            </label>
            <div className="flex gap-2">
              <button
                className="rounded bg-accent px-3 py-1.5 text-sm text-white disabled:opacity-60"
                disabled={busy}
                type="submit"
              >
                {t("split")}
              </button>
              <button
                className="rounded border border-border px-3 py-1.5 text-sm"
                onClick={() => setSplitTarget(null)}
                type="button"
              >
                {t("cancel")}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      <ActivityStartDialog
        onClose={() => setStartDialogOpen(false)}
        open={startDialogOpen}
        workspaceId={workspaceId}
      />
    </div>
  );
}

function Metric({
  label,
  value,
  tone
}: {
  label: string;
  value: string;
  tone?: "accent";
}) {
  return (
    <div
      className={`rounded-lg border p-2.5 shadow-card ${
        tone === "accent" ? "border-accent/30 bg-accent/[0.04]" : "border-border bg-white"
      }`}
    >
      <p className="text-[10px] uppercase tracking-[0.12em] text-muted">{label}</p>
      <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-ink">{value}</p>
    </div>
  );
}
