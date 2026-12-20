import { getLocale, getTranslations } from "next-intl/server";
import { AdminInvitationManager } from "@/components/admin/admin-invitation-manager";
import { AdminPagination } from "@/components/admin/admin-pagination";
import { listAdminInvitations, listAdminWorkspaces } from "@/lib/admin/service";
import { formatAdminDate } from "@/lib/admin/format";
import { requirePlatformAdminPage } from "@/lib/platform-admin";

export default async function AdminInvitationsPage({
  searchParams
}: {
  searchParams: Promise<{ query?: string; state?: string; page?: string }>;
}) {
  const admin = await requirePlatformAdminPage();
  const locale = await getLocale();
  const params = await searchParams;
  const page = Number(params.page ?? "1");
  const [data, allWorkspaces] = await Promise.all([
    listAdminInvitations({
      ...(params.query ? { query: params.query } : {}),
      ...(params.state ? { state: params.state } : {}),
      page: Number.isFinite(page) ? page : 1
    }),
    listAdminWorkspaces({ pageSize: 100 })
  ]);
  const t = await getTranslations("admin");
  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-semibold">{t("invitationsTitle")}</h1>
        <p className="mt-1 text-sm text-muted">{t("invitationsSubtitle")}</p>
      </header>
      <AdminInvitationManager
        invitations={data.invitations.map((invitation) => ({
          id: invitation.id,
          email: invitation.email,
          role: invitation.role,
          workspaceName: invitation.workspaceName,
          state: invitation.state,
          expiresAtLabel: formatAdminDate(invitation.expiresAt, locale, admin.timezone),
          delivery: invitation.delivery ? { status: invitation.delivery.status, provider: invitation.delivery.provider } : null
        }))}
        workspaces={allWorkspaces.workspaces.map((workspace) => ({ id: workspace.id, name: workspace.name, status: workspace.status }))}
      />
      <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
        <form className="grid min-w-0 gap-2 sm:flex sm:flex-wrap sm:items-end" method="get">
          <label className="grid min-w-0 gap-1 text-xs">
            <span className="font-medium">{t("search")}</span>
            <input className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" defaultValue={params.query ?? ""} name="query" placeholder={t("searchInvitationsPlaceholder")} />
          </label>
          <label className="grid min-w-0 gap-1 text-xs">
            <span className="font-medium">{t("status")}</span>
            <select className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" defaultValue={params.state ?? ""} name="state">
              <option value="">{t("all")}</option>
              <option value="pending">{t("state_pending")}</option>
              <option value="accepted">{t("state_accepted")}</option>
              <option value="expired">{t("state_expired")}</option>
              <option value="revoked">{t("state_revoked")}</option>
            </select>
          </label>
          <button className="rounded bg-accent px-3 py-1.5 text-sm font-medium text-accent-contrast" type="submit">{t("filter")}</button>
        </form>
        <p className="mt-3 text-xs text-muted">{t("resultCount", { count: data.total })}</p>
        <AdminPagination baseHref="/admin/invitations" page={data.page} params={{ query: params.query, state: params.state }} totalPages={data.totalPages} />
      </section>
    </div>
  );
}
