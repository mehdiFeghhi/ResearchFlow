import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { AdminPagination } from "@/components/admin/admin-pagination";
import { listAdminUsers } from "@/lib/admin/service";
import { formatAdminDate } from "@/lib/admin/format";
import { requirePlatformAdminPage } from "@/lib/platform-admin";
import { AdminTableScroll } from "@/components/admin/admin-table-scroll";

export default async function AdminUsersPage({
  searchParams
}: {
  searchParams: Promise<{ query?: string; status?: string; verification?: string; page?: string }>;
}) {
  const admin = await requirePlatformAdminPage();
  const locale = await getLocale();
  const params = await searchParams;
  const page = Number(params.page ?? "1");
  const data = await listAdminUsers({
    ...(params.query ? { query: params.query } : {}),
    ...(params.status ? { status: params.status } : {}),
    ...(params.verification ? { verification: params.verification } : {}),
    page: Number.isFinite(page) ? page : 1,
    pageSize: 25
  });
  const t = await getTranslations("admin");
  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-semibold">{t("usersTitle")}</h1>
        <p className="mt-1 text-sm text-muted">{t("usersSubtitle")}</p>
      </header>
      <form className="grid min-w-0 gap-2 rounded-lg border border-border bg-white p-3 shadow-card sm:flex sm:flex-wrap sm:items-end" method="get">
        <label className="grid min-w-0 gap-1 text-xs">
          <span className="font-medium">{t("search")}</span>
          <input className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" defaultValue={params.query ?? ""} name="query" placeholder={t("searchUsersPlaceholder")} />
        </label>
        <label className="grid min-w-0 gap-1 text-xs">
          <span className="font-medium">{t("status")}</span>
          <select className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" defaultValue={params.status ?? ""} name="status">
            <option value="">{t("all")}</option>
            <option value="active">{t("statusActive")}</option>
            <option value="suspended">{t("statusSuspended")}</option>
          </select>
        </label>
        <label className="grid min-w-0 gap-1 text-xs">
          <span className="font-medium">{t("verification")}</span>
          <select className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" defaultValue={params.verification ?? ""} name="verification">
            <option value="">{t("all")}</option>
            <option value="verified">{t("verified")}</option>
            <option value="unverified">{t("unverified")}</option>
          </select>
        </label>
        <button className="rounded bg-accent px-3 py-1.5 text-sm font-medium text-accent-contrast" type="submit">{t("filter")}</button>
        <Link className="px-2 py-1.5 text-xs text-muted hover:underline" href="/admin/users">{t("reset")}</Link>
      </form>
      <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
        <p className="text-xs text-muted">{t("resultCount", { count: data.total })}</p>
        {data.users.length === 0 ? (
          <p className="mt-3 text-sm text-muted">{t("noUsers")}</p>
        ) : (
          <AdminTableScroll label={t("usersTitle")}>
            <table aria-label={t("usersTitle")} className="min-w-full text-start text-xs" data-testid="admin-users-table">
              <thead className="border-b border-border text-muted">
                <tr>
                  <th scope="col" className="py-2 pe-3 text-start font-medium">{t("user")}</th>
                  <th scope="col" className="py-2 pe-3 text-start font-medium">{t("verification")}</th>
                  <th scope="col" className="py-2 pe-3 text-start font-medium">{t("status")}</th>
                  <th scope="col" className="py-2 pe-3 text-start font-medium">{t("platformRole")}</th>
                  <th scope="col" className="py-2 pe-3 text-end font-medium">{t("workspaces")}</th>
                  <th scope="col" className="py-2 pe-3 text-end font-medium">{t("sessions")}</th>
                  <th scope="col" className="py-2 text-start font-medium">{t("created")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.users.map((user) => (
                  <tr key={user.id}>
                    <td className="py-2 pe-3">
                      <Link className="font-medium text-accent hover:underline" href={`/admin/users/${user.id}`}>{user.name ?? user.email}</Link>
                      <span className="block text-[11px] text-muted" dir="ltr">{user.email}</span>
                    </td>
                    <td className="py-2 pe-3">{user.emailVerifiedAt ? t("verified") : <span className="text-warning">{t("unverified")}</span>}</td>
                    <td className="py-2 pe-3">{user.disabledAt ? <span className="text-danger">{t("statusSuspended")}</span> : t("statusActive")}</td>
                    <td className="py-2 pe-3">{user.platformRole === "PLATFORM_ADMIN" ? t("platformAdmin") : t("platformUser")}</td>
                    <td className="py-2 pe-3 text-end tabular-nums">{user.activeWorkspaces}</td>
                    <td className="py-2 pe-3 text-end tabular-nums">{user.activeSessions}</td>
                    <td className="whitespace-nowrap py-2">{formatAdminDate(user.createdAt, locale, admin.timezone)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </AdminTableScroll>
        )}
        <AdminPagination baseHref="/admin/users" page={data.page} params={{ query: params.query, status: params.status, verification: params.verification }} totalPages={data.totalPages} />
      </section>
    </div>
  );
}
