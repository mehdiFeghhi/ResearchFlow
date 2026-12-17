"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import type {
  GalaxyPaperDto,
  GalaxySearchResponseDto,
  GalaxySearchResultDto,
  GalaxySearchScope
} from "@/lib/galaxy/dto";
import { providerDisplayName, providerErrorLabel } from "@/lib/galaxy/ui";

type PanelScope = GalaxySearchScope | "graph";

export function GalaxySearchPanel({
  workspaceId,
  graphNodes,
  onFocusPaper,
  onSelectGraphNode
}: {
  workspaceId: string;
  graphNodes: readonly GalaxyPaperDto[];
  onFocusPaper: (paperId: string) => void;
  onSelectGraphNode: (paperId: string) => void;
}) {
  const t = useTranslations("galaxy");
  const [scope, setScope] = useState<PanelScope>("graph");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GalaxySearchResultDto[]>([]);
  const [providerErrors, setProviderErrors] = useState<Array<{ provider: string; code: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [resolvingKey, setResolvingKey] = useState<string | null>(null);

  const trimmed = query.trim();
  const graphResults = useMemo(() => {
    if (scope !== "graph" || trimmed.length < 1) return [];
    const needle = trimmed.toLowerCase();
    return graphNodes.filter((node) => {
      const haystack = [
        node.title,
        ...node.authors,
        node.doi ?? "",
        node.arxivId ?? "",
        ...node.topics,
        node.venue ?? ""
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [graphNodes, scope, trimmed]);

  const scopeHint =
    scope === "graph"
      ? t("searchScopeHintGraph")
      : scope === "library"
        ? t("searchScopeHintLibrary")
        : t("searchScopeHintScholarly");

  async function submitSearch(nextQuery = query, nextScope = scope) {
    const q = nextQuery.trim();
    if (nextScope === "graph") return;
    if (q.length < 2) return;
    setLoading(true);
    setError(false);
    setProviderErrors([]);
    try {
      const response = await fetch(`/api/w/${encodeURIComponent(workspaceId)}/galaxy/search`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ query: q, scope: nextScope, limit: 12 })
      });
      if (!response.ok) throw new Error("search failed");
      const payload = (await response.json()) as GalaxySearchResponseDto;
      setResults([...payload.results]);
      setProviderErrors([...payload.providerErrors]);
    } catch {
      setResults([]);
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  async function selectResult(result: GalaxySearchResultDto) {
    if (result.paperId) {
      onFocusPaper(result.paperId);
      return;
    }
    const key = `${result.provider}:${result.externalId}`;
    setResolvingKey(key);
    setError(false);
    try {
      const response = await fetch(`/api/w/${encodeURIComponent(workspaceId)}/galaxy/resolve`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ provider: result.provider, externalId: result.externalId })
      });
      const payload = (await response.json().catch(() => null)) as
        | { paperId?: string; error?: string; code?: string }
        | null;
      if (!response.ok || !payload?.paperId) throw new Error(payload?.code ?? "resolve failed");
      onFocusPaper(payload.paperId);
    } catch {
      setError(true);
    } finally {
      setResolvingKey(null);
    }
  }

  const displayedResults = scope === "graph" ? null : results;

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="galaxy-search-panel">
      <div className="border-b border-gold/20 p-3">
        <div aria-label={t("searchOpen")} className="flex gap-1 rounded-md border border-border/60 bg-surface/60 p-1" role="tablist">
          {(["graph", "library", "scholarly"] as const).map((item) => (
            <button
              aria-selected={scope === item}
              className={`flex-1 rounded px-1.5 py-1.5 text-[11px] font-medium transition-colors ${
                scope === item ? "bg-accent/12 text-accent" : "text-muted hover:bg-raised/50 hover:text-ink"
              }`}
              data-testid={`galaxy-search-scope-${item}`}
              key={item}
              onClick={() => {
                setScope(item);
                setResults([]);
                setError(false);
                setProviderErrors([]);
              }}
              role="tab"
              type="button"
            >
              {item === "graph"
                ? t("searchScopeGraph")
                : item === "library"
                  ? t("searchScopeLibrary")
                  : t("searchScopeScholarly")}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-[11px] leading-relaxed text-muted/80">{scopeHint}</p>
        <form
          className="mt-2 flex gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            void submitSearch();
          }}
        >
          <input
            aria-label={t("searchOpen")}
            className="h-9 min-w-0 flex-1 rounded-md border border-border/70 bg-surface/70 px-2 text-xs text-ink placeholder:text-muted/60 focus:border-accent/50"
            data-testid="galaxy-search-input"
            id="galaxy-search-input"
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("searchPlaceholder")}
            type="search"
            value={query}
          />
          {scope !== "graph" ? (
            <button
              className="h-9 shrink-0 rounded-md bg-accent px-3 text-[11px] font-semibold text-accent-contrast disabled:opacity-50"
              data-testid="galaxy-search-submit"
              disabled={loading || trimmed.length < 2}
              type="submit"
            >
              {loading ? t("searchLoading") : t("searchSubmit")}
            </button>
          ) : null}
        </form>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {scope === "graph" ? (
          trimmed.length === 0 ? (
            <p className="px-2 py-3 text-xs text-muted">{t("searchScopeHintGraph")}</p>
          ) : graphResults.length === 0 ? (
            <p className="px-2 py-3 text-xs text-muted">{t("searchGraphEmpty")}</p>
          ) : (
            <ul className="space-y-1">
              {graphResults.map((node) => (
                <li key={node.id}>
                  <button
                    className="w-full rounded-md border border-transparent px-2 py-1.5 text-start hover:border-border/70 hover:bg-raised/50"
                    data-testid={`galaxy-graph-result-${node.id}`}
                    onClick={() => onSelectGraphNode(node.id)}
                    type="button"
                  >
                    <span className="rf-galaxy-serif line-clamp-2 text-xs font-medium text-ink">{node.title}</span>
                    <span className="mt-0.5 block truncate text-[11px] text-muted">
                      {node.year ?? t("yearUnknown")}
                      {node.venue ? ` · ${node.venue}` : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : query.trim().length > 0 && query.trim().length < 2 ? (
          <p className="px-2 py-3 text-xs text-muted">{t("searchMinChars")}</p>
        ) : error ? (
          <p className="px-2 py-3 text-[11px] text-danger" role="alert">
            {t("searchError")}
          </p>
        ) : loading ? (
          <p className="px-2 py-3 text-[11px] text-muted" role="status">
            {t("searchLoading")}
          </p>
        ) : displayedResults && displayedResults.length === 0 && trimmed.length >= 2 ? (
          <p className="px-2 py-3 text-xs text-muted">{t("searchNoResults")}</p>
        ) : (
          <>
            {providerErrors.length > 0 ? (
              <div className="mb-2 rounded-md border border-warning-border bg-warning-surface px-2 py-1.5 text-[11px] text-warning">
                <p>{t("searchProviderErrors")}</p>
                <ul className="mt-1 space-y-0.5">
                  {providerErrors.map((err, index) => (
                    <li key={`${err.provider}-${index}`}>
                      {t("searchProviderUnavailable", {
                        provider: providerDisplayName(t, err.provider),
                        code: providerErrorLabel(t, err.code)
                      })}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {displayedResults && displayedResults.length > 0 ? (
              <div>
                <p className="rf-galaxy-eyebrow px-1 pb-1 text-[11px] font-semibold uppercase tracking-[0.14em]">
                  {t("searchResultsHeading")}
                </p>
                <ul className="space-y-1">
                  {displayedResults.map((result) => {
                    const key = `${result.provider}:${result.externalId}`;
                    return (
                      <li key={key}>
                        <button
                          className="w-full rounded-md border border-border/50 bg-surface/40 px-2 py-2 text-start transition-colors hover:border-accent/40 hover:bg-raised/60 disabled:opacity-60"
                          data-testid={`galaxy-search-result-${result.provider}-${result.externalId}`}
                          disabled={resolvingKey === key}
                          onClick={() => void selectResult(result)}
                          type="button"
                        >
                          <span className="rf-galaxy-serif line-clamp-2 text-xs font-medium leading-snug text-ink">
                            {result.title}
                          </span>
                          <span className="mt-0.5 block truncate text-[11px] text-muted">
                            {result.authors.length > 0
                              ? t("authorsMore", {
                                  first: result.authors[0] ?? "",
                                  count: Math.max(result.authors.length - 1, 0)
                                })
                              : t("inspectNone")}
                            {result.year ? ` · ${result.year}` : ""}
                          </span>
                          {result.venue ? (
                            <span className="mt-0.5 block truncate text-[11px] text-muted/80">
                              {result.venue}
                            </span>
                          ) : null}
                          <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="rounded border border-border/70 px-1.5 py-0.5 text-muted">
                              {providerDisplayName(t, result.provider)}
                            </span>
                            {result.isInLibrary ? (
                              <span className="rounded bg-accent/10 px-1.5 py-0.5 text-accent">
                                {t("searchInLibrary")}
                              </span>
                            ) : (
                              <span className="rounded bg-surface px-1.5 py-0.5 text-muted">
                                {t("externalBadge")}
                              </span>
                            )}
                            {resolvingKey === key ? (
                              <span className="text-muted">{t("searchLoading")}</span>
                            ) : null}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
