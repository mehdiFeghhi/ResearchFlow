import { describe, expect, it } from "vitest";
import {
  LEXICAL_MAX_CONTENT_TERMS,
  LEXICAL_STOPWORDS,
  planLexicalQuery
} from "../src/lexical-query";

describe("lexical query planning", () => {
  it("keeps a keyword query strict and derives the same relaxed OR form", () => {
    const plan = planLexicalQuery("hybrid retrieval");
    expect(plan.strictQuery).toBe("hybrid retrieval");
    expect(plan.relaxedQuery).toBe("hybrid OR retrieval");
    expect(plan.contentTerms).toEqual(["hybrid", "retrieval"]);
    expect(plan.removedStopwords).toEqual([]);
    expect(plan.naturalLanguage).toBe(false);
  });

  it("removes English function words from a natural-language question", () => {
    const plan = planLexicalQuery(
      "How does the hybrid retrieval method combine lexical and dense results?"
    );
    expect(plan.strictQuery).toBe(
      "how does the hybrid retrieval method combine lexical and dense results"
    );
    expect(plan.relaxedQuery).toBe(
      "hybrid OR retrieval OR method OR combine OR lexical OR dense OR results"
    );
    expect(plan.removedStopwords).toEqual(
      expect.arrayContaining(["how", "does", "the", "and"])
    );
    expect(plan.naturalLanguage).toBe(true);
  });

  it("removes Persian function words after M2 normalization", () => {
    const plan = planLexicalQuery("روش بازیابی ترکیبی چگونه کار می‌کند؟");
    expect(plan.contentTerms).toEqual(["روش", "بازیابی", "ترکیبی", "کار"]);
    expect(plan.relaxedQuery).toBe("روش OR بازیابی OR ترکیبی OR کار");
    expect(plan.removedStopwords).toEqual(expect.arrayContaining(["چگونه", "می"]));
  });

  it("folds Arabic/Persian stopword variants before matching", () => {
    // Arabic yeh/kaf fold to Persian forms, so the stopword set still applies.
    const plan = planLexicalQuery("كتاب علي از");
    expect(plan.contentTerms).toEqual(["کتاب", "علی"]);
  });

  it("deduplicates repeated content terms without reordering", () => {
    const plan = planLexicalQuery("dense dense lexical dense retrieval");
    expect(plan.contentTerms).toEqual(["dense", "lexical", "retrieval"]);
    expect(plan.relaxedQuery).toBe("dense OR lexical OR retrieval");
  });

  it("returns no relaxed query when the strict query is already one term", () => {
    const plan = planLexicalQuery("BERT");
    expect(plan.strictQuery).toBe("bert");
    expect(plan.relaxedQuery).toBeNull();
    expect(plan.contentTerms).toEqual(["bert"]);
  });

  it("returns an empty plan for empty and stopword-only input", () => {
    for (const value of ["", "   ", "?!...", "the and of", "و از به"]) {
      const plan = planLexicalQuery(value);
      expect(plan.strictQuery.length === 0 || plan.relaxedQuery === null).toBe(true);
      expect(plan.contentTerms).toEqual([]);
    }
  });

  it("bounds the number of content terms in the relaxed query", () => {
    const question = Array.from({ length: 60 }, (_, index) => `term${index}`).join(" ");
    const plan = planLexicalQuery(question);
    expect(plan.contentTerms).toHaveLength(LEXICAL_MAX_CONTENT_TERMS);
    expect(plan.relaxedQuery?.split(" OR ")).toHaveLength(LEXICAL_MAX_CONTENT_TERMS);
  });

  it("preserves identifiers and technical tokens", () => {
    const plan = planLexicalQuery("10.1000/xyz123 arXiv 2301.00001 BGE-M3");
    expect(plan.contentTerms).toEqual(["10", "1000", "xyz123", "arxiv", "2301", "00001", "bge", "m3"]);
  });

  it("exports a normalized, non-empty stopword set", () => {
    expect(LEXICAL_STOPWORDS.size).toBeGreaterThan(50);
    expect(LEXICAL_STOPWORDS.has("the")).toBe(true);
    expect(LEXICAL_STOPWORDS.has("و")).toBe(true);
    expect(LEXICAL_STOPWORDS.has("retrieval")).toBe(false);
  });
});
