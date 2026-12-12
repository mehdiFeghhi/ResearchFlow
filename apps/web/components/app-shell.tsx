import Link from "next/link";
import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { ActivityProvider } from "@/components/activity/activity-provider";
import { ActivityTimerBar } from "@/components/activity/activity-timer-bar";
import { Avatar } from "@/components/avatar";
import { MobileNav } from "@/components/mobile-nav";
import { TopNav } from "@/components/top-nav";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import type { CurrentUser } from "@/lib/auth";

type WorkspaceBadge = { id: string; name: string; status: string };

export async function AppShell({
  user,
  workspace,
  children
}: {
  user: CurrentUser;
  workspace?: WorkspaceBadge;
  children: ReactNode;
}) {
  const t = await getTranslations("nav");
  const displayName = user.name ?? user.email;
  const items = [
    { href: "/today", label: t("today") },
    // WF-1 — a Workspace-authoritative Journey entry. The canonical default
    // destination decision (WV-01) remains open, so Today is still first.
    ...(workspace ? [{ href: `/w/${workspace.id}/journey`, label: t("journey") }] : []),
    { href: "/conferences", label: t("conferences") },
    { href: "/researchers", label: t("researchers") },
    { href: "/library", label: t("library") },
    // M6 — retrieval discoverability. The page uses the session Workspace and
    // the existing canonical retrieval API; it is not a second pipeline.
    { href: "/search", label: t("search") },
    {
      href: workspace ? `/w/${workspace.id}/projects` : "/projects",
      label: t("projects")
    },
    { href: "/topics", label: t("topics") },
    { href: "/contributions", label: t("contributions") },
    { href: "/reports", label: t("reports") },
    // M8 — the research work journal and context-aware tracker.
    ...(workspace ? [{ href: `/w/${workspace.id}/activity`, label: t("activity") }] : []),
    ...(workspace ? [{ href: `/w/${workspace.id}/agent`, label: t("agent") }] : []),
    // WF-3A — the Workspace-authoritative Task surface. The legacy `/tasks`
    // route remains the fallback for contexts without a resolved Workspace.
    { href: workspace ? `/w/${workspace.id}/work/tasks` : "/tasks", label: t("tasks") },
    { href: "/settings", label: t("settings") }
  ];

  const shell = (
    <div className="min-h-screen">
      {/* Sticky: on a long digest or a scrolled PDF the tabs stay reachable. */}
      <header className="sticky top-0 z-30 border-b border-border bg-white">
        {/* One line at every width. Below `sm` the tab row and the sign-out
            button fold into the hamburger menu, leaving brand + avatar + ☰. */}
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-2.5 sm:px-6">
          <div className="flex min-w-0 items-center text-sm">
            <Link className="me-3 shrink-0 whitespace-nowrap font-semibold tracking-tight" href="/today">{t("brand")}</Link>
            {workspace ? (
              <div className="me-3 hidden shrink-0 sm:block">
                <WorkspaceSwitcher current={workspace} />
              </div>
            ) : null}
            <nav className="hidden items-center gap-1 sm:flex">
              <TopNav items={items} />
            </nav>
          </div>
          <div className="flex shrink-0 items-center gap-2.5 text-sm text-muted">
            {workspace ? <ActivityTimerBar /> : null}
            <Avatar name={user.name} email={user.email} size="md" />
            {/* Avatar only once the header is in hamburger mode — the menu
                panel names the user, so the header does not have to. */}
            <span className="hidden sm:inline" title={user.email}>{displayName}</span>
            <form action="/api/auth/logout" method="post" className="hidden sm:block">
              <button
                className="whitespace-nowrap rounded-md px-2.5 py-1.5 transition-colors duration-150 hover:bg-surface hover:text-ink"
                type="submit"
              >
                {t("signOut")}
              </button>
            </form>
            <MobileNav items={items} displayName={displayName} email={user.email} />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-6 py-6">{children}</main>
    </div>
  );

  return workspace ? (
    <ActivityProvider workspaceId={workspace.id}>{shell}</ActivityProvider>
  ) : (
    shell
  );
}
