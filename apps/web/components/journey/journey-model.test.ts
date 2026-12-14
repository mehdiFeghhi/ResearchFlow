import { describe, expect, it } from "vitest";
import type { JourneySnapshotDto, JourneyPathDto, JourneyNodeDto } from "@/lib/journey";
import { buildJourneyModel, filterModel, nodeKey } from "./journey-model";

function node(overrides: Partial<JourneyNodeDto> & Pick<JourneyNodeDto, "id" | "pathId" | "entityType" | "entityId" | "position">): JourneyNodeDto {
  return {
    status: "ACTIVE",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    target: {
      entityType: overrides.entityType,
      entityId: overrides.entityId,
      title: `Resource ${overrides.entityId}`,
      href: `/resource/${overrides.entityId}`,
      archived: false,
      ...(overrides.entityType === "PAPER"
        ? { paperId: overrides.entityId, resourceId: null, authors: null, source: null, doi: null }
        : overrides.entityType === "TASK"
          ? { status: "TODO", priority: "MEDIUM", dueAt: null, assigneeName: null }
          : overrides.entityType === "TOPIC"
            ? { description: null }
            : overrides.entityType === "REPORT"
              ? { status: "DRAFT", visibility: "WORKSPACE", authorName: "A", paperTitle: null }
              : { status: "DRAFT", visibility: "WORKSPACE", authorName: "A", paperTitle: null, provenance: "HUMAN" })
    } as JourneyNodeDto["target"],
    participants: [],
    ...overrides
  };
}

function path(overrides: Partial<JourneyPathDto> & Pick<JourneyPathDto, "id" | "name" | "colorKey">): JourneyPathDto {
  return {
    owner: { id: "owner-1", name: "Ava", formerMember: false },
    archivedAt: null,
    isOwner: true,
    canEdit: true,
    nodeCount: 0,
    hasMoreNodes: false,
    nextNodeCursor: null,
    nodes: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    ...overrides
  };
}

function snapshot(paths: JourneyPathDto[]): JourneySnapshotDto {
  return {
    workspaceId: "ws-1",
    workspaceWritable: true,
    viewer: { id: "user-1", role: "owner" },
    paths,
    generatedAt: "2026-01-02T00:00:00.000Z"
  };
}

describe("buildJourneyModel", () => {
  it("represents a shared canonical resource exactly once", () => {
    const shared = node({
      id: "n1",
      pathId: "p1",
      entityType: "PAPER",
      entityId: "paper-1",
      position: 1
    });
    const model = buildJourneyModel(
      snapshot([
        path({ id: "p1", name: "Ava", colorKey: "teal", nodes: [shared], nodeCount: 1 }),
        path({
          id: "p2",
          name: "Lina",
          colorKey: "rose",
          isOwner: false,
          owner: { id: "owner-2", name: "Lina", formerMember: false },
          nodes: [{ ...shared, id: "n2", pathId: "p2" }],
          nodeCount: 1
        })
      ])
    );

    expect(model.nodes).toHaveLength(1);
    expect(model.nodes[0]?.participants).toHaveLength(2);
    expect(model.nodes[0]?.shared).toBe(true);
    expect(model.stats.shared).toBe(1);
    expect(model.edges).toHaveLength(0);
  });

  it("derives edges only between consecutive nodes on a path", () => {
    const p1 = path({
      id: "p1",
      name: "Ava",
      colorKey: "teal",
      nodes: [
        node({ id: "n1", pathId: "p1", entityType: "TOPIC", entityId: "topic-1", position: 1 }),
        node({ id: "n2", pathId: "p1", entityType: "PAPER", entityId: "paper-1", position: 2 }),
        node({ id: "n3", pathId: "p1", entityType: "FINDING", entityId: "finding-1", position: 3 })
      ],
      nodeCount: 3
    });
    const model = buildJourneyModel(snapshot([p1]));

    expect(model.edges).toHaveLength(2);
    expect(model.edges.map((edge) => [edge.fromKey, edge.toKey])).toEqual([
      ["TOPIC:topic-1", "PAPER:paper-1"],
      ["PAPER:paper-1", "FINDING:finding-1"]
    ]);
  });

  it("lets attention win when one path blocks a shared resource", () => {
    const shared = node({
      id: "n1",
      pathId: "p1",
      entityType: "PAPER",
      entityId: "paper-1",
      position: 1,
      status: "COMPLETED"
    });
    const model = buildJourneyModel(
      snapshot([
        path({ id: "p1", name: "Ava", colorKey: "teal", nodes: [shared], nodeCount: 1 }),
        path({
          id: "p2",
          name: "Noah",
          colorKey: "violet",
          nodes: [{ ...shared, id: "n2", pathId: "p2", status: "BLOCKED" }],
          nodeCount: 1
        })
      ])
    );
    expect(model.nodes[0]?.status).toBe("BLOCKED");
  });

  it("hides excluded paths and their exclusive resources", () => {
    const a = node({ id: "n1", pathId: "p1", entityType: "PAPER", entityId: "a", position: 1 });
    const b = node({ id: "n2", pathId: "p2", entityType: "PAPER", entityId: "b", position: 1 });
    const model = buildJourneyModel(
      snapshot([
        path({ id: "p1", name: "Ava", colorKey: "teal", nodes: [a], nodeCount: 1 }),
        path({ id: "p2", name: "Lina", colorKey: "rose", nodes: [b], nodeCount: 1 })
      ]),
      { visiblePathIds: new Set(["p1"]) }
    );
    expect(model.nodes.map((item) => item.entityId)).toEqual(["a"]);
    expect(model.paths.find((item) => item.id === "p2")?.visible).toBe(false);
  });

  it("keeps archived canonical targets inspectable and marks them", () => {
    const archived = node({
      id: "n1",
      pathId: "p1",
      entityType: "PAPER",
      entityId: "archived-paper",
      position: 1
    });
    archived.target = { ...archived.target, archived: true };
    const model = buildJourneyModel(
      snapshot([path({ id: "p1", name: "Ava", colorKey: "teal", nodes: [archived], nodeCount: 1 })])
    );
    expect(model.nodes).toHaveLength(1);
    expect(model.nodes[0]?.targetArchived).toBe(true);
  });

  it("is deterministic for identical input", () => {
    const n = node({ id: "n1", pathId: "p1", entityType: "PAPER", entityId: "a", position: 1 });
    const data = snapshot([path({ id: "p1", name: "Ava", colorKey: "teal", nodes: [n], nodeCount: 1 })]);
    const first = buildJourneyModel(data);
    const second = buildJourneyModel(data);
    expect(first.nodes[0]?.position).toEqual(second.nodes[0]?.position);
    expect(nodeKey(first.nodes[0]!)).toBe("PAPER:a");
  });
});

describe("filterModel", () => {
  const model = buildJourneyModel(
    snapshot([
      path({
        id: "p1",
        name: "Ava",
        colorKey: "teal",
        nodes: [
          node({ id: "n1", pathId: "p1", entityType: "PAPER", entityId: "a", position: 1, status: "ACTIVE" }),
          node({ id: "n2", pathId: "p1", entityType: "TASK", entityId: "b", position: 2, status: "COMPLETED" })
        ],
        nodeCount: 2
      })
    ])
  );

  it("filters by canonical type", () => {
    const filtered = filterModel(model, { type: "TASK" });
    expect(filtered.nodes).toHaveLength(1);
    expect(filtered.nodes[0]?.entityType).toBe("TASK");
  });

  it("filters by journey state and query", () => {
    expect(filterModel(model, { status: "COMPLETED" }).nodes).toHaveLength(1);
    expect(filterModel(model, { query: "resource a" }).nodes).toHaveLength(1);
    expect(filterModel(model, { query: "missing" }).nodes).toHaveLength(0);
  });
});
