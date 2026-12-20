import Link from "next/link";
import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { AdminNav } from "@/components/admin/admin-nav";
import { requirePlatformAdminPage } from "@/lib/platform-admin";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const admin = await requirePlatformAdminPage();
  const t = await getTranslations("admin");
  const links = [
    { href: "/admin", label: t("navOverview") },
    { href: "/admin/users", label: t("navUsers") },
    { href: "/admin/invitations", label: t("navInvitations") },
    { href: "/admin/workspaces", label: t("navWorkspaces") },
    { href: "/admin/monitor", label: t("navMonitor") },
    { href: "/admin/logs", label: t("navLogs") },
    { href: "/admin/audit", label: t("navAudit") },
    { href: "/admin/health", label: t("navHealth") },
    { href: "/admin/providers", label: t("navProviders") }
  ];
  return (
    <div className="min-h-screen bg-canvas text-ink">
      <a
        className="sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-50 focus:rounded focus:bg-raised focus:px-3 focus:py-2 focus:text-sm focus:text-ink"
        href="#admin-main"
      >
        {t("skipToContent")}
      </a>
      <header className="border-b border-border/60 bg-canvas/92 backdrop-blur-xl sm:sticky sm:top-0 sm:z-30">
        <div className="flex min-h-16 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 sm:px-6">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-accent">ResearchFlow</p>
            <p className="text-sm font-semibold">{t("consoleTitle")}</p>
          </div>
          <AdminNav label={t("consoleNav")} links={links} />
          <div className="flex items-center gap-2 text-xs">
            <span className="hidden text-muted sm:inline">{admin.name ?? admin.email}</span>
            <Link className="rounded border border-border px-2.5 py-1.5 text-muted hover:text-ink" href="/today">{t("backToWorkstation")}</Link>
            <form action="/api/auth/logout" method="post">
              <button className="rounded px-2 py-1.5 text-muted hover:text-ink" type="submit">{t("signOut")}</button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1560px] px-4 py-6 sm:px-6 lg:px-8" id="admin-main">{children}</main>
    </div>
  );
}
