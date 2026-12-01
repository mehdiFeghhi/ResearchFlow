import { describe, expect, it } from "vitest";
import {
  DEFAULT_TOPIC_GRAPH_DEPTH,
  DEFAULT_TOPIC_GRAPH_NODE_LIMIT,
  MAX_TOPIC_GRAPH_DEPTH,
  MAX_TOPIC_GRAPH_NODE_LIMIT,
  TOPIC_RELATION_RULES,
  TOPIC_RELATION_TYPES,
  canonicalizeTopicRelationEndpoints,
  clampTopicGraphDepth,
  clampTopicGraphNodeLimit,
  isSymmetricToDirectionalChange,
  isTopicRelationType,
  sameTopicRelationEndpointPair,
  wouldCreatePrerequisiteCycle
} from "../src/topic-graph";

describe("P2-T03 topic relation vocabulary", () => {
  it("has explicit rules for every relation type", () => {
    for (const type of TOPIC_RELATION_TYPES) {
      expect(TOPIC_RELATION_RULES[type]).toBeDefined();
    }
    expect(TOPIC_RELATION_RULES.RELATED_TO).toMatchObject({
      directed: false,
      symmetric: true,
      cyclesAllowed: true,
      duplicateDirection: "canonical_pair"
    });
    expect(TOPIC_RELATION_RULES.PREREQUISITE_OF).toMatchObject({
      directed: true,
      symmetric: false,
      cyclesAllowed: false,
      duplicateDirection: "source_target"
    });
  });

  it("rejects unknown relation types", () => {
    expect(isTopicRelationType("RELATED_TO")).toBe(true);
    expect(isTopicRelationType("PREREQUISITE_OF")).toBe(true);
    expect(isTopicRelationType("SUPPORTS")).toBe(false);
    expect(isTopicRelationType(null)).toBe(false);
  });

  it("canonicalises symmetric endpoints and preserves directional order", () => {
    expect(
      canonicalizeTopicRelationEndpoints("RELATED_TO", {
        sourceTopicId: "z",
        targetTopicId: "a"
      })
    ).toEqual({ sourceTopicId: "a", targetTopicId: "z" });
    expect(
      canonicalizeTopicRelationEndpoints("PREREQUISITE_OF", {
        sourceTopicId: "z",
        targetTopicId: "a"
      })
    ).toEqual({ sourceTopicId: "z", targetTopicId: "a" });
  });

  it("requires explicit direction only for symmetric-to-directional changes", () => {
    expect(isSymmetricToDirectionalChange("RELATED_TO", "PREREQUISITE_OF")).toBe(true);
    expect(isSymmetricToDirectionalChange("PREREQUISITE_OF", "RELATED_TO")).toBe(false);
    expect(isSymmetricToDirectionalChange("RELATED_TO", "RELATED_TO")).toBe(false);
    expect(isSymmetricToDirectionalChange("PREREQUISITE_OF", "PREREQUISITE_OF")).toBe(false);
  });

  it("compares endpoint identity without treating orientation as the pair", () => {
    const pair = { sourceTopicId: "a", targetTopicId: "b" };
    expect(sameTopicRelationEndpointPair(pair, { sourceTopicId: "a", targetTopicId: "b" })).toBe(
      true
    );
    expect(sameTopicRelationEndpointPair(pair, { sourceTopicId: "b", targetTopicId: "a" })).toBe(
      true
    );
    expect(sameTopicRelationEndpointPair(pair, { sourceTopicId: "a", targetTopicId: "c" })).toBe(
      false
    );
  });

  it("detects only cycles that the new prerequisite edge would close", () => {
    const edges = [
      { sourceTopicId: "a", targetTopicId: "b", type: "PREREQUISITE_OF" as const },
      { sourceTopicId: "b", targetTopicId: "c", type: "PREREQUISITE_OF" as const },
      { sourceTopicId: "x", targetTopicId: "y", type: "RELATED_TO" as const }
    ];

    expect(wouldCreatePrerequisiteCycle("c", "a", edges)).toBe(true);
    expect(wouldCreatePrerequisiteCycle("a", "c", edges)).toBe(false);
    expect(wouldCreatePrerequisiteCycle("c", "d", edges)).toBe(false);
    // RELATED_TO cycles never participate in prerequisite ordering.
    expect(wouldCreatePrerequisiteCycle("y", "x", edges)).toBe(false);
    expect(wouldCreatePrerequisiteCycle("a", "a", edges)).toBe(true);
  });

  it("clamps API traversal limits without changing domain data", () => {
    expect(clampTopicGraphDepth(undefined)).toBe(DEFAULT_TOPIC_GRAPH_DEPTH);
    expect(clampTopicGraphDepth(-4)).toBe(0);
    expect(clampTopicGraphDepth(999)).toBe(MAX_TOPIC_GRAPH_DEPTH);
    expect(clampTopicGraphNodeLimit(undefined)).toBe(DEFAULT_TOPIC_GRAPH_NODE_LIMIT);
    expect(clampTopicGraphNodeLimit(0)).toBe(1);
    expect(clampTopicGraphNodeLimit(9_999)).toBe(MAX_TOPIC_GRAPH_NODE_LIMIT);
  });
});
