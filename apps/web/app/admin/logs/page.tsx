import { getLocale, getTranslations } from "next-intl/server";
import { CopyTextButton } from "@/components/copy-text-button";
import { queryAdminLogs } from "@/lib/admin/service";
import { formatAdminDateTime } from "@/lib/admin/format";
import { requirePlatformAdminPage } from "@/lib/platform-admin";
import { LOG_CATEGORIES, LOG_LEVELS } from "@/lib/logging/types";

export default async function AdminLogsPage({
  searchParams
}: {
  searchParams: Promise<{ search?: string; level?: string; category?: string; subsystem?: string; from?: string; to?: string; offset?: string }>;
}) {
  const admin = await requirePlatformAdminPage();
  const locale = await getLocale();
  const params = await searchParams;
  const offset = Math.max(0, Number(params.offset ?? "0") || 0);
  const data = await queryAdminLogs({
    ...(params.search ? { search: params.search } : {}),
    ...(params.level ? { level: params.level } : {}),
    ...(params.category ? { category: params.category } : {}),
    ...(params.subsystem ? { subsystem: params.subsystem } : {}),
    ...(params.from ? { from: params.from } : {}),
    ...(params.to ? { to: params.to } : {}),
    limit: 100,
    offset
  });
  const t = await getTranslations("admin");
  const nextParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value && key !== "offset") nextParams.set(key, value);
  }
  nextParams.set("offset", String(offset + data.limit));
  const prevParams = new URLSearchParams(nextParams);
  prevParams.set("offset", String(Math.max(0, offset - data.limit)));
  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-semibold">{t("logsTitle")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{t("logsSubtitle")}</p>
      </header>
      <form className="grid min-w-0 gap-2 rounded-lg border border-border bg-white p-3 shadow-card sm:flex sm:flex-wrap sm:items-end" method="get">
        <label className="grid min-w-48 flex-1 gap-1 text-xs">
          <span className="font-medium">{t("search")}</span>
          <input className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" defaultValue={params.search ?? ""} name="search" placeholder={t("logsSearchPlaceholder")} />
        </label>
        <label className="grid min-w-0 gap-1 text-xs">
          <span className="font-medium">{t("level")}</span>
          <select className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" defaultValue={params.level ?? ""} name="level">
            <option value="">{t("all")}</option>
            {LOG_LEVELS.map((level) => <option key={level} value={level}>{level}</option>)}
          </select>
        </label>
        <label className="grid min-w-0 gap-1 text-xs">
          <span className="font-medium">{t("category")}</span>
          <select className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" defaultValue={params.category ?? ""} name="category">
            <option value="">{t("all")}</option>
            {LOG_CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
          </select>
        </label>
        <label className="grid min-w-0 gap-1 text-xs">
          <span className="font-medium">{t("from")}</span>
          <input className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" defaultValue={params.from ?? ""} name="from" placeholder="2026-12-15T00:00:00Z" />
        </label>
        <label className="grid min-w-0 gap-1 text-xs">
          <span className="font-medium">{t("to")}</span>
          <input className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" defaultValue={params.to ?? ""} name="to" placeholder="2026-12-16T00:00:00Z" />
        </label>
        <button className="rounded bg-accent px-3 py-1.5 text-sm font-medium text-accent-contrast" type="submit">{t("filter")}</button>
      </form>
      <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
        <p className="text-xs text-muted" data-testid="admin-logs-source">
          {t("logsSource", { source: data.source, scanned: data.scannedLines, files: data.filesScanned })}
          {data.truncated ? ` · ${t("logsTruncated")}` : ""}
        </p>
        {data.records.length === 0 ? (
          <p className="mt-3 text-sm text-muted">{t("monitorEmpty")}</p>
        ) : (
          <ul className="mt-3 divide-y divide-border" data-testid="admin-logs-list">
            {data.records.map((record, index) => (
              <li className="py-2" key={`${record.timestamp}-${record.event}-${index}`}>
                <details>
                  <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    <span className="w-[9.5rem] shrink-0 font-mono text-[11px] text-muted">{formatAdminDateTime(record.timestamp, locale, admin.timezone)}</span>
                    <span className={`w-14 shrink-0 font-mono text-[11px] font-semibold ${record.level === "ERROR" || record.level === "CRITICAL" ? "text-danger" : record.level === "WARN" ? "text-warning" : "text-muted"}`}>{record.level}</span>
                    <span className="w-40 shrink-0 truncate font-mono text-[11px] text-muted">{record.category}/{record.subsystem}</span>
                    <span className="min-w-0 flex-1 truncate"><span className="font-mono">{record.event}</span> · {record.message}</span>
                  </summary>
                  <div className="mt-2 rounded border border-border/70 bg-surface/40 p-2.5 text-[11px]">
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <span className="font-mono text-muted">{record.service} · {record.environment} · v{record.version}</span>
                      <CopyTextButton text={JSON.stringify(record, null, 2)} />
                    </div>
                    <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
                      {(["outcome", "requestId", "traceId", "spanId", "jobId", "userId", "workspaceId", "resourceType", "resourceId", "operation", "durationMs"] as const).map((field) =>
                        record[field] !== undefined ? (
                          <div className="flex gap-1" key={field}><dt className="text-muted">{field}:</dt><dd className="break-all font-mono" dir="ltr">{String(record[field])}</dd></div>
                        ) : null
                      )}
                    </dl>
                    {record.error ? <pre className="mt-2 overflow-x-auto rounded border border-border bg-canvas/60 p-2 font-mono text-[11px]" dir="ltr">{JSON.stringify(record.error, null, 2)}</pre> : null}
                    {record.metadata ? <pre className="mt-2 overflow-x-auto rounded border border-border bg-canvas/60 p-2 font-mono text-[11px]" dir="ltr">{JSON.stringify(record.metadata, null, 2)}</pre> : null}
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
        <nav className="mt-3 flex items-center justify-between text-xs">
          {offset > 0 ? <a className="rounded border border-border px-2.5 py-1.5 text-muted hover:text-ink" href={`/admin/logs?${prevParams.toString()}`}>←</a> : <span />}
          <span className="text-muted">{t("logsRange", { from: offset + 1, to: offset + data.records.length })}</span>
          {data.records.length === data.limit ? <a className="rounded border border-border px-2.5 py-1.5 text-muted hover:text-ink" href={`/admin/logs?${nextParams.toString()}`}>→</a> : <span />}
        </nav>
      </section>
    </div>
  );
}
