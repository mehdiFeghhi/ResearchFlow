import { describe, expect, it } from "vitest";
import type { CanonicalChunk } from "./canonical";
import { fuseRetrievalCandidates, fusedCandidateCursorKey, reciprocalRankFusionScore } from "./fusion";

function chunk(overrides: Partial<CanonicalChunk> & Pick<CanonicalChunk, "id">): CanonicalChunk {
  return {
    id: overrides.id,
    paperId: overrides.paperId ?? "paper-1",
    documentId: overrides.documentId ?? "doc-1",
    documentVersionId: overrides.documentVersionId ?? "version-1",
    documentVersion: overrides.documentVersion ?? 1,
    documentSha256: overrides.documentSha256 ?? "sha-doc",
    documentPageCount: overrides.documentPageCount ?? 1,
    chunkSetId: overrides.chunkSetId ?? "set-1",
    extractionRunId: overrides.extractionRunId ?? "run-1",
    extractionEngine: overrides.extractionEngine ?? "test",
    extractionEngineVersion: overrides.extractionEngineVersion ?? "1",
    chunkerVersion: overrides.chunkerVersion ?? "t3-3.1",
    ord: overrides.ord ?? 0,
    text: overrides.text ?? "text",
    blockKind: overrides.blockKind ?? "PARAGRAPH",
    pageNumber: overrides.pageNumber ?? 1,
    endPage: overrides.endPage ?? 1,
    sectionPath: overrides.sectionPath ?? null,
    bbox: overrides.bbox ?? null,
    charStart: overrides.charStart ?? null,
    charEnd: overrides.charEnd ?? null,
    page: overrides.page ?? {
      pageNumber: overrides.pageNumber ?? 1,
      widthPt: 600,
      heightPt: 800,
      rotation: 0,
      textSource: "DIRECT_TEXT"
    }
  };
}

describe("reciprocal rank fusion", () => {
  it("sums both terms for a chunk present in both independent lists", () => {
    const chunks = new Map([[ "a", chunk({ id: "a" }) ]]);
    const [fused] = fuseRetrievalCandidates({
      lexical: ["a"],
      dense: ["a"],
      chunks,
      limit: 10
    });
    expect(fused).toBeDefined();
    expect(fused!.retrieval).toBe("both");
    expect(fused!.lexicalRank).toBe(0);
    expect(fused!.denseRank).toBe(0);
    expect(fused!.score).toBeCloseTo(2 / 60);
  });

  it("adds one term for a single-channel chunk and does not compare raw scores", () => {
    expect(reciprocalRankFusionScore([0])).toBeCloseTo(1 / 60);
    expect(reciprocalRankFusionScore([4])).toBeCloseTo(1 / 64);
  });

  it("unions by canonical chunk id and keeps one item per chunk", () => {
    const chunks = new Map([
      ["a", chunk({ id: "a" })],
      ["b", chunk({ id: "b" })]
    ]);
    const fused = fuseRetrievalCandidates({
      lexical: ["a", "b", "a"],
      dense: ["b", "a", "b"],
      chunks,
      limit: 10
    });
    expect(fused).toHaveLength(2);
    expect(fused.map((item) => item.chunk.id)).toEqual(["a", "b"]);
    expect(fused[0]!.score).toBeCloseTo(1 / 60 + 1 / 61);
    expect(fused[1]!.score).toBeCloseTo(1 / 60 + 1 / 61);
  });

  it("orders deterministically by score then paper, page, ord and chunk id", () => {
    const chunks = new Map([
      ["a", chunk({ id: "a", paperId: "paper-b", pageNumber: 1, ord: 0 })],
      ["b", chunk({ id: "b", paperId: "paper-a", pageNumber: 2, ord: 0 })]
    ]);
    const fused = fuseRetrievalCandidates({
      // Both chunks appear in both lists at mirrored ranks, so both have the
      // same RRF score. The tie-break must be paper, page, ord, id.
      lexical: ["a", "b"],
      dense: ["b", "a"],
      chunks,
      limit: 10
    });
    expect(fused.map((item) => item.chunk.id)).toEqual(["b", "a"]);
  });

  it("breaks a same-paper tie by page and ord", () => {
    const pageChunks = new Map([
      ["a", chunk({ id: "a", paperId: "paper-a", pageNumber: 2, ord: 0 })],
      ["b", chunk({ id: "b", paperId: "paper-a", pageNumber: 1, ord: 0 })]
    ]);
    const pageTie = fuseRetrievalCandidates({
      lexical: ["a", "b"],
      dense: ["b", "a"],
      chunks: pageChunks,
      limit: 10
    });
    expect(pageTie.map((item) => item.chunk.id)).toEqual(["b", "a"]);

    const ordChunks = new Map([
      ["a", chunk({ id: "a", paperId: "paper-a", pageNumber: 1, ord: 1 })],
      ["b", chunk({ id: "b", paperId: "paper-a", pageNumber: 1, ord: 0 })]
    ]);
    const ordTie = fuseRetrievalCandidates({
      lexical: ["a", "b"],
      dense: ["b", "a"],
      chunks: ordChunks,
      limit: 10
    });
    expect(ordTie.map((item) => item.chunk.id)).toEqual(["b", "a"]);
  });

  it("applies the per-paper cap before the global limit without reordering", () => {
    const chunks = new Map(
      Array.from({ length: 7 }, (_, index) => [
        `c${index}`,
        chunk({ id: `c${index}`, paperId: index < 6 ? "paper-1" : "paper-2", ord: index })
      ] as const)
    );
    const fused = fuseRetrievalCandidates({
      lexical: [...chunks.keys()],
      dense: [],
      chunks,
      limit: 10,
      perPaperCap: 5
    });
    expect(fused).toHaveLength(6);
    expect(fused.filter((item) => item.chunk.paperId === "paper-1")).toHaveLength(5);
    expect(fused[5]!.chunk.paperId).toBe("paper-2");
  });

  it("drops candidates that no longer resolve to canonical chunks", () => {
    const chunks = new Map([["a", chunk({ id: "a" })]]);
    const fused = fuseRetrievalCandidates({
      lexical: ["a", "missing"],
      dense: ["also-missing"],
      chunks,
      limit: 10
    });
    expect(fused.map((item) => item.chunk.id)).toEqual(["a"]);
  });

  it("paginates by keyset without duplicating or skipping under a stable list", () => {
    const chunks = new Map(
      Array.from({ length: 7 }, (_, index) => [
        `c${index}`,
        chunk({ id: `c${index}`, paperId: "paper-1", ord: index })
      ] as const)
    );
    const lexical = [...chunks.keys()];
    const first = fuseRetrievalCandidates({ lexical, dense: [], chunks, limit: 3 });
    const cursor = fusedCandidateCursorKey(first[first.length - 1]!);
    const second = fuseRetrievalCandidates({
      lexical,
      dense: [],
      chunks,
      limit: 3,
      after: cursor
    });
    const third = fuseRetrievalCandidates({
      lexical,
      dense: [],
      chunks,
      limit: 3,
      after: fusedCandidateCursorKey(second[second.length - 1]!)
    });
    const paged = [...first, ...second, ...third].map((item) => item.chunk.id);
    expect(paged).toEqual(lexical);
    expect(new Set(paged).size).toBe(paged.length);
  });

  it("applies the per-paper cap before the cursor so pages do not reopen capped items", () => {
    const chunks = new Map(
      Array.from({ length: 8 }, (_, index) => [
        `c${index}`,
        chunk({ id: `c${index}`, paperId: index < 7 ? "paper-1" : "paper-2", ord: index })
      ] as const)
    );
    const lexical = [...chunks.keys()];
    const first = fuseRetrievalCandidates({ lexical, dense: [], chunks, limit: 3, perPaperCap: 5 });
    const second = fuseRetrievalCandidates({
      lexical,
      dense: [],
      chunks,
      limit: 3,
      perPaperCap: 5,
      after: fusedCandidateCursorKey(first[first.length - 1]!)
    });
    const all = [...first, ...second];
    expect(all.filter((item) => item.chunk.paperId === "paper-1")).toHaveLength(5);
    expect(all.map((item) => item.chunk.id)).toEqual(["c0", "c1", "c2", "c3", "c4", "c7"]);
  });

  it("is deterministic when scores and page/ord tie and only chunk id differs", () => {
    const chunks = new Map([
      ["b", chunk({ id: "b", paperId: "paper-1", pageNumber: 1, ord: 0 })],
      ["a", chunk({ id: "a", paperId: "paper-1", pageNumber: 1, ord: 0 })]
    ]);
    const first = fuseRetrievalCandidates({
      lexical: ["b", "a"],
      dense: ["a", "b"],
      chunks,
      limit: 1
    });
    expect(first[0]!.chunk.id).toBe("a");
    const second = fuseRetrievalCandidates({
      lexical: ["a", "b"],
      dense: ["b", "a"],
      chunks,
      limit: 1,
      after: fusedCandidateCursorKey(first[0]!)
    });
    expect(second[0]!.chunk.id).toBe("b");
  });
});
