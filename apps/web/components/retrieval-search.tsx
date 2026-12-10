"use client";

import Link from "next/link";
import { useCallback, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { toast } from "@/components/toast";
import { paperSourceHref } from "@/lib/retrieval-source-link";

/**
 * M6 — Workspace retrieval UI.
 *
 * This component is a thin client over the existing canonical retrieval
 * contract (`POST /api/w/{workspaceId}/retrieval/v2`, schema version 2). It
 * never re-ranks, never invents citations and never reads Qdrant directly:
 * every rendered field comes from the revalidated PostgreSQL-backed response.
 *
 * Actions:
 *   - Open the canonical source at the cited page (page-level navigation).
 *   - Save an evidence note into the existing Discussion activity, anchored to
 *     the canonical page and quoted excerpt. Annotations are not auto-created
 *     because the canonical chunk bbox is page-wide for the unpdf fallback and
 *     uses a different coordinate system than the PDF highlighter; fabricating
 *     a highlight would violate the M4 geometry contract.
 */

type RetrievalScope = "workspace" | "project" | "paper";

type Citation = {
  locator: {
    pageNumber: number;
    endPage: number;
    pageRange: { from: number; to: number };
  };
  section: { path: string | null };
};

type ResultItem = {
  chunkId: string;
  paper: { id: string; title: string };
  pageNumber: number;
  endPage: number;
  sectionPath: string | null;
  blockKind: string;
  text: string;
  textTruncated: boolean;
  retrieval: "lexical" | "dense" | "both";
  citation: Citation;
};

type Pagination = {
  limit: number;
  hasMore: boolean;
  nextCursor: string | null;
  window: { truncated: boolean };
};

type Degradation = { code: string; retriever: string };

type Coverage = {
  scope: { authorizedPapers: number; complete: boolean };
  dense: { eligibleDocuments: number; coveredDocuments: number; status: string };
};

type SearchResponse = {
  scope: { kind: RetrievalScope; id: string | null };
  query: string;
  retrieval: {
    mode: "hybrid" | "lexical" | "dense";
    degraded: Degradation[];
    coverage: Coverage;
  };
  pagination: Pagination;
  items: ResultItem[];
};

type ScopeOption = { id: string; label: string };

/** The exact request that produced the current result set (used for paging). */
type SearchRequest = { query: string; scope: RetrievalScope; target: string };

const PAGE_SIZE = 10;

function errorMessageKey(code: string | undefined): string {
  switch (code) {
    case "INVALID_QUERY":
      return "errorQuery";
    case "QUERY_TOO_LONG":
      return "errorQueryTooLong";
    case "INVALID_SCOPE":
      return "errorScope";
    case "INVALID_CURSOR":
      return "errorCursor";
    case "AUTHENTICATION_REQUIRED":
    case "WORKSPACE_NOT_FOUND":
      return "errorUnauthorized";
    case "PAPER_NOT_FOUND":
    case "PROJECT_NOT_FOUND":
      return "errorScopeUnavailable";
    case "RETRIEVAL_UNAVAILABLE":
    case "RETRIEVAL_TIMEOUT":
      return "errorUnavailable";
    default:
      return "errorGeneric";
  }
}

function pageLabel(item: ResultItem): string {
  const from = item.citation.locator.pageRange.from;
  const to = item.citation.locator.pageRange.to;
  return from === to ? String(from) : `${from}–${to}`;
}

export function RetrievalSearch({
  workspaceId,
  projects,
  papers
}: {
  workspaceId: string;
  projects: Array<{ id: string; name: string }>;
  papers: Array<{ id: string; title: string }>;
}) {
  const t = useTranslations("search");
  const queryId = useId();
  const scopeId = useId();
  const targetId = useId();

  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<RetrievalScope>("workspace");
  const [target, setTarget] = useState("");
  const [items, setItems] = useState<ResultItem[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [mode, setMode] = useState<SearchResponse["retrieval"]["mode"] | null>(null);
  const [degraded, setDegraded] = useState<Degradation[]>([]);
  const [coverage, setCoverage] = useState<Coverage | null>(null);
  const [searched, setSearched] = useState(false);
  const [lastRequest, setLastRequest] = useState<SearchRequest | null>(null);
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef<AbortController | null>(null);

  const projectOptions: ScopeOption[] = useMemo(
    () => projects.map((project) => ({ id: project.id, label: project.name })),
    [projects]
  );
  const paperOptions: ScopeOption[] = useMemo(
    () => papers.map((paper) => ({ id: paper.id, label: paper.title })),
    [papers]
  );

  const targetOptions = scope === "project" ? projectOptions : scope === "paper" ? paperOptions : [];
  const needsTarget = scope !== "workspace";

  const runSearch = useCallback(
    async (request: SearchRequest, cursor?: string) => {
      const trimmed = request.query.trim();
      if (trimmed.length === 0) {
        setError(t("errorEmpty"));
        return;
      }
      const requestNeedsTarget = request.scope !== "workspace";
      if (requestNeedsTarget && request.target.length === 0) {
        setError(t("errorTargetRequired"));
        return;
      }

      inFlight.current?.abort();
      const controller = new AbortController();
      inFlight.current = controller;
      setError(null);
      if (cursor) setLoadingMore(true);
      else setLoading(true);

      try {
        const response = await fetch(
          `/api/w/${encodeURIComponent(workspaceId)}/retrieval/v2`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              scope: request.scope,
              ...(requestNeedsTarget ? { scopeId: request.target } : {}),
              query: trimmed,
              limit: PAGE_SIZE,
              ...(cursor ? { cursor } : {})
            }),
            cache: "no-store",
            signal: controller.signal
          }
        );
        if (!response.ok) {
          const payload = (await response.json().catch(() => null)) as
            | { code?: string }
            | null;
          setError(t(errorMessageKey(payload?.code)));
          if (!cursor) {
            setItems([]);
            setPagination(null);
            setSearched(false);
          }
          return;
        }
        const data = (await response.json()) as SearchResponse;
        setItems((previous) => (cursor ? [...previous, ...data.items] : data.items));
        setPagination(data.pagination);
        setMode(data.retrieval.mode);
        setDegraded(data.retrieval.degraded);
        setCoverage(data.retrieval.coverage);
        setSearched(true);
        if (!cursor) {
          setLastRequest(request);
          setSubmittedQuery(data.query);
        }
      } catch (cause) {
        if ((cause as { name?: string }).name === "AbortError") return;
        setError(t("errorUnavailable"));
        if (!cursor) {
          setItems([]);
          setPagination(null);
          setSearched(false);
        }
      } finally {
        if (cursor) setLoadingMore(false);
        else setLoading(false);
      }
    },
    [t, workspaceId]
  );

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runSearch({ query, scope, target });
  }

  function changeScope(next: RetrievalScope) {
    setScope(next);
    setTarget("");
  }

  // The summary describes the request that produced the visible results, not
  // whatever the form currently shows.
  const submittedScope = lastRequest?.scope ?? "workspace";
  const submittedScopeLabel =
    submittedScope === "workspace"
      ? t("scopeWorkspace")
      : submittedScope === "project"
        ? t("scopeProject")
        : t("scopePaper");

  return (
    <div className="space-y-4">
      <form
        onSubmit={onSubmit}
        className="rounded border border-border bg-white p-4 shadow-card"
        aria-label={t("formLabel")}
      >
        <div className="flex flex-col gap-3">
          <div>
            <label htmlFor={queryId} className="mb-1 block text-xs font-medium text-muted">
              {t("queryLabel")}
            </label>
            <input
              id={queryId}
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("queryPlaceholder")}
              maxLength={2000}
              autoComplete="off"
              className="w-full rounded border border-control px-3 py-2 text-sm placeholder:text-muted focus:border-accent"
            />
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor={scopeId} className="mb-1 block text-xs font-medium text-muted">
                {t("scopeLabel")}
              </label>
              <select
                id={scopeId}
                value={scope}
                onChange={(event) => changeScope(event.target.value as RetrievalScope)}
                className="rounded border border-control bg-white px-2 py-2 text-sm focus:border-accent"
              >
                <option value="workspace">{t("scopeWorkspace")}</option>
                <option value="project" disabled={projectOptions.length === 0}>
                  {t("scopeProject")}
                </option>
                <option value="paper" disabled={paperOptions.length === 0}>
                  {t("scopePaper")}
                </option>
              </select>
            </div>

            {needsTarget ? (
              <div className="min-w-0 flex-1">
                <label htmlFor={targetId} className="mb-1 block text-xs font-medium text-muted">
                  {scope === "project" ? t("projectLabel") : t("paperLabel")}
                </label>
                <select
                  id={targetId}
                  value={target}
                  onChange={(event) => setTarget(event.target.value)}
                  className="w-full rounded border border-control bg-white px-2 py-2 text-sm focus:border-accent"
                >
                  <option value="">
                    {scope === "project" ? t("projectPlaceholder") : t("paperPlaceholder")}
                  </option>
                  {targetOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <button
              type="submit"
              disabled={loading || query.trim().length === 0 || (needsTarget && target.length === 0)}
              className="shrink-0 rounded border border-accent/40 bg-accent/5 px-4 py-2 text-sm font-medium text-accent transition-colors duration-150 hover:bg-accent/10 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? t("searching") : t("searchAction")}
            </button>
          </div>
        </div>
      </form>

      <div aria-live="polite" className="space-y-3">
        {error ? (
          <p
            role="alert"
            className="rounded border border-danger-border bg-danger-surface px-3 py-2 text-sm text-danger-deep"
            data-testid="search-error"
          >
            {error}
          </p>
        ) : null}

        {loading ? (
          <div className="space-y-2" aria-busy="true" data-testid="search-loading">
            <div className="h-20 rounded border border-border bg-shimmer" />
            <div className="h-20 rounded border border-border bg-shimmer" />
          </div>
        ) : null}

        {!loading && searched ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            <span data-testid="search-summary">
              {t("resultSummary", { query: submittedQuery, scope: submittedScopeLabel })}
            </span>
            {mode ? (
              <span className="rounded border border-border bg-surface px-1.5 py-0.5" data-testid="search-mode">
                {t(`mode_${mode}`)}
              </span>
            ) : null}
            {coverage && coverage.dense.status === "partial" ? (
              <span data-testid="coverage-partial">{t("coveragePartial")}</span>
            ) : null}
            {coverage && !coverage.scope.complete ? (
              <span data-testid="coverage-truncated">{t("coverageTruncated")}</span>
            ) : null}
            {degraded.some((entry) => entry.retriever === "dense") ? (
              <span data-testid="degraded-dense">{t("degradedDense")}</span>
            ) : null}
          </div>
        ) : null}

        {!loading && searched && items.length === 0 && !error ? (
          <div
            className="rounded border border-border bg-white p-6 text-sm text-muted"
            data-testid="search-empty"
          >
            <p className="font-medium text-ink">{t("emptyTitle")}</p>
            <p className="mt-1">{t("emptyBody")}</p>
          </div>
        ) : null}

        {!loading && items.length > 0 ? (
          <ol className="space-y-3" data-testid="search-results">
            {items.map((item) => (
              <ResultCard
                key={item.chunkId}
                item={item}
                workspaceId={workspaceId}
              />
            ))}
          </ol>
        ) : null}

        {!loading && pagination?.hasMore && pagination.nextCursor ? (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => {
                if (lastRequest && pagination.nextCursor) {
                  void runSearch(lastRequest, pagination.nextCursor);
                }
              }}
              disabled={loadingMore}
              className="rounded border border-border px-4 py-2 text-sm text-muted transition-colors duration-150 hover:border-accent hover:text-accent disabled:opacity-50"
              data-testid="search-load-more"
            >
              {loadingMore ? t("loadingMore") : t("loadMore")}
            </button>
          </div>
        ) : null}
        {!loading && pagination && !pagination.hasMore && pagination.window.truncated ? (
          <p className="text-xs text-muted" data-testid="window-truncated">
            {t("windowTruncated")}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function ResultCard({ item, workspaceId }: { item: ResultItem; workspaceId: string }) {
  const t = useTranslations("search");
  const noteId = useId();
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);

  const sourceHref = paperSourceHref(item.paper.id, item.citation.locator.pageNumber);

  async function saveEvidence(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = note.trim();
    if (body.length === 0 || saving) return;
    setSaving(true);
    setNoteError(null);
    try {
      const response = await fetch(`/api/papers/${encodeURIComponent(item.paper.id)}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          body,
          pageNumber: item.citation.locator.pageNumber,
          quotedText: item.text.slice(0, 4000)
        }),
        cache: "no-store"
      });
      if (!response.ok) {
        setNoteError(t("evidenceSaveFailed"));
        return;
      }
      setSaved(true);
      setNoteOpen(false);
      setNote("");
      toast.success(t("evidenceSaved"));
    } catch {
      setNoteError(t("evidenceSaveFailed"));
    } finally {
      setSaving(false);
    }
  }

  async function copyReference() {
    const reference = `${item.paper.title} — ${t("pageShort", { page: pageLabel(item) })}`;
    try {
      await navigator.clipboard.writeText(reference);
      toast.success(t("referenceCopied"));
    } catch {
      toast.error(t("referenceCopyFailed"));
    }
  }

  return (
    <li
      className="rounded border border-border bg-white p-4 shadow-card"
      data-testid="search-result"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Link
            href={sourceHref}
            className="font-medium text-ink underline-offset-2 hover:text-accent hover:underline"
            data-testid="result-paper-link"
          >
            {item.paper.title}
          </Link>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
            <span className="rounded border border-border bg-surface px-1.5 py-0.5" data-testid="result-page">
              {t("pageShort", { page: pageLabel(item) })}
            </span>
            {item.sectionPath ? (
              <span className="truncate" data-testid="result-section">
                {item.sectionPath}
              </span>
            ) : null}
            <span className="rounded border border-border bg-surface px-1.5 py-0.5">
              {t(`channel_${item.retrieval}`)}
            </span>
            <span className="uppercase tracking-wide">{item.blockKind.toLowerCase()}</span>
          </div>
        </div>
      </div>

      <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-ink" data-testid="result-text">
        {item.text}
        {item.textTruncated ? <span className="text-muted"> …</span> : null}
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        <Link
          href={sourceHref}
          className="rounded border border-accent/40 px-2.5 py-1 font-medium text-accent transition-colors duration-150 hover:bg-accent/10"
          data-testid="result-open-source"
        >
          {t("openSource")}
        </Link>
        <button
          type="button"
          onClick={() => void copyReference()}
          className="rounded border border-border px-2.5 py-1 text-muted transition-colors duration-150 hover:border-accent hover:text-accent"
          data-testid="result-copy-reference"
        >
          {t("copyReference")}
        </button>
        <button
          type="button"
          onClick={() => {
            setNoteOpen((open) => !open);
            setNoteError(null);
          }}
          aria-expanded={noteOpen}
          aria-controls={noteId}
          className="rounded border border-border px-2.5 py-1 text-muted transition-colors duration-150 hover:border-accent hover:text-accent"
          data-testid="result-save-evidence"
        >
          {saved ? t("evidenceSavedShort") : t("saveEvidence")}
        </button>
        {saved ? (
          <Link
            href={`${sourceHref}&tab=comments`}
            className="text-accent underline-offset-2 hover:underline"
            data-testid="result-evidence-link"
          >
            {t("viewDiscussion")}
          </Link>
        ) : null}
      </div>

      {noteOpen ? (
        <form
          onSubmit={saveEvidence}
          id={noteId}
          className="mt-3 rounded border border-border bg-surface p-3"
          data-testid="evidence-form"
        >
          <label htmlFor={`${noteId}-body`} className="block text-xs font-medium text-muted">
            {t("evidenceNoteLabel")}
          </label>
          <textarea
            id={`${noteId}-body`}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={3}
            maxLength={5000}
            placeholder={t("evidenceNotePlaceholder")}
            className="mt-1 w-full rounded border border-control px-2 py-1.5 text-sm placeholder:text-muted focus:border-accent"
          />
          <div className="mt-2 flex items-center gap-2">
            <button
              type="submit"
              disabled={saving || note.trim().length === 0}
              className="rounded border border-accent/40 bg-accent/5 px-3 py-1 text-xs font-medium text-accent hover:bg-accent/10 disabled:opacity-50"
              data-testid="evidence-save"
            >
              {saving ? t("evidenceSaving") : t("evidenceSaveAction")}
            </button>
            <button
              type="button"
              onClick={() => setNoteOpen(false)}
              className="rounded border border-border px-3 py-1 text-xs text-muted hover:bg-white"
            >
              {t("cancel")}
            </button>
            {noteError ? (
              <span className="text-xs text-danger" role="alert" data-testid="evidence-error">
                {noteError}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-[11px] text-muted">
            {t("evidenceAnchor", { page: pageLabel(item) })}
          </p>
        </form>
      ) : null}
    </li>
  );
}
