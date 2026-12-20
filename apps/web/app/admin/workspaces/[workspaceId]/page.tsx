import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { getAdminWorkspaceDetail } from "@/lib/admin/service";
import { formatAdminDate, formatAdminDateTime } from "@/lib/admin/format";
import { requirePlatformAdminPage } from "@/lib/platform-admin";
import { AdminTableScroll } from "@/components/admin/admin-table-scroll";

export default async function AdminWorkspaceDetailPage({
  params
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const admin = await requirePlatformAdminPage();
  const locale = await getLocale();
  const { workspaceId } = await params;
  const detail = await getAdminWorkspaceDetail(workspaceId);
  if (!detail) notFound();
  const t = await getTranslations("admin");
  const { workspace, counts } = detail;
  const metrics = [
    { label: t("activeMembers"), value: counts.activeMembers },
    { label: t("library"), value: counts.libraryResources },
    { label: t("totalProjects"), value: counts.projects },
    { label: t("totalTasks"), value: counts.tasks },
    { label: t("totalJourneys"), value: counts.journeys },
    { label: t("totalWebsites"), value: counts.websites }
  ];
  return (
    <div className="min-w-0 space-y-5" data-testid="admin-workspace-detail">
      <header className="min-w-0">
        <Link className="text-xs text-accent hover:underline" href="/admin/workspaces">
          ← {t("backToWorkspaces")}
        </Link>
        <h1 className="mt-2 min-w-0 max-w-full break-words text-2xl font-semibold [overflow-wrap:anywhere]">{workspace.name}</h1>
        <p className="mt-1 min-w-0 max-w-full break-words text-xs text-muted [overflow-wrap:anywhere]">
          {t("workspaceIdLabel")}: <span className="break-all font-mono" dir="ltr">{workspace.id}</span>
        </p>
      </header>

      <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
        <h2 className="text-base font-semibold">{t("workspaceOverview")}</h2>
        <dl className="mt-3 grid min-w-0 grid-cols-1 gap-x-6 gap-y-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
          <div className="min-w-0"><dt className="text-muted">{t("status")}</dt><dd className="mt-0.5 break-words font-medium [overflow-wrap:anywhere]">{workspace.status === "ACTIVE" ? t("statusActiveWorkspace") : t("statusArchived")}</dd></div>
          <div className="min-w-0"><dt className="text-muted">{t("createdBy")}</dt><dd className="mt-0.5 break-words font-medium [overflow-wrap:anywhere]">{workspace.createdBy?.name ?? workspace.createdBy?.email ?? "—"}</dd></div>
          <div className="min-w-0"><dt className="text-muted">{t("created")}</dt><dd className="mt-0.5">{formatAdminDateTime(workspace.createdAt, locale, admin.timezone)}</dd></div>
        </dl>
        <div className="mt-4 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {metrics.map((metric) => (
            <div className="rounded border border-border bg-surface/40 p-2.5" key={metric.label}>
              <p className="text-[11px] uppercase tracking-wide text-muted">{metric.label}</p>
              <p className="mt-1 text-lg font-semibold tabular-nums">{metric.value}</p>
            </div>
          ))}
        </div>
        <p className="mt-3 rounded border border-border/70 bg-surface/50 p-2 text-[11px] text-muted">
          {t("workspacePrivacyNote")}
        </p>
      </section>

      <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
        <h2 className="text-base font-semibold">{t("membershipAndOwnership")}</h2>
        {detail.memberships.length === 0 ? (
          <p className="mt-3 text-sm text-muted">{t("empty")}</p>
        ) : (
          <AdminTableScroll label={t("membershipAndOwnership")}>
            <table aria-label={t("membershipAndOwnership")} className="min-w-full text-start text-xs">
              <thead className="border-b border-border text-muted">
                <tr>
                  <th scope="col" className="py-2 pe-3 text-start font-medium">{t("person")}</th>
                  <th scope="col" className="py-2 pe-3 text-start font-medium">{t("role")}</th>
                  <th scope="col" className="py-2 pe-3 text-start font-medium">{t("status")}</th>
                  <th scope="col" className="py-2 text-start font-medium">{t("joined")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {detail.memberships.map((membership) => (
                  <tr key={membership.id}>
                    <td className="py-2 pe-3">
                      <Link className="font-medium text-accent hover:underline" href={`/admin/users/${membership.userId}`}>
                        {membership.name ?? membership.email}
                      </Link>
                      <span className="block text-[11px] text-muted" dir="ltr">{membership.email}</span>
                    </td>
                    <td className="py-2 pe-3">{membership.role === "owner" ? t("roleOwner") : membership.role === "admin" ? t("inviteRoleAdmin") : t("inviteRoleMember")}</td>
                    <td className="py-2 pe-3">{membership.status === "ACTIVE" ? t("statusActive") : t("statusDisabled")}</td>
                    <td className="whitespace-nowrap py-2">{formatAdminDate(membership.joinedAt, locale, admin.timezone)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </AdminTableScroll>
        )}
      </section>

      <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
        <h2 className="text-base font-semibold">{t("recentWorkspaceAudit")}</h2>
        {detail.audit.length === 0 ? (
          <p className="mt-3 text-sm text-muted">{t("noWorkspaceAudit")}</p>
        ) : (
          <ul className="mt-3 min-w-0 divide-y divide-border text-xs">
            {detail.audit.map((event) => (
              <li className="min-w-0 py-2" key={event.id}>
                <p className="min-w-0 break-words font-medium [overflow-wrap:anywhere]">{event.event ?? event.action} <span className="font-normal text-muted">· {event.outcome}</span></p>
                <p className="mt-0.5 min-w-0 break-words text-muted [overflow-wrap:anywhere]">
                  {event.actorName} · {event.targetType}{event.targetId ? `:${event.targetId}` : ""} · {formatAdminDateTime(event.createdAt, locale, admin.timezone)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
