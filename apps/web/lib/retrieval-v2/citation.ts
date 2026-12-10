/**
 * M4 — typed citation construction from a canonically revalidated chunk.
 *
 * This module is pure: it never reads Qdrant, never reads the database and
 * never invents metadata. Every value comes from the `CanonicalChunk` that
 * `canonical.ts` already proved current and authorized.
 *
 * Geometry contract:
 *   - coordinates are PDF points;
 *   - origin is the top-left corner of the unrotated page;
 *   - the canonical bbox shape is `{ x, y, w, h }` (matching
 *     `ExtractionBlock.bbox` / `DocumentChunk.bbox`);
 *   - a missing bbox is `status = "missing"`;
 *   - a present but malformed bbox is `status = "invalid"` and the value is
 *     dropped, never coerced or fabricated.
 */

import type { CanonicalChunk } from "./canonical";
import type {
  RetrievalV2BBox,
  RetrievalV2Citation,
  RetrievalV2CitationPage,
  RetrievalV2GeometryStatus
} from "./types";

const ALLOWED_ROTATIONS = new Set([0, 90, 180, 270]);

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Validate a canonical bbox. The canonical shape is `{ x, y, w, h }` in PDF
 * points. Zero-area boxes are rejected as invalid rather than treated as a
 * usable highlight.
 */
export function normalizeCitationBBox(value: unknown): {
  bbox: RetrievalV2BBox | null;
  status: RetrievalV2GeometryStatus;
} {
  if (value === null || value === undefined) {
    return { bbox: null, status: "missing" };
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    return { bbox: null, status: "invalid" };
  }
  const candidate = value as Record<string, unknown>;
  const { x, y, w, h } = candidate;
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(w) || !isFiniteNumber(h)) {
    return { bbox: null, status: "invalid" };
  }
  if (w <= 0 || h <= 0) {
    return { bbox: null, status: "invalid" };
  }
  return { bbox: { x, y, w, h }, status: "available" };
}

export function normalizePageRotation(value: number): 0 | 90 | 180 | 270 | null {
  return ALLOWED_ROTATIONS.has(value) ? (value as 0 | 90 | 180 | 270) : null;
}

function normalizeCitationPage(chunk: CanonicalChunk): RetrievalV2CitationPage | null {
  if (!chunk.page) return null;
  const width = chunk.page.widthPt;
  const height = chunk.page.heightPt;
  return {
    pageNumber: chunk.page.pageNumber,
    widthPt: isFiniteNumber(width) && width > 0 ? width : null,
    heightPt: isFiniteNumber(height) && height > 0 ? height : null,
    rotation: normalizePageRotation(chunk.page.rotation),
    textSource: chunk.page.textSource ?? null
  };
}

/**
 * Build the typed citation for one canonical chunk.
 *
 * `pages` contains the canonical start-page geometry. Current T3-3 chunking
 * writes single-page chunks (`endPage === pageNumber`); if a future chunker
 * spans pages, `pagesComplete` is false until the extra page rows are loaded,
 * so the gap is explicit rather than hidden.
 */
export function buildRetrievalCitation(input: {
  chunk: CanonicalChunk;
  paperTitle: string;
}): RetrievalV2Citation {
  const { chunk } = input;
  const geometry = normalizeCitationBBox(chunk.bbox);
  const page = normalizeCitationPage(chunk);
  const pages = page && page.pageNumber >= chunk.pageNumber && page.pageNumber <= chunk.endPage
    ? [page]
    : [];
  const pagesComplete =
    chunk.endPage === chunk.pageNumber && pages.length === 1 && page !== null;

  return {
    chunkId: chunk.id,
    paper: { id: chunk.paperId, title: input.paperTitle },
    document: { id: chunk.documentId },
    documentVersion: {
      id: chunk.documentVersionId,
      version: chunk.documentVersion,
      current: true,
      sha256: chunk.documentSha256 ?? null,
      pageCount: chunk.documentPageCount ?? null
    },
    extraction: {
      runId: chunk.extractionRunId,
      chunkSetId: chunk.chunkSetId,
      chunkerVersion: chunk.chunkerVersion,
      engine: chunk.extractionEngine ?? null,
      engineVersion: chunk.extractionEngineVersion ?? null
    },
    locator: {
      pageNumber: chunk.pageNumber,
      endPage: chunk.endPage,
      pageRange: { from: chunk.pageNumber, to: chunk.endPage },
      pages,
      pagesComplete
    },
    geometry: {
      bbox: geometry.bbox,
      status: geometry.status,
      coordinateSystem: "pdf-points-top-left-unrotated"
    },
    section: {
      path: chunk.sectionPath,
      headingLevel: null
    }
  };
}
