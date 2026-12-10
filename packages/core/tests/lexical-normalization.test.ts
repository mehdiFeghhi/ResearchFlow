import { describe, expect, it } from "vitest";
import {
  LEXICAL_NORMALIZATION_VERSION,
  normalizeLexicalQuery,
  normalizeLexicalText
} from "../src/lexical-normalization";

describe("multilingual lexical normalization", () => {
  it("normalizes English case, whitespace and punctuation deterministically", () => {
    expect(normalizeLexicalText("  Hello,   WORLD!  ")).toEqual({
      text: "hello world",
      version: LEXICAL_NORMALIZATION_VERSION
    });
    expect(normalizeLexicalText("Graph---retrieval")).toEqual(
      normalizeLexicalText("graph retrieval")
    );
  });

  it("applies Unicode NFKC and folds Latin accents", () => {
    expect(normalizeLexicalText("Café").text).toBe("cafe");
    expect(normalizeLexicalText("ＡＩ　模型").text).toBe("ai 模型");
  });

  it("normalizes Persian/Arabic yeh and kaf variants", () => {
    expect(normalizeLexicalText("كتاب").text).toBe("کتاب");
    expect(normalizeLexicalText("علي").text).toBe("علی");
    expect(normalizeLexicalText("كتاب علي").text).toBe("کتاب علی");
  });

  it("removes Arabic/Persian diacritics and tatweel for search only", () => {
    expect(normalizeLexicalText("كِتَاب").text).toBe("کتاب");
    expect(normalizeLexicalText("مـثـال").text).toBe("مثال");
    expect(normalizeLexicalText("تعلم الآلة").text).toBe("تعلم الاله");
  });

  it("keeps Persian text mixed with English technical terms", () => {
    expect(normalizeLexicalText("یادگیری Machine Learning").text).toBe(
      "یادگیری machine learning"
    );
    expect(normalizeLexicalText("مدل Transformer").text).toBe("مدل transformer");
  });

  it("segments CJK runs into overlapping bigrams without whitespace", () => {
    expect(normalizeLexicalText("中文检索").text).toBe("中文 文检 检索");
    expect(normalizeLexicalText("研究").text).toBe("研究");
    expect(normalizeLexicalText("研").text).toBe("研");
  });

  it("handles mixed Latin and CJK input at script boundaries", () => {
    expect(normalizeLexicalText("Transformer模型").text).toBe("transformer 模型");
    expect(normalizeLexicalText("AI与机器学习").text).toBe("ai 与机 机器 器学 学习");
  });

  it("collapses punctuation, zero-width characters and whitespace", () => {
    expect(normalizeLexicalText("  ...!!!  ").text).toBe("");
    expect(normalizeLexicalText("a\u200Bb\t c\n d").text).toBe("a b c d");
  });

  it("returns an empty string for empty or malformed runtime input", () => {
    expect(normalizeLexicalText("").text).toBe("");
    expect(normalizeLexicalText("   ").text).toBe("");
    expect(normalizeLexicalText(null as unknown as string).text).toBe("");
    expect(normalizeLexicalQuery(undefined as unknown as string)).toBe("");
  });

  it("is deterministic and exposes an explicit version", () => {
    const first = normalizeLexicalText("یادگیری 中文 Retrieval");
    const second = normalizeLexicalText("یادگیری 中文 Retrieval");
    expect(first).toEqual(second);
    expect(first.version).toBe(LEXICAL_NORMALIZATION_VERSION);
    expect(LEXICAL_NORMALIZATION_VERSION).toMatch(/^m2-v\d+$/);
  });
});
