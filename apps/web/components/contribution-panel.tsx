"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  buildContributionsQuery,
  contributionKey,
  mergeContributionPages,
  mergeContributorOptions,
  mergePaperOptions,
  type ContributionFilters,
  type ContributionItem,
  type ContributionPage
} from "@/lib/contribution-ui";
import { ContributionCard } from "./contribution-card";
import { ContributionEmpty, ContributionError, ContributionLoading } from "./contribution-states";

type TopicOption = { id: string; name: string; archivedAt?: string | null };

/**
 * P3-T07 — contribution history over the T06 read model. All rows come from
 * `GET /api/w/[workspaceId]/contributions`; the workspace id is the route's
 * authoritative value, never a session default chosen by the client. Filters
 * map one-to-one to the API contract and are combined in a single fetch. No
 * total or `hasMore` is invented: `nextCursor` is the only "more" signal.
 *
 * P3-T07-2 workspace isolation: `WorkspaceSwitcher` changes Workspace with
 * `router.refresh()`, which updates props without unmounting mounted client
 * components. This outer component is state-free and keys the stateful panel by
 * `workspaceId`, so a Workspace transition tears down every filter, option and
 * request derived from the previous Workspace. Within one Workspace the key is
 * stable, so empty/reset fetches still retain known filter options.
 */
export function ContributionPanel({ workspaceId }: { workspaceId: string }) {
  return <WorkspaceContributionPanel key={workspaceId} workspaceId={workspaceId} />;
}

function WorkspaceContributionPanel({ workspaceId }: { workspaceId: string }) {
  const t = useTranslations("contributions");
  const [filters, setFilters] = useState<ContributionFilters>({});
  const [items, setItems] = useState<ContributionItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadingMore, setLoadingMore] = useState(false);
  const [topics, setTopics] = useState<TopicOption[]>([]);
  // P3-T07-2: choices are accumulated from successful pages, never rebuilt from
  // the transiently empty `items` during a reset fetch. A selected filter keeps
  // its option even when the new result set is still loading or is empty.
  const [paperOptions, setPaperOptions] = useState<Array<{ id: string; title: string }>>([]);
  const [contributorOptions, setContributorOptions] = useState<Array<{ id: string; name: string }>>([]);
  // A superseded request must never overwrite a newer filter's result.
  const requestId = useRef(0);

  const load = useCallback(
    async (nextFilters: ContributionFilters, nextCursor: string | null, mode: "reset" | "more") => {
      const id = ++requestId.current;
      if (mode === "reset") {
        setStatus("loading");
        setItems([]);
        setCursor(null);
      } else {
        setLoadingMore(true);
      }
      try {
        const response = await fetch(
          `/api/w/${encodeURIComponent(workspaceId)}/contributions${buildContributionsQuery(nextFilters, nextCursor)}`
        );
        if (id !== requestId.current) return;
        if (!response.ok) throw new Error("contributions load failed");
        const page = (await response.json()) as ContributionPage;
        if (id !== requestId.current) return;
        setItems((previous) =>
          mode === "reset" ? page.items : mergeContributionPages(previous, page.items)
        );
        setPaperOptions((previous) => mergePaperOptions(previous, page.items));
        setContributorOptions((previous) => mergeContributorOptions(previous, page.items));
        setCursor(page.nextCursor);
        setStatus("ready");
      } catch {
        if (id !== requestId.current) return;
        setStatus("error");
      } finally {
        if (id === requestId.current) setLoadingMore(false);
      }
    },
    [workspaceId]
  );

  useEffect(() => {
    void load(filters, null, "reset");
  }, [filters, load]);

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/w/${encodeURIComponent(workspaceId)}/topics`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("topics failed"))))
      .then((data: { topics?: TopicOption[] }) => {
        if (!cancelled) setTopics((data.topics ?? []).filter((topic) => !topic.archivedAt));
      })
      .catch(() => {
        // Topic names are a label only; ids from the contribution rows still render.
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  const topicOptions = useMemo(() => {
    const byId = new Map(topics.map((topic) => [topic.id, topic.name]));
    for (const item of items) {
      for (const topicId of item.topicIds) {
        if (!byId.has(topicId)) byId.set(topicId, topicId);
      }
    }
    return [...byId.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [items, topics]);

  function setFilter<K extends keyof ContributionFilters>(key: K, value: string) {
    setFilters((previous) => {
      const next = { ...previous };
      if (value === "") delete next[key];
      else (next as Record<string, string>)[key] = value;
      return next;
    });
  }

  return (
    <section className="space-y-4" data-testid="contribution-panel">
      <header>
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted">{t("description")}</p>
      </header>

      <div className="flex flex-wrap items-center gap-2 rounded border border-border bg-white px-3 py-2 shadow-card">
        <select
          aria-label={t("filterPaper")}
          data-testid="filter-paper"
          className="rounded border border-control px-1.5 py-1 text-xs"
          value={filters.paperId ?? ""}
          onChange={(event) => setFilter("paperId", event.target.value)}
        >
          <option value="">{t("allPapers")}</option>
          {paperOptions.map((paper) => (
            <option key={paper.id} value={paper.id}>
              {paper.title}
            </option>
          ))}
        </select>
        <select
          aria-label={t("filterTopic")}
          data-testid="filter-topic"
          className="rounded border border-control px-1.5 py-1 text-xs"
          value={filters.topicId ?? ""}
          onChange={(event) => setFilter("topicId", event.target.value)}
        >
          <option value="">{t("allTopics")}</option>
          {topicOptions.map((topic) => (
            <option key={topic.id} value={topic.id}>
              {topic.name}
            </option>
          ))}
        </select>
        <select
          aria-label={t("filterContributor")}
          data-testid="filter-contributor"
          className="rounded border border-control px-1.5 py-1 text-xs"
          value={filters.memberId ?? ""}
          onChange={(event) => setFilter("memberId", event.target.value)}
        >
          <option value="">{t("allContributors")}</option>
          {contributorOptions.map((author) => (
            <option key={author.id} value={author.id}>
              {author.name}
            </option>
          ))}
        </select>
        <select
          aria-label={t("filterType")}
          data-testid="filter-type"
          className="rounded border border-control px-1.5 py-1 text-xs"
          value={filters.type ?? ""}
          onChange={(event) => setFilter("type", event.target.value)}
        >
          <option value="">{t("allTypes")}</option>
          <option value="annotation">{t("typeAnnotation")}</option>
          <option value="comment">{t("typeComment")}</option>
        </select>
        {status === "ready" ? (
          <span className="ml-auto whitespace-nowrap text-xs text-muted">
            {t("resultCount", { count: items.length })}
          </span>
        ) : null}
      </div>

      {status === "loading" ? (
        <ContributionLoading label={t("loading")} />
      ) : status === "error" ? (
        <ContributionError
          label={t("error")}
          retryLabel={t("retry")}
          onRetry={() => void load(filters, null, "reset")}
        />
      ) : items.length === 0 ? (
        <ContributionEmpty label={t("empty")} />
      ) : (
        <ul className="space-y-2" data-testid="contribution-list">
          {items.map((item) => (
            <ContributionCard
              key={contributionKey(item)}
              item={item}
              topicNames={Object.fromEntries(topicOptions.map((topic) => [topic.id, topic.name]))}
              labels={{
                typeAnnotation: t("typeAnnotation"),
                typeComment: t("typeComment"),
                replies: t("replies", { count: item.replyCount }),
                open: t("open")
              }}
            />
          ))}
        </ul>
      )}

      {status === "ready" && cursor !== null ? (
        <button
          type="button"
          data-testid="contribution-load-more"
          disabled={loadingMore}
          onClick={() => void load(filters, cursor, "more")}
          className="rounded border border-control bg-white px-3 py-1.5 text-xs text-ink transition-colors hover:bg-surface disabled:opacity-60"
        >
          {loadingMore ? t("loadingMore") : t("loadMore")}
        </button>
      ) : null}
    </section>
  );
}
