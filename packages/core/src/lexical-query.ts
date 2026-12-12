/**
 * M9-B.2 — lexical query planning.
 *
 * The canonical lexical channel feeds `websearch_to_tsquery('simple', …)`,
 * which ANDs whitespace-separated terms. That is the right contract for a
 * keyword query ("hybrid OR retrieval") but it cannot answer a natural-language
 * question: a question contributes pronouns, auxiliaries and articles that the
 * chunk text does not contain, so the conjunction matches nothing.
 *
 * This module derives a *relaxed* alternative from the same normalized query:
 * function words removed, remaining content terms joined with `OR`, ordered by
 * first occurrence. The lexical retriever still runs the strict query first, so
 * exact keyword, identifier and quoted-phrase behaviour is unchanged; the
 * relaxed query is only a fallback when the strict conjunction returns nothing.
 *
 * The stopword list is deliberately small and multilingual (English + Persian).
 * CJK input is already segmented into bigrams by the M2 normalizer, so CJK
 * function characters are not removed here; that keeps the fallback honest for
 * the scripts the repository actually supports without pretending to be a
 * language model.
 */

import { normalizeLexicalQuery } from "./lexical-normalization";

/**
 * Function words that carry no retrieval signal in the supported languages.
 * Entries are normalized at module load so they match the normalized query
 * form (Persian yeh/kaf folding, lowercasing, accent folding).
 */
const STOPWORD_SOURCE = [
  // English
  "a", "about", "across", "after", "against", "all", "also", "an", "and", "any",
  "are", "as", "at", "be", "because", "been", "before", "between", "both", "but",
  "by", "can", "compare", "compared", "could", "did", "do", "does", "each",
  "either", "for", "from", "had", "has", "have", "how", "if", "in", "into", "is",
  "it", "its", "may", "more", "most", "much", "must", "no", "nor", "not", "of",
  "on", "or", "other", "our", "out", "over", "own", "paper", "papers", "per",
  "same", "say", "says", "should", "so", "some", "such", "than", "that", "the",
  "their", "them", "then", "there", "these", "they", "this", "those", "through",
  "to", "under", "until", "up", "use", "used", "using", "very", "was", "we",
  "were", "what", "when", "where", "whether", "which", "while", "who", "why",
  "will", "with", "within", "would", "you", "your", "according", "corpus",
  // Persian
  "آن", "آیا", "از", "است", "اگر", "اما", "این", "با", "برای", "بر", "بین", "به",
  "تا", "توسط", "چه", "چند", "چگونه", "چی", "چیست", "چون", "در", "دو", "را",
  "شود", "کرد", "کند", "که", "کدام", "می", "نیز", "های", "هست", "هم", "و", "یا",
  "یک"
];

function normalizedStopwords(): ReadonlySet<string> {
  const set = new Set<string>();
  for (const word of STOPWORD_SOURCE) {
    const normalized = normalizeLexicalQuery(word);
    if (normalized.length > 0) set.add(normalized);
  }
  return set;
}

export const LEXICAL_STOPWORDS: ReadonlySet<string> = normalizedStopwords();

/** Bound the relaxed tsquery so a pasted essay cannot build an unbounded query. */
export const LEXICAL_MAX_CONTENT_TERMS = 32;

export type LexicalQueryPlan = {
  /** The current normalized query; `websearch_to_tsquery` applies its own AND/OR. */
  strictQuery: string;
  /** Stopword-free OR query, or null when it would duplicate `strictQuery`. */
  relaxedQuery: string | null;
  /** Deduplicated content terms in first-occurrence order. */
  contentTerms: string[];
  /** Function words removed to build the relaxed query. */
  removedStopwords: string[];
  /** True when at least one function word was removed. */
  naturalLanguage: boolean;
};

/**
 * Derive the strict and relaxed lexical queries from one user query.
 * Empty, punctuation-only and stopword-only input yields an empty plan rather
 * than a query that matches the whole corpus.
 */
export function planLexicalQuery(value: string): LexicalQueryPlan {
  const strictQuery = normalizeLexicalQuery(value);
  if (strictQuery.length === 0) {
    return {
      strictQuery: "",
      relaxedQuery: null,
      contentTerms: [],
      removedStopwords: [],
      naturalLanguage: false
    };
  }

  const tokens = strictQuery.split(" ").filter((token) => token.length > 0);
  const contentTerms: string[] = [];
  const removedStopwords: string[] = [];
  const seen = new Set<string>();
  for (const token of tokens) {
    if (LEXICAL_STOPWORDS.has(token)) {
      removedStopwords.push(token);
      continue;
    }
    if (seen.has(token)) continue;
    seen.add(token);
    contentTerms.push(token);
  }

  const bounded = contentTerms.slice(0, LEXICAL_MAX_CONTENT_TERMS);
  const relaxedQuery = bounded.length === 0 ? null : bounded.join(" OR ");

  return {
    strictQuery,
    // A single term (or a query whose content is the strict query itself) does
    // not need a second round trip.
    relaxedQuery:
      relaxedQuery === null || relaxedQuery === strictQuery ? null : relaxedQuery,
    contentTerms: bounded,
    removedStopwords,
    naturalLanguage: removedStopwords.length > 0
  };
}
