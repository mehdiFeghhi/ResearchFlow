import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AdminUserActions } from "@/components/admin/admin-user-actions";
import { getAdminUserDetail } from "@/lib/admin/service";
import { getPlatformAdminUser } from "@/lib/platform-admin";

export default async function AdminUserDetailPage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  const [detail, admin] = await Promise.all([getAdminUserDetail(userId), getPlatformAdminUser()]);
  if (!detail) notFound();
  const t = await getTranslations("admin");
  const { user } = detail;
  return (
    <div className="min-w-0 space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link className="text-xs text-accent hover:underline" href="/admin/users">← {t("usersTitle")}</Link>
          <h1 className="mt-2 text-2xl font-semibold">{user.name ?? user.email}</h1>
          <p className="mt-1 text-sm text-muted" dir="ltr">{user.email}</p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <span className="rounded border border-border bg-white px-2 py-1">{user.platformRole === "PLATFORM_ADMIN" ? t("platformAdmin") : t("platformUser")}</span>
          <span className="rounded border border-border bg-white px-2 py-1">{user.emailVerifiedAt ? t("verified") : t("unverified")}</span>
          <span className="rounded border border-border bg-white px-2 py-1">{user.disabledAt ? t("statusSuspended") : t("statusActive")}</span>
        </div>
      </header>

      <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
            <h2 className="text-base font-semibold">{t("accountDetails")}</h2>
            <dl className="mt-3 grid gap-x-4 gap-y-2 text-xs sm:grid-cols-2">
              <dt className="text-muted">{t("created")}</dt><dd>{new Date(user.createdAt).toLocaleString()}</dd>
              <dt className="text-muted">{t("lastActive")}</dt><dd>{detail.lastActiveAt ? new Date(detail.lastActiveAt).toLocaleString() : t("never")}</dd>
              <dt className="text-muted">{t("preferredLanguage")}</dt><dd>{user.preferredLocale ?? "—"}</dd>
              <dt className="text-muted">{t("timezone")}</dt><dd>{user.timezone}</dd>
              <dt className="text-muted">{t("inferencePolicy")}</dt><dd>{user.inferencePolicy}</dd>
              <dt className="text-muted">{t("userId")}</dt><dd className="font-mono" dir="ltr">{user.id}</dd>
            </dl>
            <p className="mt-3 rounded border border-border/70 bg-surface/50 p-2 text-[11px] text-muted">{t("privacyScopeNote")}</p>
          </section>

          <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
            <h2 className="text-base font-semibold">{t("memberships")}</h2>
            {detail.memberships.length === 0 ? <p className="mt-3 text-sm text-muted">{t("empty")}</p> : (
              <div className="mt-3 overflow-x-auto">
                <table className="min-w-full text-start text-xs">
                  <thead className="border-b border-border text-muted"><tr><th className="py-1.5 pe-3 text-start font-medium">{t("workspace")}</th><th className="py-1.5 pe-3 text-start font-medium">{t("role")}</th><th className="py-1.5 pe-3 text-start font-medium">{t("status")}</th><th className="py-1.5 text-start font-medium">{t("joined")}</th></tr></thead>
                  <tbody className="divide-y divide-border">
                    {detail.memberships.map((membership) => (
                      <tr key={membership.id}>
                        <td className="py-1.5 pe-3 font-medium">{membership.workspaceName}{membership.workspaceDeleted ? ` (${t("deleted")})` : ""}</td>
                        <td className="py-1.5 pe-3">{membership.role}</td>
                        <td className="py-1.5 pe-3">{membership.status} · {membership.workspaceStatus}</td>
                        <td className="py-1.5">{new Date(membership.joinedAt).toLocaleDateString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
            <h2 className="text-base font-semibold">{t("invitationHistory")}</h2>
            {detail.invitations.length === 0 ? <p className="mt-3 text-sm text-muted">{t("empty")}</p> : (
              <ul className="mt-3 divide-y divide-border text-xs">
                {detail.invitations.map((invitation) => (
                  <li className="py-2" key={invitation.id}>
                    <p className="font-medium">{invitation.workspaceName} · {invitation.role}</p>
                    <p className="mt-0.5 text-muted">
                      {invitation.acceptedAt ? t("accepted") : invitation.revokedAt ? t("revoked") : new Date(invitation.expiresAt) < new Date() ? t("expired") : t("pending")} · {new Date(invitation.createdAt).toLocaleString()}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
            <h2 className="text-base font-semibold">{t("emailDeliveries")}</h2>
            {detail.deliveries.length === 0 ? <p className="mt-3 text-sm text-muted">{t("empty")}</p> : (
              <div className="mt-3 overflow-x-auto">
                <table className="min-w-full text-start text-xs">
                  <thead className="border-b border-border text-muted"><tr><th className="py-1.5 pe-3 text-start font-medium">{t("kind")}</th><th className="py-1.5 pe-3 text-start font-medium">{t("status")}</th><th className="py-1.5 pe-3 text-start font-medium">{t("provider")}</th><th className="py-1.5 text-start font-medium">{t("created")}</th></tr></thead>
                  <tbody className="divide-y divide-border">
                    {detail.deliveries.map((delivery) => (
                      <tr key={delivery.id}>
                        <td className="py-1.5 pe-3">{delivery.kind}</td>
                        <td className="py-1.5 pe-3">{delivery.status}{delivery.errorCode ? ` (${delivery.errorCode})` : ""}</td>
                        <td className="py-1.5 pe-3">{delivery.provider}</td>
                        <td className="py-1.5">{new Date(delivery.createdAt).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
        <aside className="space-y-5">
          <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
            <h2 className="text-base font-semibold">{t("accountActions")}</h2>
            <p className="mb-3 mt-1 text-xs text-muted">{t("accountActionsHint")}</p>
            <AdminUserActions isSelf={admin?.id === user.id} suspended={Boolean(user.disabledAt)} userId={user.id} />
          </section>
          <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
            <h2 className="text-base font-semibold">{t("auditHistory")}</h2>
            <ul className="mt-3 space-y-2 text-[11px]">
              {detail.audit.slice(0, 20).map((event) => (
                <li className="rounded border border-border/70 bg-surface/50 p-2" key={event.id}>
                  <p className="font-medium">{event.action.replaceAll("_", " ")} · {event.outcome}</p>
                  <p className="mt-0.5 text-muted">{event.actorName} · {new Date(event.createdAt).toLocaleString()}</p>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
