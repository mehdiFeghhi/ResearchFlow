import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { getAdminOverview } from "@/lib/admin/service";
import { AdminTableScroll } from "@/components/admin/admin-table-scroll";
import { formatAdminDateTime, formatAdminTime } from "@/lib/admin/format";
import { requirePlatformAdminPage } from "@/lib/platform-admin";

function Metric({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-white p-3.5 shadow-card">
      <p className="text-[11px] uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {hint ? <p className="mt-1 text-[11px] text-muted">{hint}</p> : null}
    </div>
  );
}

export default async function AdminOverviewPage() {
  const admin = await requirePlatformAdminPage();
  const locale = await getLocale();
  const overview = await getAdminOverview();
  const t = await getTranslations("admin");
  return (
    <div className="min-w-0 space-y-5">
      <header>
        <h1 className="text-2xl font-semibold">{t("overviewTitle")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{t("overviewSubtitle")}</p>
      </header>
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="admin-overview">
        <Metric label={t("totalUsers")} value={overview.users.total} hint={t("verifiedUsersHint", { verified: overview.users.verified, unverified: overview.users.unverified })} />
        <Metric label={t("suspendedUsers")} value={overview.users.suspended} hint={t("platformAdminsHint", { count: overview.users.platformAdmins })} />
        <Metric label={t("totalWorkspaces")} value={overview.workspaces.total} hint={t("workspacesStatusHint", { active: overview.workspaces.active, archived: overview.workspaces.archived })} />
        <Metric label={t("pendingInvitations")} value={overview.invitations.pending} />
        <Metric label={t("activeAgentRuns")} value={overview.agent.activeRuns} hint={t("failedAgentRunsHint", { count: overview.agent.failedRuns })} />
        <Metric label={t("runningBackgroundTasks")} value={overview.backgroundTasks.RUNNING ?? 0} hint={t("failedBackgroundTasksHint", { count: overview.backgroundTasks.FAILED ?? 0 })} />
        <Metric label={t("healthyProviders")} value={overview.providers.HEALTHY ?? 0} hint={t("failedProvidersHint", { count: overview.providers.FAILED ?? 0 })} />
        <Metric label={t("emailDeliveries")} value={overview.emailDeliveries.reduce((sum, row) => sum + row.count, 0)} hint={t("generatedAt", { time: formatAdminTime(overview.generatedAt, locale, admin.timezone) })} />
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
          <h2 className="text-base font-semibold">{t("recentWorkspaces")}</h2>
          {overview.recentWorkspaces.length === 0 ? (
            <p className="mt-3 text-sm text-muted">{t("empty")}</p>
          ) : (
            <AdminTableScroll label={t("recentWorkspaces")}>
              <table aria-label={t("recentWorkspaces")} className="min-w-full text-start text-xs">
                <thead className="border-b border-border text-muted">
                  <tr><th scope="col" className="py-1.5 pe-2 text-start font-medium">{t("name")}</th><th scope="col" className="py-1.5 pe-2 text-start font-medium">{t("status")}</th><th scope="col" className="py-1.5 text-start font-medium">{t("created")}</th></tr>
                </thead>
              <tbody className="divide-y divide-border">
                {overview.recentWorkspaces.map((workspace) => (
                  <tr key={workspace.id}>
                    <td className="py-1.5 pe-2"><Link className="font-medium text-accent hover:underline" href={`/admin/workspaces/${workspace.id}`}>{workspace.name}</Link><span className="block text-[11px] text-muted">{workspace.createdBy ?? "—"}</span></td>
                    <td className="py-1.5 pe-2">{workspace.status === "ACTIVE" ? t("statusActiveWorkspace") : t("statusArchived")}</td>
                    <td className="whitespace-nowrap py-1.5">{formatAdminDateTime(workspace.createdAt, locale, admin.timezone)}</td>
                  </tr>
                ))}
                </tbody>
              </table>
            </AdminTableScroll>
          )}
        </section>
        <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold">{t("recentAudit")}</h2>
            <Link className="text-xs text-accent hover:underline" href="/admin/audit">{t("viewAll")}</Link>
          </div>
          {overview.recentAudit.length === 0 ? (
            <p className="mt-3 text-sm text-muted">{t("empty")}</p>
          ) : (
            <ul className="mt-3 min-w-0 divide-y divide-border text-xs">
              {overview.recentAudit.map((event) => (
                <li className="min-w-0 py-2" key={event.id}>
                  <p className="min-w-0 break-words font-medium [overflow-wrap:anywhere]">{event.action.replaceAll("_", " ")} <span className="font-normal text-muted">· {event.outcome}</span></p>
                  <p className="mt-0.5 min-w-0 break-words text-muted [overflow-wrap:anywhere]">{event.actorName} · {event.workspaceName} · {formatAdminDateTime(event.createdAt, locale, admin.timezone)}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
        <h2 className="text-base font-semibold">{t("emailDeliveryStats")}</h2>
        {overview.emailDeliveries.length === 0 ? (
          <p className="mt-3 text-sm text-muted">{t("noEmailDeliveries")}</p>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            {overview.emailDeliveries.map((row) => (
              <span className="rounded border border-border bg-surface/60 px-2 py-1" key={`${row.kind}-${row.status}`}>
                {row.kind} · {row.status}: <strong>{row.count}</strong>
              </span>
            ))}
          </div>
        )}
        <p className="mt-3 text-[11px] text-muted">{t("emailHonestyNote")}</p>
      </section>
    </div>
  );
}
