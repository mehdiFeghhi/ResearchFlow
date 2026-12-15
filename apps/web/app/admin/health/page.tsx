import { getTranslations } from "next-intl/server";
import { getAdminHealth } from "@/lib/admin/service";

export default async function AdminHealthPage() {
  const health = await getAdminHealth();
  const t = await getTranslations("admin");
  const entries = Object.entries(health.checks) as Array<[string, Record<string, unknown>]>;
  const statusClass = (status: unknown) =>
    status === "ok" || status === "enabled" || status === "configured"
      ? "border-success-border bg-success-surface text-success-deep"
      : status === "disabled" || status === "unconfigured" || status === "in-process-only"
        ? "border-border bg-surface text-muted"
        : "border-warning-border bg-warning-surface text-warning";
  return (
    <div className="space-y-4" data-testid="admin-health">
      <header>
        <h1 className="text-2xl font-semibold">{t("healthTitle")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{t("healthSubtitle")}</p>
        <p className="mt-1 text-xs text-muted">{t("generatedAt", { time: new Date(health.generatedAt).toLocaleString() })} · {health.durationMs} ms</p>
      </header>
      <section className="grid gap-3 md:grid-cols-2">
        {entries.map(([name, check]) => (
          <article className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card" key={name}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">{name}</h2>
              <span className={`rounded-full border px-2 py-0.5 text-[11px] ${statusClass(check.status)}`}>{String(check.status ?? "unknown")}</span>
            </div>
            {typeof check.source === "string" ? <p className="mt-2 text-xs text-muted">{check.source}</p> : null}
            {typeof check.note === "string" ? <p className="mt-1 text-xs text-muted">{check.note}</p> : null}
            <pre className="mt-2 overflow-x-auto rounded border border-border/70 bg-surface/40 p-2 font-mono text-[11px]" dir="ltr">{JSON.stringify(Object.fromEntries(Object.entries(check).filter(([key]) => !["status", "source", "note"].includes(key))), null, 2)}</pre>
          </article>
        ))}
      </section>
      <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
        <h2 className="text-base font-semibold">{t("metricSources")}</h2>
        <ul className="mt-2 list-disc space-y-1 ps-5 text-xs text-muted">
          {health.metricSources.map((source) => <li key={source}>{source}</li>)}
        </ul>
      </section>
    </div>
  );
}
