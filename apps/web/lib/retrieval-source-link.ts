/**
 * M6 — pure helpers for the retrieval-result → canonical-source link.
 *
 * The retrieval API already returns a canonical page locator. This module only
 * turns that locator into a bounded URL and parses the target page back on the
 * paper page. It never derives a page, section or geometry of its own.
 */

/** Parse a `?page=` value. Anything other than a positive integer is ignored. */
export function parsePositivePage(value: string | null | undefined): number | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^[1-9][0-9]{0,5}$/.test(trimmed)) return null;
  const page = Number(trimmed);
  return Number.isSafeInteger(page) ? page : null;
}

/**
 * Build the paper-page link for a retrieval result. `page` is the canonical
 * start page from the M4 citation locator; when it is absent the link simply
 * opens the paper. `source` is a navigation hint only; it never grants access.
 */
export function paperSourceHref(
  paperId: string,
  page: number | null,
  source: "search" | "agent" | "library" = "search"
): string {
  const base = `/papers/${encodeURIComponent(paperId)}?from=${source}`;
  return page !== null && page > 0 ? `${base}&page=${page}` : base;
}

export const PAPER_TABS = ["analysis", "annotations", "comments", "chat"] as const;
export type PaperTab = (typeof PAPER_TABS)[number];

/** Parse a `?tab=` value; unknown values fall back to the reader default. */
export function parsePaperTab(value: string | null | undefined): PaperTab | null {
  if (typeof value !== "string") return null;
  return (PAPER_TABS as readonly string[]).includes(value) ? (value as PaperTab) : null;
}
