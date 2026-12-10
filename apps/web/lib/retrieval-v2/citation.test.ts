import { describe, expect, it } from "vitest";
import type { CanonicalChunk } from "./canonical";
import { buildRetrievalCitation, normalizeCitationBBox, normalizePageRotation } from "./citation";

function chunk(overrides: Partial<CanonicalChunk> = {}): CanonicalChunk {
  return {
    id: "chunk-1",
    paperId: "paper-1",
    documentId: "doc-1",
    documentVersionId: "version-1",
    documentVersion: 2,
    documentSha256: "sha-document",
    documentPageCount: 12,
    chunkSetId: "set-1",
    extractionRunId: "run-1",
    extractionEngine: "unpdf",
    extractionEngineVersion: "1.6.2",
    chunkerVersion: "t3-3.1",
    ord: 4,
    text: "Canonical text",
    blockKind: "PARAGRAPH",
    pageNumber: 3,
    endPage: 3,
    sectionPath: "2 Methods > 2.1 Setup",
    bbox: { x: 10, y: 20, w: 100, h: 12 },
    charStart: 5,
    charEnd: 18,
    page: {
      pageNumber: 3,
      widthPt: 595.28,
      heightPt: 841.89,
      rotation: 0,
      textSource: "DIRECT_TEXT"
    },
    ...overrides
  };
}

describe("typed citation DTO", () => {
  it("maps a canonical chunk to a complete citation", () => {
    const citation = buildRetrievalCitation({ chunk: chunk(), paperTitle: "Paper One" });
    expect(citation).toMatchObject({
      chunkId: "chunk-1",
      paper: { id: "paper-1", title: "Paper One" },
      document: { id: "doc-1" },
      documentVersion: {
        id: "version-1",
        version: 2,
        current: true,
        sha256: "sha-document",
        pageCount: 12
      },
      extraction: {
        runId: "run-1",
        chunkSetId: "set-1",
        chunkerVersion: "t3-3.1",
        engine: "unpdf",
        engineVersion: "1.6.2"
      },
      locator: {
        pageNumber: 3,
        endPage: 3,
        pageRange: { from: 3, to: 3 },
        pagesComplete: true
      },
      geometry: {
        bbox: { x: 10, y: 20, w: 100, h: 12 },
        status: "available",
        coordinateSystem: "pdf-points-top-left-unrotated"
      },
      section: { path: "2 Methods > 2.1 Setup", headingLevel: null }
    });
    expect(citation.locator.pages).toEqual([
      {
        pageNumber: 3,
        widthPt: 595.28,
        heightPt: 841.89,
        rotation: 0,
        textSource: "DIRECT_TEXT"
      }
    ]);
  });

  it("represents missing geometry explicitly instead of fabricating it", () => {
    const citation = buildRetrievalCitation({
      chunk: chunk({ bbox: null }),
      paperTitle: "Paper One"
    });
    expect(citation.geometry).toEqual({
      bbox: null,
      status: "missing",
      coordinateSystem: "pdf-points-top-left-unrotated"
    });
  });

  it.each([
    ["not an object", "bbox"],
    ["array", [1, 2, 3, 4]],
    ["missing h", { x: 1, y: 2, w: 3 }],
    ["non-finite", { x: 1, y: 2, w: Number.POSITIVE_INFINITY, h: 4 }],
    ["negative width", { x: 1, y: 2, w: -3, h: 4 }],
    ["zero height", { x: 1, y: 2, w: 3, h: 0 }]
  ])("marks invalid geometry as invalid (%s)", (_label, bbox) => {
    expect(normalizeCitationBBox(bbox)).toEqual({ bbox: null, status: "invalid" });
    const citation = buildRetrievalCitation({
      chunk: chunk({ bbox }),
      paperTitle: "Paper One"
    });
    expect(citation.geometry.status).toBe("invalid");
    expect(citation.geometry.bbox).toBeNull();
  });

  it("handles page ranges and does not claim completeness when only the start page is known", () => {
    const citation = buildRetrievalCitation({
      chunk: chunk({ pageNumber: 4, endPage: 6, page: { ...chunk().page!, pageNumber: 4 } }),
      paperTitle: "Paper One"
    });
    expect(citation.locator.pageRange).toEqual({ from: 4, to: 6 });
    expect(citation.locator.pagesComplete).toBe(false);
    expect(citation.locator.pages.map((page) => page.pageNumber)).toEqual([4]);
  });

  it("normalizes only the four supported page rotations", () => {
    expect(normalizePageRotation(0)).toBe(0);
    expect(normalizePageRotation(90)).toBe(90);
    expect(normalizePageRotation(180)).toBe(180);
    expect(normalizePageRotation(270)).toBe(270);
    expect(normalizePageRotation(45)).toBeNull();
    expect(normalizePageRotation(-90)).toBeNull();
  });

  it("drops non-positive page dimensions but keeps the page identity", () => {
    const citation = buildRetrievalCitation({
      chunk: chunk({
        page: {
          pageNumber: 3,
          widthPt: 0,
          heightPt: -1,
          rotation: 45,
          textSource: "OCR"
        }
      }),
      paperTitle: "Paper One"
    });
    expect(citation.locator.pages).toEqual([
      { pageNumber: 3, widthPt: null, heightPt: null, rotation: null, textSource: "OCR" }
    ]);
  });

  it("keeps textual citation valid when the page row is unavailable", () => {
    const citation = buildRetrievalCitation({
      chunk: chunk({ page: null }),
      paperTitle: "Paper One"
    });
    expect(citation.locator.pages).toEqual([]);
    expect(citation.locator.pagesComplete).toBe(false);
    expect(citation.chunkId).toBe("chunk-1");
    expect(citation.geometry.status).toBe("available");
  });
});
