"use client";

import Link from "next/link";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";
import { useLocale, useTranslations } from "next-intl";
import { ShellIcon } from "@/components/shell/icons";
import type {
  InspectorField,
  InspectorResult,
  InspectorType
} from "@/lib/experience-types";

type InspectorSelection = { type: InspectorType; id: string };

type InspectorContextValue = {
  workspaceId: string;
  selection: InspectorSelection | null;
  isOpen: boolean;
  openInspector: (type: InspectorType, id: string) => void;
  closeInspector: () => void;
  toggleInspector: () => void;
};

const InspectorContext = createContext<InspectorContextValue | null>(null);

export function useInspector(): InspectorContextValue {
  const value = useContext(InspectorContext);
  if (!value) {
    throw new Error("useInspector must be used inside the Workstation shell");
  }
  return value;
}

/**
 * One inspector for the whole Workstation.
 *
 * Pages and the Journey open a canonical target by `(type, id)`; the panel
 * reads it from the authorization-scoped endpoint. There is deliberately no
 * page-specific inspector state.
 */
export function InspectorProvider({
  workspaceId,
  children
}: {
  workspaceId: string;
  children: ReactNode;
}) {
  const [selection, setSelection] = useState<InspectorSelection | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  const openInspector = useCallback((type: InspectorType, id: string) => {
    setSelection({ type, id });
    setIsOpen(true);
  }, []);

  const closeInspector = useCallback(() => setIsOpen(false), []);

  const toggleInspector = useCallback(() => {
    if (!selection) {
      setIsOpen(false);
      return;
    }
    setIsOpen((value) => !value);
  }, [selection]);

  const value = useMemo(
    () => ({ workspaceId, selection, isOpen, openInspector, closeInspector, toggleInspector }),
    [workspaceId, selection, isOpen, openInspector, closeInspector, toggleInspector]
  );

  return (
    <InspectorContext.Provider value={value}>
      {children}
      <InspectorPanel />
    </InspectorContext.Provider>
  );
}

export function InspectButton({
  type,
  id,
  label,
  className,
  children
}: {
  type: InspectorType;
  id: string;
  label?: string;
  className?: string;
  children?: ReactNode;
}) {
  const { openInspector } = useInspector();
  const t = useTranslations("shell");
  return (
    <button
      aria-label={label ?? t("openInspector")}
      className={
        className ??
        "inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-muted transition-colors hover:border-accent/50 hover:text-accent"
      }
      onClick={() => openInspector(type, id)}
      type="button"
    >
      {children ?? <ShellIcon name="inspect" size={14} />}
      {label ? <span>{label}</span> : null}
    </button>
  );
}

export function InspectorToggle({ className }: { className?: string }) {
  const { toggleInspector, selection } = useInspector();
  const t = useTranslations("shell");
  return (
    <button
      aria-label={t("toggleInspector")}
      className={
        className ??
        "relative inline-flex h-9 w-9 items-center justify-center rounded-md border border-transparent text-muted transition-colors hover:border-border hover:bg-raised hover:text-ink"
      }
      disabled={!selection}
      onClick={toggleInspector}
      title={t("toggleInspector")}
      type="button"
    >
      <ShellIcon name="inspect" size={17} />
      {selection ? (
        <span
          aria-hidden="true"
          className="absolute end-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-accent shadow-[0_0_8px_rgb(var(--rf-accent)/0.65)]"
        />
      ) : null}
    </button>
  );
}

function InspectorPanel() {
  const { workspaceId, selection, isOpen, closeInspector, openInspector } = useInspector();
  const t = useTranslations("shell");
  const tInspector = useTranslations("inspector");
  const tEyebrow = useTranslations("inspectorEyebrow");
  const tField = useTranslations("inspectorField");
  const tRelation = useTranslations("inspectorRelation");
  const locale = useLocale();
  const [result, setResult] = useState<InspectorResult | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [retryKey, setRetryKey] = useState(0);
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeInspector();
    };
    document.addEventListener("keydown", onKeyDown);
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      previous?.focus?.();
    };
  }, [closeInspector, isOpen]);

  useEffect(() => {
    if (!isOpen || !selection) {
      setStatus("idle");
      return;
    }
    const controller = new AbortController();
    setStatus("loading");
    setResult(null);
    const params = new URLSearchParams({ type: selection.type, id: selection.id });
    void fetch(
      `/api/w/${encodeURIComponent(workspaceId)}/inspect?${params.toString()}`,
      { signal: controller.signal, headers: { accept: "application/json" } }
    )
      .then(async (response) => {
        if (!response.ok) throw new Error("inspect failed");
        return (await response.json()) as InspectorResult;
      })
      .then((data) => {
        setResult(data);
        setStatus("ready");
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setStatus("error");
      });
    return () => controller.abort();
  }, [isOpen, retryKey, selection, workspaceId]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50" role="presentation">
      <button
        aria-hidden="true"
        className="absolute inset-0 bg-canvas/70 backdrop-blur-[2px]"
        onClick={closeInspector}
        tabIndex={-1}
        type="button"
      />
      <aside
        aria-label={t("inspector")}
        aria-modal="true"
        className="rf-glass absolute inset-y-0 end-0 flex w-full max-w-[420px] flex-col border-s border-border/70"
        ref={panelRef}
        role="dialog"
      >
        <header className="flex items-start justify-between gap-4 border-b border-border/70 px-5 py-4">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-accent">
              {t("inspector")}
            </p>
            <p className="mt-1 text-xs text-muted">{t("canonicalRecord")}</p>
          </div>
          <button
            aria-label={t("closeInspector")}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-raised hover:text-ink"
            onClick={closeInspector}
            ref={closeRef}
            type="button"
          >
            <ShellIcon name="close" size={17} />
          </button>
        </header>

        <div className="rf-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {status === "loading" ? <InspectorSkeleton /> : null}
          {status === "error" ? (
            <div className="rounded-lg border border-danger-border bg-danger-surface p-4">
              <p className="text-sm text-danger">{t("inspectorError")}</p>
              <button
                className="mt-3 rounded-md border border-danger-border px-3 py-1.5 text-xs font-medium text-danger transition-colors hover:bg-danger/10"
                onClick={() => setRetryKey((value) => value + 1)}
                type="button"
              >
                {t("inspectorRetry")}
              </button>
            </div>
          ) : null}
          {status === "idle" || !selection ? (
            <div className="rounded-lg border border-dashed border-border p-5">
              <ShellIcon className="text-muted" name="inspect" size={22} />
              <p className="mt-3 text-sm leading-relaxed text-muted">{t("inspectorEmpty")}</p>
            </div>
          ) : null}
          {status === "ready" && result ? (
            <InspectorBody
              locale={locale}
              onOpenNested={openInspector}
              result={result}
              tEyebrow={tEyebrow}
              tField={tField}
              tInspector={tInspector}
              tRelation={tRelation}
            />
          ) : null}
        </div>
      </aside>
    </div>
  );
}

function InspectorSkeleton() {
  const t = useTranslations("shell");
  return (
    <div aria-live="polite" className="space-y-4">
      <p className="text-xs text-muted">{t("inspectorLoading")}</p>
      <div className="skeleton h-4 w-24" />
      <div className="skeleton h-6 w-4/5" />
      <div className="skeleton h-3 w-2/3" />
      <div className="mt-6 space-y-2">
        {Array.from({ length: 6 }).map((_, index) => (
          <div className="skeleton h-9 w-full" key={index} />
        ))}
      </div>
    </div>
  );
}

function InspectorBody({
  result,
  locale,
  tInspector,
  tEyebrow,
  tField,
  tRelation,
  onOpenNested
}: {
  result: InspectorResult;
  locale: string;
  tInspector: ReturnType<typeof useTranslations>;
  tEyebrow: ReturnType<typeof useTranslations>;
  tField: ReturnType<typeof useTranslations>;
  tRelation: ReturnType<typeof useTranslations>;
  onOpenNested: (type: InspectorType, id: string) => void;
}) {
  return (
    <div>
      <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-lapis">
        {tEyebrow(result.eyebrow)}
      </p>
      <h2 className="mt-1.5 text-lg font-semibold leading-snug tracking-tight text-ink">
        {result.title}
      </h2>
      {result.subtitle ? (
        <p className="mt-1 break-words text-xs text-muted">{result.subtitle}</p>
      ) : null}
      {result.description ? (
        <p className="rf-prose mt-3 line-clamp-6 text-sm">{result.description}</p>
      ) : null}

      <dl className="mt-5 divide-y divide-border/60 rounded-lg border border-border/60 bg-surface/50">
        {result.fields.map((field) => (
          <div className="flex items-start gap-3 px-3 py-2.5" key={`${field.key}-${String(field.value)}`}>
            <dt className="w-28 shrink-0 text-[11px] font-medium uppercase tracking-wide text-muted">
              {tField(field.key)}
            </dt>
            <dd
              className={`min-w-0 flex-1 break-words text-sm ${
                field.tone === "danger"
                  ? "text-danger"
                  : field.tone === "warning"
                    ? "text-warning"
                    : field.tone === "success"
                      ? "text-success"
                      : field.tone === "accent"
                        ? "text-accent"
                        : "text-ink"
              }`}
            >
              <FieldValue field={field} locale={locale} tInspector={tInspector} />
            </dd>
          </div>
        ))}
      </dl>

      {result.relations.length > 0 ? (
        <div className="mt-6 space-y-4">
          {result.relations.map((group) => (
            <section key={group.key}>
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
                  {tRelation(group.key)}
                </h3>
                <span className="rf-tabular text-[11px] text-muted">{group.total}</span>
              </div>
              <ul className="mt-2 space-y-1">
                {group.items.map((item, index) => {
                  const isNestedInspector =
                    item.type !== "TOPIC" &&
                    ["PAPER", "TASK", "PROJECT", "REPORT", "FINDING", "AGENT_RUN"].includes(item.type);
                  return (
                    <li key={`${item.type}-${item.id}-${index}`}>
                      <div className="flex items-center gap-1 rounded-md border border-transparent transition-colors hover:border-border/70 hover:bg-raised">
                        {isNestedInspector ? (
                          <button
                            className="min-w-0 flex-1 px-2.5 py-2 text-start"
                            onClick={() =>
                              onOpenNested(
                                item.type as InspectorType,
                                item.id
                              )
                            }
                            type="button"
                          >
                            <RelationLabel item={item} />
                          </button>
                        ) : (
                          <Link className="min-w-0 flex-1 px-2.5 py-2" href={item.href ?? "#"}>
                            <RelationLabel item={item} />
                          </Link>
                        )}
                        {item.href ? (
                          <Link
                            aria-label={tInspector("openRelated")}
                            className="me-1.5 inline-flex h-7 w-7 items-center justify-center rounded text-muted hover:text-accent"
                            href={item.href}
                          >
                            <ShellIcon name="arrow" size={14} />
                          </Link>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      ) : null}

      <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-border/60 pt-4">
        <Link
          className="inline-flex items-center gap-2 rounded-md bg-accent px-3 py-2 text-sm font-semibold text-accent-contrast transition-opacity hover:opacity-90"
          href={result.href}
        >
          {tInspector("openCanonical")}
          <ShellIcon name="external" size={14} />
        </Link>
        {result.updatedAt ? (
          <span className="text-[11px] text-muted">
            {tInspector("updatedAt", {
              value: new Intl.DateTimeFormat(locale, {
                dateStyle: "medium",
                timeStyle: "short"
              }).format(new Date(result.updatedAt))
            })}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function RelationLabel({
  item
}: {
  item: { title: string; meta?: string };
}) {
  return (
    <span className="block min-w-0">
      <span className="block truncate text-sm text-ink">{item.title}</span>
      {item.meta ? (
        <span className="mt-0.5 block truncate text-[11px] text-muted">{item.meta}</span>
      ) : null}
    </span>
  );
}

function FieldValue({
  field,
  locale,
  tInspector
}: {
  field: InspectorField;
  locale: string;
  tInspector: ReturnType<typeof useTranslations>;
}) {
  const tTaskStatus = useTranslations("researchTaskStatus");
  const tPriority = useTranslations("researchTaskPriority");
  const tOutputStatus = useTranslations("researchOutputStatus");
  const tVisibility = useTranslations("visibility");
  const tProvenance = useTranslations("researchFindingProvenance");
  const tClaimKind = useTranslations("researchClaimKind");
  const tRunStatus = useTranslations("agentRunStatus");
  const tProcessing = useTranslations("processing");

  if (field.value === null || field.value === "" || field.value === undefined) {
    return <span className="text-muted">{tInspector("emptyValue")}</span>;
  }

  switch (field.format) {
    case "date":
      return (
        <span className="rf-tabular">
          {new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(
            new Date(String(field.value))
          )}
        </span>
      );
    case "datetime":
      return (
        <span className="rf-tabular">
          {new Intl.DateTimeFormat(locale, {
            dateStyle: "medium",
            timeStyle: "short"
          }).format(new Date(String(field.value)))}
        </span>
      );
    case "number":
      return <span className="rf-tabular">{new Intl.NumberFormat(locale).format(Number(field.value))}</span>;
    case "percent":
      return (
        <span className="rf-tabular">
          {tInspector("percent", { value: Number(field.value) })}
        </span>
      );
    case "duration": {
      const seconds = Number(field.value);
      if (seconds < 3600) {
        return (
          <span className="rf-tabular">
            {tInspector("minutes", { count: Math.round(seconds / 60) })}
          </span>
        );
      }
      const hours = Math.floor(seconds / 3600);
      const minutes = Math.round((seconds % 3600) / 60);
      return (
        <span className="rf-tabular">
          {tInspector("hours", { count: hours })}
          {minutes > 0 ? ` ${tInspector("minutes", { count: minutes })}` : ""}
        </span>
      );
    }
    case "taskStatus":
      return <>{tTaskStatus(String(field.value))}</>;
    case "taskPriority":
      return <>{tPriority(String(field.value))}</>;
    case "outputStatus":
      return <>{tOutputStatus(String(field.value))}</>;
    case "visibility":
      return (
        <>
          {tVisibility(String(field.value) === "PERSONAL" ? "personal" : "workspace")}
        </>
      );
    case "provenance":
      return <>{tProvenance(String(field.value))}</>;
    case "claimKind":
      return <>{tClaimKind(String(field.value))}</>;
    case "agentRunStatus":
      return <>{tRunStatus(String(field.value))}</>;
    case "paperStatus": {
      const code = String(field.value).toLowerCase();
      const known = ["ready", "processing", "failed", "uploaded"];
      return <>{known.includes(code) ? tProcessing(`badge${code.toUpperCase()}`) : String(field.value)}</>;
    }
    default:
      if (field.href) {
        return (
          <Link className="text-accent underline underline-offset-2" href={field.href}>
            {String(field.value)}
          </Link>
        );
      }
      return (
        <span className={field.key === "doi" ? "break-all font-mono text-xs" : undefined}>
          {String(field.value)}
        </span>
      );
  }
}
