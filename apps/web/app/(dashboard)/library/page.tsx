import Link from "next/link";
import { cookies } from "next/headers";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { prisma } from "@paper-viewer/db";
import { isReadingState, readingStates } from "@paper-viewer/core/paper-status";
import { PaperUploadForm } from "@/components/paper-upload-form";
import { MoreTopics } from "@/components/more-topics";
import { LibrarySearch } from "@/components/library-search";
import { LibraryContextMemory } from "@/components/galaxy/context-memory";
import { sanitizeLibraryQuery } from "@/lib/galaxy/navigation";
import { buildGalaxyHref } from "@/lib/galaxy/navigation";
import { LibraryRemoveButton } from "@/components/library-remove-button";
import { FilterDropdown } from "@/components/filter-dropdown";
import { LabelChip } from "@/components/label-chip";
import { TopicChip } from "@/components/topic-chip";
import { getWorkspaceContext } from "@/lib/workspace-context";
import { readViewMode, VIEW_MODE_COOKIE } from "@/lib/view-mode";
import { ViewModeToggle } from "@/components/view-mode-toggle";
import { InspectButton } from "@/components/shell/inspector";
import {
  buildLibraryHref,
  listLibraryCatalog,
  parseLibraryCategory,
  parseLibraryPage,
  parseLibraryShelf,
  type LibraryCatalogRow
} from "@/lib/library-catalog";
import { getTopicSubtreeIds, listTopics } from "@/lib/topic-service";
import { topicPath, topicPathLabel } from "@/lib/topic-ui";
import { listProjects } from "@/lib/projects";
import type { TopicDto } from "@paper-viewer/db/topic-graph";

/** Filter keys map to a translation key plus the window they select. */
const TIME_FILTERS: Record<string, { labelKey: string; days: number }> = {
  all: { labelKey: "timeAll", days: 0 },
  today: { labelKey: "timeToday", days: 1 },
  "3d": { labelKey: "time3d", days: 3 },
  week: { labelKey: "timeWeek", days: 7 },
  month: { labelKey: "timeMonth", days: 30 }
};

export default async function LibraryPage({
  searchParams
}: {
  searchParams: Promise<{
    time?: string;
    tag?: string;
    topic?: string;
    project?: string;
    q?: string;
    label?: string;
    state?: string;
    source?: string;
    savedBy?: string;
    category?: string;
    resourceState?: string;
    page?: string;
  }>;
}) {
  const context = await getWorkspaceContext({ allowSessionDefault: true });
  // The dashboard layout normally handles missing context; a direct render
  // without an ACTIVE membership must not fall back to another Workspace.
  if (!context.ok) notFound();

  const user = {
    id: context.user.id,
    workspaceId: context.workspaceId,
    role: context.role
  };
  const t = await getTranslations("library");
  const tNav = await getTranslations("nav");
  const tReadingState = await getTranslations("readingState");
  const locale = await getLocale();
  const dateFormat = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" });

  const {
    time = "all",
    tag,
    topic,
    project,
    q,
    label,
    state,
    source,
    savedBy,
    category,
    resourceState,
    page
  } = await searchParams;

  const viewMode = readViewMode((await cookies()).get(VIEW_MODE_COOKIE)?.value);
  // The personal view IS a saved-by filter, pinned to yourself: it overrides
  // the dropdown rather than intersecting with it.
  const savedByFilter = viewMode === "mine" ? user.id : savedBy || undefined;
  const query = (q ?? "").trim();
  const stateFilter = state && isReadingState(state) ? state : undefined;
  const categoryFilter = parseLibraryCategory(category);
  const shelf = parseLibraryShelf(resourceState);
  const timeFilter = TIME_FILTERS[time] ?? TIME_FILTERS.all!;
  const timeValue = TIME_FILTERS[time] ? time : "all";

  // P2-T05: canonical topic filtering includes the selected Topic and its
  // active descendants. An unknown/cross-workspace/archived id yields no rows;
  // the page never reveals whether a foreign id exists.
  const activeTopics: TopicDto[] = await listTopics(prisma, {
    workspaceId: user.workspaceId
  });
  // The picker offers active projects; an explicitly selected archived project
  // is still resolvable so its retained filings remain viewable.
  const allProjects = await listProjects(prisma, {
    workspaceId: user.workspaceId,
    viewerId: user.id,
    includeArchived: true
  });
  const activeProjects = allProjects.filter((row) => !row.archived);
  const selectedProject = project ? allProjects.find((row) => row.id === project) : undefined;
  const projectFilterInvalid = Boolean(project && !selectedProject);
  const visibleProjectOptions =
    selectedProject?.archived && !activeProjects.some((row) => row.id === selectedProject.id)
      ? [...activeProjects, selectedProject]
      : activeProjects;

  let topicFilterIds: string[] | undefined;
  let topicFilterInvalid = false;
  if (topic) {
    try {
      topicFilterIds = await getTopicSubtreeIds(prisma, {
        workspaceId: user.workspaceId,
        topicId: topic
      });
      if (topicFilterIds.length === 0) topicFilterInvalid = true;
    } catch {
      topicFilterIds = [];
      topicFilterInvalid = true;
    }
  }
  const selectedTopic = topic ? activeTopics.find((row) => row.id === topic) : undefined;
  const selectedTopicPath = selectedTopic ? topicPath(activeTopics, selectedTopic.id) : [];

  const result = await listLibraryCatalog({
    userId: user.id,
    workspaceId: user.workspaceId,
    query: query || undefined,
    category: categoryFilter,
    shelf,
    sourceKey: source || undefined,
    timeDays: timeFilter.days || undefined,
    tag: tag || undefined,
    topicIds: topic ? (topicFilterIds ?? []) : undefined,
    projectId: project
      ? projectFilterInvalid
        ? "__project_unavailable__"
        : project
      : undefined,
    labelId: label || undefined,
    savedById: savedByFilter,
    readingState: stateFilter,
    page: parseLibraryPage(page)
  });
  // Missing/inactive membership is rendered like missing Workspace context.
  if (!result.ok) notFound();

  const currentParams: Record<string, string | undefined> = {
    time: timeValue !== "all" ? timeValue : undefined,
    tag,
    topic,
    project,
    label,
    state: stateFilter,
    source,
    savedBy: savedByFilter,
    category: categoryFilter,
    resourceState: shelf === "ACTIVE" ? undefined : shelf,
    q: query || undefined
  };
  const href = (patch: Record<string, string | null | undefined>) =>
    buildLibraryHref(currentParams, patch);

  const timeOptions = Object.entries(TIME_FILTERS).map(([key, { labelKey }]) => ({
    value: key,
    label: t(labelKey),
    href: href({ time: key === "all" ? null : key })
  }));

  const stateCount = (value: "ACTIVE" | "ARCHIVED") =>
    result.stateFacets.find((facet) => facet.value === value)?.count ?? 0;
  const shelfOptions = [
    {
      value: "",
      label: t("shelfActive"),
      href: href({ resourceState: null }),
      count: stateCount("ACTIVE")
    },
    {
      value: "ARCHIVED",
      label: t("shelfArchived"),
      href: href({ resourceState: "ARCHIVED" }),
      count: stateCount("ARCHIVED")
    },
    {
      value: "ALL",
      label: t("shelfAll"),
      href: href({ resourceState: "ALL" }),
      count: stateCount("ACTIVE") + stateCount("ARCHIVED")
    }
  ];

  const categoryOptions = [
    { value: "", label: t("categoryAll"), href: href({ category: null }) },
    ...result.categoryFacets.map((facet) => ({
      value: facet.value,
      label: t(`category${facet.value}`),
      href: href({ category: facet.value }),
      count: facet.count
    }))
  ];

  function sourceOptionLabel(value: string, fallback: string): string {
    if (value === "arxiv") return t("sourceArxiv");
    if (value === "manual") return t("sourceManual");
    return fallback;
  }
  const sourceOptions = [
    { value: "", label: t("sourceAll"), href: href({ source: null }) },
    ...result.sourceFacets.map((facet) => ({
      value: facet.value,
      label: sourceOptionLabel(facet.value, facet.label),
      href: href({ source: facet.value }),
      count: facet.count
    }))
  ];
  const activeSourceLabel = source
    ? sourceOptionLabel(source, result.sourceFacets.find((facet) => facet.value === source)?.label ?? source)
    : undefined;

  const labelOptions = [
    { value: "", label: t("labelAll"), href: href({ label: null }) },
    ...result.labelFacets.map((facet) => ({
      value: facet.id,
      label: facet.name,
      href: href({ label: facet.id }),
      count: facet.count,
      color: facet.color
    }))
  ];
  const activeLabel = label
    ? result.labelFacets.find((facet) => facet.id === label) ?? { id: label, name: label }
    : undefined;

  const projectCounts = new Map(result.projectFacets.map((facet) => [facet.id, facet.count]));
  const projectOptions = [
    { value: "", label: t("projectAll"), href: href({ project: null }) },
    ...visibleProjectOptions.map((row) => ({
      value: row.id,
      label: row.archived ? `${row.name} (${t("projectArchivedSuffix")})` : row.name,
      href: href({ project: row.id }),
      count: projectCounts.get(row.id) ?? 0
    }))
  ];

  const savedByOptions = [
    { value: "", label: t("savedByAll"), href: href({ savedBy: null }) },
    ...result.saverFacets.map((facet) => ({
      value: facet.id,
      label: facet.label,
      href: href({ savedBy: facet.id }),
      count: facet.count
    }))
  ];
  const activeSaverLabel = savedByFilter
    ? result.saverFacets.find((facet) => facet.id === savedByFilter)?.label
    : undefined;

  const readingStateOptions = [
    { value: "", label: t("stateAll"), href: href({ state: null }) },
    ...readingStates.map((readingState) => ({
      value: readingState,
      label: tReadingState(readingState),
      href: href({ state: readingState })
    }))
  ];

  const canonicalTopicFacets = result.canonicalTopicFacets;
  const legacyTagFacets = result.legacyTagFacets;
  const rankedTopics = legacyTagFacets.map((facet) => facet.tag);
  const topicCounts = Object.fromEntries(legacyTagFacets.map((facet) => [facet.tag, facet.count]));
  const TOP_TOPICS = 3;
  const mainTopics = rankedTopics.slice(0, TOP_TOPICS);
  const discoveredTopics = rankedTopics.slice(TOP_TOPICS);
  const isOverflowTag = Boolean(tag) && !mainTopics.includes(tag ?? "");

  /** The row's origin line, in the same vocabulary as the source filter. */
  function rowSourceText(row: LibraryCatalogRow): string {
    if (row.source.kind === "conference") return `${row.source.venue} ${row.source.year}`;
    if (row.source.kind === "arxiv") return `arXiv:${row.arxivId ?? ""}`;
    if (row.source.kind === "manual") return t("sourceManual");
    return row.source.source;
  }

  const hasActiveFilters = Boolean(
    timeValue !== "all" ||
      tag ||
      topic ||
      project ||
      label ||
      stateFilter ||
      source ||
      savedByFilter ||
      categoryFilter ||
      shelf !== "ACTIVE" ||
      query
  );

  const emptyMessage = query
    ? t("emptySearch")
    : categoryFilter
      ? t("emptyCategory")
      : shelf === "ARCHIVED"
        ? t("emptyArchived")
        : !result.hasAnyReadable
          ? t("empty")
          : hasActiveFilters
            ? t("emptyFiltered")
            : t("empty");

  const libraryReturnQuery = sanitizeLibraryQuery(
    new URLSearchParams(
      Object.entries(currentParams).flatMap(([key, value]) =>
        value === undefined || value === "" ? [] : [[key, value] as [string, string]]
      )
    ).toString()
  );

  return (
    <section className="rounded border border-border bg-white shadow-card">
      <LibraryContextMemory query={libraryReturnQuery} />
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <h1 className="whitespace-nowrap text-lg font-semibold">{t("title")}</h1>
            <ViewModeToggle current={viewMode} />
          </div>
          {/* The active Workspace is the page's context: the same catalog never
              spans Workspaces, and the header says which one is open. */}
          <p className="mt-1 text-xs text-muted" data-testid="library-workspace">
            {t("workspaceContext", { name: context.workspace.name })}
          </p>
        </div>
        <PaperUploadForm />
      </div>

      <div className="border-b border-border px-4 py-2 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <FilterDropdown prefix={t("timeLabel")} value={timeValue} options={timeOptions} />
          <FilterDropdown
            prefix={t("categoryFilterLabel")}
            value={categoryFilter ?? ""}
            options={categoryOptions}
          />
          <FilterDropdown
            prefix={t("shelfFilterLabel")}
            value={shelf === "ACTIVE" ? "" : shelf}
            options={shelfOptions}
          />
          {result.sourceFacets.length > 1 ? (
            <FilterDropdown
              prefix={t("sourceFilterLabel")}
              value={source ?? ""}
              options={sourceOptions}
            />
          ) : null}
          {result.saverFacets.length > 0 && viewMode === "team" ? (
            <FilterDropdown
              prefix={t("savedByLabel")}
              value={savedByFilter ?? ""}
              options={savedByOptions}
            />
          ) : null}
          {result.labelFacets.length > 0 ? (
            <FilterDropdown
              prefix={t("labelsLabel")}
              value={label ?? ""}
              options={labelOptions}
            />
          ) : null}
          {visibleProjectOptions.length > 0 ? (
            <FilterDropdown
              prefix={t("projectFilterLabel")}
              value={selectedProject?.id ?? ""}
              options={projectOptions}
            />
          ) : null}
          <FilterDropdown
            prefix={t("readingStateLabel")}
            value={stateFilter ?? ""}
            options={readingStateOptions}
          />
          <LibrarySearch />
        </div>

        {topic ? (
          <div className="flex flex-wrap items-center gap-2 rounded bg-surface px-2 py-1.5 text-xs">
            <span className="font-medium text-muted">{t("topicFilterLabel")}</span>
            {topicFilterInvalid || !selectedTopic ? (
              <span className="text-muted">{t("topicUnavailable")}</span>
            ) : (
              <span className="flex flex-wrap items-center gap-1">
                {selectedTopicPath.map((pathTopic, index) => (
                  <span key={pathTopic.id} className="flex items-center gap-1">
                    {index > 0 ? <span aria-hidden="true">/</span> : null}
                    {pathTopic.id === selectedTopic.id ? (
                      <span className="text-ink">{pathTopic.name}</span>
                    ) : (
                      <Link
                        className="text-accent hover:underline"
                        href={href({ topic: pathTopic.id })}
                      >
                        {pathTopic.name}
                      </Link>
                    )}
                  </span>
                ))}
              </span>
            )}
            {selectedTopic ? (
              <Link
                className="text-accent hover:underline"
                href={`/topics?topic=${selectedTopic.id}`}
              >
                {t("openTopicHierarchy")}
              </Link>
            ) : null}
            <Link className="text-accent hover:underline" href={href({ topic: null })}>
              {t("clearTopic")}
            </Link>
          </div>
        ) : null}

        {projectFilterInvalid ? (
          <p className="text-xs text-muted" role="status">
            {t("projectUnavailable")}
          </p>
        ) : null}

        {canonicalTopicFacets.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-xs font-medium text-muted mr-1">
              {t("canonicalTopicsLabel")}
            </span>
            {canonicalTopicFacets.slice(0, 8).map((canonicalTopic) => {
              const isActive = topic === canonicalTopic.id;
              return (
                <Link
                  key={canonicalTopic.id}
                  href={href({ topic: isActive ? null : canonicalTopic.id })}
                  title={canonicalTopic.path}
                  aria-current={isActive ? "page" : undefined}
                  className={`rounded px-2 py-0.5 text-xs ${isActive ? "bg-accent text-white" : "bg-surface text-muted hover:bg-border hover:text-ink"}`}
                >
                  {canonicalTopic.name} ({canonicalTopic.count}){isActive ? " ×" : ""}
                </Link>
              );
            })}
            {canonicalTopicFacets.length > 8 ? (
              <Link
                href="/topics"
                className="rounded px-2 py-0.5 text-xs text-accent hover:underline"
              >
                {t("browseAllTopics")}
              </Link>
            ) : null}
          </div>
        ) : null}

        {mainTopics.length > 0 || discoveredTopics.length > 0 ? (
          <div className="flex items-center gap-1 flex-wrap">
            <span className="text-xs font-medium text-muted mr-1">
              {canonicalTopicFacets.length > 0 ? t("legacyTagsLabel") : t("topicsLabel")}
            </span>
            {mainTopics.map((legacyTopic) => {
              const isActive = tag === legacyTopic;
              return (
                <Link
                  key={legacyTopic}
                  href={href({ tag: isActive ? null : legacyTopic })}
                  className={`rounded px-2 py-0.5 text-xs ${isActive ? "bg-accent text-white" : "bg-surface text-muted hover:bg-border hover:text-ink"}`}
                >
                  {legacyTopic} ({topicCounts[legacyTopic] ?? 0}){isActive ? " ×" : ""}
                </Link>
              );
            })}
            {tag && isOverflowTag ? (
              <Link
                href={href({ tag: null })}
                className="rounded bg-accent px-2 py-0.5 text-xs text-white"
              >
                {tag} ({topicCounts[tag] ?? 0}) ×
              </Link>
            ) : null}
            {discoveredTopics.length > 0 ? (
              <MoreTopics
                topics={discoveredTopics}
                topicCounts={topicCounts}
                currentTag={tag}
                currentTime={timeValue}
                currentQuery={query || undefined}
                currentLabel={label}
                currentState={stateFilter}
                currentTopic={topic}
                currentCategory={categoryFilter}
                currentResourceState={shelf === "ACTIVE" ? undefined : shelf}
                currentProject={project}
                currentSource={source}
                currentSavedBy={savedByFilter}
              />
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2 px-4 py-2 text-xs text-muted">
        <span className="tabular-nums">
          {t("resourceCount", { count: result.total })}
          {timeValue !== "all" ? ` · ${t(timeFilter.labelKey)}` : ""}
          {categoryFilter ? ` · ${t(`category${categoryFilter}`)}` : ""}
          {shelf !== "ACTIVE" ? ` · ${t(shelf === "ARCHIVED" ? "shelfArchived" : "shelfAll")}` : ""}
          {tag ? ` · ${tag}` : ""}
          {selectedTopic ? ` · ${topicPathLabel(activeTopics, selectedTopic.id)}` : ""}
          {topicFilterInvalid ? ` · ${t("topicUnavailable")}` : ""}
          {selectedProject ? ` · ${selectedProject.name}` : ""}
          {activeSourceLabel ? ` · ${activeSourceLabel}` : ""}
          {activeSaverLabel ? ` · ${t("savedBy", { name: activeSaverLabel })}` : ""}
          {activeLabel ? ` · ${activeLabel.name}` : ""}
          {stateFilter ? ` · ${tReadingState(stateFilter)}` : ""}
          {query ? ` · "${query}"` : ""}
        </span>
        {hasActiveFilters ? (
          <Link className="text-accent hover:underline" href="/library">
            {t("clearFilters")}
          </Link>
        ) : null}
      </div>

      <div className="divide-y divide-border">
        {result.rows.map((row) => (
          <div
            className="flex flex-col gap-2 px-4 py-4 transition-colors duration-150 hover:bg-surface sm:flex-row sm:items-center sm:justify-between"
            key={row.resourceId}
          >
            <div className="min-w-0 flex-1">
              <Link href={`/library/${row.resourceId}`}>
                <h2 className="font-medium">{row.title}</h2>
              </Link>
              <p className="mt-1 text-sm text-muted">
                {row.authors.length > 0 ? row.authors.join(", ") : ""}
                {row.publicationYear ? `${row.authors.length > 0 ? " · " : ""}${row.publicationYear}` : ""}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted">
                  {dateFormat.format(row.createdAt)}
                  {" · "}
                  {rowSourceText(row)}
                  {row.hasPdf ? ` · ${t("pdfBadge")}` : ""}
                  {row.savedBy
                    ? ` · ${t("savedBy", { name: row.savedBy.name ?? row.savedBy.email })}`
                    : ""}
                </span>
                <span className="inline-flex items-center whitespace-nowrap rounded-md border border-border bg-white px-1.5 py-0.5 text-[11px] text-muted">
                  {t(`category${row.category}`)}
                </span>
                {row.state === "ARCHIVED" ? (
                  <span className="inline-flex items-center whitespace-nowrap rounded-md bg-surface px-1.5 py-0.5 text-[11px] text-muted">
                    {t("archivedBadge")}
                  </span>
                ) : null}
                {row.project ? (
                  <Link
                    href={href({ project: row.project.id })}
                    className="inline-flex items-center whitespace-nowrap rounded-md border border-border bg-white px-1.5 py-0.5 text-[11px] text-muted hover:bg-surface hover:text-ink"
                  >
                    {row.project.name}
                  </Link>
                ) : null}
                {row.topics.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {row.topics.slice(0, 3).map((resourceTopic) => (
                      <Link
                        key={resourceTopic.id}
                        href={href({ topic: resourceTopic.id })}
                        title={topicPathLabel(activeTopics, resourceTopic.id)}
                        className="inline-flex items-center whitespace-nowrap rounded-md bg-surface px-1.5 py-0.5 text-[11px] text-muted hover:bg-border hover:text-ink"
                      >
                        {resourceTopic.name}
                      </Link>
                    ))}
                  </div>
                ) : row.legacyTags.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {row.legacyTags.slice(0, 3).map((legacyTag) => (
                      <TopicChip key={legacyTag} topic={legacyTag} size="sm" />
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {row.labels.map((paperLabel) => (
                <LabelChip key={paperLabel.id} name={paperLabel.name} color={paperLabel.color} />
              ))}
              {row.canManage ? (
                <Link
                  href={`/library/${row.resourceId}/manage`}
                  aria-label={t("manageResourceLabel", { title: row.title })}
                  className="rounded border border-border px-2 py-1 text-xs text-muted transition-colors duration-150 hover:bg-surface hover:text-ink"
                >
                  {t("manageResource")}
                </Link>
              ) : null}
              {row.canManage && row.state === "ACTIVE" ? (
                <LibraryRemoveButton
                  workspaceId={context.workspaceId}
                  resourceId={row.resourceId}
                  title={row.title}
                />
              ) : null}
              <InspectButton id={row.paperId} type="PAPER" />
              <Link
                aria-label={tNav("galaxy")}
                className="rounded border border-accent/30 px-2 py-1 text-xs text-accent transition-colors duration-150 hover:bg-accent/10"
                data-testid={`library-galaxy-link-${row.paperId}`}
                href={buildGalaxyHref({
                  workspaceId: context.workspaceId,
                  paperId: row.paperId,
                  origin: {
                    source: "library",
                    ...(libraryReturnQuery ? { query: libraryReturnQuery } : {})
                  },
                  portal: true
                })}
              >
                {tNav("galaxy")}
              </Link>
              <Link
                href={`/library/${row.resourceId}`}
                aria-label={t("openResourceLabel", { title: row.title })}
                className="rounded border border-border px-2 py-1 text-xs text-muted transition-colors duration-150 hover:bg-surface hover:text-ink"
              >
                {t("openResource")}
              </Link>
            </div>
          </div>
        ))}
        {result.rows.length === 0 ? (
          <div className="px-4 py-8 text-sm text-muted">
            <p>{emptyMessage}</p>
            {hasActiveFilters ? (
              <Link className="mt-2 inline-block text-accent hover:underline" href="/library">
                {t("clearFilters")}
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>

      {result.pageCount > 1 ? (
        <nav
          aria-label={t("pagination")}
          className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-xs text-muted"
        >
          <span className="tabular-nums">
            {t("pageRange", {
              from: result.firstIndex + 1,
              to: result.lastIndex,
              total: result.total
            })}
          </span>
          <span className="flex items-center gap-2">
            {result.page > 1 ? (
              <Link
                className="rounded border border-border bg-white px-2 py-1 hover:text-ink"
                href={href({ page: String(result.page - 1) })}
              >
                {t("previousPage")}
              </Link>
            ) : null}
            <span className="tabular-nums">
              {t("pageOf", { page: result.page, pageCount: result.pageCount })}
            </span>
            {result.page < result.pageCount ? (
              <Link
                className="rounded border border-border bg-white px-2 py-1 hover:text-ink"
                href={href({ page: String(result.page + 1) })}
              >
                {t("nextPage")}
              </Link>
            ) : null}
          </span>
        </nav>
      ) : null}
    </section>
  );
}
