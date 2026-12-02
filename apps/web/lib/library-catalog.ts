import { prisma } from "@paper-viewer/db";
import { Prisma } from "@prisma/client";
import type {
  LibraryResourceCategory,
  LibraryResourceState,
  PrismaClient
} from "@prisma/client";
import { listTopics } from "@paper-viewer/db/topic-graph";
import type { TopicDto } from "@paper-viewer/db/topic-graph";
import type { ReadingState } from "@paper-viewer/core/paper-status";
import {
  libraryResourceNotFoundFailure,
  libraryResourceReadScopeWhere,
  resolveLibraryResourceAccess,
  resolveLibraryWorkspaceAccess,
  type LibraryAccessDatabase,
  type LibraryAccessFailure
} from "./library-access";
import {
  compareConferenceRefs,
  paperSource,
  sourceFilterKey,
  type PaperSource
} from "./paper-source";
import { topicPathLabel } from "./topic-ui";

/**
 * L1a-05 — server-side query service for the Workspace Library UI.
 *
 * The Library catalog is queried through `LibraryResource`, never through an
 * unfiltered `WorkspacePaper` scan. Every query in this module starts with the
 * authoritative L1a-03 read predicate (`libraryResourceReadScopeWhere`), and
 * the list is additionally gated by an ACTIVE membership check
 * (`resolveLibraryWorkspaceAccess`).
 *
 * L1a-05 is a WORKSPACE-only release:
 *   - the list and detail surfaces compose `accessScope = 'WORKSPACE'` on top
 *     of the authoritative predicate;
 *   - a PRIVATE row is denied even for its owner because PRIVATE is not a
 *     functional product scope in this stage;
 *   - TASK_PARTICIPANTS is already denied by the resolver.
 *
 * No second Paper/document pipeline is introduced. Rows reuse the canonical
 * Paper metadata through the required `WorkspacePaper` association.
 */

export const LIBRARY_PAGE_SIZE = 20;
export const LIBRARY_MAX_PAGE_SIZE = 100;
/**
 * Facet counts are computed from a bounded scan rather than a second full
 * listing. At more than this many readable resources in one Workspace the
 * counts are a lower bound; the paginated list and its exact total remain
 * correct. This is a deliberate L1a-05 scale limit.
 */
export const LIBRARY_FACET_SCAN_LIMIT = 2000;
/** Author substring lookups are bounded for the same reason. */
export const LIBRARY_AUTHOR_LOOKUP_LIMIT = 2000;

export const LIBRARY_RESOURCE_CATEGORIES = [
  "PAPER",
  "BOOK",
  "TECHNICAL_REPORT",
  "DATASET",
  "DOCUMENTATION",
  "OTHER"
] as const satisfies readonly LibraryResourceCategory[];

export const LIBRARY_SHELVES = ["ACTIVE", "ARCHIVED", "ALL"] as const;
export type LibraryShelf = (typeof LIBRARY_SHELVES)[number];

/** Only WORKSPACE resources are product-visible in L1a-05. */
export const LIBRARY_RELEASE_SCOPES = ["WORKSPACE"] as const;

export interface LibraryCatalogFilters {
  userId: string;
  workspaceId: string;
  query?: string | undefined;
  category?: LibraryResourceCategory | undefined;
  shelf?: LibraryShelf | undefined;
  sourceKey?: string | undefined;
  timeDays?: number | undefined;
  tag?: string | undefined;
  topicIds?: readonly string[] | undefined;
  projectId?: string | undefined;
  labelId?: string | undefined;
  savedById?: string | undefined;
  readingState?: ReadingState | undefined;
  page?: number | undefined;
  /** Test seam; production callers use LIBRARY_PAGE_SIZE. */
  pageSize?: number | undefined;
}

export interface LibraryCatalogTopic {
  id: string;
  name: string;
  path: string;
}

export interface LibraryCatalogLabel {
  id: string;
  name: string;
  color: string;
}

export interface LibraryCatalogRow {
  resourceId: string;
  paperId: string;
  title: string;
  authors: string[];
  publicationYear: number | null;
  category: LibraryResourceCategory;
  state: LibraryResourceState;
  createdAt: Date;
  hasPdf: boolean;
  arxivId: string | null;
  source: PaperSource;
  ownerName: string;
  savedBy: { id: string; name: string | null; email: string } | null;
  project: { id: string; name: string; archived: boolean } | null;
  topics: LibraryCatalogTopic[];
  legacyTags: string[];
  labels: LibraryCatalogLabel[];
  readingState: ReadingState;
  /** L1a-06 — whether the viewer has at least one management action here. */
  canManage: boolean;
}

export interface LibraryCatalogFacet<T extends string = string> {
  value: T;
  count: number;
}

export interface LibraryCatalogResult {
  ok: true;
  rows: LibraryCatalogRow[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  firstIndex: number;
  lastIndex: number;
  hasAnyReadable: boolean;
  categoryFacets: LibraryCatalogFacet<LibraryResourceCategory>[];
  stateFacets: LibraryCatalogFacet<LibraryResourceState>[];
  labelFacets: Array<LibraryCatalogLabel & { count: number }>;
  projectFacets: Array<{ id: string; name: string; archived: boolean; count: number }>;
  saverFacets: Array<{ id: string; label: string; count: number }>;
  canonicalTopicFacets: Array<LibraryCatalogTopic & { count: number }>;
  legacyTagFacets: Array<{ tag: string; count: number }>;
  sourceFacets: Array<{ value: string; label: string; count: number; sort: PaperSource }>;
}

export type LibraryCatalogQueryResult =
  | LibraryCatalogResult
  | { ok: false; reason: "WORKSPACE_INACCESSIBLE" };

export type LibraryCatalogDetailResult =
  | { ok: true; resourceId: string; paperId: string }
  | LibraryAccessFailure;

export function parseLibraryCategory(value: string | undefined): LibraryResourceCategory | undefined {
  return LIBRARY_RESOURCE_CATEGORIES.find((category) => category === value);
}

export function parseLibraryShelf(value: string | undefined): LibraryShelf {
  return LIBRARY_SHELVES.find((shelf) => shelf === value) ?? "ACTIVE";
}

export function parseLibraryPage(value: string | undefined): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 1;
}

/**
 * Composes the authoritative L1a-03 predicate with the L1a-05 release gate.
 * Keeping both in one place prevents a page from accidentally re-implementing
 * either rule.
 */
export function libraryCatalogReadWhere(userId: string): Prisma.LibraryResourceWhereInput {
  return {
    AND: [
      libraryResourceReadScopeWhere(userId),
      { accessScope: { in: [...LIBRARY_RELEASE_SCOPES] } }
    ]
  };
}

/**
 * Build a Library URL while keeping the other active filters.
 *
 * Changing a filter drops `page` so the user lands on the first page; paging
 * passes an explicit `page`. Null/undefined values remove a parameter.
 */
export function buildLibraryHref(
  current: Record<string, string | undefined>,
  patch: Record<string, string | null | undefined>
): string {
  const params = new URLSearchParams();
  const merged: Record<string, string | undefined> = { ...current, page: undefined };
  for (const [key, value] of Object.entries(patch)) {
    merged[key] = value === null ? undefined : value;
  }
  for (const [key, value] of Object.entries(merged)) {
    if (value) params.set(key, value);
  }
  const query = params.toString();
  return `/library${query ? `?${query}` : ""}`;
}

const resourceInclude = {
  workspacePaper: {
    include: {
      paper: {
        include: {
          files: { select: { id: true } },
          conferenceEntries: { select: { venue: true, year: true } }
        }
      },
      labelLinks: {
        include: { label: true },
        orderBy: { label: { createdAt: "asc" } }
      },
      importedBy: { select: { id: true, name: true, email: true } },
      project: { select: { id: true, name: true, archived: true } },
      readingStates: { where: { userId: "" }, select: { state: true } },
      topicLinks: {
        where: { topic: { archivedAt: null } },
        select: {
          topic: { select: { id: true, name: true, parentId: true, slug: true } }
        }
      }
    }
  }
} satisfies Prisma.LibraryResourceInclude;

type ResourceRow = Prisma.LibraryResourceGetPayload<{ include: typeof resourceInclude }>;

function readingStateInclude(userId: string) {
  return {
    ...resourceInclude,
    workspacePaper: {
      ...resourceInclude.workspacePaper,
      include: {
        ...resourceInclude.workspacePaper.include,
        readingStates: { where: { userId }, select: { state: true } }
      }
    }
  } satisfies Prisma.LibraryResourceInclude;
}

function parseSourceFilter(value: string | undefined): Prisma.WorkspacePaperWhereInput | undefined {
  if (!value) return undefined;
  if (value.startsWith("conf:")) {
    const [, venue, yearValue] = value.split(":");
    const year = Number(yearValue);
    if (!venue || !Number.isInteger(year)) return { id: "__source_unavailable__" };
    return {
      paper: { is: { conferenceEntries: { some: { venue, year } } } }
    };
  }
  if (value === "arxiv") {
    return {
      paper: {
        is: {
          conferenceEntries: { none: {} },
          source: { in: ["arxiv", "hermes"] }
        }
      }
    };
  }
  if (value === "manual") {
    return {
      paper: {
        is: { conferenceEntries: { none: {} }, source: "manual" }
      }
    };
  }
  if (value.startsWith("src:")) {
    const source = value.slice("src:".length);
    if (!source) return { id: "__source_unavailable__" };
    return {
      paper: { is: { conferenceEntries: { none: {} }, source } }
    };
  }
  return { id: "__source_unavailable__" };
}

function readingStateWhere(
  userId: string,
  readingState: ReadingState
): Prisma.WorkspacePaperWhereInput {
  if (readingState === "new") {
    return {
      OR: [
        { readingStates: { none: { userId } } },
        { readingStates: { some: { userId, state: "new" } } }
      ]
    };
  }
  return { readingStates: { some: { userId, state: readingState } } };
}

function workspacePaperWhere(
  filters: LibraryCatalogFilters
): Prisma.WorkspacePaperWhereInput | undefined {
  const and: Prisma.WorkspacePaperWhereInput[] = [];
  if (filters.timeDays && filters.timeDays > 0) {
    and.push({
      createdAt: {
        gte: new Date(Date.now() - filters.timeDays * 24 * 60 * 60 * 1000)
      }
    });
  }
  if (filters.tag) and.push({ tags: { has: filters.tag } });
  if (filters.topicIds) {
    and.push({ topicLinks: { some: { topicId: { in: [...filters.topicIds] } } } });
  }
  if (filters.projectId) and.push({ projectId: filters.projectId });
  if (filters.labelId) {
    and.push({ labelLinks: { some: { labelId: filters.labelId } } });
  }
  if (filters.savedById) and.push({ importedById: filters.savedById });
  if (filters.readingState) {
    and.push(readingStateWhere(filters.userId, filters.readingState));
  }
  const source = parseSourceFilter(filters.sourceKey);
  if (source) and.push(source);
  return and.length > 0 ? { AND: and } : undefined;
}

async function findAuthorMatchedPaperIds(
  db: LibraryAccessDatabase,
  workspaceId: string,
  query: string
): Promise<string[]> {
  // `Paper.authors` is a Json array; Prisma cannot substring-match an element.
  // This bounded lookup only produces paper ids. The listing query below still
  // applies the authoritative read predicate, so an id from an unreadable row
  // cannot surface.
  const rows = await db.$queryRaw<Array<{ paperId: string }>>(Prisma.sql`
    SELECT lr."paperId" AS "paperId"
    FROM "LibraryResource" lr
    JOIN "Paper" p ON p."id" = lr."paperId"
    WHERE lr."workspaceId" = ${workspaceId}
      AND lr."accessScope" = 'WORKSPACE'
      AND p."authors"::text ILIKE ${`%${query}%`}
    LIMIT ${LIBRARY_AUTHOR_LOOKUP_LIMIT}
  `);
  return rows.map((row) => row.paperId);
}

function categoryWhere(
  category: LibraryResourceCategory | undefined
): Prisma.LibraryResourceWhereInput[] {
  return category ? [{ category }] : [];
}

function shelfWhere(shelf: LibraryShelf): Prisma.LibraryResourceWhereInput[] {
  return shelf === "ALL" ? [] : [{ state: shelf }];
}

function toRow(row: ResourceRow, canManage: boolean): LibraryCatalogRow {
  const workspacePaper = row.workspacePaper;
  const paper = workspacePaper.paper;
  const authors = Array.isArray(paper.authors)
    ? paper.authors.filter((author): author is string => typeof author === "string")
    : [];
  const conferenceYear = paper.conferenceEntries.reduce<number | null>(
    (latest, entry) => (latest === null || entry.year > latest ? entry.year : latest),
    null
  );
  return {
    resourceId: row.id,
    paperId: row.paperId,
    title: row.title,
    authors,
    publicationYear: paper.publishedAt?.getFullYear() ?? conferenceYear,
    category: row.category,
    state: row.state,
    createdAt: row.createdAt,
    hasPdf: paper.files.length > 0 || Boolean(paper.blobUrl),
    arxivId: paper.arxivId,
    source: paperSource(paper),
    ownerName: row.ownerNameSnapshot,
    savedBy: workspacePaper.importedBy,
    project: workspacePaper.project,
    topics: workspacePaper.topicLinks.map(({ topic }) => ({
      id: topic.id,
      name: topic.name,
      path: ""
    })),
    legacyTags: workspacePaper.tags,
    labels: workspacePaper.labelLinks.map(({ label }) => ({
      id: label.id,
      name: label.name,
      color: label.color
    })),
    readingState: (workspacePaper.readingStates[0]?.state ?? "new") as ReadingState,
    canManage
  };
}

/**
 * Authorized Library listing with bounded pagination, search and facets.
 *
 * Returns `WORKSPACE_INACCESSIBLE` (rendered as the standard missing-context
 * behaviour) before any catalog query when the viewer is not an ACTIVE member.
 */
export async function listLibraryCatalog(
  filters: LibraryCatalogFilters,
  db: LibraryAccessDatabase = prisma
): Promise<LibraryCatalogQueryResult> {
  const access = await resolveLibraryWorkspaceAccess(filters.userId, filters.workspaceId, db);
  if (!access) {
    return { ok: false, reason: "WORKSPACE_INACCESSIBLE" };
  }
  // The resolver uses ARCHIVED Workspaces read-only. Keep the same rule: an
  // archived Workspace can browse but writes remain rejected elsewhere.
  if (access.workspace.status !== "ACTIVE" && access.workspace.status !== "ARCHIVED") {
    return { ok: false, reason: "WORKSPACE_INACCESSIBLE" };
  }

  const scopeWhere: Prisma.LibraryResourceWhereInput = {
    AND: [{ workspaceId: filters.workspaceId }, libraryCatalogReadWhere(filters.userId)]
  };
  const query = filters.query?.trim();
  const shelf = filters.shelf ?? "ACTIVE";
  const pageSize = Math.min(
    LIBRARY_MAX_PAGE_SIZE,
    Math.max(1, Math.trunc(filters.pageSize ?? LIBRARY_PAGE_SIZE))
  );

  const searchWhere: Prisma.LibraryResourceWhereInput[] = [];
  if (query) {
    const authorPaperIds = await findAuthorMatchedPaperIds(db, filters.workspaceId, query);
    searchWhere.push({
      OR: [
        { title: { contains: query, mode: "insensitive" } },
        { paperId: { in: authorPaperIds } }
      ]
    });
  }

  const workspacePaperFilter = workspacePaperWhere(filters);
  const workspacePaperConstraints: Prisma.LibraryResourceWhereInput[] = workspacePaperFilter
    ? [{ workspacePaper: { is: workspacePaperFilter } }]
    : [];

  const listWhere: Prisma.LibraryResourceWhereInput = {
    AND: [
      scopeWhere,
      ...searchWhere,
      ...workspacePaperConstraints,
      ...shelfWhere(shelf),
      ...categoryWhere(filters.category)
    ]
  };

  const [total, hasAnyReadable] = await Promise.all([
    db.libraryResource.count({ where: listWhere }),
    db.libraryResource.count({ where: scopeWhere })
  ]);

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  // An out-of-range page clamps, matching the conference catalog convention.
  const page = Math.min(parseLibraryPage(String(filters.page ?? 1)), pageCount);
  const firstIndex = (page - 1) * pageSize;
  const rows =
    total === 0
      ? []
      : await db.libraryResource.findMany({
          where: listWhere,
          include: readingStateInclude(filters.userId),
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: firstIndex,
          take: pageSize
        });

  // Facets ignore the selected category/other filters, like the existing
  // library row: a filter never hides its own alternatives. They are still
  // restricted to readable resources and the current shelf.
  const facetWhere: Prisma.LibraryResourceWhereInput = {
    AND: [scopeWhere, ...shelfWhere(shelf)]
  };
  const [categoryGroups, stateGroups, facetRows, allTopics] = await Promise.all([
    db.libraryResource.groupBy({
      by: ["category"],
      where: { AND: [facetWhere, ...shelfWhere(shelf)] },
      _count: { _all: true },
      orderBy: { category: "asc" }
    }),
    db.libraryResource.groupBy({
      by: ["state"],
      where: { AND: [scopeWhere, ...categoryWhere(filters.category)] },
      _count: { _all: true },
      orderBy: { state: "asc" }
    }),
    db.libraryResource.findMany({
      where: facetWhere,
      select: {
        workspacePaper: {
          select: {
            tags: true,
            importedBy: { select: { id: true, name: true, email: true } },
            project: { select: { id: true, name: true, archived: true } },
            labelLinks: { select: { label: { select: { id: true, name: true, color: true } } } },
            topicLinks: {
              where: { topic: { archivedAt: null } },
              select: { topic: { select: { id: true } } }
            },
            paper: {
              select: {
                source: true,
                conferenceEntries: { select: { venue: true, year: true } }
              }
            }
          }
        }
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: LIBRARY_FACET_SCAN_LIMIT
    }),
    listTopics(db as PrismaClient, { workspaceId: filters.workspaceId })
  ]);

  const labelCounts = new Map<string, { id: string; name: string; color: string; count: number }>();
  const projectCounts = new Map<
    string,
    { id: string; name: string; archived: boolean; count: number }
  >();
  const saverCounts = new Map<string, { id: string; label: string; count: number }>();
  const topicCounts = new Map<string, number>();
  const tagCounts = new Map<string, number>();
  const sourceCounts = new Map<string, { label: string; count: number; sort: PaperSource }>();

  for (const facet of facetRows) {
    const workspacePaper = facet.workspacePaper;
    for (const { label } of workspacePaper.labelLinks) {
      const existing = labelCounts.get(label.id);
      if (existing) existing.count += 1;
      else labelCounts.set(label.id, { ...label, count: 1 });
    }
    if (workspacePaper.project) {
      const existing = projectCounts.get(workspacePaper.project.id);
      if (existing) existing.count += 1;
      else projectCounts.set(workspacePaper.project.id, { ...workspacePaper.project, count: 1 });
    }
    if (workspacePaper.importedBy) {
      const saver = workspacePaper.importedBy;
      const existing = saverCounts.get(saver.id);
      if (existing) existing.count += 1;
      else {
        saverCounts.set(saver.id, {
          id: saver.id,
          label: saver.name ?? saver.email,
          count: 1
        });
      }
    }
    for (const { topic } of workspacePaper.topicLinks) {
      topicCounts.set(topic.id, (topicCounts.get(topic.id) ?? 0) + 1);
    }
    for (const tag of workspacePaper.tags) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
    const source = paperSource(workspacePaper.paper);
    const key = sourceFilterKey(source);
    const existingSource = sourceCounts.get(key);
    if (existingSource) existingSource.count += 1;
    else {
      sourceCounts.set(key, {
        label: sourceFacetLabel(source),
        count: 1,
        sort: source
      });
    }
  }

  const topicsById = new Map(allTopics.map((topic) => [topic.id, topic]));
  const canonicalTopicFacets = [...topicCounts.entries()]
    .map(([id, count]) => {
      const topic = topicsById.get(id);
      return topic
        ? { id, name: topic.name, path: topicPathLabel(allTopics, id) || topic.name, count }
        : null;
    })
    .filter((topic): topic is LibraryCatalogTopic & { count: number } => topic !== null)
    .sort((left, right) => right.count - left.count || left.path.localeCompare(right.path));

  return {
    ok: true,
    rows: rows.map((row) =>
      toRow(
        row,
        row.ownerId === filters.userId ||
          (row.accessScope === "WORKSPACE" &&
            (access.membership.role === "owner" || access.membership.role === "admin"))
      )
    ),
    total,
    page,
    pageSize,
    pageCount,
    firstIndex: total === 0 ? 0 : firstIndex,
    lastIndex: total === 0 ? 0 : firstIndex + rows.length,
    hasAnyReadable: hasAnyReadable > 0,
    categoryFacets: categoryGroups.map((group) => ({
      value: group.category,
      count: group._count._all
    })),
    stateFacets: stateGroups.map((group) => ({
      value: group.state,
      count: group._count._all
    })),
    labelFacets: [...labelCounts.values()].sort(
      (left, right) => right.count - left.count || left.name.localeCompare(right.name)
    ),
    projectFacets: [...projectCounts.values()].sort(
      (left, right) => right.count - left.count || left.name.localeCompare(right.name)
    ),
    saverFacets: [...saverCounts.values()].sort(
      (left, right) => right.count - left.count || left.label.localeCompare(right.label)
    ),
    canonicalTopicFacets,
    legacyTagFacets: [...tagCounts.entries()]
      .map(([tag, count]) => ({ tag, count }))
      .sort((left, right) => right.count - left.count || left.tag.localeCompare(right.tag)),
    sourceFacets: [...sourceCounts.entries()]
      .map(([value, { label, count, sort }]) => ({ value, label, count, sort }))
      .sort((left, right) => {
        if (left.sort.kind === "conference" && right.sort.kind === "conference") {
          return compareConferenceRefs(left.sort, right.sort);
        }
        if (left.sort.kind === "conference") return -1;
        if (right.sort.kind === "conference") return 1;
        return left.label.localeCompare(right.label);
      })
  };
}

function sourceFacetLabel(source: PaperSource): string {
  switch (source.kind) {
    case "conference":
      return `${source.venue} ${source.year}`;
    case "arxiv":
      return "arXiv";
    case "manual":
      return "Manual upload";
    default:
      return source.source;
  }
}

/**
 * Resolve `/library/[resourceId]` to the existing paper workspace.
 *
 * The resource is authorized through the L1a-03 resolver, then gated to the
 * L1a-05 WORKSPACE release scope, then required to have its canonical
 * `WorkspacePaper` association. PRIVATE, TASK_PARTICIPANTS, cross-Workspace
 * and unknown ids all return the same 404 failure.
 */
export async function resolveLibraryCatalogResource(
  input: { userId: string; workspaceId: string; resourceId: string },
  db: LibraryAccessDatabase = prisma
): Promise<LibraryCatalogDetailResult> {
  const access = await resolveLibraryResourceAccess(
    {
      userId: input.userId,
      workspaceId: input.workspaceId,
      resourceId: input.resourceId,
      action: "read"
    },
    db
  );
  if (!access.ok) {
    return access;
  }
  if (!LIBRARY_RELEASE_SCOPES.some((scope) => scope === access.resource.accessScope)) {
    // Fail closed for PRIVATE/TASK_PARTICIPANTS without revealing the scope.
    return libraryResourceNotFoundFailure();
  }

  const workspacePaper = await db.workspacePaper.findUnique({
    where: {
      workspaceId_paperId: {
        workspaceId: input.workspaceId,
        paperId: access.resource.paperId
      }
    },
    select: { workspaceId: true, paperId: true, paper: { select: { id: true } } }
  });
  if (!workspacePaper) {
    return libraryResourceNotFoundFailure();
  }

  return {
    ok: true,
    resourceId: access.resource.id,
    paperId: workspacePaper.paperId
  };
}
