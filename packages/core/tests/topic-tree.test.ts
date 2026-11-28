import { describe, expect, it } from "vitest";
import {
  TopicHierarchyError,
  assertValidTopicParent,
  compareTopicOrder,
  computeTopicSubtreeDepthsAfterMove,
  sortTopicSiblings,
  wouldCreateCycle,
  type TopicHierarchyNode
} from "../src/topic-tree";

const tree: TopicHierarchyNode[] = [
  { id: "root", parentId: null, workspaceId: "w1", name: "Root", sortOrder: 0 },
  { id: "child", parentId: "root", workspaceId: "w1", name: "Child", sortOrder: 0 },
  { id: "grandchild", parentId: "child", workspaceId: "w1", name: "Grandchild", sortOrder: 0 },
  { id: "sibling", parentId: "root", workspaceId: "w1", name: "Sibling", sortOrder: 1 }
];

function errorCode(fn: () => void): string | undefined {
  try {
    fn();
    return undefined;
  } catch (error) {
    return error instanceof TopicHierarchyError ? error.code : undefined;
  }
}

describe("topic hierarchy invariants", () => {
  it("accepts root and child assignments", () => {
    expect(errorCode(() => assertValidTopicParent({ topicId: "child", parentId: null, topics: tree }))).toBeUndefined();
    expect(
      errorCode(() =>
        assertValidTopicParent({ topicId: "sibling", parentId: "child", topics: tree, workspaceId: "w1" })
      )
    ).toBeUndefined();
  });

  it("rejects self-parenting", () => {
    expect(
      errorCode(() =>
        assertValidTopicParent({ topicId: "root", parentId: "root", topics: tree, workspaceId: "w1" })
      )
    ).toBe("TOPIC_SELF_PARENT");
    expect(wouldCreateCycle("root", "root", tree)).toBe(true);
  });

  it("rejects a missing parent", () => {
    expect(
      errorCode(() =>
        assertValidTopicParent({ topicId: "child", parentId: "missing", topics: tree, workspaceId: "w1" })
      )
    ).toBe("TOPIC_PARENT_NOT_FOUND");
  });

  it("rejects a parent from another workspace", () => {
    expect(
      errorCode(() =>
        assertValidTopicParent({ topicId: "child", parentId: "root", topics: tree, workspaceId: "w2" })
      )
    ).toBe("TOPIC_PARENT_WORKSPACE_MISMATCH");
  });

  it("rejects a direct and a multi-level cycle", () => {
    expect(wouldCreateCycle("root", "child", tree)).toBe(true);
    expect(wouldCreateCycle("root", "grandchild", tree)).toBe(true);
    expect(
      errorCode(() =>
        assertValidTopicParent({ topicId: "root", parentId: "grandchild", topics: tree, workspaceId: "w1" })
      )
    ).toBe("TOPIC_CYCLE");
  });

  it("allows a move into an unrelated branch", () => {
    expect(wouldCreateCycle("sibling", "grandchild", tree)).toBe(false);
    expect(
      errorCode(() =>
        assertValidTopicParent({ topicId: "sibling", parentId: "grandchild", topics: tree, workspaceId: "w1" })
      )
    ).toBeUndefined();
  });

  it("treats an already-cyclic ancestor chain as invalid", () => {
    const corrupted: TopicHierarchyNode[] = [
      { id: "a", parentId: "b", workspaceId: "w1" },
      { id: "b", parentId: "a", workspaceId: "w1" },
      { id: "c", parentId: null, workspaceId: "w1" }
    ];
    expect(wouldCreateCycle("c", "a", corrupted)).toBe(true);
    expect(
      errorCode(() =>
        assertValidTopicParent({ topicId: "c", parentId: "a", topics: corrupted, workspaceId: "w1" })
      )
    ).toBe("TOPIC_CYCLE");
  });

  it("computes depths for the whole moved subtree", () => {
    const depths = computeTopicSubtreeDepthsAfterMove({
      topicId: "child",
      parentId: null,
      topics: tree,
      workspaceId: "w1"
    });
    expect(Object.fromEntries(depths)).toEqual({ child: 0, grandchild: 1 });
  });

  it("recomputes depths relative to the new parent", () => {
    const local: TopicHierarchyNode[] = [
      ...tree,
      { id: "siblingChild", parentId: "sibling", workspaceId: "w1" }
    ];
    const depths = computeTopicSubtreeDepthsAfterMove({
      topicId: "sibling",
      parentId: "grandchild",
      topics: local,
      workspaceId: "w1"
    });
    expect(Object.fromEntries(depths)).toEqual({ sibling: 3, siblingChild: 4 });
  });

  it("allows deep hierarchies with no domain-level maximum depth", () => {
    const chain: TopicHierarchyNode[] = [];
    for (let i = 0; i <= 12; i++) {
      chain.push({ id: `n${i}`, parentId: i === 0 ? null : `n${i - 1}`, workspaceId: "w1" });
    }

    const depths = computeTopicSubtreeDepthsAfterMove({
      topicId: "n1",
      parentId: "n0",
      topics: chain,
      workspaceId: "w1"
    });
    expect(depths.get("n1")).toBe(1);
    expect(depths.get("n12")).toBe(12);
  });

  it("recomputes an arbitrarily deep moved subtree", () => {
    const chain: TopicHierarchyNode[] = [];
    for (let i = 0; i <= 12; i++) {
      chain.push({ id: `d${i}`, parentId: i === 0 ? null : `d${i - 1}`, workspaceId: "w1" });
    }
    chain.push({ id: "s0", parentId: null, workspaceId: "w1" });
    chain.push({ id: "s1", parentId: "s0", workspaceId: "w1" });

    const depths = computeTopicSubtreeDepthsAfterMove({
      topicId: "s0",
      parentId: "d11",
      topics: chain,
      workspaceId: "w1"
    });
    expect(Object.fromEntries(depths)).toEqual({ s0: 12, s1: 13 });
  });

  it("orders siblings deterministically by sortOrder, name and id", () => {
    const ordered = sortTopicSiblings([
      { id: "z", name: "Zeta", sortOrder: 1 },
      { id: "b", name: "beta", sortOrder: 0 },
      { id: "a", name: "Alpha", sortOrder: 0 },
      { id: "a2", name: "alpha", sortOrder: 0 }
    ]);
    expect(ordered.map((topic) => topic.id)).toEqual(["a", "a2", "b", "z"]);
    expect(compareTopicOrder({ id: "x", name: "Same", sortOrder: 0 }, { id: "y", name: "same", sortOrder: 0 })).toBeLessThan(0);
  });
});
