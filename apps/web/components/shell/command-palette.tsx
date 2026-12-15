"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";
import { ShellIcon, type ShellIconName } from "@/components/shell/icons";
import { useInspector } from "@/components/shell/inspector";
import type { CommandResponse, CommandResult, InspectorType } from "@/lib/experience-types";

export type CommandQuickItem = {
  href: string;
  label: string;
  icon: ShellIconName;
  hint?: string;
};

const TYPE_ICON: Record<CommandResult["type"], ShellIconName> = {
  PAPER: "library",
  TASK: "tasks",
  PROJECT: "projects",
  REPORT: "reports",
  FINDING: "spark",
  TOPIC: "topics",
  AGENT_RUN: "agent",
  WEBSITE: "external"
};

/**
 * Global Workstation command surface.
 *
 * Navigation and resource search are real: the query goes to the
 * authorization-scoped command endpoint. Quick actions are static routes that
 * already exist in the canonical information architecture.
 */
export function CommandPalette({
  workspaceId,
  quickItems,
  open,
  onClose
}: {
  workspaceId: string;
  quickItems: CommandQuickItem[];
  open: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("shell");
  const tType = useTranslations("journeyEntityType");
  const router = useRouter();
  const { openInspector } = useInspector();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CommandResult[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const navigable = useMemo(() => {
    if (query.trim().length < 2) {
      return quickItems.map((item, index) => ({
        key: `quick-${item.href}-${index}`,
        kind: "quick" as const,
        item
      }));
    }
    return results.map((result) => ({
      key: `${result.type}-${result.id}`,
      kind: "result" as const,
      item: result
    }));
  }, [query, quickItems, results]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    setQuery("");
    setResults([]);
    setStatus("idle");
    setActiveIndex(0);
    inputRef.current?.focus();
    return () => previous?.focus?.();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, results.length]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setStatus("idle");
      setResults([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setStatus("loading");
      void fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/command?q=${encodeURIComponent(trimmed)}`,
        { signal: controller.signal, headers: { accept: "application/json" } }
      )
        .then(async (response) => {
          if (!response.ok) throw new Error("command failed");
          return (await response.json()) as CommandResponse;
        })
        .then((data) => {
          setResults(data.results);
          setStatus("ready");
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === "AbortError") return;
          setStatus("error");
        });
    }, 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, query, workspaceId]);

  const choose = useCallback(
    (index: number, inspect: boolean) => {
      const entry = navigable[index];
      if (!entry) return;
      if (entry.kind === "quick") {
        router.push(entry.item.href);
        onClose();
        return;
      }
      if (inspect && entry.item.type !== "TOPIC") {
        openInspector(entry.item.type as InspectorType, entry.item.entityId ?? entry.item.id);
        onClose();
        return;
      }
      router.push(entry.item.href);
      onClose();
    },
    [navigable, onClose, openInspector, router]
  );

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60]" role="presentation">
      <button
        aria-hidden="true"
        className="absolute inset-0 bg-canvas/75 backdrop-blur-sm"
        onClick={onClose}
        tabIndex={-1}
        type="button"
      />
      <div
        aria-label={t("commandTitle")}
        aria-modal="true"
        className="rf-glass absolute inset-x-3 top-[8vh] mx-auto flex max-h-[78vh] max-w-2xl flex-col overflow-hidden rounded-xl sm:inset-x-6"
        role="dialog"
      >
        <div className="flex items-center gap-3 border-b border-border/70 px-4">
          <ShellIcon className="shrink-0 text-accent" name="search" size={19} />
          <input
            aria-autocomplete="list"
            aria-controls={listId}
            aria-expanded={navigable.length > 0}
            aria-label={t("commandSearchLabel")}
            className="h-14 min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-muted"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setActiveIndex((index) => Math.min(index + 1, Math.max(navigable.length - 1, 0)));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setActiveIndex((index) => Math.max(index - 1, 0));
              } else if (event.key === "Enter") {
                event.preventDefault();
                choose(activeIndex, event.altKey);
              }
            }}
            placeholder={t("commandPlaceholder")}
            ref={inputRef}
            role="combobox"
            value={query}
          />
          <kbd className="hidden shrink-0 rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] font-medium text-muted sm:inline">
            ESC
          </kbd>
          <button
            aria-label={t("commandClose")}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted hover:bg-raised hover:text-ink sm:hidden"
            onClick={onClose}
            type="button"
          >
            <ShellIcon name="close" size={16} />
          </button>
        </div>

        <div className="rf-scroll min-h-0 flex-1 overflow-y-auto p-2" id={listId} role="listbox">
          {query.trim().length < 2 ? (
            <Section title={t("commandQuick")}>
              {quickItems.map((item, index) => {
                const active = index === activeIndex;
                return (
                  <button
                    aria-selected={active}
                    className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-start text-sm transition-colors ${
                      active ? "bg-raised text-ink" : "text-muted hover:bg-raised/70 hover:text-ink"
                    }`}
                    key={`${item.href}-${index}`}
                    onClick={() => choose(index, false)}
                    onMouseEnter={() => setActiveIndex(index)}
                    role="option"
                    type="button"
                  >
                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border/70 bg-surface text-muted">
                      <ShellIcon name={item.icon} size={16} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{item.label}</span>
                      {item.hint ? (
                        <span className="block truncate text-xs text-muted">{item.hint}</span>
                      ) : null}
                    </span>
                    <ShellIcon className="shrink-0 text-muted" name="arrow" size={14} />
                  </button>
                );
              })}
            </Section>
          ) : null}

          {query.trim().length >= 2 ? (
            <>
              {status === "loading" ? (
                <p aria-live="polite" className="px-3 py-6 text-sm text-muted">
                  {t("commandSearching")}
                </p>
              ) : null}
              {status === "error" ? (
                <p className="px-3 py-6 text-sm text-danger" role="alert">
                  {t("commandError")}
                </p>
              ) : null}
              {status === "ready" && results.length === 0 ? (
                <p className="px-3 py-6 text-sm text-muted">{t("commandEmpty")}</p>
              ) : null}
              {status === "ready" && results.length > 0 ? (
                <Section title={t("commandResults")}>
                  {results.map((result, index) => {
                    const active = index === activeIndex;
                    return (
                      <div
                        className={`flex items-center gap-1 rounded-md transition-colors ${
                          active ? "bg-raised" : "hover:bg-raised/70"
                        }`}
                        key={`${result.type}-${result.id}`}
                      >
                        <button
                          aria-selected={active}
                          className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-start text-sm text-ink"
                          onClick={() => choose(index, false)}
                          onMouseEnter={() => setActiveIndex(index)}
                          role="option"
                          type="button"
                        >
                          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border/70 bg-surface text-lapis">
                            <ShellIcon name={TYPE_ICON[result.type]} size={16} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">{result.title}</span>
                            <span className="block truncate text-xs text-muted">
                              {result.subtitle ??
                                (result.type in TYPE_ICON
                                  ? tType(result.type as Exclude<CommandResult["type"], "AGENT_RUN">)
                                  : result.type)}
                            </span>
                          </span>
                        </button>
                        {result.type !== "TOPIC" ? (
                          <button
                            aria-label={t("openInspector")}
                            className="me-1.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-muted transition-colors hover:bg-surface hover:text-accent"
                            onClick={() => choose(index, true)}
                            title={t("openInspector")}
                            type="button"
                          >
                            <ShellIcon name="inspect" size={15} />
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </Section>
              ) : null}
            </>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 px-4 py-2.5 text-[11px] text-muted">
          <span>{t("commandInspectHint")}</span>
          <span className="rf-tabular">
            {query.trim().length < 2 ? t("commandTypeToSearch") : `${results.length}`}
          </span>
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <p className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">
        {title}
      </p>
      <div className="space-y-0.5">{children}</div>
    </section>
  );
}
