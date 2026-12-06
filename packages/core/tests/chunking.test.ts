import { describe, expect, it } from "vitest";
import {
  CHUNKER_VERSION,
  chunkExtractionBlocks,
  computeChunkingConfigHash,
  estimateChunkTokens,
  type ChunkSourceBlock
} from "../src/chunking";

const RUN_ID = "run_t3_3_test";

function tableLines(text: string): string[] {
  return text.split("\n").filter((line) => line.trim().length > 0);
}

function assertEveryTableRowRepresented(
  chunks: Array<{ text: string }>,
  tableText: string
): void {
  for (const row of tableLines(tableText)) {
    expect(
      chunks.some((chunk) => chunk.text.split("\n").includes(row)),
      `expected table row "${row}" to be represented in some chunk`
    ).toBe(true);
  }
}

/** A table that fits the budget must appear whole or not at all. */
function assertFittingTableIsAtomic(
  chunks: Array<{ text: string }>,
  tableText: string
): void {
  const [header, ...body] = tableLines(tableText);
  expect(header).toBeDefined();

  for (const chunk of chunks) {
    const chunkLines = chunk.text.split("\n");
    const matchedBody = body.filter((row) => chunkLines.includes(row));
    if (matchedBody.length > 0) {
      expect(matchedBody).toEqual(body);
    }
  }
}

/** Each oversized-table piece repeats the header and a contiguous body run. */
function assertOversizedTablePieces(
  chunks: Array<{ text: string }>,
  tableText: string
): void {
  const [header, ...body] = tableLines(tableText);
  expect(header).toBeDefined();
  assertEveryTableRowRepresented(chunks, tableText);

  for (const chunk of chunks) {
    const chunkLines = chunk.text.split("\n");
    const indices = body
      .map((row, index) => (chunkLines.includes(row) ? index : -1))
      .filter((index) => index >= 0);
    if (indices.length === 0) continue;

    expect(chunkLines).toContain(header);
    for (let index = 1; index < indices.length; index += 1) {
      expect(indices[index]).toBe((indices[index - 1] ?? -1) + 1);
    }
  }
}

function assertExactSourceRanges(
  chunks: Array<{ text: string; charStart: number | null; charEnd: number | null }>,
  sourceSnapshot: string
): void {
  const chars = Array.from(sourceSnapshot);
  for (const chunk of chunks) {
    if (chunk.charStart === null || chunk.charEnd === null) continue;
    expect(chars.slice(chunk.charStart, chunk.charEnd).join("")).toBe(chunk.text);
  }
}

function block(overrides: Partial<ChunkSourceBlock> & { id: string }): ChunkSourceBlock {
  return {
    pageId: `page-${overrides.pageNumber ?? 1}`,
    pageNumber: 1,
    ord: 0,
    kind: "PARAGRAPH",
    text: "",
    sectionPath: null,
    charStart: 0,
    charEnd: null,
    bbox: null,
    ...overrides
  };
}

describe("T3-3 pure chunker", () => {
  it("is deterministic for identical input", () => {
    const blocks = [
      block({ id: "b1", ord: 0, text: "alpha beta gamma delta epsilon" }),
      block({ id: "b2", ord: 1, text: "zeta eta theta iota kappa" })
    ];

    const first = chunkExtractionBlocks({
      extractionRunId: RUN_ID,
      blocks,
      options: { targetTokens: 4, overlapTokens: 1 }
    });
    const second = chunkExtractionBlocks({
      extractionRunId: RUN_ID,
      blocks,
      options: { targetTokens: 4, overlapTokens: 1 }
    });

    expect(second).toEqual(first);
    expect(first.every((chunk, index) => chunk.ord === index)).toBe(true);
    expect(new Set(first.map((chunk) => chunk.chunkKey)).size).toBe(first.length);
  });

  it("never crosses a page boundary and records start/end page", () => {
    const chunks = chunkExtractionBlocks({
      extractionRunId: RUN_ID,
      blocks: [
        block({ id: "p1", pageNumber: 1, pageId: "page-1", ord: 0, text: "one two three" }),
        block({ id: "p2", pageNumber: 2, pageId: "page-2", ord: 1, text: "four five six" })
      ],
      options: { targetTokens: 100, overlapTokens: 10 }
    });

    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toMatchObject({ pageNumber: 1, endPage: 1, pageId: "page-1" });
    expect(chunks[1]).toMatchObject({ pageNumber: 2, endPage: 2, pageId: "page-2" });
    expect(chunks[0]?.text).not.toContain("four");
    expect(chunks[1]?.text).not.toContain("one");
  });

  it("keeps a table atomic when it fits the budget", () => {
    const tableText = "Name | Value\nA | 1\nB | 2";
    const chunks = chunkExtractionBlocks({
      extractionRunId: RUN_ID,
      blocks: [
        block({ id: "t1", ord: 0, kind: "TABLE", text: tableText }),
        block({ id: "after", ord: 1, kind: "PARAGRAPH", text: "after the table" })
      ],
      options: { targetTokens: 20, overlapTokens: 4 }
    });

    const tableChunks = chunks.filter((chunk) => chunk.text.includes("Name | Value"));
    expect(tableChunks).toHaveLength(1);
    expect(tableChunks[0]?.text).toContain("B | 2");
  });

  it("splits an oversized table by row and repeats the header", () => {
    const tableText = "Name | Value\nA | 1\nB | 2\nC | 3";
    const chunks = chunkExtractionBlocks({
      extractionRunId: RUN_ID,
      blocks: [block({ id: "t1", ord: 0, kind: "TABLE", text: tableText, charStart: 100 })],
      options: { targetTokens: 6, overlapTokens: 2 }
    });

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.blockKind).toBe("TABLE");
      expect(chunk.text.startsWith("Name | Value\n")).toBe(true);
      expect(estimateChunkTokens(chunk.text)).toBeLessThanOrEqual(6);
    }
    expect(chunks.map((chunk) => chunk.text).join("\n")).toContain("C | 3");
  });

  it("applies bounded token overlap between consecutive windows", () => {
    const words = ["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta", "iota", "kappa"];
    const chunks = chunkExtractionBlocks({
      extractionRunId: RUN_ID,
      blocks: [block({ id: "b1", ord: 0, text: words.join(" "), charStart: 10 })],
      options: { targetTokens: 4, overlapTokens: 2 }
    });

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.tokenCount).toBeLessThanOrEqual(4);
    }
    expect(chunks[0]?.text).toBe("alpha beta gamma delta");
    expect(chunks[1]?.text.startsWith("gamma delta")).toBe(true);
    expect(chunks[0]?.charEnd).toBe(10 + "alpha beta gamma delta".length);
  });

  it("counts CJK and astral characters as code points, not UTF-16 units", () => {
    const text = "你好世界😀再见";
    const chunks = chunkExtractionBlocks({
      extractionRunId: RUN_ID,
      blocks: [block({ id: "cjk", ord: 0, text, charStart: 50 })],
      options: { targetTokens: 3, overlapTokens: 1 }
    });

    expect(estimateChunkTokens(text)).toBe(7);
    expect(chunks[0]).toMatchObject({ charStart: 50, charEnd: 53 });
    const last = chunks[chunks.length - 1];
    expect(last?.charEnd).toBe(57);
    // The astral emoji must never be split into two lone surrogates.
    for (const chunk of chunks) {
      expect(chunk.text).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/u);
      expect(chunk.text).not.toMatch(/(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u);
    }
  });

  it("attaches a heading to following content and carries the section path", () => {
    const chunks = chunkExtractionBlocks({
      extractionRunId: RUN_ID,
      blocks: [
        block({
          id: "h1",
          ord: 0,
          kind: "HEADING",
          text: "2 Methods",
          sectionPath: "2 Methods",
          charStart: 0,
          charEnd: 10
        }),
        block({
          id: "p1",
          ord: 1,
          kind: "PARAGRAPH",
          text: "alpha beta gamma delta",
          charStart: 11,
          charEnd: 32
        })
      ],
      options: { targetTokens: 100, overlapTokens: 8 }
    });

    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.text).toContain("2 Methods");
    expect(chunks[0]?.text).toContain("alpha beta gamma delta");
    expect(chunks[0]?.sectionPath).toBe("2 Methods");
    expect(chunks[0]?.blockKind).toBe("PARAGRAPH");
  });

  it("keeps chunkKey stable for identical chunks and changes it with content", () => {
    const input = {
      extractionRunId: RUN_ID,
      blocks: [block({ id: "b1", ord: 0, text: "alpha beta gamma", charStart: 0 })],
      options: { targetTokens: 100, overlapTokens: 8 }
    };

    const first = chunkExtractionBlocks(input);
    const second = chunkExtractionBlocks(input);
    const changed = chunkExtractionBlocks({
      ...input,
      blocks: [block({ id: "b1", ord: 0, text: "alpha beta delta", charStart: 0 })]
    });

    expect(first[0]?.chunkKey).toBe(second[0]?.chunkKey);
    expect(first[0]?.chunkKey).not.toBe(changed[0]?.chunkKey);
    expect(first[0]?.chunkKey).toMatch(/^[a-f0-9]{64}$/);
  });

  it("produces a stable config hash and rejects invalid budgets", () => {
    expect(computeChunkingConfigHash()).toBe(computeChunkingConfigHash({}));
    expect(computeChunkingConfigHash({ targetTokens: 512, overlapTokens: 64 })).toBe(
      computeChunkingConfigHash({ targetTokens: 512, overlapTokens: 64 })
    );
    expect(computeChunkingConfigHash({ targetTokens: 10, overlapTokens: 2 })).not.toBe(
      computeChunkingConfigHash({ targetTokens: 10, overlapTokens: 3 })
    );

    expect(() => chunkExtractionBlocks({ extractionRunId: RUN_ID, blocks: [], options: { targetTokens: 0 } })).toThrow(RangeError);
    expect(() =>
      chunkExtractionBlocks({
        extractionRunId: RUN_ID,
        blocks: [],
        options: { targetTokens: 4, overlapTokens: 4 }
      })
    ).toThrow(RangeError);
  });

  it("exposes the chunker version used in chunkKey provenance", () => {
    const chunks = chunkExtractionBlocks({
      extractionRunId: RUN_ID,
      blocks: [block({ id: "b1", ord: 0, text: "alpha" })],
      chunkerVersion: CHUNKER_VERSION
    });
    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.chunkKey).toMatch(/^[a-f0-9]{64}$/);
  });

  it("keeps chunkerVersion and configHash in the idempotency identity", () => {
    expect(CHUNKER_VERSION).toBe("t3-3.3");
    expect(computeChunkingConfigHash({ targetTokens: 3, overlapTokens: 0 })).not.toBe(
      computeChunkingConfigHash({ targetTokens: 4, overlapTokens: 0 })
    );

    const input = {
      extractionRunId: RUN_ID,
      blocks: [block({ id: "b1", ord: 0, text: "alpha beta gamma" })]
    };
    const current = chunkExtractionBlocks({ ...input, chunkerVersion: CHUNKER_VERSION });
    const future = chunkExtractionBlocks({ ...input, chunkerVersion: "t3-3.999" });
    expect(current[0]?.chunkKey).not.toBe(future[0]?.chunkKey);
  });

  it("does not lose table rows when a heading precedes a table at the target boundary", () => {
    const tableText = "T1\nT2\nT3";
    const chunks = chunkExtractionBlocks({
      extractionRunId: "audit",
      blocks: [
        block({
          id: "h",
          ord: 0,
          kind: "HEADING",
          text: "H",
          sectionPath: "S",
          charStart: 0,
          charEnd: 1
        }),
        block({
          id: "t",
          ord: 1,
          kind: "TABLE",
          text: tableText,
          sectionPath: "S",
          charStart: 2,
          charEnd: 10
        })
      ],
      options: { targetTokens: 3, overlapTokens: 0 }
    });

    assertEveryTableRowRepresented(chunks, tableText);
    assertFittingTableIsAtomic(chunks, tableText);
    expect(chunks.map((chunk) => chunk.text).join("\n")).toContain("T2");
    expect(chunks.map((chunk) => chunk.text).join("\n")).toContain("T3");
  });

  it("preserves heading/table atomicity with overlapTokens=64", () => {
    const tableText = "T1\nT2\nT3";
    const prefix = Array.from({ length: 69 }, (_, index) => `w${index}`).join(" ");
    const headingStart = prefix.length + 1;
    const tableStart = headingStart + 2;

    const chunks = chunkExtractionBlocks({
      extractionRunId: RUN_ID,
      blocks: [
        block({
          id: "prefix",
          ord: 0,
          text: prefix,
          charStart: 0,
          charEnd: prefix.length
        }),
        block({
          id: "h",
          ord: 1,
          kind: "HEADING",
          text: "H",
          sectionPath: "S",
          charStart: headingStart,
          charEnd: headingStart + 1
        }),
        block({
          id: "t",
          ord: 2,
          kind: "TABLE",
          text: tableText,
          sectionPath: "S",
          charStart: tableStart,
          charEnd: tableStart + Array.from(tableText).length
        })
      ],
      options: { targetTokens: 70, overlapTokens: 64 }
    });

    assertEveryTableRowRepresented(chunks, tableText);
    assertFittingTableIsAtomic(chunks, tableText);
    expect(chunks.length).toBeGreaterThan(1);
  });

  it("keeps heading attachment from splitting an oversized table piece", () => {
    const tableText = "Th\nA\nB\nC\nD\nE\nF";
    const chunks = chunkExtractionBlocks({
      extractionRunId: RUN_ID,
      blocks: [
        block({
          id: "h",
          ord: 0,
          kind: "HEADING",
          text: "H",
          sectionPath: "S",
          charStart: 0,
          charEnd: 1
        }),
        block({
          id: "t",
          ord: 1,
          kind: "TABLE",
          text: tableText,
          sectionPath: "S",
          charStart: 2,
          charEnd: 2 + Array.from(tableText).length
        })
      ],
      options: { targetTokens: 4, overlapTokens: 0 }
    });

    assertOversizedTablePieces(chunks, tableText);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.tokenCount >= 1)).toBe(true);
  });

  it("keeps complete tables at the beginning and end of a chunk window", () => {
    const firstTable = "A\n1\n2";
    const secondTable = "B\n3\n4";
    const chunks = chunkExtractionBlocks({
      extractionRunId: RUN_ID,
      blocks: [
        block({ id: "t1", ord: 0, kind: "TABLE", text: firstTable, charStart: 0 }),
        block({ id: "p", ord: 1, text: "p q r s", charStart: 20 }),
        block({
          id: "t2",
          ord: 2,
          kind: "TABLE",
          text: secondTable,
          charStart: 40
        })
      ],
      options: { targetTokens: 4, overlapTokens: 0 }
    });

    assertFittingTableIsAtomic(chunks, firstTable);
    assertFittingTableIsAtomic(chunks, secondTable);
    assertEveryTableRowRepresented(chunks, firstTable);
    assertEveryTableRowRepresented(chunks, secondTable);
    expect(chunks[0]?.text).toContain(firstTable);
    expect(chunks.some((chunk) => chunk.text.includes(secondTable))).toBe(true);
  });

  it("keeps multiple adjacent tables and headings atomic", () => {
    const firstTable = "A\n1\n2";
    const secondTable = "B\n3\n4";
    const chunks = chunkExtractionBlocks({
      extractionRunId: RUN_ID,
      blocks: [
        block({
          id: "h1",
          ord: 0,
          kind: "HEADING",
          text: "H1",
          sectionPath: "H1",
          charStart: 0
        }),
        block({
          id: "t1",
          ord: 1,
          kind: "TABLE",
          text: firstTable,
          sectionPath: "H1",
          charStart: 5
        }),
        block({
          id: "h2",
          ord: 2,
          kind: "HEADING",
          text: "H2",
          sectionPath: "H2",
          charStart: 20
        }),
        block({
          id: "t2",
          ord: 3,
          kind: "TABLE",
          text: secondTable,
          sectionPath: "H2",
          charStart: 25
        })
      ],
      options: { targetTokens: 4, overlapTokens: 0 }
    });

    assertEveryTableRowRepresented(chunks, firstTable);
    assertEveryTableRowRepresented(chunks, secondTable);
    assertFittingTableIsAtomic(chunks, firstTable);
    assertFittingTableIsAtomic(chunks, secondTable);
    expect(chunks.some((chunk) => chunk.text.includes("H1") && chunk.text.includes(firstTable))).toBe(
      true
    );
    expect(chunks.some((chunk) => chunk.text.includes("H2") && chunk.text.includes(secondTable))).toBe(
      true
    );
  });

  it("does not fabricate offsets for non-contiguous repeated-header pieces", () => {
    const source = "H\nA\nB\nC";
    const baseOffset = 100;
    const pageSnapshot = `${"x".repeat(baseOffset)}${source}`;
    const chars = Array.from(pageSnapshot);
    const chunks = chunkExtractionBlocks({
      extractionRunId: RUN_ID,
      blocks: [
        block({
          id: "t",
          ord: 0,
          kind: "TABLE",
          text: source,
          charStart: baseOffset,
          charEnd: baseOffset + Array.from(source).length
        })
      ],
      pageTexts: [{ pageNumber: 1, text: pageSnapshot }],
      options: { targetTokens: 3, overlapTokens: 0 }
    });

    expect(chunks.length).toBeGreaterThan(1);
    assertEveryTableRowRepresented(chunks, source);
    assertExactSourceRanges(chunks, pageSnapshot);

    for (const chunk of chunks) {
      if (chunk.charStart === null || chunk.charEnd === null) {
        expect(chunk.charStart).toBeNull();
        expect(chunk.charEnd).toBeNull();
        continue;
      }

      expect(chunk.charStart).toBeGreaterThanOrEqual(baseOffset);
      expect(chunk.charEnd).toBeLessThanOrEqual(baseOffset + Array.from(source).length);
      expect(chars.slice(chunk.charStart, chunk.charEnd).join("")).toBe(chunk.text);
    }

    const firstChunk = chunks[0];
    expect(firstChunk?.text).toBe("H\nA\nB");
    expect(firstChunk?.charStart).toBe(baseOffset);
    expect(firstChunk?.charEnd).toBe(baseOffset + "H\nA\nB".length);

    const repeatedHeaderChunk = chunks.find((chunk) => chunk.text.includes("C"));
    expect(repeatedHeaderChunk?.text.startsWith("H\n")).toBe(true);
    expect(repeatedHeaderChunk?.charStart).toBeNull();
    expect(repeatedHeaderChunk?.charEnd).toBeNull();
  });

  it("uses null offsets when source blocks are separated by omitted whitespace", () => {
    const sourceSnapshot = "alpha     beta";
    const chunks = chunkExtractionBlocks({
      extractionRunId: RUN_ID,
      blocks: [
        block({ id: "alpha", ord: 0, text: "alpha", charStart: 0, charEnd: 5 }),
        block({ id: "beta", ord: 1, text: "beta", charStart: 10, charEnd: 14 })
      ],
      pageTexts: [{ pageNumber: 1, text: sourceSnapshot }],
      options: { targetTokens: 100, overlapTokens: 0 }
    });

    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.text).toBe("alpha\nbeta");
    expect(chunks[0]?.charStart).toBeNull();
    expect(chunks[0]?.charEnd).toBeNull();
  });

  it("keeps offsets when the source separator exactly matches the generated newline", () => {
    const sourceSnapshot = "alpha\nbeta";
    const chunks = chunkExtractionBlocks({
      extractionRunId: RUN_ID,
      blocks: [
        block({ id: "alpha", ord: 0, text: "alpha", charStart: 0, charEnd: 5 }),
        block({ id: "beta", ord: 1, text: "beta", charStart: 6, charEnd: 10 })
      ],
      pageTexts: [{ pageNumber: 1, text: sourceSnapshot }],
      options: { targetTokens: 100, overlapTokens: 0 }
    });

    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.text).toBe(sourceSnapshot);
    expect(chunks[0]).toMatchObject({ charStart: 0, charEnd: 10 });
    assertExactSourceRanges(chunks, sourceSnapshot);
  });

  it("keeps offsets when a heading and paragraph form one exact source range", () => {
    const sourceSnapshot = "Head\nalpha beta";
    const chunks = chunkExtractionBlocks({
      extractionRunId: RUN_ID,
      blocks: [
        block({
          id: "head",
          ord: 0,
          kind: "HEADING",
          text: "Head",
          sectionPath: "Head",
          charStart: 0,
          charEnd: 4
        }),
        block({
          id: "body",
          ord: 1,
          text: "alpha beta",
          sectionPath: "Head",
          charStart: 5,
          charEnd: 15
        })
      ],
      pageTexts: [{ pageNumber: 1, text: sourceSnapshot }],
      options: { targetTokens: 100, overlapTokens: 0 }
    });

    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.text).toBe(sourceSnapshot);
    expect(chunks[0]).toMatchObject({ charStart: 0, charEnd: 15 });
    assertExactSourceRanges(chunks, sourceSnapshot);
  });

  it("uses null offsets when a source separator is whitespace rather than the generated newline", () => {
    const sourceSnapshot = "alpha beta";
    const chunks = chunkExtractionBlocks({
      extractionRunId: RUN_ID,
      blocks: [
        block({ id: "alpha", ord: 0, text: "alpha", charStart: 0, charEnd: 5 }),
        block({ id: "beta", ord: 1, text: "beta", charStart: 6, charEnd: 10 })
      ],
      pageTexts: [{ pageNumber: 1, text: sourceSnapshot }],
      options: { targetTokens: 100, overlapTokens: 0 }
    });

    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.text).toBe("alpha\nbeta");
    expect(chunks[0]?.charStart).toBeNull();
    expect(chunks[0]?.charEnd).toBeNull();
  });

  it("uses null offsets when source blocks omit content between them", () => {
    const sourceSnapshot = "alpha HIDDEN beta";
    const chunks = chunkExtractionBlocks({
      extractionRunId: RUN_ID,
      blocks: [
        block({ id: "alpha", ord: 0, text: "alpha", charStart: 0, charEnd: 5 }),
        block({ id: "beta", ord: 1, text: "beta", charStart: 13, charEnd: 17 })
      ],
      pageTexts: [{ pageNumber: 1, text: sourceSnapshot }],
      options: { targetTokens: 100, overlapTokens: 0 }
    });

    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.text).toBe("alpha\nbeta");
    expect(chunks[0]?.charStart).toBeNull();
    expect(chunks[0]?.charEnd).toBeNull();
  });

  it("uses null offsets when adjacent source blocks need a synthetic newline", () => {
    const sourceSnapshot = "alphabeta";
    const chunks = chunkExtractionBlocks({
      extractionRunId: RUN_ID,
      blocks: [
        block({ id: "alpha", ord: 0, text: "alpha", charStart: 0, charEnd: 5 }),
        block({ id: "beta", ord: 1, text: "beta", charStart: 5, charEnd: 9 })
      ],
      pageTexts: [{ pageNumber: 1, text: sourceSnapshot }],
      options: { targetTokens: 100, overlapTokens: 0 }
    });

    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.text).toBe("alpha\nbeta");
    expect(chunks[0]?.charStart).toBeNull();
    expect(chunks[0]?.charEnd).toBeNull();
  });

  it("keeps exact offsets for a single-block chunk with a page snapshot", () => {
    const sourceSnapshot = "prefix alpha beta gamma suffix";
    const chunks = chunkExtractionBlocks({
      extractionRunId: RUN_ID,
      blocks: [
        block({
          id: "single",
          ord: 0,
          text: "alpha beta gamma",
          charStart: 7,
          charEnd: 23
        })
      ],
      pageTexts: [{ pageNumber: 1, text: sourceSnapshot }],
      options: { targetTokens: 100, overlapTokens: 0 }
    });

    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toMatchObject({ charStart: 7, charEnd: 23 });
    assertExactSourceRanges(chunks, sourceSnapshot);
  });

  it("uses null offsets for hard-split rows with a repeated synthetic header", () => {
    const sourceSnapshot = "H\nr1 r2 r3 r4 r5 r6";
    const chunks = chunkExtractionBlocks({
      extractionRunId: RUN_ID,
      blocks: [
        block({
          id: "t",
          ord: 0,
          kind: "TABLE",
          text: sourceSnapshot,
          charStart: 0,
          charEnd: Array.from(sourceSnapshot).length
        })
      ],
      pageTexts: [{ pageNumber: 1, text: sourceSnapshot }],
      options: { targetTokens: 3, overlapTokens: 0 }
    });

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.text.startsWith("H\n")).toBe(true);
      expect(chunk.charStart).toBeNull();
      expect(chunk.charEnd).toBeNull();
    }
    const joined = chunks.map((chunk) => chunk.text).join("\n");
    for (const token of ["r1", "r2", "r3", "r4", "r5", "r6"]) {
      expect(joined).toContain(token);
    }
  });

  it("does not claim a multi-block range when no page snapshot is available", () => {
    const chunks = chunkExtractionBlocks({
      extractionRunId: RUN_ID,
      blocks: [
        block({ id: "alpha", ord: 0, text: "alpha", charStart: 0, charEnd: 5 }),
        block({ id: "beta", ord: 1, text: "beta", charStart: 6, charEnd: 10 })
      ],
      options: { targetTokens: 100, overlapTokens: 0 }
    });

    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.text).toBe("alpha\nbeta");
    expect(chunks[0]?.charStart).toBeNull();
    expect(chunks[0]?.charEnd).toBeNull();
  });
});
