"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "@/components/toast";

type WorkspaceItem = { id: string; name: string; role: string; status: string };

/**
 * P1/D-09: explicit workspace selection and switching. The server re-validates
 * membership on every switch; this component only displays what the API returns.
 */
export function WorkspaceSwitcher({ current }: { current: { id: string; name: string } }) {
  const t = useTranslations("workspaceSwitcher");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const [workspaces, setWorkspaces] = useState<WorkspaceItem[]>([]);
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void fetch("/api/workspaces")
      .then((response) => (response.ok ? response.json() : { workspaces: [] }))
      .then((data: { workspaces?: WorkspaceItem[] }) => {
        if (!cancelled) setWorkspaces(data.workspaces ?? []);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const switchTo = async (workspaceId: string) => {
    if (workspaceId === current.id) {
      setOpen(false);
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/workspaces/switch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ workspaceId })
      });
      if (!response.ok) {
        throw new Error("switch failed");
      }
      setOpen(false);
      // Workspace-authoritative pages carry the Workspace in the URL. A plain
      // refresh would re-resolve the old route id, so switch the route segment
      // instead. Session-default pages keep the existing refresh behavior.
      if (pathname.startsWith("/w/")) {
        const segments = pathname.split("/");
        if (segments[1] === "w" && segments[2]) {
          segments[2] = workspaceId;
          const query = searchParams.toString();
          router.push(`${segments.join("/")}${query ? `?${query}` : ""}`);
          return;
        }
      }
      router.refresh();
    } catch {
      toast.error(t("failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative" ref={root}>
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((value) => !value)}
        disabled={busy}
        className="flex w-full max-w-full items-center justify-between gap-1.5 rounded-md border border-border px-2.5 py-1.5 transition-colors duration-150 hover:bg-surface disabled:opacity-60"
        title={`${t("label")}: ${current.name}`}
      >
        <span className="truncate font-medium" dir="auto">{busy ? t("switching") : current.name}</span>
        <span aria-hidden="true" className="text-muted">▾</span>
      </button>
      {open && (
        <div
          role="menu"
          className="absolute start-0 z-40 mt-2 w-64 rounded border border-border bg-white p-1.5 shadow-overlay"
        >
          <p className="px-2 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted">{t("label")}</p>
          {workspaces
            .filter((workspace) => workspace.status === "ACTIVE")
            .map((workspace) => (
              <button
                key={workspace.id}
                type="button"
                role="menuitem"
                onClick={() => void switchTo(workspace.id)}
                className={`flex w-full items-center justify-between rounded px-2 py-2 text-start text-sm transition-colors duration-150 hover:bg-surface ${
                  workspace.id === current.id ? "font-semibold text-accent" : ""
                }`}
              >
                <span className="truncate" dir="auto">{workspace.name}</span>
                <span className="ms-2 text-xs text-muted">{workspace.role}</span>
              </button>
            ))}
          <div className="my-1 border-t border-border" />
          <Link
            href="/workspaces/new"
            role="menuitem"
            className="block rounded px-2 py-2 text-sm transition-colors duration-150 hover:bg-surface"
            onClick={() => setOpen(false)}
          >
            + {t("create")}
          </Link>
          <Link
            href={`/w/${current.id}/settings`}
            role="menuitem"
            className="block rounded px-2 py-2 text-sm transition-colors duration-150 hover:bg-surface"
            onClick={() => setOpen(false)}
          >
            {t("manage")}
          </Link>
        </div>
      )}
    </div>
  );
}
