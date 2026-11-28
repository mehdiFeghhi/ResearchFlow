import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { TopicDto, TopicGraphDto } from "@paper-viewer/db/topic-graph";
import { buildTopicTree } from "@/lib/topic-ui";
import { TopicTree } from "./topic-tree";
import { TopicGraphCanvas } from "./topic-graph-canvas";

const now = new Date("2026-11-25T12:00:00.000Z");

function topic(id: string, name: string, parentId: string | null, sortOrder = 0): TopicDto {
  return {
    id,
    parentId,
    name,
    slug: id,
    description: null,
    sortOrder,
    depth: parentId === null ? 0 : 1,
    archivedAt: null,
    archiveBatchId: null,
    createdAt: now,
    updatedAt: now
  };
}

const topics = [
  topic("root", "Root", null),
  topic("child", "Child", "root"),
  topic("grandchild", "Grandchild", "child"),
  topic("archived", "Archived child", "root", 2)
];
topics[3] = { ...topics[3]!, archivedAt: now, archiveBatchId: "batch" };

describe("P2-T04 Topic tree rendering", () => {
  it("renders a nested hierarchy with expansion state and the selected topic", () => {
    const tree = buildTopicTree(topics);
    const html = renderToStaticMarkup(
      <TopicTree
        nodes={tree.roots}
        expandedIds={["root", "child"]}
        selectedId="grandchild"
        hrefFor={(id) => `/topics?topic=${id}`}
        onSelect={() => undefined}
        onToggle={() => undefined}
        labels={{
          navAria: "Topic hierarchy",
          expand: (name) => `Expand ${name}`,
          collapse: (name) => `Collapse ${name}`,
          archived: "Archived"
        }}
      />
    );

    expect(html).toContain("Root");
    expect(html).toContain("Child");
    expect(html).toContain("Grandchild");
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('href="/topics?topic=grandchild"');
    // Archived topics are not rendered as ordinary active branches.
    expect(html).not.toContain("Archived child");
  });

  it("hides collapsed descendants", () => {
    const tree = buildTopicTree(topics);
    const html = renderToStaticMarkup(
      <TopicTree
        nodes={tree.roots}
        expandedIds={[]}
        hrefFor={(id) => `/topics?topic=${id}`}
        onSelect={() => undefined}
        onToggle={() => undefined}
        labels={{
          navAria: "Topic hierarchy",
          expand: (name) => `Expand ${name}`,
          collapse: (name) => `Collapse ${name}`,
          archived: "Archived"
        }}
      />
    );
    expect(html).toContain("Root");
    expect(html).not.toContain("Grandchild");
    expect(html).toContain('aria-expanded="false"');
  });
});

describe("P2-T04 semantic graph rendering", () => {
  const graph: TopicGraphDto = {
    rootTopicId: "a",
    nodes: [
      { ...topic("a", "Topic A", null), distance: 0 },
      { ...topic("b", "Topic B", null), distance: 1 },
      { ...topic("c", "Topic C", null), distance: 2 }
    ],
    edges: [
      {
        id: "relation:1",
        kind: "semantic",
        type: "RELATED_TO",
        sourceTopicId: "a",
        targetTopicId: "b",
        directed: false,
        symmetric: true
      },
      {
        id: "relation:2",
        kind: "semantic",
        type: "PREREQUISITE_OF",
        sourceTopicId: "b",
        targetTopicId: "c",
        directed: true,
        symmetric: false
      }
    ],
    truncated: false,
    nodeLimitReached: false,
    depthLimitReached: false,
    limits: { depth: 2, nodeLimit: 100 }
  };

  it("draws symmetric edges without arrows and directed edges with arrows", () => {
    const html = renderToStaticMarkup(
      <TopicGraphCanvas
        graph={graph}
        selectedId="b"
        onSelect={() => undefined}
        labels={{
          canvasAria: "Semantic graph",
          nodeAria: (name) => `Topic ${name}`,
          edgeAria: (type, source, target) =>
            type === "PREREQUISITE_OF"
              ? `${source} is a prerequisite of ${target}`
              : `${source} is related to ${target}`
        }}
      />
    );

    expect(html).toContain("Topic A");
    expect(html).toContain("Topic B");
    expect(html).toContain("Topic C");
    expect(html).toContain('role="group"');
    expect(html).not.toContain('role="img"');
    expect(html).toContain('stroke-dasharray="7 5"');
    expect(html).toContain("marker-end=\"url(#topic-graph-arrow)\"");
    expect(html).toContain("Topic A is related to Topic B");
    expect(html).toContain("Topic B is a prerequisite of Topic C");
    expect(html).toContain('aria-pressed="true"');
  });
});
