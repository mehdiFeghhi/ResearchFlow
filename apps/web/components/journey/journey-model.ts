import type {
  JourneyColorKeyValue,
  JourneyEntityTypeValue,
  JourneyNodeStatusValue
} from "@paper-viewer/core/journey";
import type { JourneyNodeDto, JourneyPathDto, JourneySnapshotDto } from "@/lib/journey";

/**
 * Rendering model for the Research Journey.
 *
 * This is a projection over the canonical snapshot, never a second domain
 * model. A resource is keyed by `(entityType, entityId)` and appears exactly
 * once; the paths that reference it become coloured membership. Layout
 * position is deterministic so switching views never reshuffles the world.
 */

/**
 * Soft glass/silk palette for researcher threads. Colour still encodes path
 * ownership and never entity type, but the tones are tuned for the living
 * carpet: turquoise, sapphire, amethyst, rose quartz, soft amber, emerald.
 */
export const PATH_COLORS: Record<JourneyColorKeyValue, string> = {
  indigo: "#8ea8ff",
  teal: "#42d6c8",
  rose: "#f29bb0",
  amber: "#e9bf7e",
  violet: "#c3a6f5",
  cyan: "#80d7f0",
  olive: "#9fd3a8",
  slate: "#a9b6c9"
};

/**
 * Each researcher path also has a stitch pattern, so a Journey with more than
 * six collaborators never relies on colour alone. The renderer uses the same
 * index in its thread shader and the UI uses it for swatches.
 */
export const PATH_THREAD_PATTERNS: Record<JourneyColorKeyValue, number> = {
  indigo: 6,
  teal: 1,
  rose: 2,
  amber: 3,
  violet: 4,
  cyan: 5,
  olive: 0,
  slate: 7
};

const PATH_THREAD_CSS: Record<JourneyColorKeyValue, string> = {
  indigo:
    "repeating-linear-gradient(90deg, rgba(6,18,38,0.88) 0 2px, transparent 2px 6px), linear-gradient(90deg, transparent, transparent)",
  teal: "repeating-linear-gradient(90deg, rgba(6,18,38,0.88) 0 3px, transparent 3px 9px)",
  rose: "radial-gradient(circle at 3px 50%, rgba(6,18,38,0.9) 0 1.4px, transparent 1.7px)",
  amber:
    "repeating-linear-gradient(120deg, rgba(6,18,38,0.82) 0 2px, transparent 2px 7px)",
  violet:
    "repeating-linear-gradient(90deg, transparent 0 4px, rgba(6,18,38,0.85) 4px 6px, transparent 6px 8px)",
  cyan: "radial-gradient(circle at 2px 50%, rgba(6,18,38,0.86) 0 1.1px, transparent 1.4px)",
  olive:
    "repeating-linear-gradient(90deg, transparent 0 2px, rgba(6,18,38,0.82) 2px 4px, transparent 4px 8px)",
  slate: "repeating-linear-gradient(45deg, rgba(6,18,38,0.8) 0 1.5px, transparent 1.5px 6px)"
};

export function pathThreadSwatchStyle(colorKey: JourneyColorKeyValue): {
  backgroundColor: string;
  backgroundImage: string;
  backgroundSize: string;
} {
  return {
    backgroundColor: PATH_COLORS[colorKey] ?? PATH_COLORS.slate,
    backgroundImage: PATH_THREAD_CSS[colorKey] ?? PATH_THREAD_CSS.slate,
    backgroundSize: colorKey === "rose" || colorKey === "cyan" ? "6px 100%" : "auto"
  };
}

export const ENTITY_ORDER: JourneyEntityTypeValue[] = [
  "TOPIC",
  "PAPER",
  "FINDING",
  "REPORT",
  "TASK"
];

export const STATUS_ORDER: JourneyNodeStatusValue[] = [
  "ACTIVE",
  "PLANNED",
  "BLOCKED",
  "COMPLETED",
  "ABANDONED"
];

const REGION_RADIUS: Record<JourneyEntityTypeValue, number> = {
  TOPIC: 0,
  PAPER: 12,
  FINDING: 21,
  REPORT: 30,
  TASK: 40
};

const STATUS_ELEVATION: Record<JourneyNodeStatusValue, number> = {
  COMPLETED: 2.4,
  ACTIVE: 1.2,
  PLANNED: 0,
  BLOCKED: -1.3,
  ABANDONED: -2.1
};

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export type AtlasParticipant = {
  pathId: string;
  pathName: string;
  ownerName: string;
  colorKey: JourneyColorKeyValue;
  color: string;
  nodeStatus: JourneyNodeStatusValue;
  position: number;
};

export type AtlasNode = {
  key: string;
  entityType: JourneyEntityTypeValue;
  entityId: string;
  title: string;
  subtitle: string | null;
  href: string;
  status: JourneyNodeStatusValue;
  /** Canonical target is archived: still inspectable, visually subdued. */
  targetArchived: boolean;
  participants: AtlasParticipant[];
  shared: boolean;
  createdAt: string;
  updatedAt: string;
  position: { x: number; y: number; z: number };
};

export type AtlasEdge = {
  id: string;
  pathId: string;
  pathName: string;
  ownerName: string;
  color: string;
  colorKey: JourneyColorKeyValue;
  fromKey: string;
  toKey: string;
  fromPosition: { x: number; y: number; z: number };
  toPosition: { x: number; y: number; z: number };
  fromIndex: number;
  toIndex: number;
};

export type AtlasPath = {
  id: string;
  name: string;
  ownerName: string;
  ownerId: string | null;
  colorKey: JourneyColorKeyValue;
  color: string;
  nodeCount: number;
  hasMoreNodes: boolean;
  archived: boolean;
  isOwner: boolean;
  canEdit: boolean;
  visible: boolean;
};

export type JourneyModel = {
  workspaceId: string;
  workspaceWritable: boolean;
  nodes: AtlasNode[];
  edges: AtlasEdge[];
  paths: AtlasPath[];
  stats: {
    resources: number;
    paths: number;
    shared: number;
    completed: number;
    active: number;
    connections: number;
  };
  generatedAt: string;
};

export function nodeKey(
  node: Pick<JourneyNodeDto, "entityType" | "entityId">
): string {
  return `${node.entityType}:${node.entityId}`;
}

export function participantColor(
  participants: readonly AtlasParticipant[]
): string {
  if (participants.length === 0) return PATH_COLORS.slate;
  return participants[0]?.color ?? PATH_COLORS.slate;
}

/**
 * Aggregate one resource's journey state without inventing a new status.
 * Attention wins over progress: a resource blocked on any path is blocked.
 */
export function aggregateStatus(
  statuses: readonly JourneyNodeStatusValue[]
): JourneyNodeStatusValue {
  if (statuses.length === 0) return "PLANNED";
  if (statuses.includes("BLOCKED")) return "BLOCKED";
  if (statuses.includes("ACTIVE")) return "ACTIVE";
  if (statuses.every((status) => status === "COMPLETED")) return "COMPLETED";
  if (statuses.every((status) => status === "ABANDONED")) return "ABANDONED";
  return "PLANNED";
}

export function buildJourneyModel(
  snapshot: JourneySnapshotDto,
  options: { visiblePathIds?: ReadonlySet<string> | null } = {}
): JourneyModel {
  const visiblePathIds = options.visiblePathIds ?? null;
  const paths: AtlasPath[] = snapshot.paths.map((path) => ({
    id: path.id,
    name: path.name,
    ownerName: path.isOwner ? "" : path.owner.name,
    ownerId: path.owner.id,
    colorKey: path.colorKey,
    color: PATH_COLORS[path.colorKey] ?? PATH_COLORS.slate,
    nodeCount: path.nodeCount,
    hasMoreNodes: path.hasMoreNodes,
    archived: path.archivedAt !== null,
    isOwner: path.isOwner,
    canEdit: path.canEdit,
    visible: visiblePathIds ? visiblePathIds.has(path.id) : path.archivedAt === null
  }));
  const activePaths = paths.filter((path) => path.visible);
  const visibleById = new Map(activePaths.map((path) => [path.id, path]));

  const byKey = new Map<string, AtlasNode>();
  const edges: AtlasEdge[] = [];

  for (const path of snapshot.paths) {
    const visual = visibleById.get(path.id);
    if (!visual) continue;
    const sorted = [...path.nodes].sort(compareNodePosition);
    for (const node of sorted) {
      const key = nodeKey(node);
      const existing = byKey.get(key);
      const participant: AtlasParticipant = {
        pathId: path.id,
        pathName: path.name,
        ownerName: path.isOwner ? "" : path.owner.name,
        colorKey: path.colorKey,
        color: visual.color,
        nodeStatus: node.status,
        position: node.position
      };
      if (existing) {
        existing.participants.push(participant);
        existing.status = aggregateStatus(existing.participants.map((item) => item.nodeStatus));
        existing.createdAt =
          node.createdAt < existing.createdAt ? node.createdAt : existing.createdAt;
        existing.updatedAt =
          node.updatedAt > existing.updatedAt ? node.updatedAt : existing.updatedAt;
        existing.shared = existing.participants.length > 1;
        existing.targetArchived = existing.targetArchived || node.target.archived;
      } else {
        byKey.set(key, {
          key,
          entityType: node.entityType,
          entityId: node.entityId,
          title: node.target.title,
          subtitle: targetSubtitle(node),
          href: node.target.href,
          status: node.status,
          targetArchived: node.target.archived,
          participants: [participant],
          shared: false,
          createdAt: node.createdAt,
          updatedAt: node.updatedAt,
          position: { x: 0, y: 0, z: 0 }
        });
      }
    }

    for (let index = 0; index < sorted.length - 1; index += 1) {
      const from = sorted[index]!;
      const to = sorted[index + 1]!;
      edges.push({
        id: `${path.id}:${nodeKey(from)}->${nodeKey(to)}`,
        pathId: path.id,
        pathName: path.name,
        ownerName: path.isOwner ? "" : path.owner.name,
        color: visual.color,
        colorKey: visual.colorKey,
        fromKey: nodeKey(from),
        toKey: nodeKey(to),
        fromPosition: { x: 0, y: 0, z: 0 },
        toPosition: { x: 0, y: 0, z: 0 },
        fromIndex: index,
        toIndex: index + 1
      });
    }
  }

  const nodes = [...byKey.values()];
  assignPositions(nodes);
  const positions = new Map(nodes.map((node) => [node.key, node.position]));
  for (const edge of edges) {
    const from = positions.get(edge.fromKey);
    const to = positions.get(edge.toKey);
    if (from) edge.fromPosition = from;
    if (to) edge.toPosition = to;
  }

  return {
    workspaceId: snapshot.workspaceId,
    workspaceWritable: snapshot.workspaceWritable,
    nodes,
    edges,
    paths,
    stats: {
      resources: nodes.length,
      paths: activePaths.length,
      shared: nodes.filter((node) => node.shared).length,
      completed: nodes.filter((node) => node.status === "COMPLETED").length,
      active: nodes.filter((node) => node.status === "ACTIVE").length,
      connections: edges.length
    },
    generatedAt: snapshot.generatedAt
  };
}

function compareNodePosition(a: JourneyNodeDto, b: JourneyNodeDto): number {
  if (a.position !== b.position) return a.position - b.position;
  return a.id.localeCompare(b.id);
}

function targetSubtitle(node: JourneyNodeDto): string | null {
  const target = node.target;
  switch (target.entityType) {
    case "PAPER":
      return [target.authors, target.source].filter(Boolean).join(" · ") || null;
    case "TASK":
      return target.assigneeName ?? null;
    case "REPORT":
    case "FINDING":
      return target.paperTitle ?? null;
    case "TOPIC":
      return target.description?.slice(0, 120) ?? null;
  }
}

/**
 * Deterministic spatial layout.
 *
 * Regions encode canonical resource type (TOPIC centre, then PAPER, FINDING,
 * REPORT, TASK); elevation encodes the aggregated journey state. This gives the
 * user a stable spatial grammar without pretending that decoration is data.
 */
function assignPositions(nodes: AtlasNode[]): void {
  const groups = new Map<JourneyEntityTypeValue, AtlasNode[]>();
  for (const type of ENTITY_ORDER) groups.set(type, []);
  for (const node of nodes) groups.get(node.entityType)?.push(node);

  for (const type of ENTITY_ORDER) {
    const group = groups.get(type) ?? [];
    group.sort((a, b) => a.key.localeCompare(b.key));
    const base = REGION_RADIUS[type];
    group.forEach((node, index) => {
      const angle = index * GOLDEN_ANGLE + ENTITY_ORDER.indexOf(type) * 0.6;
      const ring =
        base === 0
          ? group.length > 1
            ? 4.5 + Math.sqrt(index + 1) * 1.7
            : 0
          : base + Math.sqrt(index + 1) * 2.15;
      // On the carpet, elevation is a quiet status relief above the pile:
      // the canonical region radius does the spatial work.
      const elevation =
        0.86 +
        STATUS_ELEVATION[node.status] * 0.18 +
        ((hashString(node.key) % 9) - 4) * 0.012;
      node.position = {
        x: Math.cos(angle) * ring,
        y: elevation,
        z: Math.sin(angle) * ring
      };
    });
  }
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

export function filterModel(
  model: JourneyModel,
  options: { query?: string; status?: JourneyNodeStatusValue | null; type?: JourneyEntityTypeValue | null }
): JourneyModel {
  const query = options.query?.trim().toLocaleLowerCase() ?? "";
  const status = options.status ?? null;
  const type = options.type ?? null;
  if (!query && !status && !type) return model;

  const matching = new Set(
    model.nodes
      .filter((node) => {
        if (status && node.status !== status) return false;
        if (type && node.entityType !== type) return false;
        if (!query) return true;
        return (
          node.title.toLocaleLowerCase().includes(query) ||
          (node.subtitle?.toLocaleLowerCase().includes(query) ?? false) ||
          node.participants.some((participant) =>
            participant.pathName.toLocaleLowerCase().includes(query)
          )
        );
      })
      .map((node) => node.key)
  );

  const nodes = model.nodes.filter((node) => matching.has(node.key));
  const edges = model.edges.filter(
    (edge) => matching.has(edge.fromKey) && matching.has(edge.toKey)
  );
  return {
    ...model,
    nodes,
    edges,
    stats: {
      ...model.stats,
      resources: nodes.length,
      shared: nodes.filter((node) => node.shared).length,
      completed: nodes.filter((node) => node.status === "COMPLETED").length,
      active: nodes.filter((node) => node.status === "ACTIVE").length,
      connections: edges.length
    }
  };
}

export function nodeByKey(model: JourneyModel, key: string | null): AtlasNode | null {
  if (!key) return null;
  return model.nodes.find((node) => node.key === key) ?? null;
}

export function pathColorForOwner(path: AtlasPath): string {
  return path.color || PATH_COLORS.slate;
}
