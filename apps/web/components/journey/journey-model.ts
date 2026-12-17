import type {
  JourneyColorKeyValue,
  JourneyEntityTypeValue,
  JourneyNodeStatusValue
} from "@paper-viewer/core/journey";
import type {
  JourneyLayoutDto,
  JourneyLayoutPositionDto,
  JourneyNodeDto,
  JourneyPathDto,
  JourneySnapshotDto
} from "@/lib/journey";
import type { ResolvedTheme } from "@/lib/theme";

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
 * Day Mode ownership palette: the same eight hue families deepened for
 * parchment/ivory surfaces. Ownership semantics never change; color still
 * encodes the researcher path only, paired with the same stitch pattern.
 */
export const PATH_COLORS_LIGHT: Record<JourneyColorKeyValue, string> = {
  indigo: "#3b5bdb",
  teal: "#0d7a70",
  rose: "#b4235a",
  amber: "#a55a0a",
  violet: "#6d3fc0",
  cyan: "#0b6f8a",
  olive: "#4d7c0f",
  slate: "#475569"
};

export function pathColor(colorKey: JourneyColorKeyValue, theme: ResolvedTheme = "dark"): string {
  const palette = theme === "light" ? PATH_COLORS_LIGHT : PATH_COLORS;
  return palette[colorKey] ?? palette.slate;
}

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
    "repeating-linear-gradient(90deg, rgb(var(--rf-path-stitch) / 0.88) 0 2px, transparent 2px 6px), linear-gradient(90deg, transparent, transparent)",
  teal: "repeating-linear-gradient(90deg, rgb(var(--rf-path-stitch) / 0.88) 0 3px, transparent 3px 9px)",
  rose: "radial-gradient(circle at 3px 50%, rgb(var(--rf-path-stitch) / 0.9) 0 1.4px, transparent 1.7px)",
  amber:
    "repeating-linear-gradient(120deg, rgb(var(--rf-path-stitch) / 0.82) 0 2px, transparent 2px 7px)",
  violet:
    "repeating-linear-gradient(90deg, transparent 0 4px, rgb(var(--rf-path-stitch) / 0.85) 4px 6px, transparent 6px 8px)",
  cyan: "radial-gradient(circle at 2px 50%, rgb(var(--rf-path-stitch) / 0.86) 0 1.1px, transparent 1.4px)",
  olive:
    "repeating-linear-gradient(90deg, transparent 0 2px, rgb(var(--rf-path-stitch) / 0.82) 2px 4px, transparent 4px 8px)",
  slate: "repeating-linear-gradient(45deg, rgb(var(--rf-path-stitch) / 0.8) 0 1.5px, transparent 1.5px 6px)"
};

export function pathThreadSwatchStyle(colorKey: JourneyColorKeyValue): {
  backgroundColor: string;
  backgroundImage: string;
  backgroundSize: string;
} {
  return {
    backgroundColor: `var(--rf-path-${colorKey})`,
    backgroundImage: PATH_THREAD_CSS[colorKey] ?? PATH_THREAD_CSS.slate,
    backgroundSize: colorKey === "rose" || colorKey === "cyan" ? "6px 100%" : "auto"
  };
}

/**
 * SVG dash arrays mirroring the shader stitch patterns for the 2D fallback and
 * graph projections. They are a non-colour ownership cue, not a second colour
 * scale: every key also carries its palette colour and label.
 */
export const PATH_THREAD_DASHES: Record<JourneyColorKeyValue, string> = {
  indigo: "2 5",
  teal: "10 4",
  rose: "1 5",
  amber: "7 4 2 4",
  violet: "12 4 2 4",
  cyan: "3 4",
  olive: "5 3",
  slate: "6 3 2 3"
};

export function pathThreadDash(colorKey: JourneyColorKeyValue): string {
  return PATH_THREAD_DASHES[colorKey] ?? PATH_THREAD_DASHES.slate;
}

export const ENTITY_ORDER: JourneyEntityTypeValue[] = [
  "TOPIC",
  "PAPER",
  "FINDING",
  "REPORT",
  "TASK",
  "WEBSITE"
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
  TASK: 40,
  WEBSITE: 26.5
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
  /** True when a persisted manual position overrides the deterministic layout. */
  manualPosition: boolean;
  layoutVersion: number | null;
  positionUpdatedBy: string | null;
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

/** Minimum world-space distance kept between node centres on the carpet. */
export const NODE_MIN_SEPARATION = 5.4;
export const LAYOUT_NUDGE_STEP = 2.4;

export function buildJourneyModel(
  snapshot: JourneySnapshotDto,
  options: {
    visiblePathIds?: ReadonlySet<string> | null;
    layout?: JourneyLayoutDto | null;
    positionOverrides?: ReadonlyMap<string, { x: number; z: number }> | null;
  } = {}
): JourneyModel {
  const layout = options.layout === undefined ? snapshot.layout : options.layout;
  const layoutByKey = new Map<string, JourneyLayoutPositionDto>();
  for (const position of layout?.positions ?? []) {
    layoutByKey.set(`${position.entityType}:${position.entityId}`, position);
  }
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
          position: { x: 0, y: 0, z: 0 },
          manualPosition: false,
          layoutVersion: null,
          positionUpdatedBy: null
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
  assignPositions(nodes, layoutByKey, options.positionOverrides ?? null);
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
    case "WEBSITE":
      return target.domain;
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
function assignPositions(
  nodes: AtlasNode[],
  layoutByKey: Map<string, JourneyLayoutPositionDto>,
  positionOverrides: ReadonlyMap<string, { x: number; z: number }> | null
): void {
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

  // Deterministic separation pass guarantees a readable automatic layout even
  // for larger journeys, without random placement.
  relaxWithoutOverlap(nodes, null, NODE_MIN_SEPARATION, 28);

  for (const node of nodes) {
    const saved = layoutByKey.get(node.key);
    const override = positionOverrides?.get(node.key);
    if (override) {
      node.position = { ...node.position, x: override.x, z: override.z };
      node.manualPosition = true;
      node.layoutVersion = saved?.version ?? null;
      node.positionUpdatedBy = saved?.updatedBy?.name ?? null;
    } else if (saved) {
      node.position = { ...node.position, x: saved.x, z: saved.z };
      node.manualPosition = true;
      node.layoutVersion = saved.version;
      node.positionUpdatedBy = saved.updatedBy?.name ?? null;
    }
  }
}

/**
 * Push a node out of overlap with nearby nodes. Deterministic and bounded so
 * it is safe to run on every drag commit and every automatic layout pass.
 */
export function resolveNodeCollision(
  points: ReadonlyArray<{ key: string; x: number; z: number }>,
  movedKey: string,
  minSeparation: number = NODE_MIN_SEPARATION
): { x: number; z: number } {
  const moved = points.find((point) => point.key === movedKey);
  if (!moved) return { x: 0, z: 0 };
  let x = moved.x;
  let z = moved.z;
  for (let pass = 0; pass < 12; pass += 1) {
    let shifted = false;
    for (const other of points) {
      if (other.key === movedKey) continue;
      let dx = x - other.x;
      let dz = z - other.z;
      let distance = Math.hypot(dx, dz);
      if (distance >= minSeparation) continue;
      if (distance < 0.001) {
        // Deterministic fallback direction from the key hash.
        const hash = hashString(movedKey + other.key);
        const angle = (hash % 360) * (Math.PI / 180);
        dx = Math.cos(angle);
        dz = Math.sin(angle);
        distance = 1;
      }
      const push = minSeparation - Math.min(distance, minSeparation) + 0.08;
      x += (dx / distance) * push;
      z += (dz / distance) * push;
      shifted = true;
    }
    if (!shifted) break;
  }
  return { x: roundLayout(x), z: roundLayout(z) };
}

function relaxWithoutOverlap(
  nodes: AtlasNode[],
  fixedKey: string | null,
  minSeparation: number,
  passes: number
): void {
  for (let pass = 0; pass < passes; pass += 1) {
    let shifted = false;
    for (let i = 0; i < nodes.length; i += 1) {
      const a = nodes[i]!;
      if (a.key === fixedKey) continue;
      for (let j = 0; j < nodes.length; j += 1) {
        if (i === j) continue;
        const b = nodes[j]!;
        let dx = a.position.x - b.position.x;
        let dz = a.position.z - b.position.z;
        let distance = Math.hypot(dx, dz);
        if (distance >= minSeparation) continue;
        if (distance < 0.001) {
          const angle = ((hashString(a.key + b.key) % 360) * Math.PI) / 180;
          dx = Math.cos(angle);
          dz = Math.sin(angle);
          distance = 1;
        }
        const push = (minSeparation - Math.min(distance, minSeparation)) / 2 + 0.04;
        if (b.key === fixedKey) {
          a.position.x += (dx / distance) * push * 2;
          a.position.z += (dz / distance) * push * 2;
        } else {
          a.position.x += (dx / distance) * push;
          a.position.z += (dz / distance) * push;
          b.position.x -= (dx / distance) * push;
          b.position.z -= (dz / distance) * push;
        }
        shifted = true;
      }
    }
    if (!shifted) break;
  }
}

export function roundLayout(value: number): number {
  return Math.round(Math.max(-120, Math.min(120, value)) * 1000) / 1000;
}

/** Nudge a node and resolve overlap against the other visible nodes. */
export function nudgeNodePosition(
  nodes: ReadonlyArray<Pick<AtlasNode, "key" | "position">>,
  key: string,
  dx: number,
  dz: number
): { x: number; z: number } {
  const target = nodes.find((node) => node.key === key);
  if (!target) return { x: 0, z: 0 };
  return resolveNodeCollision(
    nodes.map((node) => ({
      key: node.key,
      x: node.key === key ? target.position.x + dx : node.position.x,
      z: node.key === key ? target.position.z + dz : node.position.z
    })),
    key
  );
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
