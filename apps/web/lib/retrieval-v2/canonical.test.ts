import { describe, expect, it } from "vitest";
import { isRetrievalV2BlockKind, matchesChunkFilters } from "./canonical";

describe("canonical chunk filters", () => {
  it("matches page ranges by inclusive overlap", () => {
    expect(matchesChunkFilters({ pageNumber: 3, endPage: 3, blockKind: "PARAGRAPH" })).toBe(true);
    expect(
      matchesChunkFilters(
        { pageNumber: 3, endPage: 3, blockKind: "PARAGRAPH" },
        { pageRange: { from: 3, to: 3 } }
      )
    ).toBe(true);
    expect(
      matchesChunkFilters(
        { pageNumber: 2, endPage: 4, blockKind: "PARAGRAPH" },
        { pageRange: { from: 4, to: 9 } }
      )
    ).toBe(true);
    expect(
      matchesChunkFilters(
        { pageNumber: 1, endPage: 2, blockKind: "PARAGRAPH" },
        { pageRange: { from: 3, to: 9 } }
      )
    ).toBe(false);
  });

  it("intersects block-kind filters and never widens them", () => {
    expect(
      matchesChunkFilters(
        { pageNumber: 1, endPage: 1, blockKind: "TABLE" },
        { blockKinds: ["PARAGRAPH", "TABLE"] }
      )
    ).toBe(true);
    expect(
      matchesChunkFilters(
        { pageNumber: 1, endPage: 1, blockKind: "FIGURE" },
        { blockKinds: ["PARAGRAPH", "TABLE"] }
      )
    ).toBe(false);
  });

  it("recognizes only the canonical BlockKind vocabulary", () => {
    expect(isRetrievalV2BlockKind("PARAGRAPH")).toBe(true);
    expect(isRetrievalV2BlockKind("CODE")).toBe(true);
    expect(isRetrievalV2BlockKind("UNKNOWN")).toBe(false);
  });
});
