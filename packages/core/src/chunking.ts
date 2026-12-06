/**
 * T3-3 — pure, Prisma-free, page-preserving chunker.
 *
 * The chunker consumes persisted `ExtractionBlock` rows in deterministic
 * `(pageNumber, ord)` order and produces immutable `DocumentChunk` drafts. It
 * is deliberately independent of Prisma, Qdrant, embeddings and retrieval:
 * chunking does not depend on vector search, and re-chunking never requires
 * re-extraction.
 *
 * Invariants:
 *   - A chunk never crosses a page boundary (current `ExtractionBlock` rows
 *     belong to exactly one `ExtractedPage`).
 *   - A table that fits the token budget stays atomic; an oversized table is
 *     split by row with its header repeated.
 *   - Windows target `targetTokens` (~512) with `overlapTokens` (~64) overlap.
 *   - Offsets are Unicode code-point offsets, not UTF-16 code units, so CJK
 *     text and astral characters (surrogate pairs) are counted correctly.
 *   - `chunkKey` is a deterministic reproducibility helper. It is NOT the
 *     citation identity; the persisted `DocumentChunk.id` is.
 *
 * `node:crypto` is used only to compute the SHA-256 `chunkKey`; this module is
 * server-side and is never imported by client components.
 */
import { createHash } from "node:crypto";

/**
 * Idempotency contract: a READY `ChunkSet` is reused only for the same
 * `(workspace, version, extractionRun, chunkerVersion, configHash)` tuple.
 * Any change that can alter chunk text, boundaries, offsets or ordering MUST
 * bump this version; a budget/configuration change MUST produce a different
 * `configHash` (see `computeChunkingConfigHash`).
 */
export const CHUNKER_VERSION = "t3-3.3";
export const DEFAULT_CHUNK_TARGET_TOKENS = 512;
export const DEFAULT_CHUNK_OVERLAP_TOKENS = 64;

export const CHUNK_BLOCK_KINDS = [
  "PARAGRAPH",
  "HEADING",
  "TABLE",
  "FIGURE",
  "LIST",
  "CODE"
] as const;

export type ChunkBlockKind = (typeof CHUNK_BLOCK_KINDS)[number];

export type ChunkBbox = {
  x: number;
  y: number;
  w: number;
  h: number;
};

/** Minimal source shape read from `ExtractionBlock` + `ExtractedPage`. */
export type ChunkSourceBlock = {
  id: string;
  pageId: string;
  pageNumber: number;
  ord: number;
  kind: ChunkBlockKind;
  text: string;
  bbox?: ChunkBbox | null;
  sectionPath?: string | null;
  charStart?: number | null;
  charEnd?: number | null;
};

/**
 * Pinned page text used to prove that a chunk's generated text is an exact
 * contiguous source slice. It is optional so the pure chunker remains usable
 * without a page snapshot; without it, multi-block chunks conservatively keep
 * `null` offsets because their synthetic separators cannot be verified.
 */
export type ChunkPageText = {
  pageNumber: number;
  text: string;
};

export type ChunkingOptions = {
  targetTokens?: number;
  overlapTokens?: number;
};

export type ChunkDraft = {
  text: string;
  pageId: string;
  pageNumber: number;
  endPage: number;
  blockKind: ChunkBlockKind;
  sectionPath: string | null;
  bbox: ChunkBbox | null;
  charStart: number | null;
  charEnd: number | null;
  tokenCount: number;
  ord: number;
  chunkKey: string;
};

type NormalizedOptions = {
  targetTokens: number;
  overlapTokens: number;
};

type LocalToken = {
  text: string;
  start: number;
  end: number;
  sentenceEnd: boolean;
};

type StreamToken = {
  text: string;
  combinedStart: number;
  combinedEnd: number;
  pageStart: number | null;
  pageEnd: number | null;
  blockId: string;
  pageId: string;
  pageNumber: number;
  kind: ChunkBlockKind;
  heading: boolean;
  sectionPath: string | null;
  bbox: ChunkBbox | null;
  sentenceEnd: boolean;
};

type TableRange = {
  start: number;
  end: number;
};

function normalizeOptions(options: ChunkingOptions = {}): NormalizedOptions {
  const targetTokens = options.targetTokens ?? DEFAULT_CHUNK_TARGET_TOKENS;
  const overlapTokens = options.overlapTokens ?? DEFAULT_CHUNK_OVERLAP_TOKENS;

  if (!Number.isInteger(targetTokens) || targetTokens <= 0) {
    throw new RangeError("targetTokens must be a positive integer");
  }
  if (!Number.isInteger(overlapTokens) || overlapTokens < 0) {
    throw new RangeError("overlapTokens must be a non-negative integer");
  }
  if (overlapTokens >= targetTokens) {
    throw new RangeError("overlapTokens must be smaller than targetTokens");
  }

  return { targetTokens, overlapTokens };
}

/**
 * Stable hash of the chunker configuration. `chunkerVersion` is stored
 * separately on `ChunkSet`; this hash only captures the numeric budget.
 */
export function computeChunkingConfigHash(options: ChunkingOptions = {}): string {
  const normalized = normalizeOptions(options);
  return createHash("sha256")
    .update(
      JSON.stringify({
        targetTokens: normalized.targetTokens,
        overlapTokens: normalized.overlapTokens
      })
    )
    .digest("hex");
}

function isAsciiWordCodePoint(codePoint: number): boolean {
  return (
    (codePoint >= 48 && codePoint <= 57) || // 0-9
    (codePoint >= 65 && codePoint <= 90) || // A-Z
    (codePoint >= 97 && codePoint <= 122) || // a-z
    codePoint === 95 // _
  );
}

function isWhitespace(char: string): boolean {
  return /\s/u.test(char);
}

const SENTENCE_END = new Set([".", "!", "?", "。", "！", "？", ";", "；"]);

/**
 * Deterministic lexical tokenization used for budgeting and windowing.
 *
 * ASCII word runs count as one token; CJK and other non-ASCII code points count
 * as one token each (a conservative approximation for CJK); punctuation and
 * symbols are individual tokens. Whitespace is not a token.
 */
function tokenizeLocal(text: string): LocalToken[] {
  const chars = Array.from(text);
  const tokens: LocalToken[] = [];

  let index = 0;
  while (index < chars.length) {
    const char = chars[index];
    if (char === undefined) break;

    if (isWhitespace(char)) {
      if (char === "\n" && tokens.length > 0) {
        const previous = tokens[tokens.length - 1];
        if (previous) previous.sentenceEnd = true;
      }
      index += 1;
      continue;
    }

    const start = index;
    const codePoint = char.codePointAt(0) ?? 0;

    if (isAsciiWordCodePoint(codePoint)) {
      index += 1;
      while (index < chars.length) {
        const next = chars[index];
        if (next === undefined) break;
        const nextCodePoint = next.codePointAt(0) ?? 0;
        if (!isAsciiWordCodePoint(nextCodePoint)) break;
        index += 1;
      }
    } else {
      index += 1;
    }

    const tokenText = chars.slice(start, index).join("");
    tokens.push({
      text: tokenText,
      start,
      end: index,
      sentenceEnd: SENTENCE_END.has(tokenText)
    });
  }

  return tokens;
}

/** Number of deterministic tokens in a string. */
export function estimateChunkTokens(text: string): number {
  return tokenizeLocal(text).length;
}

function splitBbox(block: ChunkSourceBlock): ChunkBbox | null {
  return block.bbox ?? null;
}

function tableLines(text: string): Array<{ text: string; start: number; end: number }> {
  const chars = Array.from(text);
  const lines: Array<{ text: string; start: number; end: number }> = [];
  let start = 0;

  for (let index = 0; index <= chars.length; index += 1) {
    if (index === chars.length || chars[index] === "\n") {
      lines.push({
        text: chars.slice(start, index).join(""),
        start,
        end: index
      });
      start = index + 1;
    }
  }

  return lines;
}

/**
 * Split an oversized table by rows, repeating the first non-empty line as the
 * header. Each returned piece is at most `targetTokens` where possible. A
 * single row larger than the budget is hard-split at token boundaries.
 */
function splitOversizedTable(
  block: ChunkSourceBlock,
  targetTokens: number
): ChunkSourceBlock[] {
  const lines = tableLines(block.text);
  if (lines.length === 0) return [block];

  const headerIndex = lines.findIndex((line) => line.text.trim().length > 0);
  if (headerIndex === -1) return [block];

  const header = lines[headerIndex];
  if (!header) return [block];
  const body = lines.slice(headerIndex + 1);

  if (body.length === 0) {
    return hardSplitTextBlock(block, targetTokens);
  }

  const pieces: ChunkSourceBlock[] = [];
  let group: Array<{ text: string; start: number; end: number }> = [];

  const flush = (): void => {
    if (group.length === 0) return;

    const first = group[0];
    const last = group[group.length - 1];
    if (!first || !last) return;

    const bodyFirst = body[0];
    const text = [header.text, ...group.map((line) => line.text)].join("\n");

    // Only a group that starts at the first body row is a contiguous slice of
    // the source from the header through the last row. Every later piece repeats
    // the header synthetically, so its text is not a contiguous source span;
    // storing `null` offsets is safer than inventing a false range.
    const contiguousWithHeader =
      bodyFirst !== undefined && first.start === bodyFirst.start;
    const baseStart = block.charStart ?? null;
    const sourceStart = contiguousWithHeader ? header.start : null;
    const sourceEnd = contiguousWithHeader ? last.end : null;

    pieces.push({
      ...block,
      text,
      charStart:
        baseStart === null || sourceStart === null ? null : baseStart + sourceStart,
      charEnd: baseStart === null || sourceEnd === null ? null : baseStart + sourceEnd
    });
    group = [];
  };

  for (const line of body) {
    const candidate = [...group, line];
    const candidateText = [header.text, ...candidate.map((row) => row.text)].join("\n");
    if (estimateChunkTokens(candidateText) > targetTokens && group.length > 0) {
      flush();
      group = [line];
    } else {
      group = candidate;
    }

    if (estimateChunkTokens([header.text, ...group.map((row) => row.text)].join("\n")) > targetTokens) {
      // A single row exceeds the budget. Hard-split it with the header repeated.
      const row = group[0];
      if (row) {
        const baseStart = block.charStart ?? null;
        const rowBlock: ChunkSourceBlock = {
          ...block,
          text: row.text,
          charStart: baseStart === null ? null : baseStart + row.start,
          charEnd: baseStart === null ? null : baseStart + row.end
        };
        for (const piece of hardSplitTextBlock(rowBlock, Math.max(1, targetTokens - estimateChunkTokens(header.text)))) {
          pieces.push({
            ...piece,
            text: `${header.text}\n${piece.text}`,
            kind: "TABLE",
            // The prepended header is synthetic unless this piece happens to
            // start at the header, which the hard-split row path never does.
            charStart: null,
            charEnd: null
          });
        }
      }
      group = [];
    }
  }

  flush();
  return pieces.length > 0 ? pieces : hardSplitTextBlock(block, targetTokens);
}

/** Hard split by deterministic token windows, preserving code-point offsets. */
function hardSplitTextBlock(
  block: ChunkSourceBlock,
  targetTokens: number
): ChunkSourceBlock[] {
  const tokens = tokenizeLocal(block.text);
  if (tokens.length === 0) return [block];
  if (tokens.length <= targetTokens) return [block];

  const chars = Array.from(block.text);
  const pieces: ChunkSourceBlock[] = [];
  for (let start = 0; start < tokens.length; start += targetTokens) {
    const window = tokens.slice(start, start + targetTokens);
    const first = window[0];
    const last = window[window.length - 1];
    if (!first || !last) continue;
    const baseStart = block.charStart ?? null;
    pieces.push({
      ...block,
      text: chars.slice(first.start, last.end).join(""),
      charStart: baseStart === null ? null : baseStart + first.start,
      charEnd: baseStart === null ? null : baseStart + last.end
    });
  }
  return pieces;
}

function expandAtomicBlocks(
  blocks: ChunkSourceBlock[],
  targetTokens: number
): ChunkSourceBlock[] {
  const expanded: ChunkSourceBlock[] = [];
  for (const block of blocks) {
    if (block.kind !== "TABLE") {
      expanded.push(block);
      continue;
    }

    if (estimateChunkTokens(block.text) <= targetTokens) {
      expanded.push(block);
      continue;
    }

    const pieces = splitOversizedTable(block, targetTokens);
    if (pieces.length <= 1) {
      expanded.push(block);
    } else {
      // Give each atomic piece a distinct internal identity so the packer does
      // not merge adjacent pieces back into one oversized table range.
      expanded.push(...pieces.map((piece, index) => ({ ...piece, id: `${block.id}::${index}` })));
    }
  }
  return expanded;
}

function buildStreamTokens(
  blocks: ChunkSourceBlock[]
): { tokens: StreamToken[]; combinedChars: string[] } {
  const tokens: StreamToken[] = [];
  const combinedChars: string[] = [];
  let runningSectionPath: string | null = null;

  for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
    const block = blocks[blockIndex];
    if (!block) continue;

    if (block.kind === "HEADING") {
      const headingLabel = block.sectionPath?.trim() || block.text.trim();
      if (headingLabel) runningSectionPath = headingLabel;
    }

    const effectiveSectionPath =
      block.kind === "HEADING" ? runningSectionPath : block.sectionPath ?? runningSectionPath;

    const blockChars = Array.from(block.text);
    const blockCombinedStart = combinedChars.length;
    combinedChars.push(...blockChars);

    const localTokens = tokenizeLocal(block.text);
    for (const local of localTokens) {
      tokens.push({
        text: local.text,
        combinedStart: blockCombinedStart + local.start,
        combinedEnd: blockCombinedStart + local.end,
        pageStart:
          block.charStart === null || block.charStart === undefined
            ? null
            : block.charStart + local.start,
        pageEnd:
          block.charStart === null || block.charStart === undefined
            ? null
            : block.charStart + local.end,
        blockId: block.id,
        pageId: block.pageId,
        pageNumber: block.pageNumber,
        kind: block.kind,
        heading: block.kind === "HEADING",
        sectionPath: effectiveSectionPath,
        bbox: splitBbox(block),
        sentenceEnd: local.sentenceEnd
      });
    }

    if (blockIndex < blocks.length - 1) {
      combinedChars.push("\n");
    }
  }

  return { tokens, combinedChars };
}

function tableRanges(tokens: StreamToken[]): TableRange[] {
  const ranges: TableRange[] = [];
  let start = -1;

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token) continue;
    const isTable = token.kind === "TABLE";
    const previous = index > 0 ? tokens[index - 1] : undefined;
    if (isTable && (start === -1 || previous?.blockId !== token.blockId)) {
      if (start !== -1) ranges.push({ start, end: index });
      start = index;
    }
    if (!isTable && start !== -1) {
      ranges.push({ start, end: index });
      start = -1;
    }
  }
  if (start !== -1) ranges.push({ start, end: tokens.length });
  return ranges;
}

function snapToSentenceBoundary(
  tokens: StreamToken[],
  start: number,
  end: number,
  targetTokens: number,
  total: number
): number {
  if (end >= total) return end;

  const floor = Math.min(end - 1, start + Math.max(1, Math.floor(targetTokens / 2)));
  for (let index = end - 1; index >= floor; index -= 1) {
    if (tokens[index]?.sentenceEnd) return index + 1;
  }
  return end;
}

function adjustEndForAtomicTables(
  end: number,
  start: number,
  ranges: TableRange[]
): number {
  let adjusted = end;

  for (const range of ranges) {
    if (adjusted <= range.start || start >= range.end) continue;

    if (start <= range.start && adjusted < range.end) {
      if (start === range.start) {
        adjusted = range.end;
      } else {
        adjusted = range.start;
      }
    } else if (start > range.start && start < range.end) {
      adjusted = range.end;
    }
  }

  return adjusted > start ? adjusted : start + 1;
}

function adjustOverlapStart(start: number, ranges: TableRange[]): number {
  for (const range of ranges) {
    if (start > range.start && start < range.end) return range.end;
  }
  return start;
}

function tableRangeContaining(
  ranges: TableRange[],
  index: number
): TableRange | undefined {
  return ranges.find((range) => index >= range.start && index < range.end);
}

/**
 * Attach a trailing heading run to the following content without ever moving
 * the window end into an atomic table range.
 *
 * - If the run has non-heading content before it, move the whole run to the
 *   next window. This preserves the target budget and keeps the heading as the
 *   prefix of the next chunk.
 * - If the window consists only of the heading run, extend over the following
 *   content. When that content is an atomic table, extend to the table range
 *   end rather than one token, so heading attachment cannot split the table or
 *   let the next window skip the remaining rows.
 */
function adjustEndForHeadings(
  tokens: StreamToken[],
  end: number,
  start: number,
  ranges: TableRange[],
  total: number
): number {
  let adjusted = end;

  while (adjusted < total) {
    if (!tokens[adjusted - 1]?.heading) break;

    let headingStart = adjusted - 1;
    while (headingStart > start && tokens[headingStart - 1]?.heading) {
      headingStart -= 1;
    }

    if (headingStart > start) {
      adjusted = headingStart;
      continue;
    }

    const range = tableRangeContaining(ranges, adjusted);
    adjusted = range ? range.end : adjusted + 1;
    break;
  }

  return adjusted;
}

function unionBboxes(tokens: StreamToken[], start: number, end: number): ChunkBbox | null {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let found = false;

  for (let index = start; index < end; index += 1) {
    const bbox = tokens[index]?.bbox;
    if (!bbox) continue;
    found = true;
    minX = Math.min(minX, bbox.x);
    minY = Math.min(minY, bbox.y);
    maxX = Math.max(maxX, bbox.x + bbox.w);
    maxY = Math.max(maxY, bbox.y + bbox.h);
  }

  if (!found) return null;
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/**
 * Return a source range only when the generated chunk text is an exact slice of
 * the pinned page text.
 *
 * Token gaps must match the generated text gaps, so a synthetic separator or an
 * omitted source gap invalidates the range. Without a page snapshot, only
 * single-block chunks can be proven because inter-block separators are
 * synthetic by construction.
 */
function contiguousChunkSourceRange(params: {
  tokens: StreamToken[];
  combinedChars: string[];
  start: number;
  end: number;
  pageText: string | null;
}): { charStart: number | null; charEnd: number | null } {
  const none = { charStart: null, charEnd: null };
  const first = params.tokens[params.start];
  const last = params.tokens[params.end - 1];
  if (
    !first ||
    !last ||
    first.pageStart === null ||
    last.pageEnd === null
  ) {
    return none;
  }

  let previous: { pageEnd: number; combinedEnd: number } | null = null;
  const blockIds = new Set<string>();

  for (let index = params.start; index < params.end; index += 1) {
    const token = params.tokens[index];
    if (!token || token.pageStart === null || token.pageEnd === null) return none;

    if (
      token.pageEnd - token.pageStart !==
      token.combinedEnd - token.combinedStart
    ) {
      return none;
    }

    if (previous) {
      if (token.pageStart < previous.pageEnd) return none;
      const sourceGap = token.pageStart - previous.pageEnd;
      const generatedGap = token.combinedStart - previous.combinedEnd;
      if (sourceGap !== generatedGap) return none;
    }

    blockIds.add(token.blockId);
    previous = { pageEnd: token.pageEnd, combinedEnd: token.combinedEnd };
  }

  if (params.pageText === null) {
    // A multi-block chunk always contains a separator inserted by the chunker.
    // Without the source snapshot that separator cannot be proven exact.
    if (blockIds.size > 1) return none;
    return { charStart: first.pageStart, charEnd: last.pageEnd };
  }

  const sourceChars = Array.from(params.pageText);
  const charStart = first.pageStart;
  const charEnd = last.pageEnd;
  if (charStart < 0 || charEnd < charStart || charEnd > sourceChars.length) {
    return none;
  }

  const generatedText = params.combinedChars
    .slice(first.combinedStart, last.combinedEnd)
    .join("");
  if (sourceChars.slice(charStart, charEnd).join("") !== generatedText) {
    return none;
  }

  return { charStart, charEnd };
}

function computeChunkKey(params: {
  chunkerVersion: string;
  extractionRunId: string;
  pageNumber: number;
  ord: number;
  sectionPath: string | null;
  charStart: number | null;
  charEnd: number | null;
  text: string;
}): string {
  return createHash("sha256")
    .update(
      [
        params.chunkerVersion,
        params.extractionRunId,
        String(params.pageNumber),
        String(params.ord),
        params.sectionPath ?? "",
        params.charStart === null ? "" : String(params.charStart),
        params.charEnd === null ? "" : String(params.charEnd),
        params.text
      ].join("|")
    )
    .digest("hex");
}

function firstContentToken(tokens: StreamToken[], start: number, end: number): StreamToken {
  for (let index = start; index < end; index += 1) {
    const token = tokens[index];
    if (token && !token.heading) return token;
  }
  const first = tokens[start];
  if (!first) {
    throw new Error("Cannot build a chunk from an empty token window");
  }
  return first;
}

function buildChunksForPage(params: {
  extractionRunId: string;
  chunkerVersion: string;
  pageNumber: number;
  blocks: ChunkSourceBlock[];
  pageText: string | null;
  options: NormalizedOptions;
  startOrd: number;
}): { chunks: ChunkDraft[]; nextOrd: number } {
  const expanded = expandAtomicBlocks(params.blocks, params.options.targetTokens);
  const { tokens, combinedChars } = buildStreamTokens(expanded);
  if (tokens.length === 0) return { chunks: [], nextOrd: params.startOrd };

  const ranges = tableRanges(tokens);
  const total = tokens.length;
  const chunks: ChunkDraft[] = [];
  let ord = params.startOrd;
  let start = 0;

  while (start < total) {
    let end = Math.min(total, start + params.options.targetTokens);
    end = snapToSentenceBoundary(tokens, start, end, params.options.targetTokens, total);
    end = adjustEndForAtomicTables(end, start, ranges);
    // Heading attachment runs after table adjustment, but it must not move the
    // window end into an atomic table range or cause the next window to skip
    // un-emitted table rows.
    end = adjustEndForHeadings(tokens, end, start, ranges, total);

    if (end <= start) end = start + 1;

    const first = tokens[start];
    const last = tokens[end - 1];
    if (!first || !last) break;

    const text = combinedChars.slice(first.combinedStart, last.combinedEnd).join("");
    if (text.length > 0) {
      const content = firstContentToken(tokens, start, end);
      const sectionPath = content.sectionPath ?? first.sectionPath;
      const { charStart, charEnd } = contiguousChunkSourceRange({
        tokens,
        combinedChars,
        start,
        end,
        pageText: params.pageText
      });

      chunks.push({
        text,
        pageId: content.pageId,
        pageNumber: params.pageNumber,
        endPage: params.pageNumber,
        blockKind: content.kind,
        sectionPath,
        bbox: unionBboxes(tokens, start, end),
        charStart,
        charEnd,
        tokenCount: end - start,
        ord,
        chunkKey: computeChunkKey({
          chunkerVersion: params.chunkerVersion,
          extractionRunId: params.extractionRunId,
          pageNumber: params.pageNumber,
          ord,
          sectionPath,
          charStart,
          charEnd,
          text
        })
      });
      ord += 1;
    }

    if (end >= total) break;

    let next = Math.max(start + 1, end - params.options.overlapTokens);
    next = adjustOverlapStart(next, ranges);
    if (next <= start) next = end;
    start = next;
  }

  return { chunks, nextOrd: ord };
}

/**
 * Chunk one successful extraction run.
 *
 * Blocks are grouped by physical page and processed in deterministic
 * `(pageNumber, ord)` order. The function is pure: the same input always
 * produces byte-identical output, including `ord` and `chunkKey`.
 */
export function chunkExtractionBlocks(input: {
  extractionRunId: string;
  blocks: ChunkSourceBlock[];
  /** Optional pinned page snapshots used to prove exact source ranges. */
  pageTexts?: ChunkPageText[];
  chunkerVersion?: string;
  options?: ChunkingOptions;
}): ChunkDraft[] {
  const options = normalizeOptions(input.options);
  const chunkerVersion = input.chunkerVersion ?? CHUNKER_VERSION;

  if (input.blocks.length === 0) return [];

  const pageTextByNumber = new Map<number, string>();
  for (const page of input.pageTexts ?? []) {
    pageTextByNumber.set(page.pageNumber, page.text);
  }

  const byPage = new Map<number, ChunkSourceBlock[]>();
  for (const block of input.blocks) {
    const pageBlocks = byPage.get(block.pageNumber) ?? [];
    pageBlocks.push(block);
    byPage.set(block.pageNumber, pageBlocks);
  }

  const pageNumbers = [...byPage.keys()].sort((left, right) => left - right);
  const chunks: ChunkDraft[] = [];
  let ord = 0;

  for (const pageNumber of pageNumbers) {
    const pageBlocks = byPage.get(pageNumber) ?? [];
    const sorted = [...pageBlocks].sort((left, right) => {
      if (left.ord !== right.ord) return left.ord - right.ord;
      return left.id.localeCompare(right.id);
    });

    const result = buildChunksForPage({
      extractionRunId: input.extractionRunId,
      chunkerVersion,
      pageNumber,
      blocks: sorted,
      pageText: pageTextByNumber.get(pageNumber) ?? null,
      options,
      startOrd: ord
    });
    chunks.push(...result.chunks);
    ord = result.nextOrd;
  }

  return chunks;
}
