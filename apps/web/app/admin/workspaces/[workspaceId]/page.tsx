import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getAdminWorkspaceDetail } from "@/lib/admin/service";

export default async function AdminWorkspaceDetailPage({
  params
}: {
  params: Promise<{ workspaceId: string }>;
}) {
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
      <header>
        <Link className="text-xs text-accent hover:underline" href="/admin/workspaces">
          ← {t("backToWorkspaces")}
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">{workspace.name}</h1>
        <p className="mt-1 text-xs text-muted">{t("workspaceIdLabel")}: <span className="font-mono" dir="ltr">{workspace.id}</span></p>
      </header>

      <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
        <h2 className="text-base font-semibold">{t("workspaceOverview")}</h2>
        <dl className="mt-3 grid gap-x-6 gap-y-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
          <div><dt className="text-muted">{t("status")}</dt><dd className="mt-0.5 font-medium">{workspace.status === "ACTIVE" ? t("statusActiveWorkspace") : t("statusArchived")}</dd></div>
          <div><dt className="text-muted">{t("createdBy")}</dt><dd className="mt-0.5 font-medium">{workspace.createdBy?.name ?? workspace.createdBy?.email ?? "—"}</dd></div>
          <div><dt className="text-muted">{t("created")}</dt><dd className="mt-0.5">{new Date(workspace.createdAt).toLocaleString()}</dd></div>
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
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full text-start text-xs">
              <thead className="border-b border-border text-muted">
                <tr>
                  <th className="py-2 pe-3 text-start font-medium">{t("person")}</th>
                  <th className="py-2 pe-3 text-start font-medium">{t("role")}</th>
                  <th className="py-2 pe-3 text-start font-medium">{t("status")}</th>
                  <th className="py-2 text-start font-medium">{t("joined")}</th>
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
                    <td className="py-2 pe-3">{membership.role}</td>
                    <td className="py-2 pe-3">{membership.status}</td>
                    <td className="whitespace-nowrap py-2">{new Date(membership.joinedAt).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
        <h2 className="text-base font-semibold">{t("recentWorkspaceAudit")}</h2>
        {detail.audit.length === 0 ? (
          <p className="mt-3 text-sm text-muted">{t("noWorkspaceAudit")}</p>
        ) : (
          <ul className="mt-3 divide-y divide-border text-xs">
            {detail.audit.map((event) => (
              <li className="py-2" key={event.id}>
                <p className="font-medium">{event.event ?? event.action} <span className="font-normal text-muted">· {event.outcome}</span></p>
                <p className="mt-0.5 text-muted">
                  {event.actorName} · {event.targetType}{event.targetId ? `:${event.targetId}` : ""} · {new Date(event.createdAt).toLocaleString()}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
