import type { VisibilityValue } from "@paper-viewer/core/visibility";

/**
 * P3-T07 — client-side helpers for the T06 Contribution API and the T05 share
 * action. This module is deliberately React-free and backend-free: it consumes
 * the documented response contract, adds no endpoint, and performs no database
 * read. Security-sensitive decisions (visibility, ownership, workspace scope)
 * remain authoritative on the server; these helpers only mirror that contract
 * so the UI never offers an action the server would deny.
 */

export type ContributionArtifactType = "annotation" | "comment";

export type ContributionItem = {
  id: string;
  artifactType: ContributionArtifactType;
  paperId: string;
  paperTitle: string | null;
  topicIds: string[];
  author: { id: string; name: string | null };
  visibility: VisibilityValue;
  createdAt: string;
  deepLink: string;
  replyCount: number;
};

export type ContributionPage = {
  items: ContributionItem[];
  nextCursor: string | null;
  limit: number;
};

export type ContributionFilters = {
  paperId?: string;
  topicId?: string;
  memberId?: string;
  type?: ContributionArtifactType;
};

export type DeepLinkSelection = { type: ContributionArtifactType; id: string };

export type DeepLinkParams = {
  workspaceId?: string;
  artifact?: string;
  artifactId?: string;
};

/** Stable identity across the two artifact tables (ids are only unique per table). */
export function contributionKey(item: Pick<ContributionItem, "artifactType" | "id">): string {
  return `${item.artifactType}:${item.id}`;
}

/** The opaque cursor is appended verbatim; no `total`/`hasMore` is assumed. */
export function buildContributionsQuery(
  filters: ContributionFilters,
  cursor?: string | null
): string {
  const params = new URLSearchParams();
  if (filters.paperId) params.set("paperId", filters.paperId);
  if (filters.topicId) params.set("topicId", filters.topicId);
  if (filters.memberId) params.set("memberId", filters.memberId);
  if (filters.type) params.set("type", filters.type);
  if (cursor) params.set("cursor", cursor);
  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}

/**
 * Appends a page without duplicates. `nextCursor` points at the last row of the
 * previous page, so an overlap is normal; dropping repeats keeps the list stable.
 */
export function mergeContributionPages(
  existing: readonly ContributionItem[],
  incoming: readonly ContributionItem[]
): ContributionItem[] {
  const seen = new Set(existing.map(contributionKey));
  const merged = [...existing];
  for (const item of incoming) {
    const key = contributionKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
}

/** Contributor choices come only from authors already visible in the results. */
export function deriveContributorOptions(
  items: readonly ContributionItem[]
): Array<{ id: string; name: string }> {
  const byId = new Map<string, string>();
  for (const item of items) {
    byId.set(item.author.id, item.author.name ?? item.author.id);
  }
  return [...byId.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function derivePaperOptions(
  items: readonly ContributionItem[]
): Array<{ id: string; title: string }> {
  const byId = new Map<string, string>();
  for (const item of items) {
    byId.set(item.paperId, item.paperTitle ?? item.paperId);
  }
  return [...byId.entries()]
    .map(([id, title]) => ({ id, title }))
    .sort((a, b) => a.title.localeCompare(b.title));
}

/**
 * P3-T07-2 — merge a newly loaded page into the known filter choices instead of
 * rebuilding them from the current page. During a reset fetch (and after a
 * zero-result filter) the previous choices therefore remain selectable. This
 * does not widen enumeration beyond what the member has already been
 * authorized to see; it only stops the dropdown from collapsing mid-request.
 */
export function mergePaperOptions(
  existing: readonly { id: string; title: string }[],
  incoming: readonly ContributionItem[]
): Array<{ id: string; title: string }> {
  const byId = new Map(existing.map((option) => [option.id, option.title]));
  for (const item of incoming) {
    if (!byId.has(item.paperId)) byId.set(item.paperId, item.paperTitle ?? item.paperId);
  }
  return [...byId.entries()]
    .map(([id, title]) => ({ id, title }))
    .sort((a, b) => a.title.localeCompare(b.title));
}

/** P3-T07-2 counterpart for contributor choices. */
export function mergeContributorOptions(
  existing: readonly { id: string; name: string }[],
  incoming: readonly ContributionItem[]
): Array<{ id: string; name: string }> {
  const byId = new Map(existing.map((option) => [option.id, option.name]));
  for (const item of incoming) {
    if (!byId.has(item.author.id)) byId.set(item.author.id, item.author.name ?? item.author.id);
  }
  return [...byId.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Parses the T06 deep-link convention. A mismatched or absent workspace id, an
 * unrecognized artifact type and an empty id are all ignored: the paper opens
 * normally and no existence information is revealed. A valid selection whose
 * target is not in the loaded, visibility-filtered data produces one neutral
 * notice (decided by the caller).
 */
export function parseDeepLinkParams(
  params: DeepLinkParams,
  workspaceId: string
): DeepLinkSelection | null {
  const hasAny =
    params.workspaceId !== undefined || params.artifact !== undefined || params.artifactId !== undefined;
  if (!hasAny) return null;
  if (params.workspaceId !== undefined && params.workspaceId !== workspaceId) return null;
  if (params.artifact !== "annotation" && params.artifact !== "comment") return null;
  if (typeof params.artifactId !== "string" || params.artifactId.trim() === "") return null;
  return { type: params.artifact, id: params.artifactId };
}

/** DOM anchor used for comment focus after a deep link or thread expansion. */
export function commentDomId(commentId: string): string {
  return `comment-${commentId}`;
}

/** Mirrors the T05 server gate; the server remains authoritative. */
export function canShareAnnotation(
  annotation: { visibility: VisibilityValue; author: { id: string } },
  currentUserId: string,
  workspaceActive: boolean
): boolean {
  return (
    workspaceActive &&
    annotation.visibility === "PERSONAL" &&
    annotation.author.id === currentUserId
  );
}

export type ShareResult = { shared: boolean; visibility: "WORKSPACE" };

/** Posts the empty, strict T05 body; never performs an unshare or a new mutation. */
export async function shareAnnotation(
  params: { workspaceId: string; paperId: string; annotationId: string },
  fetchImpl: typeof fetch = fetch
): Promise<ShareResult> {
  const url = `/api/w/${encodeURIComponent(params.workspaceId)}/papers/${encodeURIComponent(
    params.paperId
  )}/annotations/${encodeURIComponent(params.annotationId)}/share`;
  const response = await fetchImpl(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}"
  });
  if (!response.ok) throw new Error("share failed");
  const data = (await response.json()) as { ok?: boolean; shared?: boolean; visibility?: string };
  if (!data.ok || data.visibility !== "WORKSPACE") throw new Error("share failed");
  return { shared: data.shared === true, visibility: "WORKSPACE" };
}
