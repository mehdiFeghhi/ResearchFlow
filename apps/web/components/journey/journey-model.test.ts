import { describe, expect, it } from "vitest";
import type { JourneySnapshotDto, JourneyPathDto, JourneyNodeDto } from "@/lib/journey";
import {
  LAYOUT_NUDGE_STEP,
  PATH_COLORS,
  PATH_THREAD_DASHES,
  PATH_THREAD_PATTERNS,
  buildJourneyModel,
  filterModel,
  nodeKey,
  nudgeNodePosition,
  resolveNodeCollision
} from "./journey-model";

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
    journeyId: "journey-1",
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
    journey: {
      id: "journey-1",
      name: "Research Journey",
      description: null,
      createdBy: { id: "user-1", name: "Ava", formerMember: false },
      archivedAt: null,
      isCreator: true,
      canManage: true,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z"
    },
    journeys: [],
    layout: { scope: "shared", positions: [] },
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

describe("path ownership and collaboration semantics", () => {
  it("keeps eight coordinated ownership colours with unique stitch patterns and SVG dashes", () => {
    const keys = Object.keys(PATH_COLORS) as Array<keyof typeof PATH_COLORS>;
    expect(keys).toHaveLength(8);
    expect(new Set(Object.values(PATH_COLORS)).size).toBe(8);
    expect(new Set(Object.values(PATH_THREAD_PATTERNS)).size).toBe(8);
    expect(new Set(Object.values(PATH_THREAD_DASHES)).size).toBe(8);
    for (const key of keys) {
      expect(PATH_COLORS[key]).toMatch(/^#[0-9a-f]{6}$/i);
      expect(PATH_THREAD_DASHES[key].length).toBeGreaterThan(0);
    }
  });

  it("aggregates a shared canonical resource once with every owner, colour and per-path status", () => {
    const shared = node({
      id: "n1",
      pathId: "p1",
      entityType: "REPORT",
      entityId: "report-1",
      position: 2,
      status: "COMPLETED"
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
          nodes: [{ ...shared, id: "n2", pathId: "p2", status: "ACTIVE" }],
          nodeCount: 1
        }),
        path({
          id: "p3",
          name: "Noah",
          colorKey: "violet",
          isOwner: false,
          owner: { id: "owner-3", name: "Noah", formerMember: false },
          nodes: [{ ...shared, id: "n3", pathId: "p3", status: "BLOCKED" }],
          nodeCount: 1
        })
      ])
    );
    expect(model.nodes).toHaveLength(1);
    const aggregate = model.nodes[0]!;
    expect(aggregate.shared).toBe(true);
    expect(aggregate.participants.map((participant) => participant.pathId)).toEqual([
      "p1",
      "p2",
      "p3"
    ]);
    expect(aggregate.participants.map((participant) => participant.color)).toEqual([
      PATH_COLORS.teal,
      PATH_COLORS.rose,
      PATH_COLORS.violet
    ]);
    expect(aggregate.participants.map((participant) => participant.nodeStatus)).toEqual([
      "COMPLETED",
      "ACTIVE",
      "BLOCKED"
    ]);
    expect(aggregate.status).toBe("BLOCKED");
    expect(model.stats.shared).toBe(1);
    expect(model.stats.resources).toBe(1);
  });

  it("keeps overlapping and diverging path edges separate per researcher path", () => {
    const sharedA = node({
      id: "a1",
      pathId: "p1",
      entityType: "PAPER",
      entityId: "shared-1",
      position: 1
    });
    const sharedB = node({
      id: "b1",
      pathId: "p1",
      entityType: "PAPER",
      entityId: "shared-2",
      position: 2
    });
    const model = buildJourneyModel(
      snapshot([
        path({
          id: "p1",
          name: "Ava",
          colorKey: "teal",
          nodes: [
            sharedA,
            sharedB,
            node({ id: "a3", pathId: "p1", entityType: "FINDING", entityId: "ava-only", position: 3 })
          ],
          nodeCount: 3
        }),
        path({
          id: "p2",
          name: "Lina",
          colorKey: "rose",
          nodes: [
            { ...sharedA, id: "b2", pathId: "p2" },
            { ...sharedB, id: "b3", pathId: "p2" },
            node({ id: "b4", pathId: "p2", entityType: "REPORT", entityId: "lina-only", position: 3 })
          ],
          nodeCount: 3
        })
      ])
    );
    const p1Edges = model.edges.filter((edge) => edge.pathId === "p1");
    const p2Edges = model.edges.filter((edge) => edge.pathId === "p2");
    expect(p1Edges).toHaveLength(2);
    expect(p2Edges).toHaveLength(2);
    expect(p1Edges[0]?.toKey).toBe(p2Edges[0]?.toKey);
    expect(p1Edges[0]?.fromKey).toBe(p2Edges[0]?.fromKey);
    expect(p1Edges[1]?.toKey).toBe("FINDING:ava-only");
    expect(p2Edges[1]?.toKey).toBe("REPORT:lina-only");
    expect(p1Edges.every((edge) => edge.color === PATH_COLORS.teal)).toBe(true);
    expect(p2Edges.every((edge) => edge.color === PATH_COLORS.rose)).toBe(true);
    expect(model.nodes).toHaveLength(4);
    expect(model.nodes.find((item) => item.key === "PAPER:shared-1")?.participants).toHaveLength(2);
  });

  it("keeps all six canonical entity families distinct without using path colour for type", () => {
    const types = ["TOPIC", "PAPER", "FINDING", "REPORT", "TASK", "WEBSITE"] as const;
    const model = buildJourneyModel(
      snapshot([
        path({
          id: "p1",
          name: "Ava",
          colorKey: "teal",
          nodes: types.map((entityType, index) =>
            node({
              id: `n${index}`,
              pathId: "p1",
              entityType,
              entityId: `${entityType.toLowerCase()}-1`,
              position: index
            })
          ),
          nodeCount: types.length
        })
      ])
    );
    expect(new Set(model.nodes.map((item) => item.entityType))).toEqual(new Set(types));
    expect(model.edges.every((edge) => edge.color === PATH_COLORS.teal)).toBe(true);
  });
});

describe("persisted layout and collision handling", () => {
  it("applies a saved layout override and marks the node manual", () => {
    const paper = node({
      id: "n1",
      pathId: "p1",
      entityType: "PAPER",
      entityId: "paper-1",
      position: 1
    });
    const base = buildJourneyModel(snapshot([path({ id: "p1", name: "Ava", colorKey: "teal", nodes: [paper], nodeCount: 1 })]));
    const basePos = base.nodes[0]!.position;
    const withLayout = buildJourneyModel(
      {
        ...snapshot([path({ id: "p1", name: "Ava", colorKey: "teal", nodes: [paper], nodeCount: 1 })]),
        layout: {
          scope: "shared",
          positions: [
            {
              entityType: "PAPER",
              entityId: "paper-1",
              x: 12,
              z: -7,
              version: 3,
              updatedBy: { id: "user-1", name: "Ava" },
              updatedAt: "2026-01-03T00:00:00.000Z"
            }
          ]
        }
      }
    );
    const placed = withLayout.nodes[0]!;
    expect(placed.position.x).toBe(12);
    expect(placed.position.z).toBe(-7);
    expect(placed.position.y).toBe(basePos.y);
    expect(placed.manualPosition).toBe(true);
    expect(placed.layoutVersion).toBe(3);
    expect(placed.positionUpdatedBy).toBe("Ava");
  });

  it("resolves overlapping drop positions deterministically", () => {
    const points = [
      { key: "a", x: 0, z: 0 },
      { key: "b", x: 1, z: 0 },
      { key: "c", x: 20, z: 20 }
    ];
    const first = resolveNodeCollision(points, "a");
    const second = resolveNodeCollision(points, "a");
    expect(first).toEqual(second);
    expect(Math.hypot(first.x - 1, first.z - 0)).toBeGreaterThanOrEqual(5.4);
  });

  it("nudges a selected node and keeps it separated from its neighbours", () => {
    const model = buildJourneyModel(
      snapshot([
        path({
          id: "p1",
          name: "Ava",
          colorKey: "teal",
          nodes: [
            node({ id: "n1", pathId: "p1", entityType: "PAPER", entityId: "paper-1", position: 1 }),
            node({ id: "n2", pathId: "p1", entityType: "TASK", entityId: "task-1", position: 2 })
          ],
          nodeCount: 2
        })
      ])
    );
    const target = model.nodes[0]!;
    const next = nudgeNodePosition(model.nodes, target.key, LAYOUT_NUDGE_STEP, 0);
    expect(next.x).toBeGreaterThan(target.position.x);
    for (const other of model.nodes) {
      if (other.key === target.key) continue;
      expect(Math.hypot(next.x - other.position.x, next.z - other.position.z)).toBeGreaterThanOrEqual(5.3);
    }
  });
});
