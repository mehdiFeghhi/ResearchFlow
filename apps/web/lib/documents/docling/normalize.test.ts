import { describe, expect, it } from "vitest";
import { normalizeDoclingResponse } from "./normalize";
import type { DoclingBlock, DoclingPage, DoclingResponse } from "./types";

function block(overrides: Partial<DoclingBlock> & { ord: number; text: string }): DoclingBlock {
  return {
    kind: "PARAGRAPH",
    bbox: null,
    headingLevel: null,
    sectionPath: null,
    tableMeta: null,
    ...overrides
  };
}

function page(
  pageNumber: number,
  blocks: DoclingBlock[],
  textSource: DoclingPage["textSource"] = "DIRECT_TEXT"
): DoclingPage {
  return { pageNumber, widthPt: 600, heightPt: 800, rotation: 0, textSource, blocks };
}

function response(pages: DoclingPage[], overrides: Partial<DoclingResponse> = {}): DoclingResponse {
  return {
    protocolVersion: "1",
    parser: { name: "docling", version: "2.157.0", pipeline: "STANDARD" },
    ocr: null,
    pageCount: pages.length,
    pages,
    pageFailures: [],
    warnings: [],
    timings: { convertMs: 10 },
    ...overrides
  };
}

const ocrMeta = {
  enabled: true,
  provider: "vllm",
  providerVersion: "0.11.0",
  model: "ibm-granite/granite-docling-258M",
  modelVersion: "untied"
};

describe("normalizeDoclingResponse", () => {
  it("preserves page order, block order, exact offsets and structure", () => {
    const result = normalizeDoclingResponse(
      response([
        page(1, [
          block({ ord: 0, kind: "HEADING", text: "Introduction", headingLevel: 1 }),
          block({ ord: 1, text: "First paragraph" }),
          block({
            ord: 2,
            kind: "LIST",
            text: "1. item",
            sectionPath: "Introduction"
          })
        ]),
        page(2, [
          block({
            ord: 3,
            kind: "TABLE",
            text: "A | B\n1 | 2",
            tableMeta: { numRows: 2, numCols: 2 }
          })
        ])
      ])
    );

    const [first, second] = result.extraction.pages;
    expect(first!.pageNumber).toBe(1);
    expect(first!.text).toBe("Introduction\n\nFirst paragraph\n\n1. item");
    expect(first!.blocks.map((entry) => entry.kind)).toEqual(["HEADING", "PARAGRAPH", "LIST"]);
    expect(first!.blocks[0]).toMatchObject({
      headingLevel: 1,
      charStart: 0,
      charEnd: 12
    });
    expect(first!.blocks[1]).toMatchObject({ charStart: 14, charEnd: 29 });
    expect(first!.blocks[2]).toMatchObject({
      charStart: 31,
      charEnd: 38,
      sectionPath: "Introduction"
    });
    expect(first!.textSource).toBe("DIRECT_TEXT");

    expect(second!.blocks[0]).toMatchObject({
      kind: "TABLE",
      tableMeta: { numRows: 2, numCols: 2 }
    });
    expect(second!.blocks[0]!.ord).toBe(3);
  });

  it("drops whitespace-only blocks and marks the page NO_TEXT", () => {
    const result = normalizeDoclingResponse(
      response([page(1, [block({ ord: 0, text: "   \n\t" })], "NO_TEXT")])
    );
    expect(result.extraction.pages[0]!.text).toBe("");
    expect(result.extraction.pages[0]!.textSource).toBe("NO_TEXT");
    expect(result.extraction.pages[0]!.blocks).toEqual([]);
    expect(result.stats.noTextPages).toBe(1);
  });

  it("invalidates out-of-page provider geometry without dropping text", () => {
    const result = normalizeDoclingResponse(
      response([
        page(1, [
          block({
            ord: 0,
            text: "text",
            bbox: { x: 590, y: 790, w: 50, h: 50 }
          })
        ])
      ])
    );
    expect(result.extraction.pages[0]!.text).toBe("text");
    expect(result.extraction.pages[0]!.blocks[0]!.bbox).toBeNull();
  });

  it("trusts sidecar provenance: DIRECT_TEXT vs OCR by reported source", () => {
    const result = normalizeDoclingResponse(
      response(
        [
          page(1, [block({ ord: 0, text: "direct page" })], "DIRECT_TEXT"),
          page(2, [block({ ord: 1, text: "ocr page" })], "OCR")
        ],
        {
          parser: { name: "docling", version: "2.157.0", pipeline: "HYBRID" },
          ocr: ocrMeta
        }
      )
    );

    expect(result.extraction.pages[0]).toMatchObject({
      textSource: "DIRECT_TEXT",
      ocrProvider: null,
      ocrModel: null
    });
    expect(result.extraction.pages[1]).toMatchObject({
      textSource: "OCR",
      ocrProvider: "vllm",
      ocrProviderVersion: "0.11.0",
      ocrModel: "ibm-granite/granite-docling-258M",
      ocrModelVersion: "untied",
      ocrConfidence: null
    });
    expect(result.stats).toEqual({
      directPages: 1,
      ocrPages: 1,
      noTextPages: 0,
      ocrFailedPages: 0
    });
  });

  it("marks a page the sidecar labels NO_TEXT as NO_TEXT even with OCR configured", () => {
    const result = normalizeDoclingResponse(
      response([page(1, [], "NO_TEXT")], { ocr: ocrMeta })
    );
    expect(result.extraction.pages[0]).toMatchObject({
      textSource: "NO_TEXT",
      text: "",
      ocrProvider: null,
      ocrModel: null,
      ocrError: null
    });
    expect(result.stats.noTextPages).toBe(1);
  });

  it("carries OCR_FAILED provenance with a reported or default failure code", () => {
    const withCode = normalizeDoclingResponse(
      response([page(1, [], "OCR_FAILED")], {
        ocr: ocrMeta,
        pageFailures: [{ pageNumber: 1, code: "OCR_INFERENCE_FAILED" }]
      })
    );
    expect(withCode.extraction.pages[0]).toMatchObject({
      textSource: "OCR_FAILED",
      ocrError: "OCR_INFERENCE_FAILED",
      ocrProvider: "vllm"
    });
    expect(withCode.stats.ocrFailedPages).toBe(1);

    const withoutCode = normalizeDoclingResponse(
      response([page(1, [], "OCR_FAILED")], { ocr: ocrMeta })
    );
    expect(withoutCode.extraction.pages[0]!.ocrError).toBe("OCR_FAILED");
  });

  it("fills a missing physical page deterministically as NO_TEXT", () => {
    const result = normalizeDoclingResponse(
      response([page(2, [block({ ord: 0, text: "second" })])], {
        pageCount: 2
      })
    );
    expect(result.extraction.pages.map((entry) => entry.pageNumber)).toEqual([1, 2]);
    expect(result.extraction.pages[0]!.textSource).toBe("NO_TEXT");
    expect(result.extraction.pages[1]!.text).toBe("second");
  });

  it("does not fabricate heading levels or table metadata for other kinds", () => {
    const result = normalizeDoclingResponse(
      response([
        page(1, [
          block({
            ord: 0,
            kind: "PARAGRAPH",
            text: "paragraph",
            headingLevel: 2,
            tableMeta: { leaked: true }
          })
        ])
      ])
    );
    expect(result.extraction.pages[0]!.blocks[0]!.headingLevel).toBeNull();
    expect(result.extraction.pages[0]!.blocks[0]!.tableMeta).toBeNull();
  });
});
