"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ActivityTimerBar } from "@/components/activity/activity-timer-bar";
import { Avatar } from "@/components/avatar";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import { CommandPalette, type CommandQuickItem } from "@/components/shell/command-palette";
import { ShellIcon, type ShellIconName } from "@/components/shell/icons";
import { InspectorProvider, InspectorToggle } from "@/components/shell/inspector";
import { paperSectionOf } from "@/components/top-nav";

export type ShellNavItem = {
  href: string;
  label: string;
  icon: ShellIconName;
  hint?: string;
};

export type ShellNavGroup = {
  label: string;
  items: ShellNavItem[];
};

export type ShellUser = {
  name: string | null;
  email: string;
  role: string;
};

/**
 * The Workstation shell.
 *
 * A fixed structural rail carries workspace identity and canonical
 * destinations; the work surface stays uncluttered. The contextual inspector
 * and command surface are global so the same interaction is available from
 * every research activity.
 */
export function ShellFrame({
  user,
  workspace,
  workspaceWritable,
  groups,
  journeyHref,
  children
}: {
  user: ShellUser;
  workspace: { id: string; name: string; status: string };
  workspaceWritable: boolean;
  groups: ShellNavGroup[];
  journeyHref: string;
  children: ReactNode;
}) {
  const t = useTranslations("shell");
  const tNav = useTranslations("nav");
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const paperOrigin =
    pathname === "/papers" || pathname.startsWith("/papers/")
      ? (paperSectionOf(searchParams.get("from")) ?? "/library")
      : null;
  const [commandOpen, setCommandOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const quickItems = useMemo<CommandQuickItem[]>(
    () =>
      groups.flatMap((group) =>
        group.items.map((item) => ({
          href: item.href,
          label: item.label,
          icon: item.icon,
          hint: group.label
        }))
      ),
    [groups]
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen((value) => !value);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const immersive = pathname.includes("/journey") || pathname.includes("/galaxy");

  const activeSection = useMemo(() => {
    if (paperOrigin) {
      for (const group of groups) {
        const item = group.items.find((candidate) => candidate.href === paperOrigin);
        if (item) return item.label;
      }
    }
    if (isActiveHref(pathname, journeyHref)) return tNav("journey");
    if (/^\/w\/[^/]+\/settings(?:\/|$)/.test(pathname)) return tNav("settings");
    for (const group of groups) {
      for (const item of group.items) {
        if (isActiveHref(pathname, item.href)) return item.label;
      }
    }
    return null;
  }, [groups, journeyHref, paperOrigin, pathname, tNav]);

  return (
    <InspectorProvider workspaceId={workspace.id}>
      <div className="min-h-screen text-ink">
        <a
          className="sr-only focus:not-sr-only focus:absolute focus:start-3 focus:top-3 focus:z-[70] focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-[#04121a]"
          href="#rf-main"
        >
          {t("skipToContent")}
        </a>

        {/* Desktop structural rail */}
        <aside className="fixed inset-y-0 start-0 z-40 hidden w-[272px] flex-col border-e border-border/60 bg-[#08101c]/95 lg:flex">
          <Rail
            activeOverride={paperOrigin}
            groups={groups}
            journeyHref={journeyHref}
            pathname={pathname}
            workspace={workspace}
            workspaceWritable={workspaceWritable}
          />
        </aside>

        {/* Mobile slide-over */}
        {mobileOpen ? (
          <div className="fixed inset-0 z-50 lg:hidden">
            <button
              aria-label={t("commandClose")}
              className="absolute inset-0 bg-canvas/80 backdrop-blur-sm"
              onClick={() => setMobileOpen(false)}
              type="button"
            />
            <aside className="rf-glass absolute inset-y-0 start-0 flex w-[300px] max-w-[86vw] flex-col">
              <Rail
                activeOverride={paperOrigin}
                groups={groups}
                journeyHref={journeyHref}
                onNavigate={() => setMobileOpen(false)}
                pathname={pathname}
                workspace={workspace}
                workspaceWritable={workspaceWritable}
              />
            </aside>
          </div>
        ) : null}

        <div className="lg:ms-[272px]">
          <header className="sticky top-0 z-30 border-b border-border/60 bg-[#08101c]/82 backdrop-blur-xl">
            <div className="flex h-16 items-center gap-2 px-3 sm:gap-3 sm:px-6">
              <button
                aria-expanded={mobileOpen}
                aria-label={t("mobileNav")}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-transparent text-muted transition-colors hover:border-border hover:bg-raised hover:text-ink lg:hidden"
                onClick={() => setMobileOpen(true)}
                type="button"
              >
                <ShellIcon name="menu" size={18} />
              </button>

              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 truncate text-[11px] font-medium uppercase tracking-[0.16em] text-muted">
                  <span className="truncate">{workspace.name}</span>
                  {activeSection ? (
                    <>
                      <span aria-hidden="true" className="text-border">/</span>
                      <span className="truncate text-accent/90">{activeSection}</span>
                    </>
                  ) : null}
                </p>
                <p className="mt-0.5 hidden truncate text-sm text-ink sm:block">
                  {t("tagline")}
                </p>
              </div>

              <button
                className="group inline-flex h-9 min-w-0 items-center gap-2 rounded-md border border-border/80 bg-surface/70 px-3 text-sm text-muted transition-colors hover:border-accent/40 hover:text-ink sm:w-64 lg:w-80"
                onClick={() => setCommandOpen(true)}
                type="button"
              >
                <ShellIcon name="search" size={16} />
                <span className="hidden min-w-0 flex-1 truncate text-start sm:block">
                  {t("commandOpen")}
                </span>
                <span className="sr-only sm:hidden">{t("commandOpen")}</span>
                <kbd className="hidden shrink-0 rounded border border-border bg-raised px-1.5 py-0.5 font-mono text-[10px] text-muted sm:inline">
                  {t("commandHint")}
                </kbd>
              </button>

              <div className="flex items-center gap-1">
                <ActivityTimerBar />
                <div className="hidden md:flex">
                  <InspectorToggle />
                </div>
              </div>
              <div className="md:hidden">
                <InspectorToggle />
              </div>

              <div className="flex shrink-0 items-center gap-2 border-s border-border/60 ps-2 sm:ps-3">
                <Avatar email={user.email} name={user.name} size="md" />
                <div className="hidden min-w-0 xl:block">
                  <p className="truncate text-xs font-medium text-ink">
                    {user.name ?? user.email}
                  </p>
                  <p className="truncate text-[10px] uppercase tracking-wide text-muted">
                    {user.role}
                  </p>
                </div>
                <form action="/api/auth/logout" className="hidden sm:block" method="post">
                  <button
                    className="whitespace-nowrap rounded-md px-2 py-1.5 text-xs text-muted transition-colors hover:bg-raised hover:text-ink"
                    type="submit"
                  >
                    {tNav("signOut")}
                  </button>
                </form>
              </div>
            </div>
          </header>

          <main
            className={
              immersive
                ? "min-h-[calc(100vh-4rem)]"
                : "mx-auto max-w-[1560px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
            }
            id="rf-main"
          >
            {children}
          </main>
        </div>

        <CommandPalette
          onClose={() => setCommandOpen(false)}
          open={commandOpen}
          quickItems={quickItems}
          workspaceId={workspace.id}
        />
      </div>
    </InspectorProvider>
  );
}

function Rail({
  workspace,
  workspaceWritable,
  groups,
  journeyHref,
  pathname,
  activeOverride,
  onNavigate
}: {
  workspace: { id: string; name: string; status: string };
  workspaceWritable: boolean;
  groups: ShellNavGroup[];
  journeyHref: string;
  pathname: string;
  activeOverride: string | null;
  onNavigate?: () => void;
}) {
  const t = useTranslations("shell");
  const tNav = useTranslations("nav");
  const journeyActive = isActiveHref(pathname, journeyHref);

  return (
    <>
      <div className="flex h-16 shrink-0 items-center gap-3 border-b border-border/60 px-4">
        <LatticeMark />
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold tracking-tight text-ink">
            {t("product")}
          </p>
          <p className="truncate text-[10px] uppercase tracking-[0.18em] text-muted">
            {t("taglineShort")}
          </p>
        </div>
      </div>

      <div className="border-b border-border/60 px-3 py-3">
        <WorkspaceSwitcher current={{ id: workspace.id, name: workspace.name }} />
        {!workspaceWritable ? (
          <p className="mt-2 rounded-md border border-warning-border bg-warning-surface px-2 py-1.5 text-[11px] text-warning">
            {t("workspaceArchived")}
          </p>
        ) : null}
      </div>

      <div className="rf-scroll min-h-0 flex-1 overflow-y-auto px-3 py-4">
        <Link
          className={`group relative block overflow-hidden rounded-lg border p-2.5 transition-colors ${
            journeyActive
              ? "border-accent/45 bg-accent/[0.08]"
              : "border-border/70 bg-surface/60 hover:border-accent/35 hover:bg-accent/[0.05]"
          }`}
          href={journeyHref}
          {...(onNavigate ? { onClick: onNavigate } : {})}
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -end-6 -top-8 h-24 w-24 rounded-full bg-accent/10 blur-2xl transition-opacity group-hover:opacity-100"
          />
          <span className="relative flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-accent/25 bg-accent/10 text-accent">
              <ShellIcon name="journey" size={17} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-ink">
                {tNav("journey")}
              </span>
              <span className="mt-0.5 block truncate text-[11px] text-muted">
                {t("journeyHint")}
              </span>
            </span>
            <ShellIcon
              className="text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-accent rtl:rotate-180"
              name="arrow"
              size={14}
            />
          </span>
        </Link>

        <nav aria-label={t("navigation")} className="mt-4 space-y-4">
          {groups.map((group) => (
            <div key={group.label}>
              <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted/70">
                {group.label}
              </p>
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const active = item.href === activeOverride || isActiveHref(pathname, item.href);
                  return (
                    <li key={item.href}>
                      <Link
                        aria-current={active ? "page" : undefined}
                        className={`group flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors ${
                          active
                            ? "bg-raised text-ink shadow-[inset_2px_0_0_0_rgba(94,234,212,0.9)]"
                            : "text-muted hover:bg-raised/60 hover:text-ink"
                        }`}
                        href={item.href}
                        {...(onNavigate ? { onClick: onNavigate } : {})}
                      >
                        <span
                          className={`inline-flex h-5 w-5 shrink-0 items-center justify-center ${
                            active ? "text-accent" : "text-muted group-hover:text-lapis"
                          }`}
                        >
                          <ShellIcon name={item.icon} size={17} />
                        </span>
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                        {item.hint ? (
                          <span className="hidden shrink-0 rounded bg-surface px-1 py-0.5 text-[9px] uppercase tracking-wide text-muted xl:inline">
                            {item.hint}
                          </span>
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
      </div>

      <div className="shrink-0 border-t border-border/60 px-4 py-2.5">
        <p className="text-[10px] uppercase tracking-[0.18em] text-muted/70">
          {t("workspace")}
        </p>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted">
          <span className="h-1.5 w-1.5 rounded-full bg-accent shadow-[0_0_8px_rgba(94,234,212,0.7)]" />
          <span className="truncate">{workspace.name}</span>
        </p>
      </div>
    </>
  );
}

function LatticeMark() {
  return (
    <svg
      aria-hidden="true"
      className="h-9 w-9 shrink-0 text-accent"
      fill="none"
      viewBox="0 0 36 36"
    >
      <path
        d="M18 2.5 32 10.5v15L18 33.5 4 25.5v-15z"
        stroke="currentColor"
        strokeOpacity="0.5"
        strokeWidth="1.1"
      />
      <path
        d="M18 8.5 26.5 13v10L18 27.5 9.5 23V13z"
        stroke="currentColor"
        strokeOpacity="0.28"
        strokeWidth="0.9"
      />
      <path d="M18 2.5v6M32 10.5l-5.5 2.5M32 25.5l-5.5-2.5M18 33.5v-6M4 25.5l5.5-2.5M4 10.5l5.5 2.5" stroke="currentColor" strokeOpacity="0.65" strokeWidth="0.9" />
      <circle cx="18" cy="18" fill="currentColor" r="2.1" />
    </svg>
  );
}

/** Workspace-authoritative and legacy paths share one active-state rule. */
function isActiveHref(pathname: string, href: string): boolean {
  const path = href.split("?")[0] ?? href;
  if (pathname === path) return true;
  if (path !== "/" && pathname.startsWith(`${path}/`)) return true;
  // Legacy session-default routes highlight their Workspace-authoritative
  // counterpart (for example /projects and /w/:id/projects).
  if (path.startsWith("/w/")) {
    const segments = path.split("/");
    const suffix = segments.slice(3).join("/");
    if (suffix.length > 0) {
      return pathname === `/${suffix}` || pathname.startsWith(`/${suffix}/`);
    }
  }
  return false;
}
