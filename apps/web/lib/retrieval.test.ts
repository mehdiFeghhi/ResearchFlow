import { describe, expect, it } from "vitest";
import {
  cosineSimilarity,
  reciprocalRankFusion,
  scoreRetrievalChunk,
  tokenizeRetrievalQuery
} from "./retrieval";

describe("T4-1 retrieval pure helpers", () => {
  it("tokenizes Latin words and expands CJK runs", () => {
    expect(tokenizeRetrievalQuery("Graph retrieval, RAG!")).toEqual([
      "graph",
      "retrieval",
      "rag"
    ]);
    expect(tokenizeRetrievalQuery("知识图谱")).toEqual(["知", "识", "图", "谱"]);
    expect(tokenizeRetrievalQuery("a i")).toEqual([]);
    expect(tokenizeRetrievalQuery("an of")).toEqual(["an", "of"]);
  });

  it("scores term frequency and exact phrase deterministically", () => {
    const text = "Graph retrieval improves graph search. Graph retrieval is useful.";
    const score = scoreRetrievalChunk(text, "graph retrieval");
    expect(score).toBeGreaterThan(0);
    expect(scoreRetrievalChunk(text, "graph retrieval")).toBe(score);
    expect(scoreRetrievalChunk(text, "biology")).toBe(0);
    expect(scoreRetrievalChunk("", "graph")).toBe(0);
  });

  it("computes bounded cosine similarity", () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosineSimilarity([1, 0], [1])).toBe(0);
    expect(cosineSimilarity([], [])).toBe(0);
  });

  it("fuses lexical and dense ranks with RRF", () => {
    expect(reciprocalRankFusion(0, 0)).toBeCloseTo(2 / 60);
    expect(reciprocalRankFusion(0, null)).toBeCloseTo(1 / 60);
    expect(reciprocalRankFusion(0, 0)).toBeGreaterThan(reciprocalRankFusion(1, 1));
  });
});
