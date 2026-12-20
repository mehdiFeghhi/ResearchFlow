import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { AdminPagination } from "@/components/admin/admin-pagination";
import { listAdminWorkspaces } from "@/lib/admin/service";
import { formatAdminDate } from "@/lib/admin/format";
import { requirePlatformAdminPage } from "@/lib/platform-admin";
import { AdminTableScroll } from "@/components/admin/admin-table-scroll";

export default async function AdminWorkspacesPage({
  searchParams
}: {
  searchParams: Promise<{ query?: string; status?: string; page?: string }>;
}) {
  const admin = await requirePlatformAdminPage();
  const locale = await getLocale();
  const params = await searchParams;
  const page = Number(params.page ?? "1");
  const data = await listAdminWorkspaces({
    ...(params.query ? { query: params.query } : {}),
    ...(params.status ? { status: params.status } : {}),
    page: Number.isFinite(page) ? page : 1
  });
  const t = await getTranslations("admin");
  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-semibold">{t("workspacesTitle")}</h1>
        <p className="mt-1 text-sm text-muted">{t("workspacesSubtitle")}</p>
      </header>
      <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
        <form className="grid min-w-0 gap-2 sm:flex sm:flex-wrap sm:items-end" method="get">
          <label className="grid min-w-0 gap-1 text-xs">
            <span className="font-medium">{t("search")}</span>
            <input className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" defaultValue={params.query ?? ""} name="query" placeholder={t("searchWorkspacesPlaceholder")} />
          </label>
          <label className="grid min-w-0 gap-1 text-xs">
            <span className="font-medium">{t("status")}</span>
            <select className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" defaultValue={params.status ?? ""} name="status">
              <option value="">{t("all")}</option>
              <option value="ACTIVE">{t("statusActiveWorkspace")}</option>
              <option value="ARCHIVED">{t("statusArchived")}</option>
            </select>
          </label>
          <button className="rounded bg-accent px-3 py-1.5 text-sm font-medium text-accent-contrast" type="submit">{t("filter")}</button>
        </form>
        {data.workspaces.length === 0 ? <p className="mt-3 text-sm text-muted">{t("empty")}</p> : (
          <AdminTableScroll label={t("workspacesTitle")}>
            <table aria-label={t("workspacesTitle")} className="min-w-full text-start text-xs">
              <thead className="border-b border-border text-muted"><tr><th scope="col" className="py-2 pe-3 text-start font-medium">{t("workspace")}</th><th scope="col" className="py-2 pe-3 text-start font-medium">{t("status")}</th><th scope="col" className="py-2 pe-3 text-start font-medium">{t("createdBy")}</th><th scope="col" className="py-2 pe-3 text-end font-medium">{t("members")}</th><th scope="col" className="py-2 pe-3 text-end font-medium">{t("journeys")}</th><th scope="col" className="py-2 pe-3 text-end font-medium">{t("projects")}</th><th scope="col" className="py-2 pe-3 text-end font-medium">{t("tasks")}</th><th scope="col" className="py-2 text-start font-medium">{t("created")}</th></tr></thead>
              <tbody className="divide-y divide-border">
                {data.workspaces.map((workspace) => (
                  <tr key={workspace.id}>
                    <td className="py-2 pe-3 font-medium"><Link className="text-accent hover:underline" href={`/admin/workspaces/${workspace.id}`}>{workspace.name}</Link><span className="block font-mono text-[10px] text-muted">{workspace.id}</span></td>
                    <td className="py-2 pe-3">{workspace.status === "ACTIVE" ? t("statusActiveWorkspace") : t("statusArchived")}</td>
                    <td className="py-2 pe-3">{workspace.createdBy ?? "—"}</td>
                    <td className="py-2 pe-3 text-end tabular-nums">{workspace.members}</td>
                    <td className="py-2 pe-3 text-end tabular-nums">{workspace.journeys}</td>
                    <td className="py-2 pe-3 text-end tabular-nums">{workspace.projects}</td>
                    <td className="py-2 pe-3 text-end tabular-nums">{workspace.tasks}</td>
                    <td className="whitespace-nowrap py-2">{formatAdminDate(workspace.createdAt, locale, admin.timezone)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </AdminTableScroll>
        )}
        <p className="mt-3 text-xs text-muted">{t("resultCount", { count: data.total })}</p>
        <AdminPagination baseHref="/admin/workspaces" page={data.page} params={{ query: params.query, status: params.status }} totalPages={data.totalPages} />
      </section>
    </div>
  );
}
