/**
 * M2 — deterministic, application-side multilingual lexical normalization.
 *
 * The canonical chunk text is never modified. This module produces the derived
 * search representation used by PostgreSQL `simple` FTS:
 *
 *   - Unicode NFKC, lowercasing and combining-mark folding;
 *   - Persian/Arabic presentation, diacritic, tatweel and yeh/kaf normalization;
 *   - punctuation/whitespace token-boundary normalization;
 *   - overlapping bigrams for CJK runs (no external tokenizer or extension).
 *
 * CJK bigrams are deliberately a practical retrieval approximation, not a
 * linguistic word segmenter. Latin and Arabic/Persian words remain whole
 * tokens; mixed-script input is split at script boundaries.
 */

export const LEXICAL_NORMALIZATION_VERSION = "m2-v1";

export type LexicalNormalizationResult = {
  /** Space-separated normalized search tokens. */
  text: string;
  /** Explicit contract version persisted with indexed content. */
  version: typeof LEXICAL_NORMALIZATION_VERSION;
};

const ARABIC_DIACRITICS =
  /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const TATWEEL = /\u0640/g;
const ZERO_WIDTH = /[\u200B-\u200D\uFEFF]/g;
const COMBINING_MARKS = /\p{M}+/gu;
const NON_TOKEN = /[^\p{L}\p{N}]+/gu;

/** Persian/Arabic variants are folded only for retrieval, never for citations. */
function foldPersianArabic(value: string): string {
  return value
    .replace(ARABIC_DIACRITICS, "")
    .replace(TATWEEL, "")
    // Common presentation variants. These are search equivalences, not
    // canonical-text rewrites.
    .replace(/\u06C0/g, "\u0647\u06CC")
    .replace(/\u06C1/g, "\u0647")
    .replace(/\u06D5/g, "\u0647")
    .replace(/\u064A/g, "\u06CC")
    .replace(/\u0649/g, "\u06CC")
    .replace(/\u0643/g, "\u06A9")
    .replace(/\u0629/g, "\u0647")
    .replace(/[\u0622\u0623\u0625\u0671]/g, "\u0627")
    .replace(/\u0624/g, "\u0648")
    .replace(/\u0626/g, "\u06CC")
    // NFD + combining-mark removal folds Latin accents and any remaining
    // Arabic marks. The canonical text remains untouched.
    .normalize("NFD")
    .replace(COMBINING_MARKS, "")
    .normalize("NFC");
}

function isCjkCodePoint(codePoint: number): boolean {
  return (
    (codePoint >= 0x1100 && codePoint <= 0x11ff) || // Hangul Jamo
    (codePoint >= 0x3040 && codePoint <= 0x309f) || // Hiragana
    (codePoint >= 0x30a0 && codePoint <= 0x30ff) || // Katakana
    (codePoint >= 0x3130 && codePoint <= 0x318f) || // Hangul compatibility Jamo
    (codePoint >= 0x3400 && codePoint <= 0x4dbf) || // CJK Extension A
    (codePoint >= 0x4e00 && codePoint <= 0x9fff) || // CJK Unified Ideographs
    (codePoint >= 0xac00 && codePoint <= 0xd7af) || // Hangul syllables
    (codePoint >= 0xf900 && codePoint <= 0xfaff) || // CJK compatibility ideographs
    (codePoint >= 0x20000 && codePoint <= 0x2fa1f) // CJK extensions B-F
  );
}

/**
 * Split a whitespace-delimited token into Latin/Arabic word runs and CJK
 * bigrams. A single CJK character is emitted as a unigram.
 */
function segmentToken(token: string): string[] {
  const output: string[] = [];
  let word: string[] = [];
  let cjkRun: string[] = [];

  const flushWord = () => {
    if (word.length > 0) {
      output.push(word.join(""));
      word = [];
    }
  };
  const flushCjk = () => {
    if (cjkRun.length === 1) {
      output.push(cjkRun[0]!);
    } else {
      for (let index = 0; index + 1 < cjkRun.length; index += 1) {
        output.push(`${cjkRun[index]}${cjkRun[index + 1]}`);
      }
    }
    cjkRun = [];
  };

  for (const character of Array.from(token)) {
    const codePoint = character.codePointAt(0);
    if (codePoint !== undefined && isCjkCodePoint(codePoint)) {
      flushWord();
      cjkRun.push(character);
    } else {
      flushCjk();
      word.push(character);
    }
  }
  flushWord();
  flushCjk();
  return output;
}

/**
 * Normalize arbitrary text into the deterministic lexical search form.
 * Empty, whitespace-only, punctuation-only and malformed runtime inputs return
 * an empty token string rather than throwing.
 */
export function normalizeLexicalText(value: string): LexicalNormalizationResult {
  if (typeof value !== "string" || value.length === 0) {
    return { text: "", version: LEXICAL_NORMALIZATION_VERSION };
  }

  const normalized = foldPersianArabic(
    value.normalize("NFKC").replace(ZERO_WIDTH, " ").toLowerCase()
  )
    .replace(NON_TOKEN, " ")
    .trim();

  if (normalized.length === 0) {
    return { text: "", version: LEXICAL_NORMALIZATION_VERSION };
  }

  const tokens = normalized
    .split(/\s+/u)
    .filter((token) => token.length > 0)
    .flatMap(segmentToken);

  return {
    text: tokens.join(" "),
    version: LEXICAL_NORMALIZATION_VERSION
  };
}

/** Convenience wrapper for query normalization. */
export function normalizeLexicalQuery(value: string): string {
  return normalizeLexicalText(value).text;
}
