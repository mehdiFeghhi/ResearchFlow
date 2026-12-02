import type { DiscussionAnchorType } from "@paper-viewer/core/discussions";

/**
 * P5-T03 — React-free helpers for the discussion client contract. Authorization
 * and anchor visibility remain server-side.
 */

export type DiscussionItemAuthor = {
  id: string | null;
  name: string;
  formerMember: boolean;
};

export type DiscussionItem = {
  id: string;
  anchorType: DiscussionAnchorType;
  anchorId: string;
  parentId: string | null;
  body: string;
  pageNumber: number | null;
  quotedText: string | null;
  deleted: boolean;
  deletedAt: string | null;
  author: DiscussionItemAuthor;
  createdAt: string;
  updatedAt: string;
};

export type DiscussionPage = {
  items: DiscussionItem[];
  nextCursor: string | null;
  limit: number;
};

export function buildDiscussionQuery(
  anchorType: DiscussionAnchorType,
  anchorId: string,
  cursor?: string | null
): string {
  const params = new URLSearchParams({ anchorType, anchorId });
  if (cursor) params.set("cursor", cursor);
  return `?${params.toString()}`;
}

export function mergeDiscussionPages(
  existing: readonly DiscussionItem[],
  incoming: readonly DiscussionItem[]
): DiscussionItem[] {
  const seen = new Set(existing.map((item) => item.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }
  return merged;
}

/**
 * Replies are stored flat and ordered by creation time. Indentation is derived
 * from the loaded parent chain; an unknown parent (not in the current page) is
 * treated as a root so a bounded page never renders an unbounded indent.
 */
export function discussionDepth(
  item: DiscussionItem,
  byId: ReadonlyMap<string, DiscussionItem>
): number {
  let depth = 0;
  let parentId = item.parentId;
  const seen = new Set<string>([item.id]);
  while (parentId && depth < 10) {
    if (seen.has(parentId)) break;
    seen.add(parentId);
    const parent = byId.get(parentId);
    if (!parent) break;
    depth += 1;
    parentId = parent.parentId;
  }
  return depth;
}

export function indexDiscussions(
  items: readonly DiscussionItem[]
): ReadonlyMap<string, DiscussionItem> {
  return new Map(items.map((item) => [item.id, item]));
}
