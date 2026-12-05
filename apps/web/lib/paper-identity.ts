/**
 * Central Paper identity primitives.
 *
 * `Paper` is ResearchFlow's global bibliographic identity. Every creation path
 * must derive the identity fields it writes from the functions in this module,
 * so the same article cannot be persisted under two spellings. The authoritative
 * lookup/create/lock service lives in `paper-publication.ts`.
 *
 * The rules are intentionally narrow: an identifier that does not parse is
 * treated as absent (`null`), never as an opaque identity string. Callers that
 * need to reject a malformed identifier explicitly must compare the return value
 * with the input; the batch importers deliberately treat malformed values as
 * absent so one bad feed row cannot block a sync.
 */

export type PaperIdentityInput = {
  title: string;
  doi?: string | null;
  arxivId?: string | null;
  /** Global source discriminator paired with `sourceId` (e.g. "conference"). */
  source?: string | null;
  /** Deterministic per-source id (e.g. `venue-year-title-slug`). */
  sourceId?: string | null;
};

export type CanonicalPaperIdentity = {
  /** Title as supplied (trimmed); never used for global uniqueness. */
  title: string;
  /** Lowercase, punctuation-collapsed title for Workspace-scoped matching. */
  normalizedTitle: string;
  doi: string | null;
  arxivId: string | null;
  source: string | null;
  sourceId: string | null;
};

/**
 * Canonical form for comparing paper titles across sources (arXiv digest vs
 * conference feed vs manual upload): lowercase, punctuation and whitespace
 * collapsed. Two papers with the same normalized title are treated as the
 * same article by the save-to-library duplicate check.
 *
 * A normalized title is a Workspace-scoped duplicate hint, not a global Paper
 * identity. Distinct publications can share a title; see the Paper identity
 * documentation before adding a uniqueness constraint.
 */
export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const DOI_PREFIX =
  /^(?:doi:\s*|(?:https?:\/\/)?(?:dx\.)?doi\.org\/)/i;
const DOI_BODY = /^10\.\d{4,9}\/\S+$/i;

/**
 * Canonical DOI rules (F-02):
 *
 * - surrounding whitespace is removed; empty/whitespace-only input -> null;
 * - `doi:`, `https://doi.org/`, `http://doi.org/`, `https://dx.doi.org/`
 *   and their `www`/no-scheme equivalents are stripped, case-insensitively;
 * - URL-encoded DOI URLs are decoded once (`%2F` -> `/`) when the prefix was a
 *   URL or the value still contains an encoded slash;
 * - ASCII case is folded to lowercase (DOIs are case-insensitive);
 * - the result must be `10.<4-9 digits>/<non-whitespace suffix>`; anything
 *   else is malformed and returns null. Arbitrary strings are never accepted;
 * - meaningful suffix characters (`/`, `.`, `-`, `_`, `(`, `)`, `;`, `:` and
 *   other non-whitespace characters) are preserved.
 */
export function canonicalizeDoi(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  let value = raw.trim();
  if (!value) return null;

  let fromUrl = false;
  for (;;) {
    if (/^https?:\/\//i.test(value)) fromUrl = true;
    const next = value.replace(DOI_PREFIX, "");
    if (next === value) break;
    value = next.trim();
    if (!value) return null;
  }

  // A DOI URL is allowed to percent-encode the registrant/suffix separator.
  // Decode at most once and fail closed on malformed escapes.
  if (fromUrl || /%2f/i.test(value)) {
    try {
      value = decodeURIComponent(value);
    } catch {
      return null;
    }
  }

  value = value.trim();
  if (!DOI_BODY.test(value)) return null;
  return value.toLowerCase();
}

const ARXIV_URL =
  /^(?:https?:\/\/)?(?:www\.|export\.)?arxiv\.org\/(?:abs|pdf)\/(.+)$/i;
const ARXIV_PREFIX = /^arxiv:\s*/i;
const ARXIV_VERSION = /v\d+$/i;
const ARXIV_MODERN = /^\d{4}\.\d{4,5}$/;
const ARXIV_OLD = /^[a-z][a-z-]*(?:\.[a-z]{2})?\/\d{7}$/;

/**
 * Canonical arXiv rules (F-02):
 *
 * - surrounding whitespace is removed; empty input -> null;
 * - `arXiv:` prefixes and `arxiv.org/abs|pdf` URLs are stripped;
 * - a trailing `.pdf`, query string or fragment from a URL is removed;
 * - a version suffix (`v1`, `v2`, ...) is publication version metadata, **not**
 *   part of the canonical identity, and is removed. `Paper` has no version
 *   column, so the version itself is not persisted anywhere today;
 * - ASCII case is folded to lowercase (old-style subject classes are
 *   case-insensitive);
 * - the result must be a modern id (`YYMM.NNNN[N]`) or an old-style id
 *   (`archive[.SC]/NNNNNNN`); anything else returns null.
 */
export function canonicalizeArxivId(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  let value = raw.trim();
  if (!value) return null;

  value = value.replace(ARXIV_PREFIX, "").trim();
  const url = value.match(ARXIV_URL);
  if (url?.[1]) {
    value = url[1].trim();
    try {
      value = decodeURIComponent(value);
    } catch {
      return null;
    }
  }

  value = value.split(/[?#]/, 1)[0]!.trim();
  value = value.replace(/\.pdf$/i, "").replace(/\/+$/, "").trim();
  value = value.replace(ARXIV_VERSION, "").trim();
  value = value.toLowerCase();

  if (!ARXIV_MODERN.test(value) && !ARXIV_OLD.test(value)) return null;
  return value;
}

/** Canonicalize every identity-bearing field from one raw input. */
export function canonicalizePaperIdentity(input: PaperIdentityInput): CanonicalPaperIdentity {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  return {
    title,
    normalizedTitle: normalizeTitle(title),
    doi: canonicalizeDoi(input.doi),
    arxivId: canonicalizeArxivId(input.arxivId),
    source: typeof input.source === "string" && input.source.trim() ? input.source.trim() : null,
    sourceId:
      typeof input.sourceId === "string" && input.sourceId.trim() ? input.sourceId.trim() : null
  };
}
