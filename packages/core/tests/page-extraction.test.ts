import { describe, expect, it } from "vitest";
import {
  buildPageBlock,
  buildTextBlock,
  codePointLength,
  computePageBbox,
  exactCodePointOffsets,
  isUsablePageText,
  normalizePageView,
  normalizeRotation,
  sanitizePageText,
  validatePageBbox
} from "../src/page-extraction";

/**
 * T3-4a pure page-extraction tests.
 *
 * These cover the provenance rules the database contract relies on: NUL
 * removal, code-point (not UTF-16) offsets, and conservative bbox validation.
 */
describe("sanitizePageText", () => {
  it("removes NUL only and preserves all other characters", () => {
    expect(sanitizePageText("a\u0000b\nc\u0000")).toBe("ab\nc");
    expect(sanitizePageText("日本語 テキスト")).toBe("日本語 テキスト");
  });
});

describe("isUsablePageText", () => {
  it("treats empty and whitespace-only text as unusable", () => {
    expect(isUsablePageText("")).toBe(false);
    expect(isUsablePageText("   \n\t")).toBe(false);
    expect(isUsablePageText("\u0000  ")).toBe(false);
    expect(isUsablePageText("x")).toBe(true);
    expect(isUsablePageText("日本語")).toBe(true);
  });
});

describe("validatePageBbox", () => {
  it("accepts a valid top-left page-relative rectangle", () => {
    expect(validatePageBbox({ x: 10, y: 20, w: 100, h: 30 }, 612, 792)).toEqual({
      x: 10,
      y: 20,
      w: 100,
      h: 30
    });
  });

  it("rejects invalid, zero-area or out-of-page provider geometry", () => {
    expect(validatePageBbox(null, 612, 792)).toBeNull();
    expect(validatePageBbox({ x: 1, y: 1, w: 0, h: 10 }, 612, 792)).toBeNull();
    expect(validatePageBbox({ x: -1, y: 1, w: 10, h: 10 }, 612, 792)).toBeNull();
    expect(validatePageBbox({ x: 10, y: 10, w: 700, h: 10 }, 612, 792)).toBeNull();
    expect(validatePageBbox({ x: 10, y: 10, w: 10, h: 800 }, 612, 792)).toBeNull();
  });
});

describe("normalizeRotation", () => {
  it("accepts only the four T3-2 rotations", () => {
    expect(normalizeRotation(0)).toBe(0);
    expect(normalizeRotation(90)).toBe(90);
    expect(normalizeRotation(180)).toBe(180);
    expect(normalizeRotation(270)).toBe(270);
    expect(normalizeRotation(360)).toBe(0);
    expect(normalizeRotation(-90)).toBe(270);
  });

  it("degrades unknown values to 0 instead of violating the CHECK", () => {
    expect(normalizeRotation(45)).toBe(0);
    expect(normalizeRotation(Number.NaN)).toBe(0);
    expect(normalizeRotation("90")).toBe(0);
    expect(normalizeRotation(undefined)).toBe(0);
  });
});

describe("normalizePageView", () => {
  it("accepts a normal media box", () => {
    expect(normalizePageView([0, 0, 612, 792])).toEqual({ x0: 0, y0: 0, x1: 612, y1: 792 });
  });

  it("rejects missing, non-finite or non-positive boxes", () => {
    expect(normalizePageView(null)).toBeNull();
    expect(normalizePageView([0, 0, 0])).toBeNull();
    expect(normalizePageView([0, 0, 0, 792])).toBeNull();
    expect(normalizePageView([0, 0, 612, Number.POSITIVE_INFINITY])).toBeNull();
    expect(normalizePageView([0, 0, 612, 792, 1])).toEqual({ x0: 0, y0: 0, x1: 612, y1: 792 });
  });
});

describe("computePageBbox", () => {
  const view = { x0: 0, y0: 0, x1: 612, y1: 792 };

  it("converts bottom-left PDF coordinates to a top-left rectangle", () => {
    expect(computePageBbox([{ x: 100, y: 700, width: 200, height: 10 }], view)).toEqual({
      x: 100,
      y: 82,
      w: 200,
      h: 10
    });
  });

  it("unions multiple items", () => {
    const bbox = computePageBbox(
      [
        { x: 100, y: 700, width: 100, height: 10 },
        { x: 250, y: 650, width: 50, height: 20 }
      ],
      view
    );
    expect(bbox).toEqual({ x: 100, y: 82, w: 200, h: 60 });
  });

  it("drops geometry that is outside the page", () => {
    expect(computePageBbox([{ x: 600, y: 700, width: 100, height: 10 }], view)).toBeNull();
    expect(computePageBbox([{ x: 10, y: 790, width: 100, height: 10 }], view)).toBeNull();
    expect(computePageBbox([{ x: -100, y: 700, width: 100, height: 10 }], view)).toBeNull();
  });

  it("drops non-finite or empty geometry", () => {
    expect(computePageBbox([], view)).toBeNull();
    expect(computePageBbox([{ x: Number.NaN, y: 0, width: 1, height: 1 }], view)).toBeNull();
    expect(computePageBbox([{ x: 10, y: 10, width: 0, height: 0 }], view)).toBeNull();
  });

  it("supports pages whose media box does not start at the origin", () => {
    expect(
      computePageBbox([{ x: 20, y: 90, width: 10, height: 10 }], {
        x0: 10,
        y0: 0,
        x1: 110,
        y1: 100
      })
    ).toEqual({ x: 10, y: 0, w: 10, h: 10 });
  });
});

describe("exactCodePointOffsets", () => {
  it("returns exact code-point offsets for an exact slice", () => {
    const page = "alpha beta gamma";
    expect(exactCodePointOffsets(page, "beta")).toEqual({ charStart: 6, charEnd: 10 });
  });

  it("does not count astral characters as two", () => {
    const page = "a😀b";
    expect(codePointLength(page)).toBe(3);
    expect(exactCodePointOffsets(page, "😀b")).toEqual({ charStart: 1, charEnd: 3 });
  });

  it("handles CJK text", () => {
    const page = "研究论文 方法";
    expect(exactCodePointOffsets(page, "论文")).toEqual({ charStart: 2, charEnd: 4 });
  });

  it("returns null when the text is not an exact slice", () => {
    expect(exactCodePointOffsets("alpha beta", "beta gamma")).toBeNull();
    expect(exactCodePointOffsets("alpha", "")).toBeNull();
  });
});

describe("buildTextBlock", () => {
  it("builds an OCR-equivalent block with exact offsets and a validated bbox", () => {
    expect(
      buildTextBlock({
        pageNumber: 4,
        text: "ocr text",
        bbox: { x: 5, y: 6, w: 100, h: 20 }
      })
    ).toEqual({
      pageNumber: 4,
      text: "ocr text",
      bbox: { x: 5, y: 6, w: 100, h: 20 },
      charStart: 0,
      charEnd: 8
    });
  });

  it("returns null for empty or whitespace-only OCR text", () => {
    expect(buildTextBlock({ pageNumber: 1, text: "  ", bbox: null })).toBeNull();
  });
});

describe("buildPageBlock", () => {
  const view = { x0: 0, y0: 0, x1: 612, y1: 792 };

  it("emits the exact page text with exact offsets and a validated bbox", () => {
    const block = buildPageBlock({
      pageNumber: 2,
      text: "日本語\nworld",
      items: [{ x: 50, y: 700, width: 200, height: 12 }],
      view
    });
    expect(block).toEqual({
      pageNumber: 2,
      text: "日本語\nworld",
      bbox: { x: 50, y: 80, w: 200, h: 12 },
      charStart: 0,
      charEnd: 9
    });
  });

  it("returns null for an empty page (no fabricated block)", () => {
    expect(
      buildPageBlock({ pageNumber: 1, text: "\u0000", items: [], view })
    ).toBeNull();
  });

  it("returns null for a whitespace-only page (same no-text policy)", () => {
    expect(
      buildPageBlock({ pageNumber: 1, text: "   \n\t", items: [], view })
    ).toBeNull();
  });

  it("keeps the text and offsets but nulls an invalid bbox", () => {
    const block = buildPageBlock({
      pageNumber: 1,
      text: "text",
      items: [{ x: 999, y: 700, width: 50, height: 10 }],
      view
    });
    expect(block).toEqual({
      pageNumber: 1,
      text: "text",
      bbox: null,
      charStart: 0,
      charEnd: 4
    });
  });
});
