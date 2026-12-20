import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import { requireCurrentUser } from "@/lib/auth";
import { getUsageDashboard, parseUsageRange, USAGE_RANGES, type UsageTotals } from "@/lib/usage/service";

function formatNumber(value: number, locale: string): string {
  try {
    return new Intl.NumberFormat(locale).format(value);
  } catch {
    return String(value);
  }
}

function formatUsd(value: number, locale: string): string {
  if (value === 0) return "$0";
  const digits = Math.abs(value) < 0.01 ? 6 : 4;
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency: "USD", maximumFractionDigits: digits, minimumFractionDigits: Math.min(2, digits) }).format(value);
  } catch {
    return `$${value.toFixed(digits)}`;
  }
}

function Summary({ totals, locale, t }: { totals: UsageTotals; locale: string; t: Awaited<ReturnType<typeof getTranslations<"usage">>> }) {
  const items = [
    { label: t("requests"), value: formatNumber(totals.requests, locale) },
    { label: t("inputTokens"), value: formatNumber(totals.inputTokens, locale) },
    { label: t("normalInput"), value: formatNumber(totals.normalInputTokens, locale) },
    { label: t("cachedInput"), value: formatNumber(totals.cachedInputTokens, locale) },
    { label: t("cacheCreation"), value: formatNumber(totals.cacheCreationInputTokens, locale) },
    { label: t("outputTokens"), value: formatNumber(totals.outputTokens, locale) },
    {
      label: t("cacheHitRatio"),
      value: totals.cacheHitRatio === null ? "—" : `${(totals.cacheHitRatio * 100).toFixed(1)}%`
    },
    { label: t("actualCost"), value: totals.unavailableCostRows === totals.requests && totals.requests > 0 ? "—" : formatUsd(totals.actualCostUsd, locale) },
    { label: t("baselineCost"), value: totals.baselineCostUsd > 0 || totals.actualCostUsd > 0 ? formatUsd(totals.baselineCostUsd, locale) : "—" },
    { label: t("savings"), value: totals.savingsUsd !== 0 ? formatUsd(totals.savingsUsd, locale) : "—" }
  ];
  return (
    <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
      {items.map((item) => (
        <div className="min-w-0 rounded-lg border border-border bg-surface/40 p-3" key={item.label}>
          <p className="text-[11px] uppercase tracking-wide text-muted">{item.label}</p>
          <p className="mt-1 truncate text-lg font-semibold" dir="ltr">{item.value}</p>
        </div>
      ))}
    </div>
  );
}

function Breakdown({
  rows,
  locale,
  emptyLabel,
  columns,
  t
}: {
  rows: Array<{ key: string; label: string } & UsageTotals>;
  locale: string;
  emptyLabel: string;
  columns?: { provider?: boolean };
  t: Awaited<ReturnType<typeof getTranslations<"usage">>>;
}) {
  if (rows.length === 0) {
    return <p className="mt-3 text-sm text-muted">{emptyLabel}</p>;
  }
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="min-w-full text-start text-xs">
        <thead className="border-b border-border text-muted">
          <tr>
            <th className="py-1.5 pe-3 text-start font-medium">{t("tableModelAgent")}</th>
            <th className="py-1.5 pe-3 text-end font-medium">{t("tableRequests")}</th>
            <th className="py-1.5 pe-3 text-end font-medium">{t("tableInput")}</th>
            <th className="py-1.5 pe-3 text-end font-medium">{t("tableCached")}</th>
            <th className="py-1.5 pe-3 text-end font-medium">{t("tableCacheWrite")}</th>
            <th className="py-1.5 pe-3 text-end font-medium">{t("tableOutput")}</th>
            <th className="py-1.5 pe-3 text-end font-medium">{t("tableActualCost")}</th>
            <th className="py-1.5 text-end font-medium">{t("tableSavings")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.slice(0, 12).map((row) => (
            <tr key={row.key}>
              <td className="max-w-[220px] truncate py-1.5 pe-3" title={row.label}>
                {columns?.provider ? <span className="font-mono text-[11px] text-muted">{row.key.split(":")[0]} · </span> : null}
                <span dir="ltr">{row.label}</span>
              </td>
              <td className="py-1.5 pe-3 text-end tabular-nums">{formatNumber(row.requests, locale)}</td>
              <td className="py-1.5 pe-3 text-end tabular-nums">{formatNumber(row.inputTokens, locale)}</td>
              <td className="py-1.5 pe-3 text-end tabular-nums">{formatNumber(row.cachedInputTokens, locale)}</td>
              <td className="py-1.5 pe-3 text-end tabular-nums">{formatNumber(row.cacheCreationInputTokens, locale)}</td>
              <td className="py-1.5 pe-3 text-end tabular-nums">{formatNumber(row.outputTokens, locale)}</td>
              <td className="py-1.5 pe-3 text-end tabular-nums">{row.unavailableCostRows === row.requests ? "—" : formatUsd(row.actualCostUsd, locale)}</td>
              <td className="py-1.5 text-end tabular-nums">{row.savingsUsd !== 0 ? formatUsd(row.savingsUsd, locale) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function UsageSettingsPage({
  searchParams
}: {
  searchParams: Promise<{ range?: string }>;
}) {
  const user = await requireCurrentUser();
  const { range: rangeParam } = await searchParams;
  const range = parseUsageRange(rangeParam);
  const t = await getTranslations("usage");
  const locale = await getLocale();
  const [personal, workspace] = await Promise.all([
    getUsageDashboard({ userId: user.id, range }),
    getUsageDashboard({
      workspaceId: user.workspaceId,
      ...(canManageWorkspaceSettings(user.role) ? { includeUsers: true } : { userId: user.id }),
      range
    })
  ]);
  const workspaceWide = canManageWorkspaceSettings(user.role);
  const rangeLabels: Record<(typeof USAGE_RANGES)[number], string> = {
    today: t("rangeToday"),
    "7d": t("range7d"),
    "30d": t("range30d"),
    "90d": t("range90d"),
    all: t("rangeAll")
  };

  return (
    <div className="max-w-5xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t("title")}</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted">{t("subtitle")}</p>
        </div>
        <Link className="rounded border border-border px-3 py-1.5 text-sm text-muted hover:text-ink" href="/settings/providers">{t("manageProviders")}</Link>
      </header>

      <nav aria-label={t("rangeLabel")} className="flex flex-wrap gap-1.5">
        {USAGE_RANGES.map((item) => (
          <Link
            aria-current={range === item ? "page" : undefined}
            className={range === item ? "rounded border border-accent/50 bg-accent/15 px-3 py-1.5 text-sm text-accent" : "rounded border border-border px-3 py-1.5 text-sm text-muted hover:text-ink"}
            href={`/settings/usage?range=${item}`}
            key={item}
          >
            {rangeLabels[item]}
          </Link>
        ))}
      </nav>

      <section className="rounded-xl border border-border bg-white p-4 shadow-card" data-testid="usage-personal">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold">{t("personalTitle")}</h2>
          <p className="text-xs text-muted">{t("accountingNote")}</p>
        </div>
        {personal.truncated ? (
          <p className="mt-2 rounded border border-warning-border bg-warning-surface p-2 text-xs text-warning" role="status">
            {t("usageTruncated", { limit: personal.rowLimit })}
          </p>
        ) : null}
        <div className="mt-3">
          <Summary locale={locale} t={t} totals={personal.totals} />
        </div>
        <p className="mt-2 text-[11px] text-muted">
          {t("costSources", {
            provider: personal.totals.providerCostRows,
            estimate: personal.totals.estimatedRows,
            unavailable: personal.totals.unavailableCostRows
          })}
        </p>
        <h3 className="mt-5 text-sm font-semibold">{t("byModel")}</h3>
        <Breakdown columns={{ provider: true }} emptyLabel={t("empty")} locale={locale} rows={personal.byModel} t={t} />
        <h3 className="mt-5 text-sm font-semibold">{t("byConversation")}</h3>
        <Breakdown emptyLabel={t("empty")} locale={locale} rows={personal.byConversation} t={t} />
      </section>

      <section className="rounded-xl border border-border bg-white p-4 shadow-card" data-testid="usage-workspace">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold">{workspaceWide ? t("workspaceTitle") : t("workspacePersonalTitle")}</h2>
          <p className="text-xs text-muted">{workspaceWide ? t("workspaceScopeNote") : t("workspaceMemberNote")}</p>
        </div>
        {workspace.truncated ? (
          <p className="mt-2 rounded border border-warning-border bg-warning-surface p-2 text-xs text-warning" role="status">
            {t("usageTruncated", { limit: workspace.rowLimit })}
          </p>
        ) : null}
        <div className="mt-3">
          <Summary locale={locale} t={t} totals={workspace.totals} />
        </div>
        {workspaceWide && workspace.byUser ? (
          <>
            <h3 className="mt-5 text-sm font-semibold">{t("byUser")}</h3>
            <Breakdown emptyLabel={t("empty")} locale={locale} rows={workspace.byUser} t={t} />
          </>
        ) : null}
        <h3 className="mt-5 text-sm font-semibold">{t("byProvider")}</h3>
        <Breakdown columns={{ provider: true }} emptyLabel={t("empty")} locale={locale} rows={workspace.byProvider} t={t} />
        <h3 className="mt-5 text-sm font-semibold">{t("byAgent")}</h3>
        <Breakdown emptyLabel={t("empty")} locale={locale} rows={workspace.byAgent} t={t} />
      </section>

      <section className="rounded-xl border border-border bg-white p-4 shadow-card">
        <h2 className="text-base font-semibold">{t("recentTitle")}</h2>
        {workspace.recent.length === 0 ? (
          <p className="mt-3 text-sm text-muted">{t("empty")}</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full text-start text-xs">
              <thead className="border-b border-border text-muted">
                <tr>
                  <th className="py-1.5 pe-3 text-start font-medium">{t("time")}</th>
                  <th className="py-1.5 pe-3 text-start font-medium">{t("providerModel")}</th>
                  <th className="py-1.5 pe-3 text-end font-medium">{t("inputTokens")}</th>
                  <th className="py-1.5 pe-3 text-end font-medium">{t("cachedInput")}</th>
                  <th className="py-1.5 pe-3 text-end font-medium">{t("outputTokens")}</th>
                  <th className="py-1.5 pe-3 text-end font-medium">{t("cost")}</th>
                  <th className="py-1.5 text-start font-medium">{t("costSource")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {workspace.recent.map((row) => (
                  <tr key={row.id}>
                    <td className="whitespace-nowrap py-1.5 pe-3">{new Date(row.createdAt).toLocaleString(locale)}</td>
                    <td className="py-1.5 pe-3 font-mono text-[11px]" dir="ltr">{row.provider} · {row.model}</td>
                    <td className="py-1.5 pe-3 text-end tabular-nums">{row.inputTokens === null ? "—" : formatNumber(row.inputTokens, locale)}</td>
                    <td className="py-1.5 pe-3 text-end tabular-nums">{row.cachedInputTokens === null ? "—" : formatNumber(row.cachedInputTokens, locale)}</td>
                    <td className="py-1.5 pe-3 text-end tabular-nums">{row.outputTokens === null ? "—" : formatNumber(row.outputTokens, locale)}</td>
                    <td className="py-1.5 pe-3 text-end tabular-nums">{row.actualCostUsd === null ? "—" : formatUsd(row.actualCostUsd, locale)}</td>
                    <td className="py-1.5">{row.costSource}</td>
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
