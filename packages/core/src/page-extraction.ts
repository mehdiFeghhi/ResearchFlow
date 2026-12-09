/**
 * T3-4a — pure page-aware extraction primitives (Prisma-free, no PDF engine).
 *
 * The `unpdf` adapter in the web app produces raw page text, page metrics and
 * text-item geometry. This module performs the deterministic normalization the
 * T3-2/T3-3 persistence contract requires:
 *
 *  - page text is stored verbatim except for NUL removal (PostgreSQL UTF-8
 *    rejects NUL);
 *  - blocks carry Unicode code-point offsets only when the block text is an
 *    exact slice of the pinned page text;
 *  - bboxes are page-relative rectangles in PDF points with a top-left origin
 *    over the unrotated page, and are dropped (NULL) when they cannot be
 *    validated against the page dimensions.
 *
 * It intentionally does not guess headings, sections, tables or figures. The
 * `unpdf` fallback is a page-preserving baseline; structured inference is the
 * optional Docling STRATEGY in the web app, not this package.
 */

export type PageRotation = 0 | 90 | 180 | 270;

/** Page-level text origin. Blocks inherit their page's origin. */
export type PageTextSource = "DIRECT_TEXT" | "OCR" | "NO_TEXT" | "OCR_FAILED";

/** Rectangle in PDF points, top-left origin, relative to the unrotated page. */
export type PageBbox = {
  x: number;
  y: number;
  w: number;
  h: number;
};

/** Unrotated page media box (`page.view` in pdf.js). */
export type PageViewBox = {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
};

/**
 * Minimal geometry of one pdf.js text item. `unpdf.extractTextItems` reports
 * `x`/`y` in PDF user space (bottom-left origin) and `width`/`height` in
 * device space.
 */
export type TextItemGeometry = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type PageBlockDraft = {
  pageNumber: number;
  text: string;
  bbox: PageBbox | null;
  charStart: number | null;
  charEnd: number | null;
};

const BBOX_TOLERANCE_PT = 1;

/** Remove NUL code units only; every other character is preserved verbatim. */
export function sanitizePageText(text: string): string {
  return text.replaceAll("\u0000", "");
}

/** Code-point length (astral characters count once, unlike UTF-16 `.length`). */
export function codePointLength(text: string): number {
  return Array.from(text).length;
}

/**
 * A page has usable text only when it contains a non-whitespace character
 * after NUL removal. Zero blocks and whitespace-only blocks therefore follow
 * the same no-text policy.
 */
export function isUsablePageText(text: string): boolean {
  return sanitizePageText(text).trim().length > 0;
}

/**
 * Normalize a PDF page rotation to the T3-2 enum. Unknown/non-multiple values
 * degrade to 0 rather than being written to a CHECK-constrained column.
 */
export function normalizeRotation(value: unknown): PageRotation {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  const normalized = ((value % 360) + 360) % 360;
  if (normalized === 90 || normalized === 180 || normalized === 270) {
    return normalized;
  }
  return 0;
}

/** Validate and normalize a pdf.js page media box. */
export function normalizePageView(view: readonly number[] | null | undefined): PageViewBox | null {
  if (!view || view.length < 4) return null;
  const x0 = view[0];
  const y0 = view[1];
  const x1 = view[2];
  const y1 = view[3];
  if (
    typeof x0 !== "number" ||
    typeof y0 !== "number" ||
    typeof x1 !== "number" ||
    typeof y1 !== "number"
  ) {
    return null;
  }
  if (![x0, y0, x1, y1].every((value) => Number.isFinite(value))) {
    return null;
  }
  if (x1 <= x0 || y1 <= y0) return null;
  return { x0, y0, x1, y1 };
}

function isFiniteItem(item: TextItemGeometry): boolean {
  return [item.x, item.y, item.width, item.height].every(
    (value) => typeof value === "number" && Number.isFinite(value)
  );
}

/**
 * Union of text-item rectangles converted from bottom-left PDF coordinates to a
 * top-left, unrotated-page rectangle in PDF points.
 *
 * Returns `null` (store NULL) when geometry is empty, non-finite, zero-area, or
 * outside the page bounds beyond a one-point tolerance. Approximate layout
 * geometry is never upgraded into a claimed exact highlight (ADR-015).
 */
export function computePageBbox(
  items: readonly TextItemGeometry[],
  view: PageViewBox
): PageBbox | null {
  const pageWidth = view.x1 - view.x0;
  const pageHeight = view.y1 - view.y0;
  if (pageWidth <= 0 || pageHeight <= 0) return null;

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let valid = 0;

  for (const item of items) {
    if (!isFiniteItem(item)) return null;
    if (item.width <= 0 || item.height <= 0) continue;

    const left = item.x - view.x0;
    const top = pageHeight - (item.y - view.y0) - item.height;
    const right = left + item.width;
    const bottom = top + item.height;

    if (
      left < -BBOX_TOLERANCE_PT ||
      top < -BBOX_TOLERANCE_PT ||
      right > pageWidth + BBOX_TOLERANCE_PT ||
      bottom > pageHeight + BBOX_TOLERANCE_PT
    ) {
      return null;
    }

    minX = Math.min(minX, left);
    minY = Math.min(minY, top);
    maxX = Math.max(maxX, right);
    maxY = Math.max(maxY, bottom);
    valid += 1;
  }

  if (valid === 0) return null;

  const x = Math.max(0, minX);
  const y = Math.max(0, minY);
  const w = Math.min(pageWidth, maxX) - x;
  const h = Math.min(pageHeight, maxY) - y;
  if (w <= 0 || h <= 0) return null;

  return { x, y, w, h };
}

/**
 * Exact code-point offsets of `blockText` within `pageText`, or `null`.
 *
 * Offsets are only persisted when the slice is exact. Synthetic separators,
 * reordering or normalization therefore produce NULL rather than a misleading
 * provenance range (T3-2/T3-3 rule).
 */
export function exactCodePointOffsets(
  pageText: string,
  blockText: string
): { charStart: number; charEnd: number } | null {
  if (blockText.length === 0) return null;
  const utf16Index = pageText.indexOf(blockText);
  if (utf16Index < 0) return null;
  const charStart = codePointLength(pageText.slice(0, utf16Index));
  return { charStart, charEnd: charStart + codePointLength(blockText) };
}

/**
 * Validate a provider-supplied top-left page-relative bbox. Provider geometry
 * is never trusted blindly: invalid, non-finite, zero-area or out-of-page
 * rectangles become NULL.
 */
export function validatePageBbox(
  bbox: unknown,
  widthPt: number,
  heightPt: number
): PageBbox | null {
  if (!bbox || typeof bbox !== "object") return null;
  const value = bbox as { x?: unknown; y?: unknown; w?: unknown; h?: unknown };
  const { x, y, w, h } = value;
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    typeof w !== "number" ||
    typeof h !== "number"
  ) {
    return null;
  }
  if (![x, y, w, h].every((part) => Number.isFinite(part))) return null;
  if (w <= 0 || h <= 0) return null;
  if (x < 0 || y < 0) return null;
  if (x + w > widthPt || y + h > heightPt) return null;
  return { x, y, w, h };
}

/**
 * Build a block from already-acquired text and an optional validated bbox.
 * Used by the OCR merge path so OCR content follows the same offset and block
 * contract as direct text.
 */
export function buildTextBlock(params: {
  pageNumber: number;
  text: string;
  bbox: PageBbox | null;
}): PageBlockDraft | null {
  const text = sanitizePageText(params.text);
  if (!isUsablePageText(text)) return null;

  const offsets = exactCodePointOffsets(text, text);
  if (!offsets) return null;

  return {
    pageNumber: params.pageNumber,
    text,
    bbox: params.bbox,
    charStart: offsets.charStart,
    charEnd: offsets.charEnd
  };
}

/**
 * Build the single conservative block for one directly extracted page.
 *
 * T3-4a emits at most one `PARAGRAPH` block per page with usable text. Its text
 * is the exact page text, so the offsets are always exact; the bbox is the
 * validated union of the page's text items or NULL. Empty/whitespace-only pages
 * produce no block.
 */
export function buildPageBlock(params: {
  pageNumber: number;
  text: string;
  items: readonly TextItemGeometry[];
  view: PageViewBox;
}): PageBlockDraft | null {
  const text = sanitizePageText(params.text);
  if (!isUsablePageText(text)) return null;

  const offsets = exactCodePointOffsets(text, text);
  if (!offsets) return null;

  return {
    pageNumber: params.pageNumber,
    text,
    bbox: computePageBbox(params.items, params.view),
    charStart: offsets.charStart,
    charEnd: offsets.charEnd
  };
}
