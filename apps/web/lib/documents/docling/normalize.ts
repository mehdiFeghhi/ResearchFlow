import { createHash } from "node:crypto";
import {
  codePointLength,
  isUsablePageText,
  normalizeRotation,
  sanitizePageText,
  validatePageBbox
} from "@paper-viewer/core/page-extraction";
import type {
  ExtractedBlockDraft,
  ExtractedPageDraft,
  PageAwareExtraction
} from "../page-extraction";
import type { DoclingResponse } from "./types";

/**
 * T3-4a Docling extension — canonical normalization.
 *
 * The sidecar returns Docling-derived page blocks in reading order. This module
 * turns them into the SAME `PageAwareExtraction` contract used by unpdf:
 * verbatim page text, exact code-point offsets, validated-or-null geometry and
 * deterministic block order. No chunking, persistence or activation happens
 * here.
 *
 * Page text is assembled deterministically from the ordered block texts. A
 * block is stored only when its text is an exact slice of that page snapshot,
 * so offsets remain trustworthy. Empty/whitespace-only blocks are dropped and
 * a page with no usable block becomes `NO_TEXT`.
 */

export type DoclingNormalizationStats = {
  directPages: number;
  ocrPages: number;
  noTextPages: number;
  ocrFailedPages: number;
};

export type NormalizedDoclingExtraction = {
  extraction: PageAwareExtraction;
  stats: DoclingNormalizationStats;
};

const BLOCK_SEPARATOR = "\n\n";
const MAX_TABLE_META_JSON = 2 * 1024 * 1024;

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function cleanSectionPath(value: string | null): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 300) : null;
}

function cleanTableMeta(value: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!value) return null;
  try {
    const serialized = JSON.stringify(value);
    if (Buffer.byteLength(serialized, "utf8") > MAX_TABLE_META_JSON) return null;
    return value;
  } catch {
    return null;
  }
}

function buildPage(
  source: DoclingResponse["pages"][number],
  response: DoclingResponse,
  failureByPage: ReadonlyMap<number, string>
): ExtractedPageDraft {
  const widthPt = source.widthPt;
  const heightPt = source.heightPt;
  const sorted = [...source.blocks].sort((left, right) => left.ord - right.ord);
  const used: Array<{
    block: (typeof sorted)[number];
    kind: ExtractedBlockDraft["kind"];
    text: string;
    bbox: ReturnType<typeof validatePageBbox>;
    headingLevel: number | null;
    sectionPath: string | null;
    tableMeta: Record<string, unknown> | null;
  }> = [];

  for (const block of sorted) {
    const text = sanitizePageText(block.text);
    if (!isUsablePageText(text)) continue;
    const kind = block.kind;
    used.push({
      block,
      kind,
      text,
      bbox: validatePageBbox(block.bbox, widthPt, heightPt),
      headingLevel: kind === "HEADING" ? block.headingLevel : null,
      sectionPath: cleanSectionPath(block.sectionPath),
      tableMeta: kind === "TABLE" ? cleanTableMeta(block.tableMeta) : null
    });
  }

  let pageText = "";
  let cursor = 0;
  const blocks: ExtractedBlockDraft[] = used.map((entry) => {
    if (cursor > 0) {
      pageText += BLOCK_SEPARATOR;
      cursor += BLOCK_SEPARATOR.length;
    }
    const charStart = codePointLength(pageText);
    pageText += entry.text;
    cursor += entry.text.length;
    return {
      ord: 0, // assigned globally below
      kind: entry.kind,
      text: entry.text,
      bbox: entry.bbox,
      charStart,
      charEnd: charStart + codePointLength(entry.text),
      sectionPath: entry.sectionPath,
      headingLevel: entry.headingLevel,
      tableMeta: entry.tableMeta
    };
  });

  const textSource = source.textSource;
  const ocrAttempted = textSource === "OCR" || textSource === "OCR_FAILED";
  const ocrMetadata = ocrAttempted ? response.ocr : null;
  return {
    pageNumber: source.pageNumber,
    widthPt,
    heightPt,
    rotation: normalizeRotation(source.rotation),
    text: pageText,
    textSha256: sha256(pageText),
    textSource,
    ocrConfidence: null,
    ocrProvider: ocrMetadata?.provider ?? null,
    ocrProviderVersion: ocrMetadata?.providerVersion ?? null,
    ocrModel: ocrMetadata?.model ?? null,
    ocrModelVersion: ocrMetadata?.modelVersion ?? null,
    ocrError:
      textSource === "OCR_FAILED" ? failureByPage.get(source.pageNumber) ?? "OCR_FAILED" : null,
    blocks
  };
}

export function normalizeDoclingResponse(
  response: DoclingResponse
): NormalizedDoclingExtraction {
  const failureByPage = new Map(
    response.pageFailures.map((failure) => [failure.pageNumber, failure.code])
  );
  const pagesByNumber = new Map(
    response.pages.map((page) => [page.pageNumber, page] as const)
  );

  const pages: ExtractedPageDraft[] = [];
  for (let pageNumber = 1; pageNumber <= response.pageCount; pageNumber += 1) {
    const source = pagesByNumber.get(pageNumber);
    if (!source) {
      pages.push({
        pageNumber,
        widthPt: 1,
        heightPt: 1,
        rotation: 0,
        text: "",
        textSha256: sha256(""),
        textSource: "NO_TEXT",
        ocrConfidence: null,
        ocrProvider: null,
        ocrProviderVersion: null,
        ocrModel: null,
        ocrModelVersion: null,
        ocrError: failureByPage.get(pageNumber) ?? null,
        blocks: []
      });
      continue;
    }
    pages.push(buildPage(source, response, failureByPage));
  }

  let ord = 0;
  for (const page of pages) {
    page.blocks = page.blocks.map((block) => ({ ...block, ord: ord++ }));
  }

  const stats: DoclingNormalizationStats = {
    directPages: pages.filter((page) => page.textSource === "DIRECT_TEXT").length,
    ocrPages: pages.filter((page) => page.textSource === "OCR").length,
    noTextPages: pages.filter((page) => page.textSource === "NO_TEXT").length,
    ocrFailedPages: pages.filter((page) => page.textSource === "OCR_FAILED").length
  };

  return {
    extraction: {
      pageCount: pages.length,
      pages,
      engine: response.parser.name,
      engineVersion: response.parser.version
    },
    stats
  };
}
