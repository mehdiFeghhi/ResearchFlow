"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  RESEARCH_TASK_PRIORITIES,
  RESEARCH_TASK_STATUSES,
  canEditResearchTask,
  canManageTaskDependencies,
  canSubmitTaskDeliverable,
  canWithdrawTaskDeliverable,
  researchTaskTransitionsFrom,
  type ResearchTaskPriorityValue,
  type ResearchTaskStatusValue
} from "@paper-viewer/core/research-tasks";
import { canAssignTasks, type WorkspaceRole } from "@paper-viewer/core/permissions";
import {
  buildResearchTaskListSearch,
  buildResearchTaskProgressQuery,
  buildResearchTaskQuery,
  buildResearchTaskSelectionHref,
  dependencyCandidates,
  dueDateInputToIso,
  groupResearchTaskItemsByStatus,
  mergeResearchTaskPages,
  parseResearchTaskListState,
  researchTaskBoardStatuses,
  type DeliverableAnchorOptions,
  type ResearchTaskItem,
  type ResearchTaskListFilters,
  type ResearchTaskPage,
  type ResearchTaskProgress,
  type ResearchTaskView
} from "@/lib/research-task-ui";
import {
  emitResearchTasksChanged,
  subscribeResearchTasksChanged
} from "@/lib/research-task-events";
import { ResearchTaskDeliverableForm } from "./research-task-deliverable-form";

/**
 * P4-T01 — the first human ResearchTask surface. It talks only to
 * `/api/w/[workspaceId]/research-tasks*`; the workspace id comes from the
 * server page, never from client input. No BackgroundTask endpoint is used.
 */
export function ResearchTaskPanel({
  workspaceId,
  currentUserId,
  role,
  workspaceActive,
  anchorOptions,
  taskBasePath,
  selectedTaskId,
  defaultView = "list",
  showHeader = true,
  initialMembers,
  projects = [],
  defaultProjectId
}: {
  workspaceId: string;
  currentUserId: string;
  role: WorkspaceRole;
  workspaceActive: boolean;
  anchorOptions: DeliverableAnchorOptions;
  /** WF-3A: when set, task titles link to the Workspace Task surface. */
  taskBasePath?: string;
  selectedTaskId?: string;
  defaultView?: ResearchTaskView;
  showHeader?: boolean;
  initialMembers?: Array<{ userId: string; name: string }>;
  /** Project Manager V1 — Projects selectable as a Task home. */
  projects?: Array<{ id: string; name: string; archived: boolean }>;
  /** Prefill the create form when arriving from a Project. */
  defaultProjectId?: string;
}) {
  const t = useTranslations("researchTasks");
  const tStatus = useTranslations("researchTaskStatus");
  const tPriority = useTranslations("researchTaskPriority");
  const tAction = useTranslations("researchTaskAction");
  const tDeliverableKind = useTranslations("deliverableKind");

  const [view, setView] = useState<ResearchTaskView>(defaultView);
  const [filters, setFilters] = useState<ResearchTaskListFilters>({ includeArchived: false });
  const [searchDraft, setSearchDraft] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const [items, setItems] = useState<ResearchTaskItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadingMore, setLoadingMore] = useState(false);
  const [progress, setProgress] = useState<ResearchTaskProgress | null>(null);
  const [progressStatus, setProgressStatus] = useState<"loading" | "ready" | "error">("loading");
  const requestId = useRef(0);
  const progressRequestId = useRef(0);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<ResearchTaskPriorityValue>("MEDIUM");
  const [dueDate, setDueDate] = useState("");
  const [createProjectId, setCreateProjectId] = useState(defaultProjectId ?? "");
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState(false);
  const [actionError, setActionError] = useState(false);
  const [dependencyError, setDependencyError] = useState<string | null>(null);
  const [deliverableError, setDeliverableError] = useState<string | null>(null);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [members, setMembers] = useState<Array<{ userId: string; name: string }>>(
    initialMembers ?? []
  );

  const canAssign = canAssignTasks(role);

  const load = useCallback(
    async (nextFilters: ResearchTaskListFilters, nextCursor: string | null, mode: "reset" | "more") => {
      const id = ++requestId.current;
      if (mode === "reset") {
        setStatus("loading");
        setItems([]);
        setCursor(null);
      } else {
        setLoadingMore(true);
      }
      try {
        const response = await fetch(
          `/api/w/${encodeURIComponent(workspaceId)}/research-tasks${buildResearchTaskQuery(
            nextFilters,
            nextCursor
          )}`
        );
        if (id !== requestId.current) return;
        if (!response.ok) throw new Error("task list failed");
        const page = (await response.json()) as ResearchTaskPage;
        if (id !== requestId.current) return;
        setItems((previous) =>
          mode === "reset" ? page.items : mergeResearchTaskPages(previous, page.items)
        );
        setCursor(page.nextCursor);
        setStatus("ready");
      } catch {
        if (id !== requestId.current) return;
        setStatus("error");
      } finally {
        if (id === requestId.current) setLoadingMore(false);
      }
    },
    [workspaceId]
  );

  const loadProgress = useCallback(
    async (nextFilters: ResearchTaskListFilters) => {
      const id = ++progressRequestId.current;
      setProgressStatus("loading");
      setProgress(null);
      try {
        const response = await fetch(
          `/api/w/${encodeURIComponent(workspaceId)}/research-tasks/progress${buildResearchTaskProgressQuery(
            nextFilters
          )}`
        );
        if (id !== progressRequestId.current) return;
        if (!response.ok) throw new Error("task progress failed");
        const data = (await response.json()) as { progress?: ResearchTaskProgress };
        if (id !== progressRequestId.current) return;
        if (!data.progress) throw new Error("task progress missing");
        setProgress(data.progress);
        setProgressStatus("ready");
      } catch {
        if (id !== progressRequestId.current) return;
        setProgressStatus("error");
      }
    },
    [workspaceId]
  );

  // Read shareable state after hydration, then keep the URL in sync. Reading
  // window.location here avoids a server/client initial-render mismatch while
  // still making filters and the presentation choice bookmarkable.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initial = parseResearchTaskListState(window.location.search);
    setView(params.has("view") ? initial.view : defaultView);
    setFilters(initial.filters);
    setSearchDraft(initial.filters.q ?? "");
    setHydrated(true);
  }, [defaultView]);

  function syncListUrl(nextView: ResearchTaskView, nextFilters: ResearchTaskListFilters) {
    const params = new URLSearchParams(
      buildResearchTaskListSearch({ view: nextView, filters: nextFilters })
    );
    // WF-3A: a filter change must not drop the selected task deep link.
    const task = new URLSearchParams(window.location.search).get("task");
    if (task) params.set("task", task);
    const search = params.toString();
    // Pass null instead of the current history.state (which carries Next's
    // internal markers) so Next's patched history.replaceState copies its
    // router state and keeps useSearchParams/canonicalUrl in sync.
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`
    );
  }

  function changeView(nextView: ResearchTaskView) {
    setView(nextView);
    syncListUrl(nextView, filters);
  }

  useEffect(() => {
    if (!hydrated) return;
    void load(filters, null, "reset");
  }, [filters, hydrated, load]);

  useEffect(() => {
    if (!hydrated) return;
    void loadProgress(filters);
  }, [filters, hydrated, loadProgress]);

  useEffect(() => {
    if (!hydrated) return;
    return subscribeResearchTasksChanged((detail) => {
      // A panel mutation already reloaded this panel; only external/detail
      // mutations need a refresh here.
      if (detail.source === "panel") return;
      void load(filters, null, "reset");
      void loadProgress(filters);
    });
  }, [filters, hydrated, load, loadProgress]);

  useEffect(() => {
    if (!canAssign || initialMembers !== undefined) return;
    let cancelled = false;
    void fetch(`/api/w/${encodeURIComponent(workspaceId)}/members`)
      .then((response) =>
        response.ok ? response.json() : Promise.reject(new Error("members failed"))
      )
      .then((data: { members?: Array<{ userId: string; name: string | null }> }) => {
        if (cancelled) return;
        setMembers(
          (data.members ?? []).map((member) => ({
            userId: member.userId,
            name: member.name ?? member.userId
          }))
        );
      })
      .catch(() => {
        // Assignment still works with an empty picker; "My tasks"/"Unassigned"
        // remain available and the server validates the chosen user id.
      });
    return () => {
      cancelled = true;
    };
  }, [canAssign, initialMembers, workspaceId]);

  function setFilter<K extends keyof ResearchTaskListFilters>(
    key: K,
    value: ResearchTaskListFilters[K]
  ) {
    const nextFilters = { ...filters, [key]: value };
    setFilters(nextFilters);
    syncListUrl(view, nextFilters);
  }

  async function createTask(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = title.trim();
    if (trimmed === "" || creating) return;
    setCreating(true);
    setFormError(false);
    try {
      const response = await fetch(`/api/w/${encodeURIComponent(workspaceId)}/research-tasks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: trimmed,
          description: description.trim() === "" ? null : description,
          priority,
          dueAt: dueDate === "" ? null : dueDateInputToIso(dueDate),
          projectId: createProjectId === "" ? null : createProjectId
        })
      });
      if (!response.ok) throw new Error("create failed");
      setTitle("");
      setDescription("");
      setPriority("MEDIUM");
      setDueDate("");
      await Promise.all([load(filters, null, "reset"), loadProgress(filters)]);
      emitResearchTasksChanged({ source: "panel" });
    } catch {
      setFormError(true);
    } finally {
      setCreating(false);
    }
  }

  async function assign(task: ResearchTaskItem, assigneeId: string | null) {
    if (busyTaskId !== null) return;
    setBusyTaskId(task.id);
    setActionError(false);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/research-tasks/${encodeURIComponent(task.id)}/assignment`,
        assigneeId === null
          ? { method: "DELETE" }
          : {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ assigneeId })
            }
      );
      if (!response.ok) throw new Error("task assignment failed");
      const data = (await response.json()) as { task?: ResearchTaskItem };
      if (!data.task) throw new Error("task assignment failed");
      if (filters.assigneeId) {
        // The edited task may leave a filtered result set (for example "My tasks").
        await load(filters, null, "reset");
      } else {
        setItems((previous) => previous.map((row) => (row.id === data.task!.id ? data.task! : row)));
      }
      await loadProgress(filters);
      emitResearchTasksChanged({ source: "panel", taskId: data.task.id });
    } catch {
      setActionError(true);
    } finally {
      setBusyTaskId(null);
    }
  }

  function dependencyErrorMessage(code: string | undefined): string {
    switch (code) {
      case "TASK_DEPENDENCY_CYCLE":
        return t("dependencyCycle");
      case "TASK_DEPENDENCY_EXISTS":
        return t("dependencyExists");
      case "TASK_DEPENDENCY_SELF":
        return t("dependencySelf");
      case "TASK_ARCHIVED":
        return t("dependencyArchived");
      default:
        return t("dependencyError");
    }
  }

  async function addDependency(task: ResearchTaskItem, dependsOnTaskId: string) {
    if (busyTaskId !== null || dependsOnTaskId === "") return;
    setBusyTaskId(task.id);
    setDependencyError(null);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/research-tasks/${encodeURIComponent(task.id)}/dependencies`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dependsOnTaskId })
        }
      );
      const data = (await response.json().catch(() => ({}))) as {
        task?: ResearchTaskItem;
        code?: string;
      };
      if (!response.ok) {
        setDependencyError(dependencyErrorMessage(data.code));
        return;
      }
      if (!data.task) throw new Error("dependency mutation failed");
      // Both endpoints' summaries change (blockedBy and blocks), so refresh the
      // visible page rather than updating only the dependent row.
      await load(filters, null, "reset");
      emitResearchTasksChanged({ source: "panel", taskId: data.task.id });
    } catch {
      setDependencyError(t("dependencyError"));
    } finally {
      setBusyTaskId(null);
    }
  }

  async function removeDependency(task: ResearchTaskItem, dependencyId: string) {
    if (busyTaskId !== null) return;
    setBusyTaskId(task.id);
    setDependencyError(null);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/research-tasks/${encodeURIComponent(task.id)}/dependencies/${encodeURIComponent(dependencyId)}`,
        { method: "DELETE" }
      );
      const data = (await response.json().catch(() => ({}))) as {
        task?: ResearchTaskItem;
        code?: string;
      };
      if (!response.ok) {
        setDependencyError(dependencyErrorMessage(data.code));
        return;
      }
      if (!data.task) throw new Error("dependency mutation failed");
      await load(filters, null, "reset");
      emitResearchTasksChanged({ source: "panel", taskId: data.task.id });
    } catch {
      setDependencyError(t("dependencyError"));
    } finally {
      setBusyTaskId(null);
    }
  }

  async function withdrawDeliverable(task: ResearchTaskItem, deliverableId: string) {
    if (busyTaskId !== null) return;
    setBusyTaskId(task.id);
    setDeliverableError(null);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/research-tasks/${encodeURIComponent(task.id)}/deliverables/${encodeURIComponent(deliverableId)}/withdraw`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}"
        }
      );
      const data = (await response.json().catch(() => ({}))) as {
        task?: ResearchTaskItem;
        code?: string;
      };
      if (!response.ok) {
        setDeliverableError(t("deliverableError"));
        return;
      }
      if (!data.task) throw new Error("deliverable response missing task");
      setItems((previous) => previous.map((row) => (row.id === data.task!.id ? data.task! : row)));
      emitResearchTasksChanged({ source: "panel", taskId: data.task.id });
    } catch {
      setDeliverableError(t("deliverableError"));
    } finally {
      setBusyTaskId(null);
    }
  }

  async function mutate(task: ResearchTaskItem, path: "transition" | "archive", body?: unknown) {
    if (busyTaskId !== null) return;
    setBusyTaskId(task.id);
    setActionError(false);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/research-tasks/${encodeURIComponent(task.id)}/${path}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body ?? {})
        }
      );
      if (!response.ok) throw new Error("task mutation failed");
      const data = (await response.json()) as { task?: ResearchTaskItem };
      if (!data.task) throw new Error("task mutation failed");
      if (path === "archive") {
        // Respect the current archived filter: an active-only list must drop
        // the row, while an include-archived list must show its new badge.
        await load(filters, null, "reset");
      } else {
        setItems((previous) => previous.map((row) => (row.id === data.task!.id ? data.task! : row)));
      }
      await loadProgress(filters);
      emitResearchTasksChanged({ source: "panel", taskId: data.task.id });
    } catch {
      setActionError(true);
    } finally {
      setBusyTaskId(null);
    }
  }

  function taskHref(taskId: string): string | null {
    if (!taskBasePath) return null;
    return buildResearchTaskSelectionHref(taskBasePath, { view, filters }, taskId);
  }

  function renderTaskTitle(task: ResearchTaskItem, className: string) {
    const href = taskHref(task.id);
    if (href) {
      return (
        <Link
          className={`${className} underline-offset-2 hover:underline`}
          href={href}
          aria-current={selectedTaskId === task.id ? "true" : undefined}
        >
          {task.title}
        </Link>
      );
    }
    return <span className={className}>{task.title}</span>;
  }

  function renderBoardCard(task: ResearchTaskItem) {
    const archived = task.archivedAt !== null;
    const canEdit = canEditResearchTask(role, task.createdBy.id === currentUserId);
    const assigneeId = task.assignee?.id ?? null;
    const isAssignee = assigneeId !== null && assigneeId === currentUserId;
    const canTransition = canEdit || isAssignee;
    const transitions = researchTaskTransitionsFrom(task.status);
    return (
      <li
        key={task.id}
        data-testid="research-task"
        data-task-id={task.id}
        data-status={task.status}
        className={`rounded border bg-white p-3 shadow-card ${
          selectedTaskId === task.id ? "border-accent ring-1 ring-accent/30" : "border-border"
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <h3 className="min-w-0 text-sm font-semibold text-ink">
            {renderTaskTitle(task, "text-sm font-semibold text-ink")}
          </h3>
          <div className="flex shrink-0 flex-wrap items-center gap-1">
            <span className="rounded-sm bg-surface px-1.5 py-0.5 text-[10px] font-medium text-muted">
              {tPriority(task.priority)}
            </span>
            {task.overdue ? (
              <span className="rounded-sm bg-danger-surface px-1.5 py-0.5 text-[10px] font-medium text-danger-deep">
                {t("overdue")}
              </span>
            ) : null}
            {archived ? (
              <span className="rounded-sm bg-surface px-1.5 py-0.5 text-[10px] font-medium text-muted">
                {t("archived")}
              </span>
            ) : null}
          </div>
        </div>
        <p className="mt-2 text-[11px] text-muted">
          {task.assignee
            ? `${t("assignedTo", { name: task.assignee.name })}${
                task.assignee.formerMember ? ` (${t("formerMember")})` : ""
              }`
            : t("unassigned")}{" "}
          · {task.dueAt ? t("due", { date: task.dueAt.slice(0, 10) }) : t("noDue")}
        </p>
        {task.blockedBy.length > 0 ? (
          <p className="mt-1 text-[11px] text-muted">
            {t("blockedBy")}: {task.blockedBy.map((entry) => entry.task.title).join(", ")}
          </p>
        ) : null}
        {task.blocks.length > 0 ? (
          <p className="mt-1 text-[11px] text-muted">
            {t("blocks")}: {task.blocks.map((entry) => entry.task.title).join(", ")}
          </p>
        ) : null}
        {workspaceActive && !archived ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {canTransition
              ? transitions.map((next) => (
                  <button
                    key={next}
                    type="button"
                    disabled={busyTaskId !== null}
                    onClick={() => void mutate(task, "transition", { status: next })}
                    className="rounded border border-control bg-white px-2 py-1 text-[11px] text-ink transition-colors hover:bg-surface disabled:opacity-60"
                  >
                    {tAction(next)}
                  </button>
                ))
              : null}
            {canEdit ? (
              <button
                type="button"
                disabled={busyTaskId !== null}
                onClick={() => void mutate(task, "archive")}
                className="rounded border border-control bg-white px-2 py-1 text-[11px] text-muted transition-colors hover:bg-surface disabled:opacity-60"
              >
                {t("archive")}
              </button>
            ) : null}
          </div>
        ) : null}
      </li>
    );
  }

  const boardStatuses = researchTaskBoardStatuses(filters.status);
  const groupedTasks = groupResearchTaskItemsByStatus(items);
  const hasActiveFilters =
    filters.q !== undefined ||
    filters.status !== undefined ||
    filters.priority !== undefined ||
    filters.assigneeId !== undefined ||
    filters.dueBefore !== undefined ||
    filters.overdue === true ||
    filters.includeArchived === true;

  return (
    <section className="space-y-4" data-testid="research-task-panel">
      {showHeader ? (
        <header>
          <h1 className="text-xl font-semibold">{t("title")}</h1>
          <p className="mt-1 text-sm text-muted">{t("description")}</p>
        </header>
      ) : null}

      <form
        onSubmit={createTask}
        data-testid="research-task-create"
        className="space-y-2 rounded border border-border bg-white p-3 shadow-card"
      >
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-xs font-medium text-muted">
            {t("taskTitle")}
            <input
              required
              maxLength={300}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              className="mt-1 w-full rounded border border-control px-2 py-1 text-sm text-ink"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-medium text-muted">
              {t("priority")}
              <select
                value={priority}
                onChange={(event) => setPriority(event.target.value as ResearchTaskPriorityValue)}
                className="mt-1 w-full rounded border border-control px-2 py-1 text-sm text-ink"
              >
                {RESEARCH_TASK_PRIORITIES.map((value) => (
                  <option key={value} value={value}>
                    {tPriority(value)}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-muted">
              {t("dueDate")}
              <input
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
                className="mt-1 w-full rounded border border-control px-2 py-1 text-sm text-ink"
              />
            </label>
          </div>
        </div>
        {projects.length > 0 ? (
          <label className="block text-xs font-medium text-muted">
            {t("projectLabel")}
            <select
              value={createProjectId}
              onChange={(event) => setCreateProjectId(event.target.value)}
              className="mt-1 w-full rounded border border-control px-2 py-1 text-sm text-ink"
            >
              <option value="">{t("noProject")}</option>
              {projects
                .filter((project) => !project.archived || project.id === createProjectId)
                .map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
            </select>
          </label>
        ) : null}
        <label className="block text-xs font-medium text-muted">
          {t("taskDescription")}
          <textarea
            maxLength={20_000}
            rows={2}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            className="mt-1 w-full rounded border border-control px-2 py-1 text-sm text-ink"
          />
        </label>
        <div className="flex items-center gap-2">
          <button
            type="submit"
            disabled={creating || title.trim() === "" || !workspaceActive}
            className="rounded border border-control bg-white px-3 py-1.5 text-xs text-ink transition-colors hover:bg-surface disabled:opacity-60"
          >
            {creating ? t("creating") : t("create")}
          </button>
          {formError ? (
            <p role="alert" className="text-xs text-danger">
              {t("createError")}
            </p>
          ) : null}
        </div>
      </form>

      <div className="flex flex-wrap items-center gap-2 rounded border border-border bg-white px-3 py-2 shadow-card">
        <div
          role="group"
          aria-label={t("viewMode")}
          data-testid="research-task-view-toggle"
          className="inline-flex overflow-hidden rounded border border-control"
        >
          <button
            type="button"
            aria-pressed={view === "list"}
            onClick={() => changeView("list")}
            className={`px-2 py-1 text-xs transition-colors ${
              view === "list" ? "bg-surface text-ink" : "bg-white text-muted hover:bg-surface"
            }`}
          >
            {t("viewList")}
          </button>
          <button
            type="button"
            aria-pressed={view === "table"}
            onClick={() => changeView("table")}
            className={`border-l border-control px-2 py-1 text-xs transition-colors ${
              view === "table" ? "bg-surface text-ink" : "bg-white text-muted hover:bg-surface"
            }`}
          >
            {t("viewTable")}
          </button>
          <button
            type="button"
            aria-pressed={view === "board"}
            onClick={() => changeView("board")}
            className={`border-l border-control px-2 py-1 text-xs transition-colors ${
              view === "board" ? "bg-surface text-ink" : "bg-white text-muted hover:bg-surface"
            }`}
          >
            {t("viewBoard")}
          </button>
        </div>
        <form
          className="flex min-w-0 items-center gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            setFilter("q", searchDraft.trim() || undefined);
          }}
        >
          <input
            aria-label={t("searchPlaceholder")}
            placeholder={t("searchPlaceholder")}
            value={searchDraft}
            maxLength={200}
            onChange={(event) => setSearchDraft(event.target.value)}
            className="w-40 min-w-0 rounded border border-control px-1.5 py-1 text-xs"
          />
          <button
            type="submit"
            className="rounded border border-control bg-white px-2 py-1 text-xs text-ink transition-colors hover:bg-surface"
          >
            {t("search")}
          </button>
          {filters.q ? (
            <button
              type="button"
              onClick={() => {
                setSearchDraft("");
                setFilter("q", undefined);
              }}
              className="text-[11px] text-muted underline underline-offset-2"
            >
              {t("clearSearch")}
            </button>
          ) : null}
        </form>
        <select
          aria-label={t("filterStatus")}
          value={filters.status ?? ""}
          onChange={(event) =>
            setFilter("status", (event.target.value || undefined) as ResearchTaskStatusValue | undefined)
          }
          className="rounded border border-control px-1.5 py-1 text-xs"
        >
          <option value="">{t("allStatuses")}</option>
          {RESEARCH_TASK_STATUSES.map((value) => (
            <option key={value} value={value}>
              {tStatus(value)}
            </option>
          ))}
        </select>
        <select
          aria-label={t("filterPriority")}
          value={filters.priority ?? ""}
          onChange={(event) =>
            setFilter(
              "priority",
              (event.target.value || undefined) as ResearchTaskPriorityValue | undefined
            )
          }
          className="rounded border border-control px-1.5 py-1 text-xs"
        >
          <option value="">{t("allPriorities")}</option>
          {RESEARCH_TASK_PRIORITIES.map((value) => (
            <option key={value} value={value}>
              {tPriority(value)}
            </option>
          ))}
        </select>
        <select
          aria-label={t("filterAssignee")}
          value={filters.assigneeId ?? ""}
          onChange={(event) => setFilter("assigneeId", event.target.value || undefined)}
          className="rounded border border-control px-1.5 py-1 text-xs"
        >
          <option value="">{t("allAssignees")}</option>
          <option value="me">{t("myTasks")}</option>
          <option value="unassigned">{t("unassigned")}</option>
          {canAssign
            ? members.map((member) => (
                <option key={member.userId} value={member.userId}>
                  {member.name}
                </option>
              ))
            : null}
        </select>
        {projects.length > 0 ? (
          <select
            aria-label={t("filterProject")}
            value={filters.projectId ?? ""}
            onChange={(event) => setFilter("projectId", event.target.value || undefined)}
            className="max-w-44 rounded border border-control px-1.5 py-1 text-xs"
          >
            <option value="">{t("allProjects")}</option>
            {projects
              .filter((project) => !project.archived || project.id === filters.projectId)
              .map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
          </select>
        ) : null}
        <label className="inline-flex items-center gap-1.5 text-xs text-muted">
          <input
            type="checkbox"
            checked={filters.overdue === true}
            onChange={(event) => setFilter("overdue", event.target.checked || undefined)}
          />
          {t("overdueOnly")}
        </label>
        <label className="inline-flex items-center gap-1.5 text-xs text-muted">
          <input
            type="checkbox"
            checked={filters.includeArchived === true}
            onChange={(event) => setFilter("includeArchived", event.target.checked)}
          />
          {t("includeArchived")}
        </label>
        {status === "ready" ? (
          <span className="ml-auto whitespace-nowrap text-xs text-muted">
            {progress && !filters.includeArchived
              ? t("resultCountWithTotal", {
                  count: items.length,
                  total: progress.totals.tasks
                })
              : t("resultCount", { count: items.length })}
          </span>
        ) : null}
      </div>

      {actionError ? (
        <p role="alert" className="text-xs text-danger">
          {t("taskError")}
        </p>
      ) : null}
      {dependencyError ? (
        <p role="alert" className="text-xs text-danger">
          {dependencyError}
        </p>
      ) : null}
      {deliverableError ? (
        <p role="alert" className="text-xs text-danger">
          {deliverableError}
        </p>
      ) : null}

      <section
        aria-labelledby="research-task-progress-title"
        data-testid="research-task-progress"
        className="rounded border border-border bg-white p-3 shadow-card"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 id="research-task-progress-title" className="text-sm font-semibold text-ink">
              {t("progressTitle")}
            </h2>
            <p className="mt-0.5 text-xs text-muted">{t("progressDescription")}</p>
          </div>
          {progress ? (
            <p className="text-[11px] text-muted">
              {t("progressArchivedExcluded", { count: progress.archivedExcluded })}
            </p>
          ) : null}
        </div>

        {progressStatus === "loading" ? (
          <p role="status" className="mt-2 text-xs text-muted">
            {t("progressLoading")}
          </p>
        ) : progressStatus === "error" ? (
          <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 text-xs text-danger">
            <p>{t("progressError")}</p>
            <button
              type="button"
              onClick={() => void loadProgress(filters)}
              className="rounded border border-control bg-white px-2 py-1 text-xs text-ink"
            >
              {t("retry")}
            </button>
          </div>
        ) : progress ? (
          <div className="mt-2 space-y-2">
            <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3 lg:grid-cols-6">
              {[
                { key: "progressTotal", value: progress.totals.tasks },
                { key: "progressActive", value: progress.totals.active },
                { key: "progressCompleted", value: progress.totals.completed },
                { key: "progressBlocked", value: progress.totals.blocked },
                { key: "progressOverdue", value: progress.totals.overdue },
                { key: "progressUnassigned", value: progress.totals.unassigned }
              ].map((metric) => (
                <div
                  key={metric.key}
                  data-testid={`research-task-progress-${metric.key
                    .replace("progress", "")
                    .toLowerCase()}`}
                  className="rounded border border-border bg-surface px-2 py-1.5"
                >
                  <dt className="text-[10px] font-medium text-muted">{t(metric.key)}</dt>
                  <dd className="text-sm font-semibold text-ink">{metric.value}</dd>
                </div>
              ))}
            </dl>
            {progress.byAssignee.length === 0 ? (
              <p className="text-xs text-muted">{t("progressEmpty")}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[32rem] border-collapse text-left text-xs">
                  <caption className="sr-only">{t("progressTableCaption")}</caption>
                  <thead>
                    <tr className="border-b border-border text-[10px] uppercase tracking-wide text-muted">
                      <th scope="col" className="py-1 pr-2 font-medium">
                        {t("progressMember")}
                      </th>
                      <th scope="col" className="px-2 py-1 text-right font-medium">
                        {t("progressCompleted")}
                      </th>
                      <th scope="col" className="px-2 py-1 text-right font-medium">
                        {t("progressActive")}
                      </th>
                      <th scope="col" className="px-2 py-1 text-right font-medium">
                        {t("progressBlocked")}
                      </th>
                      <th scope="col" className="px-2 py-1 text-right font-medium">
                        {t("progressOverdue")}
                      </th>
                      <th scope="col" className="py-1 pl-2 text-right font-medium">
                        {t("progressTotal")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {progress.byAssignee.map((row) => (
                      <tr
                        key={row.assignee?.id ?? "unassigned"}
                        data-testid="research-task-progress-assignee"
                        className="border-b border-border last:border-0"
                      >
                        <th scope="row" className="py-1 pr-2 font-normal text-ink">
                          {row.assignee
                            ? `${row.assignee.name}${
                                row.assignee.formerMember ? ` (${t("formerMember")})` : ""
                              }`
                            : t("unassigned")}
                        </th>
                        <td className="px-2 py-1 text-right text-ink">{row.completed}</td>
                        <td className="px-2 py-1 text-right text-ink">{row.active}</td>
                        <td className="px-2 py-1 text-right text-ink">{row.blocked}</td>
                        <td className="px-2 py-1 text-right text-ink">{row.overdue}</td>
                        <td className="py-1 pl-2 text-right font-medium text-ink">{row.total}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}
      </section>

      {status === "loading" ? (
        <p role="status" className="text-sm text-muted">
          {t("loading")}
        </p>
      ) : status === "error" ? (
        <div role="alert" className="space-y-2 text-sm text-danger">
          <p>{t("error")}</p>
          <button
            type="button"
            onClick={() => void load(filters, null, "reset")}
            className="rounded border border-control bg-white px-3 py-1.5 text-xs text-ink"
          >
            {t("retry")}
          </button>
        </div>
      ) : items.length === 0 ? (
        <p className="rounded border border-border bg-white px-3 py-4 text-sm text-muted">
          {t(hasActiveFilters ? "empty" : "emptyWorkspace")}
        </p>
      ) : view === "table" ? (
        <div
          data-testid="research-task-table"
          className="overflow-x-auto rounded border border-border bg-white shadow-card"
        >
          <table
            aria-label={t("tableLabel")}
            className="w-full min-w-[56rem] border-collapse text-left text-xs"
          >
            <thead className="bg-surface text-muted">
              <tr>
                <th className="px-3 py-2 font-medium">{t("tableTask")}</th>
                <th className="px-3 py-2 font-medium">{t("tableProject")}</th>
                <th className="px-3 py-2 font-medium">{t("tableStatus")}</th>
                <th className="px-3 py-2 font-medium">{t("tablePriority")}</th>
                <th className="px-3 py-2 font-medium">{t("tableAssignee")}</th>
                <th className="px-3 py-2 font-medium">{t("tableDue")}</th>
                <th className="px-3 py-2 font-medium">{t("tableDependencies")}</th>
                <th className="px-3 py-2 font-medium">{t("tableDeliverables")}</th>
                <th className="px-3 py-2 font-medium">{t("tableUpdated")}</th>
                {taskBasePath ? (
                  <th className="px-3 py-2 font-medium">{t("tableActions")}</th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {items.map((task) => {
                const archived = task.archivedAt !== null;
                const openHref = taskHref(task.id);
                return (
                  <tr
                    key={task.id}
                    data-testid="research-task-table-row"
                    data-task-id={task.id}
                    data-status={task.status}
                    className={`border-t border-border ${
                      selectedTaskId === task.id ? "bg-accent/5" : ""
                    }`}
                  >
                    <td className="max-w-[18rem] px-3 py-2 align-top">
                      <div className="font-medium text-ink">
                        {renderTaskTitle(task, "font-medium text-ink")}
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted">
                        {task.createdBy.name}
                        {task.createdBy.formerMember ? ` (${t("formerMember")})` : ""}
                        {archived ? ` · ${t("archived")}` : ""}
                      </div>
                    </td>
                    <td className="px-3 py-2 align-top text-muted">
                      {task.project ? task.project.name : t("noProject")}
                    </td>
                    <td className="px-3 py-2 align-top">
                      <span className="rounded-sm bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink">
                        {tStatus(task.status)}
                      </span>
                    </td>
                    <td className="px-3 py-2 align-top text-muted">{tPriority(task.priority)}</td>
                    <td className="px-3 py-2 align-top text-muted">
                      {task.assignee
                        ? `${task.assignee.name}${
                            task.assignee.formerMember ? ` (${t("formerMember")})` : ""
                          }`
                        : t("unassigned")}
                    </td>
                    <td className="px-3 py-2 align-top text-muted">
                      <span className={task.overdue ? "font-medium text-danger-deep" : ""}>
                        {task.dueAt ? task.dueAt.slice(0, 10) : t("noDue")}
                      </span>
                      {task.overdue ? (
                        <span className="ml-1 rounded-sm bg-danger-surface px-1 py-0.5 text-[10px]">
                          {t("overdue")}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 align-top text-muted">
                      {t("tableDependencyCounts", {
                        blocked: task.blockedByTotal,
                        blocking: task.blocksTotal
                      })}
                    </td>
                    <td className="px-3 py-2 align-top text-muted">
                      {task.deliverableTotal}
                    </td>
                    <td className="px-3 py-2 align-top text-muted">
                      {task.updatedAt.slice(0, 10)}
                    </td>
                    {taskBasePath ? (
                      <td className="px-3 py-2 align-top">
                        {openHref ? (
                          <Link
                            className="font-medium text-accent underline underline-offset-2"
                            href={openHref}
                          >
                            {t("openTask")}
                          </Link>
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : view === "board" ? (
        <div
          data-testid="research-task-board"
          className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5"
        >
          {boardStatuses.map((columnStatus) => {
            const columnTasks = groupedTasks[columnStatus];
            // Progress excludes archived rows by design; when the user opts
            // into archived cards, show the loaded visible count instead of a
            // server total that intentionally omits them.
            const columnTotal =
              filters.includeArchived === true
                ? columnTasks.length
                : (progress?.byStatus[columnStatus] ?? columnTasks.length);
            const headingId = `research-task-column-${columnStatus}`;
            return (
              <section
                key={columnStatus}
                data-testid="research-task-column"
                data-status={columnStatus}
                aria-labelledby={headingId}
                className="rounded border border-border bg-surface p-2"
              >
                <header className="flex items-center justify-between gap-2 px-1 pb-2">
                  <h2 id={headingId} className="text-xs font-semibold text-ink">
                    {tStatus(columnStatus)}
                  </h2>
                  <span className="rounded-sm bg-white px-1.5 py-0.5 text-[10px] font-medium text-muted">
                    {columnTotal}
                  </span>
                </header>
                {columnTasks.length === 0 ? (
                  <p className="rounded border border-dashed border-border bg-white px-2 py-3 text-center text-[11px] text-muted">
                    {t("boardEmpty")}
                  </p>
                ) : (
                  <ul className="space-y-2">{columnTasks.map(renderBoardCard)}</ul>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <ul className="space-y-2" data-testid="research-task-list">
          {items.map((task) => {
            const archived = task.archivedAt !== null;
            const canEdit = canEditResearchTask(role, task.createdBy.id === currentUserId);
            const canManageDependencies = canManageTaskDependencies(
              role,
              task.createdBy.id === currentUserId
            );
            const candidates = dependencyCandidates(items, task);
            const assigneeId = task.assignee?.id ?? null;
            const isAssignee = assigneeId !== null && assigneeId === currentUserId;
            const canTransition = canEdit || isAssignee;
            const canSubmitDeliverable = canSubmitTaskDeliverable(
              role,
              task.createdBy.id === currentUserId,
              isAssignee
            );
            const transitions = researchTaskTransitionsFrom(task.status);
            const assigneeOptions =
              assigneeId !== null && !members.some((member) => member.userId === assigneeId)
                ? [...members, { userId: assigneeId, name: task.assignee!.name }]
                : members;
            return (
              <li
                key={task.id}
                data-testid="research-task"
                data-task-id={task.id}
                data-status={task.status}
                className={`rounded border bg-white p-3 shadow-card ${
                  selectedTaskId === task.id ? "border-accent ring-1 ring-accent/30" : "border-border"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-ink">
                      {renderTaskTitle(task, "text-sm font-semibold text-ink")}
                    </h2>
                    {task.description ? (
                      <p className="mt-1 whitespace-pre-line text-xs text-muted">{task.description}</p>
                    ) : null}
                    <p className="mt-2 text-[11px] text-muted">
                      {t("createdBy", { name: task.createdBy.name })}
                      {task.createdBy.formerMember ? ` (${t("formerMember")})` : ""} ·{" "}
                      {task.assignee
                        ? `${t("assignedTo", { name: task.assignee.name })}${
                            task.assignee.formerMember ? ` (${t("formerMember")})` : ""
                          }`
                        : t("unassigned")}{" "}
                      ·{" "}
                      {task.dueAt ? t("due", { date: task.dueAt.slice(0, 10) }) : t("noDue")}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1">
                    <span className="rounded-sm bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink">
                      {tStatus(task.status)}
                    </span>
                    <span className="rounded-sm bg-surface px-1.5 py-0.5 text-[10px] font-medium text-muted">
                      {tPriority(task.priority)}
                    </span>
                    {task.overdue ? (
                      <span className="rounded-sm bg-danger-surface px-1.5 py-0.5 text-[10px] font-medium text-danger-deep">
                        {t("overdue")}
                      </span>
                    ) : null}
                    {archived ? (
                      <span className="rounded-sm bg-surface px-1.5 py-0.5 text-[10px] font-medium text-muted">
                        {t("archived")}
                      </span>
                    ) : null}
                    {task.project ? (
                      <span className="rounded-sm bg-surface px-1.5 py-0.5 text-[10px] font-medium text-muted">
                        {task.project.name}
                      </span>
                    ) : null}
                  </div>
                </div>
                {workspaceActive && !archived ? (
                  <div className="mt-2 space-y-2">
                    {canTransition ? (
                      <div className="flex flex-wrap gap-1.5">
                        {transitions.map((next) => (
                          <button
                            key={next}
                            type="button"
                            disabled={busyTaskId !== null}
                            onClick={() => void mutate(task, "transition", { status: next })}
                            className="rounded border border-control bg-white px-2 py-1 text-[11px] text-ink transition-colors hover:bg-surface disabled:opacity-60"
                          >
                            {tAction(next)}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-2">
                      {canAssign ? (
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-muted">
                          {t("assignee")}
                          <select
                            aria-label={t("assignee")}
                            value={assigneeId ?? ""}
                            disabled={busyTaskId !== null}
                            onChange={(event) => void assign(task, event.target.value || null)}
                            className="rounded border border-control px-1.5 py-1 text-[11px] text-ink"
                          >
                            <option value="">{t("unassigned")}</option>
                            {assigneeOptions.map((member) => (
                              <option key={member.userId} value={member.userId}>
                                {member.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : null}
                      {canEdit ? (
                        <button
                          type="button"
                          disabled={busyTaskId !== null}
                          onClick={() => void mutate(task, "archive")}
                          className="rounded border border-control bg-white px-2 py-1 text-[11px] text-muted transition-colors hover:bg-surface disabled:opacity-60"
                        >
                          {t("archive")}
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                <div
                  data-testid="task-dependencies"
                  className="mt-2 space-y-1 border-t border-border pt-2 text-[11px]"
                >
                  {task.blockedBy.length > 0 ? (
                    <div data-testid="blocked-by" className="flex flex-wrap items-center gap-1">
                      <span className="font-medium text-muted">{t("blockedBy")}:</span>
                      {task.blockedBy.map((entry) => (
                        <span
                          key={entry.dependencyId}
                          className="inline-flex items-center gap-1 rounded-sm bg-surface px-1.5 py-0.5 text-ink"
                        >
                          {entry.task.title}
                          {entry.task.archived ? ` ${t("archivedTask")}` : ""}
                          {canManageDependencies && workspaceActive && !archived ? (
                            <button
                              type="button"
                              aria-label={t("removeDependency", { title: entry.task.title })}
                              disabled={busyTaskId !== null}
                              onClick={() => void removeDependency(task, entry.dependencyId)}
                              className="text-muted hover:text-danger disabled:opacity-60"
                            >
                              ×
                            </button>
                          ) : null}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {task.blocks.length > 0 ? (
                    <div data-testid="blocks" className="flex flex-wrap items-center gap-1">
                      <span className="font-medium text-muted">{t("blocks")}:</span>
                      {task.blocks.map((entry) => (
                        <span
                          key={entry.dependencyId}
                          className="rounded-sm bg-surface px-1.5 py-0.5 text-ink"
                        >
                          {entry.task.title}
                          {entry.task.archived ? ` ${t("archivedTask")}` : ""}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {task.blockedBy.length === 0 && task.blocks.length === 0 ? (
                    <p className="text-muted">{t("noDependencies")}</p>
                  ) : null}
                  {canManageDependencies &&
                  workspaceActive &&
                  !archived &&
                  candidates.length > 0 ? (
                    <label className="inline-flex items-center gap-1.5 text-muted">
                      {t("dependencyPicker")}
                      <select
                        aria-label={t("dependencyPicker")}
                        value=""
                        disabled={busyTaskId !== null}
                        onChange={(event) => {
                          void addDependency(task, event.target.value);
                          event.target.value = "";
                        }}
                        className="rounded border border-control px-1.5 py-1 text-[11px] text-ink"
                      >
                        <option value="">{t("addDependency")}</option>
                        {candidates.map((candidate) => (
                          <option key={candidate.id} value={candidate.id}>
                            {candidate.title}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                </div>

                <div
                  data-testid="task-deliverables"
                  className="mt-2 space-y-2 border-t border-border pt-2 text-[11px]"
                >
                  <span className="font-medium text-muted">{t("deliverables")}</span>
                  {task.deliverables.length === 0 ? (
                    <p className="text-muted">{t("noDeliverables")}</p>
                  ) : (
                    <ul className="space-y-1">
                      {task.deliverables.map((deliverable) => {
                        const withdrawn = deliverable.status === "WITHDRAWN";
                        const canWithdraw = canWithdrawTaskDeliverable(
                          role,
                          deliverable.submittedBy.id === currentUserId,
                          task.createdBy.id === currentUserId
                        );
                        return (
                          <li
                            key={deliverable.id}
                            data-testid="deliverable"
                            data-deliverable-id={deliverable.id}
                            data-status={deliverable.status}
                            className="rounded border border-border bg-surface px-2 py-1.5"
                          >
                            <div className="flex flex-wrap items-center gap-1.5 text-ink">
                              <span className="rounded-sm bg-white px-1.5 py-0.5 font-medium">
                                {tDeliverableKind(deliverable.kind)}
                              </span>
                              {deliverable.paper ? (
                                <Link
                                  href={`/papers/${encodeURIComponent(deliverable.paper.id)}?workspaceId=${encodeURIComponent(workspaceId)}`}
                                  className="underline"
                                >
                                  {deliverable.paper.title}
                                </Link>
                              ) : null}
                              {deliverable.annotation ? (
                                <Link
                                  href={`/papers/${encodeURIComponent(deliverable.annotation.paperId)}?workspaceId=${encodeURIComponent(workspaceId)}&artifact=annotation&artifactId=${encodeURIComponent(deliverable.annotation.id)}`}
                                  className="underline"
                                >
                                  {deliverable.annotation.paperTitle}
                                  {deliverable.annotation.quotedText
                                    ? ` — ${deliverable.annotation.quotedText.slice(0, 80)}`
                                    : ""}
                                </Link>
                              ) : null}
                              {deliverable.topic ? (
                                <Link
                                  href={`/topics?topic=${encodeURIComponent(deliverable.topic.id)}`}
                                  className="underline"
                                >
                                  {deliverable.topic.name}
                                </Link>
                              ) : null}
                              {deliverable.text ? (
                                <span className="whitespace-pre-line">{deliverable.text}</span>
                              ) : null}
                              {withdrawn ? (
                                <span className="rounded-sm bg-white px-1.5 py-0.5 text-muted">
                                  {t("withdrawn")}
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-muted">
                              <span>
                                {t("submittedBy", { name: deliverable.submittedBy.name })}
                                {deliverable.submittedBy.formerMember
                                  ? ` (${t("formerMember")})`
                                  : ""}
                              </span>
                              {withdrawn && deliverable.withdrawnBy ? (
                                <span>
                                  {t("withdrawnBy", { name: deliverable.withdrawnBy.name })}
                                  {deliverable.withdrawnBy.formerMember
                                    ? ` (${t("formerMember")})`
                                    : ""}
                                </span>
                              ) : null}
                              {canWithdraw && workspaceActive && !archived && !withdrawn ? (
                                <button
                                  type="button"
                                  disabled={busyTaskId !== null}
                                  onClick={() => void withdrawDeliverable(task, deliverable.id)}
                                  className="text-danger hover:underline disabled:opacity-60"
                                >
                                  {t("withdrawDeliverable")}
                                </button>
                              ) : null}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {canSubmitDeliverable && workspaceActive && !archived ? (
                    <ResearchTaskDeliverableForm
                      workspaceId={workspaceId}
                      taskId={task.id}
                      anchors={anchorOptions}
                      onTaskUpdated={(updated) =>
                        setItems((previous) =>
                          previous.map((row) => (row.id === updated.id ? updated : row))
                        )
                      }
                    />
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {status === "ready" && cursor !== null ? (
        <button
          type="button"
          disabled={loadingMore}
          onClick={() => void load(filters, cursor, "more")}
          className="rounded border border-control bg-white px-3 py-1.5 text-xs text-ink transition-colors hover:bg-surface disabled:opacity-60"
        >
          {loadingMore ? t("loadingMore") : t("loadMore")}
        </button>
      ) : null}
    </section>
  );
}
