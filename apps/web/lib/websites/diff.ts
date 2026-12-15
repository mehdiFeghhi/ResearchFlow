/**
 * Pure website snapshot change detection and bounded version comparison.
 *
 * Headers (ETag/Last-Modified) are only conditional-fetch hints; a 200 response
 * is always compared by normalized extracted text and metadata because many
 * sites emit unreliable or changing cache headers.
 */
export type WebsiteExtractionStatusValue = "READY" | "FAILED";
export type WebsiteAccessStatusValue = "PUBLIC" | "EMBED_BLOCKED" | "ACCESS_RESTRICTED" | "UNAVAILABLE";
export type WebsiteChangeStatusValue =
  | "INITIAL"
  | "UNCHANGED"
  | "METADATA_ONLY"
  | "CONTENT_CHANGED"
  | "UNAVAILABLE"
  | "ACCESS_RESTRICTED"
  | "EXTRACTION_FAILED";

export type WebsiteComparableSnapshot = {
  extractionStatus: WebsiteExtractionStatusValue;
  accessStatus: WebsiteAccessStatusValue;
  errorCode?: string | null;
  httpStatus?: number | null;
  textContent?: string | null;
  title?: string | null;
  description?: string | null;
  author?: string | null;
  publishedAt?: string | string[] | Date | null;
  language?: string | null;
  siteName?: string | null;
};

export function normalizeWebsiteText(text: string | null | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

function normalizedDate(value: WebsiteComparableSnapshot["publishedAt"]): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(typeof value === "string" ? value : String(value));
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

function cleanMeta(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.replace(/\s+/g, " ").trim();
  return trimmed.length > 0 ? trimmed : null;
}

export type WebsiteMetadataField =
  | "title"
  | "description"
  | "author"
  | "publishedAt"
  | "language"
  | "siteName";

export function compareWebsiteMetadata(
  previous: WebsiteComparableSnapshot | null,
  next: WebsiteComparableSnapshot
): Array<{ field: WebsiteMetadataField; before: string | null; after: string | null }> {
  const changes: Array<{ field: WebsiteMetadataField; before: string | null; after: string | null }> = [];
  const valueOf = (snapshot: WebsiteComparableSnapshot | null, field: WebsiteMetadataField): string | null => {
    if (!snapshot) return null;
    if (field === "publishedAt") return normalizedDate(snapshot.publishedAt);
    return cleanMeta(snapshot[field] as string | null | undefined);
  };
  for (const field of ["title", "description", "author", "publishedAt", "language", "siteName"] as const) {
    const before = valueOf(previous, field);
    const after = valueOf(next, field);
    if (before !== after) changes.push({ field, before, after });
  }
  return changes;
}

const EXTRACTION_FAILURES = new Set([
  "no_readable_text",
  "unsupported_content_type",
  "pdf_belongs_to_document_reader",
  "compressed_body_rejected"
]);

export function failureChangeStatus(input: WebsiteComparableSnapshot): WebsiteChangeStatusValue {
  if (input.accessStatus === "ACCESS_RESTRICTED" || input.httpStatus === 401 || input.httpStatus === 402 || input.httpStatus === 403) {
    return "ACCESS_RESTRICTED";
  }
  if (input.errorCode && EXTRACTION_FAILURES.has(input.errorCode)) return "EXTRACTION_FAILED";
  if (input.errorCode === "no_readable_text") return "EXTRACTION_FAILED";
  return "UNAVAILABLE";
}

export function classifyWebsiteChange(input: {
  previous: WebsiteComparableSnapshot | null;
  next: WebsiteComparableSnapshot;
  notModified?: boolean;
}): WebsiteChangeStatusValue {
  const { previous, next } = input;
  if (next.extractionStatus !== "READY" || !next.textContent || next.textContent.trim().length === 0) {
    return failureChangeStatus(next);
  }
  if (!previous || previous.extractionStatus !== "READY" || previous.textContent === null) {
    return previous === null ? "INITIAL" : "CONTENT_CHANGED";
  }
  if (input.notModified) return "UNCHANGED";
  if (normalizeWebsiteText(previous.textContent) !== normalizeWebsiteText(next.textContent)) {
    return "CONTENT_CHANGED";
  }
  return compareWebsiteMetadata(previous, next).length > 0 ? "METADATA_ONLY" : "UNCHANGED";
}

export type DiffSegment = { type: "unchanged" | "added" | "removed"; text: string };

export type ParagraphDiff = {
  segments: DiffSegment[];
  stats: {
    paragraphsAdded: number;
    paragraphsRemoved: number;
    paragraphsUnchanged: number;
    truncated: boolean;
  };
};

const MAX_DIFF_PARAGRAPHS = 800;

function paragraphsOf(text: string): { paragraphs: string[]; truncated: boolean } {
  const trimmed = text.replace(/\r\n/g, "\n").trim();
  if (!trimmed) return { paragraphs: [], truncated: false };
  let blocks = trimmed.split(/\n\s*\n+/).map((part) => part.trim()).filter(Boolean);
  if (blocks.length === 1 && trimmed.includes("\n")) {
    blocks = trimmed.split(/\n+/).map((part) => part.trim()).filter(Boolean);
  }
  if (blocks.length > MAX_DIFF_PARAGRAPHS) {
    return { paragraphs: blocks.slice(0, MAX_DIFF_PARAGRAPHS), truncated: true };
  }
  return { paragraphs: blocks, truncated: false };
}

/**
 * Paragraph-level LCS diff over bounded extracted text. Returns ordered
 * segments with adjacent same-kind runs merged so a UI can render a readable
 * comparison without treating two unavailable snapshots as identical.
 */
export function diffParagraphs(beforeText: string | null | undefined, afterText: string | null | undefined): ParagraphDiff {
  const before = paragraphsOf(beforeText ?? "");
  const after = paragraphsOf(afterText ?? "");
  const a = before.paragraphs;
  const b = after.paragraphs;
  const n = a.length;
  const m = b.length;
  const widths = m + 1;
  const dp = new Int32Array((n + 1) * widths);
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i * widths + j] =
        a[i] === b[j]
          ? dp[(i + 1) * widths + (j + 1)]! + 1
          : Math.max(dp[(i + 1) * widths + j]!, dp[i * widths + (j + 1)]!);
    }
  }
  const raw: DiffSegment[] = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;
  let unchanged = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      raw.push({ type: "unchanged", text: a[i]! });
      unchanged += 1;
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * widths + j]! >= dp[i * widths + (j + 1)]!) {
      raw.push({ type: "removed", text: a[i]! });
      removed += 1;
      i += 1;
    } else {
      raw.push({ type: "added", text: b[j]! });
      added += 1;
      j += 1;
    }
  }
  while (i < n) {
    raw.push({ type: "removed", text: a[i]! });
    removed += 1;
    i += 1;
  }
  while (j < m) {
    raw.push({ type: "added", text: b[j]! });
    added += 1;
    j += 1;
  }
  const segments: DiffSegment[] = [];
  for (const segment of raw) {
    const last = segments[segments.length - 1];
    if (last && last.type === segment.type) last.text += `\n\n${segment.text}`;
    else segments.push({ ...segment });
  }
  return {
    segments,
    stats: {
      paragraphsAdded: added,
      paragraphsRemoved: removed,
      paragraphsUnchanged: unchanged,
      truncated: before.truncated || after.truncated
    }
  };
}
