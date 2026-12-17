import { getTranslations } from "next-intl/server";
import { AdminPagination } from "@/components/admin/admin-pagination";
import { listAdminAudit } from "@/lib/admin/service";

export default async function AdminAuditPage({
  searchParams
}: {
  searchParams: Promise<{ action?: string; outcome?: string; query?: string; page?: string }>;
}) {
  const params = await searchParams;
  const page = Number(params.page ?? "1");
  const data = await listAdminAudit({
    ...(params.action ? { action: params.action } : {}),
    ...(params.outcome ? { outcome: params.outcome } : {}),
    ...(params.query ? { query: params.query } : {}),
    page: Number.isFinite(page) ? page : 1
  });
  const t = await getTranslations("admin");
  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-semibold">{t("auditTitle")}</h1>
        <p className="mt-1 text-sm text-muted">{t("auditSubtitle")}</p>
      </header>
      <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
        <form className="grid min-w-0 gap-2 sm:flex sm:flex-wrap sm:items-end" method="get">
          <label className="grid min-w-0 gap-1 text-xs">
            <span className="font-medium">{t("search")}</span>
            <input className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" defaultValue={params.query ?? ""} name="query" placeholder={t("searchAuditPlaceholder")} />
          </label>
          <label className="grid min-w-0 gap-1 text-xs">
            <span className="font-medium">{t("outcome")}</span>
            <select className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" defaultValue={params.outcome ?? ""} name="outcome">
              <option value="">{t("all")}</option><option value="SUCCESS">SUCCESS</option><option value="FAILURE">FAILURE</option><option value="DENIED">DENIED</option>
            </select>
          </label>
          <label className="grid min-w-0 gap-1 text-xs">
            <span className="font-medium">{t("action")}</span>
            <input className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 font-mono text-sm" defaultValue={params.action ?? ""} name="action" placeholder="USER_SUSPENDED" />
          </label>
          <button className="rounded bg-accent px-3 py-1.5 text-sm font-medium text-accent-contrast" type="submit">{t("filter")}</button>
        </form>
        {data.events.length === 0 ? <p className="mt-3 text-sm text-muted">{t("empty")}</p> : (
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full text-start text-xs" data-testid="admin-audit-table">
              <thead className="border-b border-border text-muted"><tr><th className="py-2 pe-3 text-start font-medium">{t("time")}</th><th className="py-2 pe-3 text-start font-medium">{t("action")}</th><th className="py-2 pe-3 text-start font-medium">{t("actor")}</th><th className="py-2 pe-3 text-start font-medium">{t("workspace")}</th><th className="py-2 pe-3 text-start font-medium">{t("target")}</th><th className="py-2 text-start font-medium">{t("outcome")}</th></tr></thead>
              <tbody className="divide-y divide-border">
                {data.events.map((event) => (
                  <tr key={event.id}>
                    <td className="whitespace-nowrap py-2 pe-3">{new Date(event.createdAt).toLocaleString()}</td>
                    <td className="py-2 pe-3 font-mono text-[11px]">{event.event ?? event.action}</td>
                    <td className="py-2 pe-3">{event.actorName}</td>
                    <td className="py-2 pe-3">{event.workspaceName}</td>
                    <td className="py-2 pe-3" dir="ltr">{event.targetType}:{event.targetId ?? "—"}</td>
                    <td className="py-2">{event.outcome}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-xs text-muted">{t("resultCount", { count: data.total })}</p>
        <AdminPagination baseHref="/admin/audit" page={data.page} params={{ action: params.action, outcome: params.outcome, query: params.query }} totalPages={data.totalPages} />
      </section>
    </div>
  );
}
