import { getTranslations } from "next-intl/server";
import { getAdminProviderOperations } from "@/lib/admin/service";

export default async function AdminProvidersPage() {
  const data = await getAdminProviderOperations();
  const t = await getTranslations("admin");
  return (
    <div className="space-y-5" data-testid="admin-providers">
      <header>
        <h1 className="text-2xl font-semibold">{t("providersTitle")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{t("providersSubtitle")}</p>
      </header>
      <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
        <h2 className="text-base font-semibold">{t("providerMatrix")}</h2>
        {data.summary.length === 0 ? <p className="mt-3 text-sm text-muted">{t("empty")}</p> : (
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full text-start text-xs">
              <thead className="border-b border-border text-muted"><tr><th className="py-1.5 pe-3 text-start font-medium">{t("provider")}</th><th className="py-1.5 pe-3 text-start font-medium">{t("adapter")}</th><th className="py-1.5 pe-3 text-end font-medium">{t("total")}</th><th className="py-1.5 pe-3 text-end font-medium">HEALTHY</th><th className="py-1.5 pe-3 text-end font-medium">FAILED</th><th className="py-1.5 pe-3 text-end font-medium">UNTESTED</th><th className="py-1.5 text-end font-medium">REVOKED</th></tr></thead>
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
          </div>
        )}
        <p className="mt-3 text-[11px] text-muted">{t("providersPrivacyNote")}</p>
      </section>
      <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold">{t("usageLast30")}</h2>
          <p className="text-xs text-muted">{t("usageScopeNote")}</p>
        </div>
        <div className="mt-3 grid gap-2 text-xs sm:grid-cols-4">
          <div className="rounded border border-border bg-surface/40 p-2.5"><p className="text-muted">{t("requests")}</p><p className="mt-1 text-lg font-semibold">{data.usage.totals.requests}</p></div>
          <div className="rounded border border-border bg-surface/40 p-2.5"><p className="text-muted">{t("inputTokens")}</p><p className="mt-1 text-lg font-semibold">{data.usage.totals.inputTokens.toLocaleString()}</p></div>
          <div className="rounded border border-border bg-surface/40 p-2.5"><p className="text-muted">{t("cachedInput")}</p><p className="mt-1 text-lg font-semibold">{data.usage.totals.cachedInputTokens.toLocaleString()}</p></div>
          <div className="rounded border border-border bg-surface/40 p-2.5"><p className="text-muted">{t("savings")}</p><p className="mt-1 text-lg font-semibold">${data.usage.totals.savingsUsd.toFixed(4)}</p></div>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="min-w-full text-start text-xs">
            <thead className="border-b border-border text-muted"><tr><th className="py-1.5 pe-3 text-start font-medium">{t("provider")}</th><th className="py-1.5 pe-3 text-end font-medium">{t("requests")}</th><th className="py-1.5 pe-3 text-end font-medium">{t("inputTokens")}</th><th className="py-1.5 pe-3 text-end font-medium">{t("cachedInput")}</th><th className="py-1.5 text-end font-medium">{t("actualCost")}</th></tr></thead>
            <tbody className="divide-y divide-border">
              {data.usage.byProvider.map((row) => (
                <tr key={row.key}><td className="py-1.5 pe-3 font-mono">{row.label}</td><td className="py-1.5 pe-3 text-end">{row.requests}</td><td className="py-1.5 pe-3 text-end">{row.inputTokens}</td><td className="py-1.5 pe-3 text-end">{row.cachedInputTokens}</td><td className="py-1.5 text-end">${row.actualCostUsd.toFixed(4)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
        <h2 className="text-base font-semibold">{t("connections")}</h2>
        {data.connections.length === 0 ? <p className="mt-3 text-sm text-muted">{t("empty")}</p> : (
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full text-start text-xs">
              <thead className="border-b border-border text-muted"><tr><th className="py-1.5 pe-3 text-start font-medium">{t("owner")}</th><th className="py-1.5 pe-3 text-start font-medium">{t("provider")}</th><th className="py-1.5 pe-3 text-start font-medium">{t("name")}</th><th className="py-1.5 pe-3 text-start font-medium">{t("status")}</th><th className="py-1.5 pe-3 text-start font-medium">{t("lastTested")}</th></tr></thead>
              <tbody className="divide-y divide-border">
                {data.connections.map((row) => (
                  <tr key={row.id}>
                    <td className="py-1.5 pe-3">{row.ownerType} · {row.ownerLabel}</td>
                    <td className="py-1.5 pe-3">{row.providerLabel}</td>
                    <td className="py-1.5 pe-3">{row.name}{row.isDefault ? " ★" : ""}</td>
                    <td className="py-1.5 pe-3">{row.status}{row.lastTestError ? <span className="block text-[10px] text-danger">{row.lastTestError}</span> : null}</td>
                    <td className="whitespace-nowrap py-1.5 pe-3">{row.lastTestedAt ? new Date(row.lastTestedAt).toLocaleString() : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
