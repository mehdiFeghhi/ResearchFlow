"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import type { WorkspaceRole } from "@paper-viewer/core/permissions";
import {
  formatDuration,
  type ActivityReviewStatusValue,
  type ActivitySourceValue
} from "@paper-viewer/core/activity-tracking";
import type { ActivityCategoryDto, ActivityReportDto } from "@/lib/activity/types";
import { activityFetch, wsPath } from "./activity-client";

type ProjectOption = { id: string; name: string };
type TaskOption = { id: string; title: string; projectId: string | null };
type MemberOption = { userId: string; name: string };

type ReportFilters = {
  scope: "personal" | "project" | "task" | "workspace";
  preset: string;
  from: string;
  to: string;
  projectId: string;
  taskId: string;
  categoryId: string;
  userId: string;
  source: "" | ActivitySourceValue;
  reviewStatus: "" | ActivityReviewStatusValue;
};

function queryOf(filters: ReportFilters, timezone: string): string {
  const params = new URLSearchParams({
    scope: filters.scope,
    preset: filters.preset,
    timezone
  });
  if (filters.preset === "custom") {
    if (filters.from) params.set("from", filters.from);
    if (filters.to) params.set("to", filters.to);
  }
  if (filters.projectId) params.set("projectId", filters.projectId);
  if (filters.taskId) params.set("taskId", filters.taskId);
  if (filters.categoryId) params.set("categoryId", filters.categoryId);
  if (filters.userId) params.set("userId", filters.userId);
  if (filters.source) params.set("source", filters.source);
  if (filters.reviewStatus) params.set("reviewStatus", filters.reviewStatus);
  return params.toString();
}

export function ActivityReports({
  workspaceId,
  role,
  projects,
  tasks,
  categories,
  members
}: {
  workspaceId: string;
  role: WorkspaceRole;
  projects: ProjectOption[];
  tasks: TaskOption[];
  categories: ActivityCategoryDto[];
  members: MemberOption[];
}) {
  const t = useTranslations("activity");
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [overview, setOverview] = useState<{
    today: number;
    week: number;
    total: number;
  } | null>(null);
  const [filters, setFilters] = useState<ReportFilters>({
    scope: "personal",
    preset: "this_week",
    from: "",
    to: "",
    projectId: "",
    taskId: "",
    categoryId: "",
    userId: "",
    source: "",
    reviewStatus: ""
  });
  const [report, setReport] = useState<ActivityReportDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await activityFetch<ActivityReportDto>(
        `${wsPath(workspaceId, "/reports")}?${queryOf(filters, timezone)}`
      );
      setReport(next);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : t("loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [filters, t, timezone, workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const scopeKey = filters.scope;
  useEffect(() => {
    let cancelled = false;
    if (scopeKey !== "personal") {
      setOverview(null);
      return;
    }
    void Promise.all(
      (["today", "this_week", "all_time"] as const).map(async (preset) => {
        const response = await fetch(
          `${wsPath(workspaceId, "/reports")}?${new URLSearchParams({
            scope: "personal",
            preset,
            timezone
          }).toString()}`,
          { headers: { accept: "application/json" } }
        );
        if (!response.ok) throw new Error("overview failed");
        return (await response.json()) as ActivityReportDto;
      })
    )
      .then((results) => {
        const [today, week, total] = results;
        if (cancelled || !today || !week || !total) return;
        setOverview({
          today: today.totals.recordedSeconds,
          week: week.totals.recordedSeconds,
          total: total.totals.recordedSeconds
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [scopeKey, timezone, workspaceId]);

  const journalHref = (() => {
    const params = new URLSearchParams();
    if (filters.projectId) params.set("project", filters.projectId);
    if (filters.taskId) params.set("task", filters.taskId);
    if (filters.categoryId) params.set("category", filters.categoryId);
    if (filters.source) params.set("source", filters.source);
    if (filters.reviewStatus) params.set("review", filters.reviewStatus);
    return `/w/${workspaceId}/activity${params.size ? `?${params.toString()}` : ""}`;
  })();

  return (
    <div className="space-y-4" data-testid="activity-reports">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold">{t("reportsTitle")}</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted">{t("reportsDescription")}</p>
        </div>
        <div className="flex gap-2">
          <Link
            className="rounded border border-border bg-white px-3 py-1.5 text-sm text-muted hover:text-ink"
            href={`/w/${workspaceId}/activity`}
          >
            {t("journal")}
          </Link>
          <a
            className="rounded border border-border bg-white px-3 py-1.5 text-sm text-muted hover:text-ink"
            href={`${wsPath(workspaceId, "/reports/export")}?${queryOf(filters, timezone)}`}
          >
            {t("exportCsv")}
          </a>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2" data-testid="report-quick-presets">
        <span className="text-[10px] uppercase tracking-[0.14em] text-muted">{t("presetLabel")}</span>
        {(["today", "this_week", "this_month", "all_time"] as const).map((preset) => (
          <button
            className={`rounded-full border px-2.5 py-1 text-[11px] transition-colors ${
              filters.preset === preset
                ? "border-accent/45 bg-accent/10 text-accent"
                : "border-border/70 text-muted hover:border-accent/35 hover:text-ink"
            }`}
            key={preset}
            onClick={() => setFilters({ ...filters, preset })}
            type="button"
          >
            {t(`preset_${preset}`)}
          </button>
        ))}
      </div>

      {overview ? (
        <section
          aria-label={t("overviewHeading")}
          className="grid gap-2 sm:grid-cols-3"
          data-testid="report-overview"
        >
          <Metric label={t("overviewToday")} value={formatDuration(overview.today)} />
          <Metric label={t("overviewWeek")} value={formatDuration(overview.week)} />
          <Metric label={t("overviewTotal")} value={formatDuration(overview.total)} />
        </section>
      ) : null}

      <form
        className="grid gap-2 rounded-lg border border-border bg-white p-3 text-xs shadow-card sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(event) => {
          event.preventDefault();
          void load();
        }}
      >
        <label className="block text-muted">
          {t("scopeLabel")}
          <select
            className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
            data-testid="report-scope"
            onChange={(event) =>
              setFilters({ ...filters, scope: event.target.value as ReportFilters["scope"] })
            }
            value={filters.scope}
          >
            <option value="personal">{t("scopePersonal")}</option>
            <option value="project">{t("scopeProject")}</option>
            <option value="task">{t("scopeTask")}</option>
            {role === "owner" || role === "admin" ? (
              <option value="workspace">{t("scopeWorkspace")}</option>
            ) : null}
          </select>
        </label>
        <label className="block text-muted">
          {t("presetLabel")}
          <select
            className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
            onChange={(event) => setFilters({ ...filters, preset: event.target.value })}
            value={filters.preset}
          >
            <option value="today">{t("preset_today")}</option>
            <option value="yesterday">{t("preset_yesterday")}</option>
            <option value="this_week">{t("preset_this_week")}</option>
            <option value="last_week">{t("preset_last_week")}</option>
            <option value="this_month">{t("preset_this_month")}</option>
            <option value="all_time">{t("preset_all_time")}</option>
            <option value="custom">{t("preset_custom")}</option>
          </select>
        </label>
        {filters.preset === "custom" ? (
          <>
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
          </>
        ) : null}
        <label className="block text-muted">
          {t("projectLabel")}
          <select
            className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
            data-testid="report-project"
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
          {t("taskLabel")}
          <select
            className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
            onChange={(event) => setFilters({ ...filters, taskId: event.target.value })}
            value={filters.taskId}
          >
            <option value="">{t("allTasks")}</option>
            {tasks.map((task) => (
              <option key={task.id} value={task.id}>
                {task.title}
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
        {members.length > 0 ? (
          <label className="block text-muted">
            {t("memberLabel")}
            <select
              className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
              onChange={(event) => setFilters({ ...filters, userId: event.target.value })}
              value={filters.userId}
            >
              <option value="">{t("allMembers")}</option>
              {members.map((member) => (
                <option key={member.userId} value={member.userId}>
                  {member.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="block text-muted">
          {t("sourceLabel")}
          <select
            className="mt-1 w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
            onChange={(event) =>
              setFilters({ ...filters, source: event.target.value as ReportFilters["source"] })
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
                reviewStatus: event.target.value as ReportFilters["reviewStatus"]
              })
            }
            value={filters.reviewStatus}
          >
            <option value="">{t("allReview")}</option>
            <option value="PENDING_REVIEW">{t("awaitingReview")}</option>
            <option value="CONFIRMED">{t("confirmed")}</option>
          </select>
        </label>
        <div className="flex items-end gap-2">
          <button
            className="rounded bg-accent px-3 py-1.5 text-sm text-white"
            data-testid="report-apply"
            disabled={loading}
            type="submit"
          >
            {t("applyFilters")}
          </button>
        </div>
      </form>

      {error ? (
        <p className="rounded border border-danger/40 bg-danger-surface p-3 text-xs text-danger-deep" role="alert">
          {error}
        </p>
      ) : null}

      {report ? (
        <>
          <section className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5" data-testid="report-totals">
            <Metric label={t("recorded")} value={formatDuration(report.totals.recordedSeconds)} />
            <Metric label={t("confirmed")} value={formatDuration(report.totals.confirmedSeconds)} />
            <Metric label={t("awaitingReview")} value={formatDuration(report.totals.pendingSeconds)} />
            <Metric label={t("sessions")} value={String(report.totals.sessionCount)} />
            <Metric label={t("observedPresence")} value={formatDuration(report.totals.observedSeconds)} />
          </section>

          <p className="text-xs text-muted">
            {t("rangeLabel", { from: report.fromKey, to: report.toKey, timezone: report.timezone })}
          </p>

          <div className="grid gap-3 lg:grid-cols-2">
            <GroupTable title={t("byProject")} rows={report.byProject} />
            <GroupTable title={t("byTask")} rows={report.byTask} />
            <GroupTable title={t("byMember")} rows={report.byMember} />
            <GroupTable title={t("byCategory")} rows={report.byCategory} />
            <div className="min-w-0 rounded-lg border border-border bg-white p-3 shadow-card">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-ink">{t("bySource")}</h2>
                <span className="text-[10px] text-muted">{t("sourceSplitHint")}</span>
              </div>
              {report.bySource.length === 0 ? (
                <p className="mt-2 text-xs text-muted">{t("noData")}</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {report.bySource.map((row) => {
                    const max = Math.max(...report.bySource.map((item) => item.recordedSeconds), 1);
                    const automatic = row.key !== "MANUAL";
                    return (
                      <li key={row.key ?? "none"}>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="flex items-center gap-1.5 text-ink">
                            <span
                              aria-hidden="true"
                              className={`h-2 w-2 rounded-full ${
                                automatic ? "bg-lapis" : "bg-accent"
                              }`}
                            />
                            {t(`source_${row.key ?? "TIMER"}`)}
                            <span className="rounded bg-surface px-1.5 py-0.5 text-[9px] text-muted">
                              {automatic ? t("sourceAutomatic") : t("sourceManualFlag")}
                            </span>
                          </span>
                          <span className="font-mono tabular-nums text-muted">
                            {formatDuration(row.recordedSeconds)}
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface">
                          <div
                            className={`h-full rounded-full ${automatic ? "bg-lapis/80" : "bg-accent/80"}`}
                            style={{
                              width: `${Math.max(6, Math.round((row.recordedSeconds / max) * 100))}%`
                            }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <div className="min-w-0 rounded-lg border border-border bg-white p-3 shadow-card">
              <h2 className="text-sm font-semibold text-ink">{t("byDay")}</h2>
              {report.byDay.length === 0 ? (
                <p className="mt-2 text-xs text-muted">{t("noData")}</p>
              ) : (
                <ul className="mt-2 space-y-1 text-xs">
                  {report.byDay.map((day) => {
                    const max = Math.max(...report.byDay.map((row) => row.recordedSeconds), 1);
                    return (
                      <li className="flex items-center gap-2" key={day.date}>
                        <span className="w-24 shrink-0 text-muted">{day.date}</span>
                        <span className="h-2 flex-1 rounded bg-surface">
                          <span
                            className="block h-2 rounded bg-accent"
                            style={{ width: `${Math.round((day.recordedSeconds / max) * 100)}%` }}
                          />
                        </span>
                        <span className="w-16 shrink-0 text-right text-ink">
                          {formatDuration(day.recordedSeconds)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          <p className="text-xs text-muted">
            <Link className="text-accent hover:underline" href={journalHref}>
              {t("openFilteredJournal")}
            </Link>
          </p>
        </>
      ) : loading ? (
        <p className="text-xs text-muted">{t("loading")}</p>
      ) : null}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-white p-2.5 shadow-card">
      <p className="text-[10px] uppercase tracking-[0.12em] text-muted">{label}</p>
      <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-ink">{value}</p>
    </div>
  );
}

function GroupTable({
  title,
  rows
}: {
  title: string;
  rows: Array<{
    key: string | null;
    label: string;
    recordedSeconds: number;
    confirmedSeconds: number;
    pendingSeconds: number;
    sessionCount: number;
  }>;
}) {
  const t = useTranslations("activity");
  const max = Math.max(...rows.map((row) => row.recordedSeconds), 1);
  return (
    <div className="min-w-0 rounded-lg border border-border bg-white p-3 shadow-card">
      <h2 className="text-sm font-semibold text-ink">{title}</h2>
      {rows.length === 0 ? (
        <p className="mt-2 text-xs text-muted">{t("noData")}</p>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="min-w-full text-start text-xs">
            <thead className="border-b border-border text-muted">
              <tr>
                <th className="py-1 pe-2 text-start font-medium" scope="col">{t("columnName")}</th>
                <th className="py-1 pe-2 text-start font-medium" scope="col">{t("recorded")}</th>
                <th className="py-1 pe-2 text-start font-medium" scope="col">{t("confirmed")}</th>
                <th className="py-1 pe-2 text-start font-medium" scope="col">{t("awaitingReview")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((row) => (
                <tr key={`${row.key ?? "none"}`}>
                  <td className="max-w-[14rem] py-1.5 pe-2 text-ink">
                    <span className="block truncate" title={row.label}>{row.label}</span>
                    <span className="mt-1 block h-1 w-full overflow-hidden rounded-full bg-surface">
                      <span
                        className="block h-1 rounded-full bg-accent/75"
                        style={{
                          width: `${Math.max(4, Math.round((row.recordedSeconds / max) * 100))}%`
                        }}
                      />
                    </span>
                  </td>
                  <td className="py-1.5 pe-2 font-mono tabular-nums text-ink">{formatDuration(row.recordedSeconds)}</td>
                  <td className="py-1.5 pe-2 font-mono tabular-nums text-muted">{formatDuration(row.confirmedSeconds)}</td>
                  <td className="py-1.5 pe-2 font-mono tabular-nums text-warning">{formatDuration(row.pendingSeconds)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
