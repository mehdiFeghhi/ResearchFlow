import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { WorkspaceRole } from "@paper-viewer/core/permissions";
import { formatDuration } from "@paper-viewer/core/activity-tracking";
import { getActivityReport } from "@/lib/activity/reports";
import { listActivities } from "@/lib/activity/service";

export async function TaskActivitySummary({
  workspaceId,
  taskId,
  viewerId,
  role
}: {
  workspaceId: string;
  taskId: string;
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
      scope: "task",
      preset: "this_month",
      timezone: "UTC",
      filters: { taskId }
    }),
    listActivities({
      workspaceId,
      viewer,
      role,
      filters: { taskId, limit: 5 }
    })
  ]);

  return (
    <section
      aria-label={t("taskSummaryHeading")}
      className="space-y-2 border-t border-border pt-3"
      data-testid="task-activity-summary"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-ink">{t("taskSummaryHeading")}</h3>
        <Link
          className="text-[11px] text-accent hover:underline"
          href={`/w/${workspaceId}/activity?task=${encodeURIComponent(taskId)}`}
        >
          {t("openFilteredJournal")}
        </Link>
      </div>
      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div>
          <dt className="text-muted">{t("recorded")}</dt>
          <dd className="font-semibold text-ink">
            {formatDuration(report.totals.recordedSeconds)}
          </dd>
        </div>
        <div>
          <dt className="text-muted">{t("awaitingReview")}</dt>
          <dd className="font-semibold text-ink">
            {formatDuration(report.totals.pendingSeconds)}
          </dd>
        </div>
      </dl>
      {report.byMember.length > 0 ? (
        <div>
          <h4 className="text-[11px] font-semibold text-ink">{t("byMember")}</h4>
          <ul className="mt-1 space-y-0.5 text-[11px]">
            {report.byMember.slice(0, 5).map((row) => (
              <li className="flex justify-between gap-2" key={row.key ?? "none"}>
                <span className="truncate text-muted">{row.label}</span>
                <span className="shrink-0 text-ink">{formatDuration(row.recordedSeconds)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {recent.items.length > 0 ? (
        <div>
          <h4 className="text-[11px] font-semibold text-ink">{t("recentSessions")}</h4>
          <ul className="mt-1 space-y-0.5 text-[11px]">
            {recent.items.map((item) => (
              <li className="flex justify-between gap-2" key={item.id}>
                <span className="truncate text-muted">{item.description || t("untitled")}</span>
                <span className="shrink-0 text-ink">{formatDuration(item.durationSeconds)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
