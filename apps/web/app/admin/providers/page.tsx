import { getLocale, getTranslations } from "next-intl/server";
import { AdminPagination } from "@/components/admin/admin-pagination";
import { AdminTableScroll } from "@/components/admin/admin-table-scroll";
import { formatAdminDateTime } from "@/lib/admin/format";
import { getAdminProviderOperations } from "@/lib/admin/service";
import { requirePlatformAdminPage } from "@/lib/platform-admin";

const providerStatusKeys = {
  HEALTHY: "providerHealthy",
  FAILED: "providerFailed",
  UNTESTED: "providerUntested",
  REVOKED: "providerRevoked"
} as const;

export default async function AdminProvidersPage({
  searchParams
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const admin = await requirePlatformAdminPage();
  const locale = await getLocale();
  const params = await searchParams;
  const page = Number(params.page ?? "1");
  const data = await getAdminProviderOperations({
    page: Number.isFinite(page) ? page : 1,
    pageSize: 25
  });
  const t = await getTranslations("admin");
  const statusLabel = (status: string) => {
    const key = providerStatusKeys[status as keyof typeof providerStatusKeys];
    return key ? t(key) : status;
  };
  return (
    <div className="min-w-0 space-y-5" data-testid="admin-providers">
      <header>
        <h1 className="text-2xl font-semibold">{t("providersTitle")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{t("providersSubtitle")}</p>
      </header>
      <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
        <h2 className="text-base font-semibold">{t("providerMatrix")}</h2>
        {data.summary.length === 0 ? <p className="mt-3 text-sm text-muted">{t("empty")}</p> : (
          <AdminTableScroll label={t("providerMatrix")}>
            <table aria-label={t("providerMatrix")} className="min-w-full text-start text-xs">
              <thead className="border-b border-border text-muted"><tr><th scope="col" className="py-1.5 pe-3 text-start font-medium">{t("provider")}</th><th scope="col" className="py-1.5 pe-3 text-start font-medium">{t("adapter")}</th><th scope="col" className="py-1.5 pe-3 text-end font-medium">{t("total")}</th><th scope="col" className="py-1.5 pe-3 text-end font-medium">{t("providerHealthy")}</th><th scope="col" className="py-1.5 pe-3 text-end font-medium">{t("providerFailed")}</th><th scope="col" className="py-1.5 pe-3 text-end font-medium">{t("providerUntested")}</th><th scope="col" className="py-1.5 text-end font-medium">{t("providerRevoked")}</th></tr></thead>
              <tbody className="divide-y divide-border">
                {data.summary.map((row) => (
                  <tr key={row.provider}>
                    <td className="py-1.5 pe-3 font-medium">{row.label}</td>
                    <td className="py-1.5 pe-3">{row.executable ? t("supported") : t("catalogedUnavailable")}</td>
                    <td className="py-1.5 pe-3 text-end tabular-nums">{row.total}</td>
                    <td className="py-1.5 pe-3 text-end tabular-nums">{row.healthy}</td>
                    <td className="py-1.5 pe-3 text-end tabular-nums">{row.failed}</td>
                    <td className="py-1.5 pe-3 text-end tabular-nums">{row.untested}</td>
                    <td className="py-1.5 text-end tabular-nums">{row.revoked}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </AdminTableScroll>
        )}
        <p className="mt-3 text-[11px] text-muted">{t("providersPrivacyNote")}</p>
      </section>
      <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold">{t("usageLast30")}</h2>
          <p className="text-xs text-muted">{t("usageScopeNote")}</p>
        </div>
        {data.usage.truncated ? (
          <p className="mt-2 rounded border border-warning-border bg-warning-surface p-2 text-xs text-warning" role="status">
            {t("usageTruncated", { limit: data.usage.rowLimit })}
          </p>
        ) : null}
        <div className="mt-3 grid gap-2 text-xs sm:grid-cols-4">
          <div className="rounded border border-border bg-surface/40 p-2.5"><p className="text-muted">{t("requests")}</p><p className="mt-1 text-lg font-semibold">{data.usage.totals.requests}</p></div>
          <div className="rounded border border-border bg-surface/40 p-2.5"><p className="text-muted">{t("inputTokens")}</p><p className="mt-1 text-lg font-semibold">{new Intl.NumberFormat(locale).format(data.usage.totals.inputTokens)}</p></div>
          <div className="rounded border border-border bg-surface/40 p-2.5"><p className="text-muted">{t("cachedInput")}</p><p className="mt-1 text-lg font-semibold">{new Intl.NumberFormat(locale).format(data.usage.totals.cachedInputTokens)}</p></div>
          <div className="rounded border border-border bg-surface/40 p-2.5"><p className="text-muted">{t("savings")}</p><p className="mt-1 text-lg font-semibold">${data.usage.totals.savingsUsd.toFixed(4)}</p></div>
        </div>
        <AdminTableScroll label={t("usageLast30")}>
          <table aria-label={t("usageLast30")} className="min-w-full text-start text-xs">
            <thead className="border-b border-border text-muted"><tr><th scope="col" className="py-1.5 pe-3 text-start font-medium">{t("provider")}</th><th scope="col" className="py-1.5 pe-3 text-end font-medium">{t("requests")}</th><th scope="col" className="py-1.5 pe-3 text-end font-medium">{t("inputTokens")}</th><th scope="col" className="py-1.5 pe-3 text-end font-medium">{t("cachedInput")}</th><th scope="col" className="py-1.5 text-end font-medium">{t("actualCost")}</th></tr></thead>
            <tbody className="divide-y divide-border">
              {data.usage.byProvider.map((row) => (
                <tr key={row.key}><td className="py-1.5 pe-3 font-mono">{row.label}</td><td className="py-1.5 pe-3 text-end">{row.requests}</td><td className="py-1.5 pe-3 text-end">{new Intl.NumberFormat(locale).format(row.inputTokens)}</td><td className="py-1.5 pe-3 text-end">{new Intl.NumberFormat(locale).format(row.cachedInputTokens)}</td><td className="py-1.5 text-end">${row.actualCostUsd.toFixed(4)}</td></tr>
              ))}
            </tbody>
          </table>
        </AdminTableScroll>
      </section>
      <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
        <h2 className="text-base font-semibold">{t("connections")}</h2>
        <p className="mt-1 text-xs text-muted">{t("resultCount", { count: data.connectionsTotal })}</p>
        {data.connections.length === 0 ? <p className="mt-3 text-sm text-muted">{t("empty")}</p> : (
          <AdminTableScroll label={t("connections")}>
            <table aria-label={t("connections")} className="min-w-full text-start text-xs">
              <thead className="border-b border-border text-muted"><tr><th scope="col" className="py-1.5 pe-3 text-start font-medium">{t("owner")}</th><th scope="col" className="py-1.5 pe-3 text-start font-medium">{t("provider")}</th><th scope="col" className="py-1.5 pe-3 text-start font-medium">{t("name")}</th><th scope="col" className="py-1.5 pe-3 text-start font-medium">{t("status")}</th><th scope="col" className="py-1.5 text-start font-medium">{t("lastTested")}</th></tr></thead>
              <tbody className="divide-y divide-border">
                {data.connections.map((row) => (
                  <tr key={row.id}>
                    <td className="py-1.5 pe-3">{row.ownerType === "USER" ? t("personalConnection") : row.ownerLabel}</td>
                    <td className="py-1.5 pe-3">{row.providerLabel}</td>
                    <td className="py-1.5 pe-3">{row.name}{row.isDefault ? " ★" : ""}</td>
                    <td className="py-1.5 pe-3">{statusLabel(row.status)}{row.lastTestError ? <span className="block text-[10px] text-danger">{row.lastTestError}</span> : null}</td>
                    <td className="whitespace-nowrap py-1.5 pe-3">{row.lastTestedAt ? formatAdminDateTime(row.lastTestedAt, locale, admin.timezone) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </AdminTableScroll>
        )}
        <AdminPagination baseHref="/admin/providers" page={data.connectionsPage} params={{}} totalPages={data.connectionsTotalPages} />
      </section>
    </div>
  );
}
