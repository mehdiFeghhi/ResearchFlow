import { getLocale, getTranslations } from "next-intl/server";
import { AdminPagination } from "@/components/admin/admin-pagination";
import { AdminTableScroll } from "@/components/admin/admin-table-scroll";
import { isAuditAction, isAuditOutcome, listAdminAudit } from "@/lib/admin/service";
import { formatAdminDateTime } from "@/lib/admin/format";
import { recordPlatformAudit, requirePlatformAdminPage } from "@/lib/platform-admin";

export default async function AdminAuditPage({
  searchParams
}: {
  searchParams: Promise<{ action?: string; outcome?: string; query?: string; page?: string }>;
}) {
  const admin = await requirePlatformAdminPage();
  const locale = await getLocale();
  const params = await searchParams;
  const page = Number(params.page ?? "1");
  const action = isAuditAction(params.action) ? params.action : undefined;
  const outcome = isAuditOutcome(params.outcome) ? params.outcome : undefined;
  const data = await listAdminAudit({
    ...(action ? { action } : {}),
    ...(outcome ? { outcome } : {}),
    ...(params.query ? { query: params.query } : {}),
    page: Number.isFinite(page) ? page : 1
  });
  await recordPlatformAudit({
    actor: admin,
    action: "AUDIT_VIEWED",
    targetType: "PlatformAudit",
    targetId: "platform-audit",
    metadata: { page: data.page, view: "platform-audit-page" }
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
          <AdminTableScroll label={t("auditTitle")}>
            <table aria-label={t("auditTitle")} className="min-w-full text-start text-xs" data-testid="admin-audit-table">
              <thead className="border-b border-border text-muted"><tr><th scope="col" className="py-2 pe-3 text-start font-medium">{t("time")}</th><th scope="col" className="py-2 pe-3 text-start font-medium">{t("action")}</th><th scope="col" className="py-2 pe-3 text-start font-medium">{t("actor")}</th><th scope="col" className="py-2 pe-3 text-start font-medium">{t("workspace")}</th><th scope="col" className="py-2 pe-3 text-start font-medium">{t("target")}</th><th scope="col" className="py-2 text-start font-medium">{t("outcome")}</th></tr></thead>
              <tbody className="divide-y divide-border">
                {data.events.map((event) => (
                  <tr key={event.id}>
                    <td className="whitespace-nowrap py-2 pe-3">{formatAdminDateTime(event.createdAt, locale, admin.timezone)}</td>
                    <td className="py-2 pe-3 font-mono text-[11px]">{event.event ?? event.action}</td>
                    <td className="py-2 pe-3">{event.actorName}</td>
                    <td className="py-2 pe-3">{event.workspaceName}</td>
                    <td className="py-2 pe-3" dir="ltr">{event.targetType}:{event.targetId ?? "—"}</td>
                    <td className="py-2">{event.outcome}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </AdminTableScroll>
        )}
        <p className="mt-3 text-xs text-muted">{t("resultCount", { count: data.total })}</p>
        <AdminPagination baseHref="/admin/audit" page={data.page} params={{ action, outcome, query: params.query }} totalPages={data.totalPages} />
      </section>
    </div>
  );
}
