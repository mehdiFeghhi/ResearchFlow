import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { WebsiteAddForm } from "@/components/websites/website-add-form";
import { listWebsites } from "@/lib/websites/service";
import { getWorkspaceContext } from "@/lib/workspace-context";

export default async function WorkspaceWebsitesPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ q?: string }>;
}) {
  const { workspaceId } = await params;
  const context = await getWorkspaceContext({ routeWorkspaceId: workspaceId, allowSessionDefault: false });
  if (!context.ok) notFound();
  const { q } = await searchParams;
  const websites = await listWebsites(workspaceId, q);
  const t = await getTranslations("websites");

  return (
    <div className="space-y-5">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">{t("eyebrow")}</p>
        <h1 className="mt-1 text-2xl font-semibold">{t("title")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{t("subtitle")}</p>
      </header>

      {context.writable ? (
        <section className="rounded-xl border border-border bg-white p-4 shadow-card">
          <h2 className="text-base font-semibold">{t("addTitle")}</h2>
          <p className="mb-3 mt-1 text-xs text-muted">{t("addSubtitle")}</p>
          <WebsiteAddForm workspaceId={workspaceId} />
        </section>
      ) : (
        <p className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-muted">{t("readOnlyWorkspace")}</p>
      )}

      <section className="rounded-xl border border-border bg-white p-4 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">{t("libraryTitle")}</h2>
          <form className="flex gap-1.5" method="get">
            <input aria-label={t("searchPlaceholder")} className="w-44 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" defaultValue={q ?? ""} name="q" placeholder={t("searchPlaceholder")} />
            <button className="rounded border border-border px-2.5 py-1.5 text-xs" type="submit">{t("search")}</button>
          </form>
        </div>
        {websites.length === 0 ? (
          <p className="mt-4 rounded border border-dashed border-border p-4 text-sm text-muted" data-testid="websites-empty">{t("empty")}</p>
        ) : (
          <ul className="mt-3 divide-y divide-border" data-testid="websites-list">
            {websites.map((website) => (
              <li className="py-3" key={website.id}>
                <Link className="group block rounded focus:outline-none" href={`/w/${workspaceId}/websites/${website.id}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium group-hover:text-accent">{website.title}</span>
                    <span className="rounded border border-border bg-surface px-1.5 py-0.5 text-[11px] text-muted">{website.resourceType}</span>
                    <span className={`rounded border px-1.5 py-0.5 text-[11px] ${website.extractionStatus === "READY" ? "border-success-border bg-success-surface text-success-deep" : "border-danger-border bg-danger-surface text-danger-deep"}`}>
                      {t(`status_${website.extractionStatus}` as "status_READY")}
                    </span>
                    {website.accessStatus === "EMBED_BLOCKED" ? <span className="rounded border border-warning-border bg-warning-surface px-1.5 py-0.5 text-[11px] text-warning">{t("embedBlockedBadge")}</span> : null}
                  </div>
                  <p className="mt-1 break-all font-mono text-xs text-muted" dir="ltr">{website.normalizedUrl}</p>
                  <p className="mt-1 text-[11px] text-muted">{t("versionLine", { version: website.currentVersion, updated: new Date(website.updatedAt).toLocaleString() })}</p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
