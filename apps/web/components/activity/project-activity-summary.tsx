import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { WorkspaceRole } from "@paper-viewer/core/permissions";
import { formatDuration } from "@paper-viewer/core/activity-tracking";
import { getActivityReport } from "@/lib/activity/reports";
import { listActivities } from "@/lib/activity/service";

export async function ProjectActivitySummary({
  workspaceId,
  projectId,
  viewerId,
  role
}: {
  workspaceId: string;
  projectId: string;
  viewerId: string;
  role: WorkspaceRole;
}) {
  const t = await getTranslations("activity");
  const viewer = { id: viewerId };
  const [report, recent] = await Promise.all([
    getActivityReport({
      workspaceId,
      viewer,
      role,
      scope: "project",
      preset: "this_month",
      timezone: "UTC",
      filters: { projectId }
    }),
    listActivities({
      workspaceId,
      viewer,
      role,
      filters: { projectId, limit: 5 }
    })
  ]);

  return (
    <section
      aria-label={t("projectSummaryHeading")}
      className="rounded border border-border bg-white p-3 shadow-card"
      data-testid="project-activity-summary"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-ink">{t("projectSummaryHeading")}</h2>
        <Link
          className="text-xs text-accent hover:underline"
          href={`/w/${workspaceId}/activity?project=${encodeURIComponent(projectId)}`}
        >
          {t("openFilteredJournal")}
        </Link>
      </div>
      <p className="mt-1 text-[11px] text-muted">{t("thisMonthHint")}</p>
      <dl className="mt-2 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        <div>
          <dt className="text-muted">{t("recorded")}</dt>
          <dd className="text-lg font-semibold text-ink">
            {formatDuration(report.totals.recordedSeconds)}
          </dd>
        </div>
        <div>
          <dt className="text-muted">{t("confirmed")}</dt>
          <dd className="text-lg font-semibold text-ink">
            {formatDuration(report.totals.confirmedSeconds)}
          </dd>
        </div>
        <div>
          <dt className="text-muted">{t("awaitingReview")}</dt>
          <dd className="text-lg font-semibold text-ink">
            {formatDuration(report.totals.pendingSeconds)}
          </dd>
        </div>
        <div>
          <dt className="text-muted">{t("unassigned")}</dt>
          <dd className="text-lg font-semibold text-ink">
            {formatDuration(report.totals.unassignedSeconds)}
          </dd>
        </div>
      </dl>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <h3 className="text-xs font-semibold text-ink">{t("byTask")}</h3>
          {report.byTask.length === 0 ? (
            <p className="mt-1 text-[11px] text-muted">{t("noData")}</p>
          ) : (
            <ul className="mt-1 space-y-1 text-xs">
              {report.byTask.slice(0, 6).map((row) => (
                <li className="flex justify-between gap-2" key={row.key ?? "none"}>
                  <span className="truncate text-muted">{row.label}</span>
                  <span className="shrink-0 text-ink">{formatDuration(row.recordedSeconds)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3 className="text-xs font-semibold text-ink">{t("byMember")}</h3>
          {report.byMember.length === 0 ? (
            <p className="mt-1 text-[11px] text-muted">{t("noData")}</p>
          ) : (
            <ul className="mt-1 space-y-1 text-xs">
              {report.byMember.slice(0, 6).map((row) => (
                <li className="flex justify-between gap-2" key={row.key ?? "none"}>
                  <span className="truncate text-muted">{row.label}</span>
                  <span className="shrink-0 text-ink">{formatDuration(row.recordedSeconds)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {recent.items.length > 0 ? (
        <div className="mt-3">
          <h3 className="text-xs font-semibold text-ink">{t("recentSessions")}</h3>
          <ul className="mt-1 space-y-1 text-xs">
            {recent.items.map((item) => (
              <li className="flex flex-wrap justify-between gap-2" key={item.id}>
                <span className="truncate text-muted">
                  {item.description || t("untitled")}
                  {item.task ? ` · ${item.task.title}` : ""}
                </span>
                <span className="shrink-0 text-ink">{formatDuration(item.durationSeconds)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
