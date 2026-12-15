import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { getPlatformAdminUser } from "@/lib/platform-admin";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const admin = await getPlatformAdminUser();
  if (!admin) redirect("/no-access");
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
      <header className="sticky top-0 z-30 border-b border-border/60 bg-[#08101c]/92 backdrop-blur-xl">
        <div className="flex min-h-16 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 sm:px-6">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-accent">ResearchFlow</p>
            <h1 className="text-sm font-semibold">{t("consoleTitle")}</h1>
          </div>
          <nav aria-label={t("consoleNav")} className="flex min-w-0 flex-1 flex-wrap gap-1">
            {links.map((link) => (
              <Link
                className="rounded px-2.5 py-1.5 text-xs text-muted transition-colors hover:bg-raised hover:text-ink"
                href={link.href}
                key={link.href}
              >
                {link.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-2 text-xs">
            <span className="hidden text-muted sm:inline">{admin.name ?? admin.email}</span>
            <Link className="rounded border border-border px-2.5 py-1.5 text-muted hover:text-ink" href="/today">{t("backToWorkstation")}</Link>
            <form action="/api/auth/logout" method="post">
              <button className="rounded px-2 py-1.5 text-muted hover:text-ink" type="submit">{t("signOut")}</button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1560px] px-4 py-6 sm:px-6 lg:px-8">{children}</main>
    </div>
  );
}
