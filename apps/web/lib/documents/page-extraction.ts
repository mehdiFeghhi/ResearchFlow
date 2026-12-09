import { createHash } from "node:crypto";
import { extractText, extractTextItems, getDocumentProxy } from "unpdf";
import {
  buildPageBlock,
  isUsablePageText,
  normalizePageView,
  normalizeRotation,
  sanitizePageText,
  type PageBbox,
  type PageRotation,
  type PageTextSource
} from "@paper-viewer/core/page-extraction";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";

/**
 * T3-4a — `unpdf` page-aware adapter.
 *
 * This is the deterministic local fallback engine. It reads one pinned PDF byte
 * buffer and returns page text, page dimensions/rotation and at most one
 * page-wide conservative block per non-empty page. It performs no network
 * call, no model call and no OCR. Docling structured parsing is the optional
 * STRUCTURED strategy in `lib/documents/docling`.
 *
 * The adapter never logs text, page contents or PDF bytes.
 */

export const UNPDF_ENGINE = "unpdf";
export const UNPDF_ENGINE_VERSION = "1.6.2";

export type ExtractedBlockKind =
  | "PARAGRAPH"
  | "HEADING"
  | "TABLE"
  | "FIGURE"
  | "LIST"
  | "CODE";

export type ExtractedBlockDraft = {
  ord: number;
  kind: ExtractedBlockKind;
  text: string;
  bbox: PageBbox | null;
  charStart: number | null;
  charEnd: number | null;
  sectionPath: string | null;
  headingLevel: number | null;
  tableMeta: Record<string, unknown> | null;
};

export type ExtractedPageDraft = {
  pageNumber: number;
  widthPt: number;
  heightPt: number;
  rotation: PageRotation;
  text: string;
  textSha256: string;
  textSource: PageTextSource;
  ocrConfidence: number | null;
  ocrProvider: string | null;
  ocrProviderVersion: string | null;
  ocrModel: string | null;
  ocrModelVersion: string | null;
  ocrError: string | null;
  blocks: ExtractedBlockDraft[];
};

export type PageAwareExtraction = {
  pageCount: number;
  pages: ExtractedPageDraft[];
  engine: string;
  engineVersion: string;
  strategy?: string;
};

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export type PageAwareExtractionContext = {
  workspaceId?: string;
  paperId?: string;
  operation?: string;
};

const log = createLogger({ category: "DOCUMENT_EXTRACTION", subsystem: "EXTRACTION" });

/**
 * Extract every page from pinned bytes. The byte array is copied because
 * pdf.js may detach the underlying `ArrayBuffer`.
 */
export async function extractPageAwarePdf(
  bytes: Uint8Array,
  context: PageAwareExtractionContext = {}
): Promise<PageAwareExtraction> {
  const startedAt = Date.now();
  const base = {
    ...(context.workspaceId ? { workspaceId: context.workspaceId } : {}),
    ...(context.paperId ? { resourceType: "Paper", resourceId: context.paperId } : {}),
    operation: context.operation ?? "extractPageAwarePdf"
  };

  log.info(LOG_EVENTS.EXTRACTION_STARTED, {
    ...base,
    message: "Page-aware PDF extraction started",
    metadata: { byteLength: bytes.byteLength }
  });
  log.debug(LOG_EVENTS.EXTRACTION_PARSER_SELECTED, {
    ...base,
    message: "PDF parser selected",
    metadata: { parser: UNPDF_ENGINE, mergePages: false, pageBounded: true }
  });

  const pdf = await getDocumentProxy(new Uint8Array(bytes)).catch((error: unknown) => {
    log.error(LOG_EVENTS.EXTRACTION_FAILED, {
      ...base,
      message: "Page-aware PDF extraction failed to open the document",
      durationMs: Date.now() - startedAt,
      error,
      metadata: { parser: UNPDF_ENGINE, byteLength: bytes.byteLength }
    });
    throw error;
  });
  try {
    const { text: pageTexts, totalPages } = await extractText(pdf, { mergePages: false });
    const { items } = await extractTextItems(pdf);

    const pages: ExtractedPageDraft[] = [];
    let ord = 0;

    for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const view = normalizePageView(page.view);
      if (!view) {
        throw new Error(`PDF page ${pageNumber} has invalid page geometry`);
      }

      const text = sanitizePageText(pageTexts[pageNumber - 1] ?? "");
      const block = buildPageBlock({
        pageNumber,
        text,
        items: items[pageNumber - 1] ?? [],
        view
      });

      pages.push({
        pageNumber,
        widthPt: view.x1 - view.x0,
        heightPt: view.y1 - view.y0,
        rotation: normalizeRotation(page.rotate),
        text,
        textSha256: sha256(text),
        textSource: isUsablePageText(text) ? "DIRECT_TEXT" : "NO_TEXT",
        ocrConfidence: null,
        ocrProvider: null,
        ocrProviderVersion: null,
        ocrModel: null,
        ocrModelVersion: null,
        ocrError: null,
        blocks: block
          ? [
              {
                ord: ord++,
                kind: "PARAGRAPH",
                text: block.text,
                bbox: block.bbox,
                charStart: block.charStart,
                charEnd: block.charEnd,
                sectionPath: null,
                headingLevel: null,
                tableMeta: null
              }
            ]
          : []
      });
    }

    const blockCount = pages.reduce((total, page) => total + page.blocks.length, 0);
    log.info(LOG_EVENTS.EXTRACTION_COMPLETED, {
      ...base,
      message: "Page-aware PDF extraction completed",
      durationMs: Date.now() - startedAt,
      metadata: {
        parser: UNPDF_ENGINE,
        pages: pages.length,
        blocks: blockCount,
        emptyPages: pages.filter((page) => page.text.length === 0).length
      }
    });
    if (blockCount === 0) {
      log.warn(LOG_EVENTS.EXTRACTION_OCR_REQUIRED, {
        ...base,
        message: "PDF contains no extractable text; OCR may be required",
        durationMs: Date.now() - startedAt,
        metadata: { parser: UNPDF_ENGINE, pages: pages.length, ocrRequired: true }
      });
    }

    return {
      pageCount: pages.length,
      pages,
      engine: UNPDF_ENGINE,
      engineVersion: UNPDF_ENGINE_VERSION,
      strategy: "FAST_TEXT"
    };
  } catch (error) {
    log.error(LOG_EVENTS.EXTRACTION_FAILED, {
      ...base,
      message: "Page-aware PDF extraction failed",
      durationMs: Date.now() - startedAt,
      error,
      metadata: { parser: UNPDF_ENGINE, byteLength: bytes.byteLength }
    });
    throw error;
  } finally {
    await pdf.destroy();
  }
}
