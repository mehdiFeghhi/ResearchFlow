import { describe, expect, it } from "vitest";
import {
  MAX_CLASSIFIED_TOPICS,
  parseTopicClassification,
  type CanonicalTopicCandidate
} from "../src/topic-classification";

const candidates: CanonicalTopicCandidate[] = [
  { id: "root", name: "LLM Serving", path: "LLM Serving" },
  { id: "child", name: "KV Cache", path: "LLM Serving / KV Cache" },
  { id: "perf", name: "Performance", path: "Performance" }
];

describe("P2-T05 topic classification validation", () => {
  it("accepts known ids and preserves their order without duplicates", () => {
    const parsed = parseTopicClassification(
      { topicIds: ["child", "root", "child", "missing"] },
      candidates
    );
    expect(parsed.topicIds).toEqual(["child", "root"]);
    expect(parsed.rejection.unknownTopicIds).toEqual(["missing"]);
    expect(parsed.newTopicNames).toEqual([]);
  });

  it("normalizes new root names and reuses an existing canonical identity", () => {
    const parsed = parseTopicClassification(
      {
        topicIds: [],
        newTopicNames: ["  KV   CACHE ", "new topic", "NEW TOPIC", ""]
      },
      candidates
    );
    // "KV Cache" identifies the existing child candidate.
    expect(parsed.topicIds).toEqual(["child"]);
    expect(parsed.newTopicNames).toEqual(["new topic"]);
    expect(parsed.rejection.invalidNewTopicNames).toEqual([{ value: "", reason: "empty" }]);
  });

  it("caps the total classification at the configured maximum", () => {
    const parsed = parseTopicClassification(
      {
        topicIds: ["root", "child", "perf", "root"],
        newTopicNames: ["another", "one more"]
      },
      candidates,
      { maxTopics: 2 }
    );
    expect(parsed.topicIds).toEqual(["root", "child"]);
    expect(parsed.newTopicNames).toEqual([]);
  });

  it("ignores malformed payloads and non-string values", () => {
    expect(parseTopicClassification(null, candidates)).toMatchObject({
      topicIds: [],
      newTopicNames: []
    });
    const parsed = parseTopicClassification(
      { topicIds: [1, "root", null], newTopicNames: [42, { name: "x" }] },
      candidates
    );
    expect(parsed.topicIds).toEqual(["root"]);
    expect(parsed.newTopicNames).toEqual([]);
    expect(parsed.rejection.invalidNewTopicNames).toHaveLength(2);
  });

  it("exposes the documented default cap", () => {
    expect(MAX_CLASSIFIED_TOPICS).toBe(3);
  });
});
