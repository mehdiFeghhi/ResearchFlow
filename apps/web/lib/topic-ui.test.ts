import { afterEach, describe, expect, it, vi } from "vitest";
import type { TopicDto, TopicGraphDto, TopicRelationDto } from "@paper-viewer/db/topic-graph";
import { sendTopicJson } from "./topic-client";
import {
  MAX_TOPIC_GRAPH_DEPTH,
  MAX_TOPIC_GRAPH_NODE_LIMIT,
  buildParentOptions,
  buildRelationUpdateDraft,
  buildTopicGraphHref,
  buildTopicHierarchyHref,
  buildTopicTree,
  descendantTopicIds,
  graphNeighborIds,
  initialExpandedTopicIds,
  invalidMoveReason,
  layoutTopicGraph,
  parseTopicGraphDepth,
  parseTopicGraphNodeLimit,
  parseTopicGraphTypes,
  readTopicApiFailure,
  relativeRelationDirection,
  toggleExpandedTopic,
  topicErrorKey,
  topicPathLabel
} from "./topic-ui";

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

const hierarchy = [
  topic("root", "Root", null),
  topic("b", "B", "root", 2),
  topic("a", "A", "root", 1),
  topic("a1", "A1", "a"),
  topic("archived", "Archived", null, 3)
];
hierarchy[4] = { ...hierarchy[4]!, archivedAt: now, archiveBatchId: "batch" };

describe("P2-T04 topic hierarchy helpers", () => {
  it("builds a deterministic tree and keeps archived topics out of it", () => {
    const tree = buildTopicTree(hierarchy);
    expect(tree.roots.map((node) => node.topic.name)).toEqual(["Root"]);
    expect(tree.roots[0]!.children.map((node) => node.topic.name)).toEqual(["A", "B"]);
    expect(tree.roots[0]!.children[0]!.children.map((node) => node.topic.name)).toEqual(["A1"]);
    expect(tree.archived.map((topic) => topic.name)).toEqual(["Archived"]);
  });

  it("keeps an active topic with an archived parent visible at the top", () => {
    const orphan = { ...topic("orphan", "Orphan", "archived"), depth: 2 };
    const tree = buildTopicTree([...hierarchy, orphan]);
    expect(tree.roots.map((node) => node.topic.name)).toContain("Orphan");
  });

  it("expands ancestors and filters invalid move destinations", () => {
    expect(initialExpandedTopicIds(hierarchy, "a1")).toEqual(["root", "a", "a1"]);
    expect(toggleExpandedTopic(["root"], "root")).toEqual([]);
    expect(toggleExpandedTopic(["root"], "a")).toEqual(["root", "a"]);

    const descendants = descendantTopicIds(hierarchy, "root");
    expect([...descendants].sort()).toEqual(["a", "a1", "b"]);

    expect(invalidMoveReason(hierarchy, "a", "a")).toBe("self");
    expect(invalidMoveReason(hierarchy, "root", "a1")).toBe("descendant");
    expect(invalidMoveReason(hierarchy, "a", "b")).toBeNull();
    expect(invalidMoveReason(hierarchy, "a", null)).toBeNull();

    const options = buildParentOptions(hierarchy, "root");
    expect(options.find((option) => option.id === "a")?.disabled).toBe(true);
    expect(options.find((option) => option.id === "root")).toBeUndefined();
    expect(options[0]).toEqual({ id: null, label: "", disabled: false });
  });

  it("labels paths and preserves selection in hierarchy links", () => {
    expect(topicPathLabel(hierarchy, "a1")).toBe("Root / A / A1");
    expect(buildTopicHierarchyHref({})).toBe("/topics");
    expect(buildTopicHierarchyHref({ topicId: "a1", includeArchived: true })).toBe(
      "/topics?topic=a1&archived=1"
    );
  });
});

describe("P2-T04 graph parameter and layout helpers", () => {
  it("clamps graph controls to backend-supported limits", () => {
    expect(parseTopicGraphDepth(undefined)).toBe(2);
    expect(parseTopicGraphDepth("999")).toBe(MAX_TOPIC_GRAPH_DEPTH);
    expect(parseTopicGraphDepth("-4")).toBe(0);
    expect(parseTopicGraphNodeLimit("0")).toBe(1);
    expect(parseTopicGraphNodeLimit("9999")).toBe(MAX_TOPIC_GRAPH_NODE_LIMIT);
    expect(parseTopicGraphTypes(undefined)).toEqual(["RELATED_TO", "PREREQUISITE_OF"]);
    expect(parseTopicGraphTypes("RELATED_TO,NOPE")).toEqual(["RELATED_TO"]);
  });

  it("builds only meaningful graph URLs", () => {
    expect(buildTopicGraphHref({ rootId: "a", depth: 2, nodeLimit: 100 })).toBe(
      "/topics/graph?root=a&depth=2&limit=100"
    );
    expect(
      buildTopicGraphHref({ rootId: "a", types: ["RELATED_TO"], depth: 99, nodeLimit: 9999 })
    ).toBe("/topics/graph?root=a&types=RELATED_TO&depth=10&limit=200");
  });

  it("lays the root at the centre and edges between rendered nodes", () => {
    const graph: TopicGraphDto = {
      rootTopicId: "a",
      nodes: [
        { ...topic("a", "A", null), distance: 0 },
        { ...topic("b", "B", null), distance: 1 },
        { ...topic("c", "C", null), distance: 1 }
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
    const layout = layoutTopicGraph(graph);
    const root = layout.nodes.find((point) => point.node.id === "a")!;
    expect(root.x).toBe(layout.width / 2);
    expect(root.y).toBe(layout.height / 2);
    expect(layout.nodes).toHaveLength(3);
    expect(layout.edges).toHaveLength(2);
    expect(layoutTopicGraph(graph)).toEqual(layout);
    expect([...graphNeighborIds(graph, "b")].sort()).toEqual(["a", "c"]);
  });
});

describe("P2-T04 relationship direction helpers", () => {
  const relation: Pick<TopicRelationDto, "type" | "sourceTopicId" | "targetTopicId"> = {
    type: "RELATED_TO",
    sourceTopicId: "a",
    targetTopicId: "b"
  };

  it("requires an explicit direction for symmetric-to-directional conversion", () => {
    expect(
      buildRelationUpdateDraft({ current: relation, nextType: "PREREQUISITE_OF" })
    ).toEqual({ ok: false, reason: "direction-required" });
    expect(
      buildRelationUpdateDraft({
        current: relation,
        nextType: "PREREQUISITE_OF",
        direction: "forward"
      })
    ).toEqual({
      ok: true,
      body: { type: "PREREQUISITE_OF", sourceTopicId: "a", targetTopicId: "b" }
    });
    expect(
      buildRelationUpdateDraft({
        current: relation,
        nextType: "PREREQUISITE_OF",
        direction: "reverse"
      })
    ).toEqual({
      ok: true,
      body: { type: "PREREQUISITE_OF", sourceTopicId: "b", targetTopicId: "a" }
    });
  });

  it("does not require direction for canonicalising or same-type updates", () => {
    expect(
      buildRelationUpdateDraft({
        current: { type: "PREREQUISITE_OF", sourceTopicId: "b", targetTopicId: "a" },
        nextType: "RELATED_TO"
      })
    ).toEqual({ ok: true, body: { type: "RELATED_TO" } });
    expect(
      buildRelationUpdateDraft({ current: relation, nextType: "RELATED_TO" })
    ).toEqual({ ok: true, body: { type: "RELATED_TO" } });
  });

  it("describes relative direction with words, not colour", () => {
    expect(relativeRelationDirection(relation, "a")).toBe("symmetric");
    expect(
      relativeRelationDirection(
        { type: "PREREQUISITE_OF", sourceTopicId: "a", targetTopicId: "b" },
        "a"
      )
    ).toBe("outgoing");
    expect(
      relativeRelationDirection(
        { type: "PREREQUISITE_OF", sourceTopicId: "a", targetTopicId: "b" },
        "b"
      )
    ).toBe("incoming");
  });
});

describe("P2-T04 API error mapping and client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("maps service codes to stable UI messages", () => {
    expect(topicErrorKey("TOPIC_RELATION_DIRECTION_REQUIRED")).toBe("errorDirectionRequired");
    expect(topicErrorKey("TOPIC_RELATION_DIRECTION_MISMATCH")).toBe("errorDirectionMismatch");
    expect(topicErrorKey("TOPIC_RELATION_CYCLE")).toBe("errorRelationCycle");
    expect(topicErrorKey("SOMETHING_ELSE", 403)).toBe("errorForbidden");
    expect(topicErrorKey(undefined, 418)).toBe("errorGeneric");
  });

  it("reads the API error envelope and falls back safely", async () => {
    const structured = await readTopicApiFailure(
      Response.json({ error: "Choose a direction", code: "TOPIC_RELATION_DIRECTION_REQUIRED" }, { status: 400 }),
      "fallback"
    );
    expect(structured).toEqual({
      message: "Choose a direction",
      code: "TOPIC_RELATION_DIRECTION_REQUIRED",
      status: 400
    });

    const empty = await readTopicApiFailure(
      new Response("not json", { status: 500 }),
      "fallback"
    );
    expect(empty).toEqual({ message: "fallback", status: 500 });
  });

  it("sends the expected mutation body and surfaces API errors", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ ok: true }, { status: 200 }))
      .mockResolvedValueOnce(
        Response.json(
          { error: "That relationship already exists.", code: "TOPIC_RELATION_EXISTS" },
          { status: 409 }
        )
      );
    vi.stubGlobal("fetch", fetchMock);

    const success = await sendTopicJson<{ ok: boolean }>("/api/test", "PATCH", { type: "X" });
    expect(success).toEqual({ ok: true, data: { ok: true } });
    expect(fetchMock).toHaveBeenCalledWith("/api/test", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "X" })
    });

    const failure = await sendTopicJson("/api/test", "DELETE");
    expect(failure.ok).toBe(false);
    if (!failure.ok) {
      expect(failure.failure).toMatchObject({ code: "TOPIC_RELATION_EXISTS", status: 409 });
    }
  });
});
