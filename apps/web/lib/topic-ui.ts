import {
  MAX_TOPIC_GRAPH_DEPTH,
  MAX_TOPIC_GRAPH_NODE_LIMIT,
  MIN_TOPIC_GRAPH_NODE_LIMIT,
  TOPIC_RELATION_RULES,
  TOPIC_RELATION_TYPES,
  clampTopicGraphDepth,
  clampTopicGraphNodeLimit,
  isTopicRelationType,
  type TopicRelationType
} from "@paper-viewer/core/topic-graph";
import type {
  TopicDto,
  TopicGraphDto,
  TopicGraphEdgeDto,
  TopicGraphNodeDto,
  TopicRelationDto
} from "@paper-viewer/db/topic-graph";

/** Pure, client-safe helpers for the P2-T04 Topic hierarchy and graph UI. */

export const TOPIC_HIERARCHY_PATH = "/topics";
export const TOPIC_GRAPH_PATH = "/topics/graph";

export interface TopicTreeNode {
  topic: TopicDto;
  children: TopicTreeNode[];
}

export interface TopicTreeModel {
  /** Active roots, including active rows whose archived parent is otherwise hidden. */
  roots: TopicTreeNode[];
  /** Every archived row currently loaded, in deterministic tree order. */
  archived: TopicDto[];
  activeById: Map<string, TopicDto>;
  allById: Map<string, TopicDto>;
}

function compareTopics(a: TopicDto, b: TopicDto): number {
  if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
  const nameA = a.name.toLowerCase();
  const nameB = b.name.toLowerCase();
  if (nameA !== nameB) return nameA < nameB ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function compareByDepthThenOrder(a: TopicDto, b: TopicDto): number {
  if (a.depth !== b.depth) return a.depth - b.depth;
  return compareTopics(a, b);
}

export function buildTopicTree(topics: readonly TopicDto[]): TopicTreeModel {
  const allById = new Map(topics.map((topic) => [topic.id, topic] as const));
  const active = topics.filter((topic) => topic.archivedAt === null).sort(compareByDepthThenOrder);
  const activeById = new Map(active.map((topic) => [topic.id, topic] as const));
  const archived = topics.filter((topic) => topic.archivedAt !== null).sort(compareByDepthThenOrder);

  const childrenById = new Map<string, TopicDto[]>();
  const roots: TopicDto[] = [];
  for (const topic of active) {
    // An active topic under an archived/missing parent is shown at the top
    // rather than disappearing from the active tree.
    const parent = topic.parentId === null ? undefined : activeById.get(topic.parentId);
    if (!parent) {
      roots.push(topic);
      continue;
    }
    const siblings = childrenById.get(parent.id);
    if (siblings) siblings.push(topic);
    else childrenById.set(parent.id, [topic]);
  }

  const visiting = new Set<string>();
  function branch(topic: TopicDto): TopicTreeNode {
    visiting.add(topic.id);
    const children = (childrenById.get(topic.id) ?? [])
      .sort(compareTopics)
      .filter((child) => !visiting.has(child.id) && child.id !== topic.id)
      .map(branch);
    visiting.delete(topic.id);
    return { topic, children };
  }

  return {
    roots: roots.sort(compareTopics).map(branch),
    archived,
    activeById,
    allById
  };
}

/** Root → topic path for breadcrumbs and “move to” destination labels. */
export function topicPath(topics: readonly TopicDto[], topicId: string): TopicDto[] {
  const byId = new Map(topics.map((topic) => [topic.id, topic] as const));
  const path: TopicDto[] = [];
  const seen = new Set<string>();
  let current = byId.get(topicId);
  while (current) {
    if (seen.has(current.id)) break;
    seen.add(current.id);
    path.unshift(current);
    current = current.parentId === null ? undefined : byId.get(current.parentId);
  }
  return path;
}

export function topicPathLabel(topics: readonly TopicDto[], topicId: string): string {
  return topicPath(topics, topicId)
    .map((topic) => topic.name)
    .join(" / ");
}

export function descendantTopicIds(topics: readonly TopicDto[], topicId: string): Set<string> {
  const children = new Map<string, string[]>();
  for (const topic of topics) {
    if (topic.parentId === null) continue;
    const list = children.get(topic.parentId);
    if (list) list.push(topic.id);
    else children.set(topic.parentId, [topic.id]);
  }
  const result = new Set<string>();
  const stack = [...(children.get(topicId) ?? [])];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (result.has(id)) continue;
    result.add(id);
    stack.push(...(children.get(id) ?? []));
  }
  return result;
}

export type InvalidMoveReason = "self" | "descendant";

/** Client-side early guard; the service remains authoritative for cycles. */
export function invalidMoveReason(
  topics: readonly TopicDto[],
  topicId: string,
  parentId: string | null
): InvalidMoveReason | null {
  if (parentId === null) return null;
  if (parentId === topicId) return "self";
  return descendantTopicIds(topics, topicId).has(parentId) ? "descendant" : null;
}

export interface ParentOption {
  id: string | null;
  label: string;
  disabled: boolean;
}

export function buildParentOptions(
  topics: readonly TopicDto[],
  topicId: string
): ParentOption[] {
  const descendants = descendantTopicIds(topics, topicId);
  const active = topics
    .filter((topic) => topic.archivedAt === null && topic.id !== topicId)
    .sort(compareTopics);
  return [
    { id: null, label: "", disabled: false },
    ...active.map((topic) => ({
      id: topic.id,
      label: topicPathLabel(topics, topic.id),
      disabled: descendants.has(topic.id)
    }))
  ];
}

/** Ancestors (and the selected node itself) that must be expanded to reveal it. */
export function initialExpandedTopicIds(
  topics: readonly TopicDto[],
  selectedTopicId: string | undefined
): string[] {
  if (!selectedTopicId) return [];
  return topicPath(topics, selectedTopicId).map((topic) => topic.id);
}

export function toggleExpandedTopic(expanded: readonly string[], topicId: string): string[] {
  const next = new Set(expanded);
  if (next.has(topicId)) next.delete(topicId);
  else next.add(topicId);
  return [...next];
}

export function buildTopicHierarchyHref(params: {
  topicId?: string | null;
  includeArchived?: boolean;
}): string {
  const search = new URLSearchParams();
  if (params.topicId) search.set("topic", params.topicId);
  if (params.includeArchived) search.set("archived", "1");
  const query = search.toString();
  return query ? `${TOPIC_HIERARCHY_PATH}?${query}` : TOPIC_HIERARCHY_PATH;
}

export function buildTopicGraphHref(params: {
  rootId?: string | null;
  types?: readonly TopicRelationType[];
  depth?: number;
  nodeLimit?: number;
}): string {
  const search = new URLSearchParams();
  if (params.rootId) search.set("root", params.rootId);
  if (params.types && params.types.length > 0 && params.types.length < TOPIC_RELATION_TYPES.length) {
    search.set("types", params.types.join(","));
  }
  if (params.depth !== undefined) search.set("depth", String(clampTopicGraphDepth(params.depth)));
  if (params.nodeLimit !== undefined) {
    search.set("limit", String(clampTopicGraphNodeLimit(params.nodeLimit)));
  }
  const query = search.toString();
  return query ? `${TOPIC_GRAPH_PATH}?${query}` : TOPIC_GRAPH_PATH;
}

export function parseTopicGraphDepth(value: string | undefined): number {
  const parsed = value === undefined ? Number.NaN : Number(value);
  return clampTopicGraphDepth(Number.isFinite(parsed) ? parsed : undefined);
}

export function parseTopicGraphNodeLimit(value: string | undefined): number {
  const parsed = value === undefined ? Number.NaN : Number(value);
  return clampTopicGraphNodeLimit(Number.isFinite(parsed) ? parsed : undefined);
}

export function parseTopicGraphTypes(value: string | undefined): TopicRelationType[] {
  if (!value || value.trim() === "") return [...TOPIC_RELATION_TYPES];
  const parsed = value
    .split(",")
    .map((part) => part.trim())
    .filter((part): part is TopicRelationType => isTopicRelationType(part));
  return parsed.length > 0 ? [...new Set(parsed)] : [...TOPIC_RELATION_TYPES];
}

export { MAX_TOPIC_GRAPH_DEPTH, MAX_TOPIC_GRAPH_NODE_LIMIT, MIN_TOPIC_GRAPH_NODE_LIMIT };

export type RelationDirectionChoice = "forward" | "reverse";

export type RelationUpdateBody = {
  type: TopicRelationType;
  sourceTopicId?: string;
  targetTopicId?: string;
};

export type RelationUpdateDraft =
  | { ok: true; body: RelationUpdateBody }
  | { ok: false; reason: "direction-required" };

/**
 * Builds the PATCH body for a type change. The stored canonical order of
 * RELATED_TO is never reused as a direction: the user must choose one.
 */
export function buildRelationUpdateDraft(input: {
  current: Pick<TopicRelationDto, "type" | "sourceTopicId" | "targetTopicId">;
  nextType: TopicRelationType;
  direction?: RelationDirectionChoice;
}): RelationUpdateDraft {
  const { current, nextType, direction } = input;
  const convertingSymmetricToDirected =
    TOPIC_RELATION_RULES[current.type].symmetric && TOPIC_RELATION_RULES[nextType].directed;
  if (!convertingSymmetricToDirected) {
    return { ok: true, body: { type: nextType } };
  }
  if (!direction) return { ok: false, reason: "direction-required" };
  return {
    ok: true,
    body: {
      type: nextType,
      sourceTopicId: direction === "forward" ? current.sourceTopicId : current.targetTopicId,
      targetTopicId: direction === "forward" ? current.targetTopicId : current.sourceTopicId
    }
  };
}

export type TopicRelationRelativeDirection = "symmetric" | "outgoing" | "incoming" | "unrelated";

export function relativeRelationDirection(
  relation: Pick<TopicRelationDto, "type" | "sourceTopicId" | "targetTopicId">,
  topicId: string
): TopicRelationRelativeDirection {
  if (TOPIC_RELATION_RULES[relation.type].symmetric) return "symmetric";
  if (relation.sourceTopicId === topicId) return "outgoing";
  if (relation.targetTopicId === topicId) return "incoming";
  return "unrelated";
}

export interface TopicGraphLayoutPoint {
  node: TopicGraphNodeDto;
  x: number;
  y: number;
}

export interface TopicGraphLayoutEdge {
  edge: TopicGraphEdgeDto;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface TopicGraphLayout {
  width: number;
  height: number;
  nodes: TopicGraphLayoutPoint[];
  edges: TopicGraphLayoutEdge[];
}

const GRAPH_NODE_RADIUS = 30;
export const TOPIC_GRAPH_NODE_RADIUS = GRAPH_NODE_RADIUS;

/** Deterministic radial layout: distance from the root becomes the ring. */
export function layoutTopicGraph(graph: TopicGraphDto): TopicGraphLayout {
  const byDistance = new Map<number, TopicGraphNodeDto[]>();
  for (const node of graph.nodes) {
    const ring = byDistance.get(node.distance);
    if (ring) ring.push(node);
    else byDistance.set(node.distance, [node]);
  }
  for (const ring of byDistance.values()) {
    ring.sort((a, b) => {
      const byName = a.name.toLowerCase().localeCompare(b.name.toLowerCase());
      return byName !== 0 ? byName : a.id.localeCompare(b.id);
    });
  }

  const maxDistance = Math.max(0, ...byDistance.keys());
  const maxRingCount = Math.max(1, ...[...byDistance.values()].map((ring) => ring.length));
  const ringGap = Math.max(130, (maxRingCount * 58) / (2 * Math.PI) + 54);
  const maxRadius = maxDistance * ringGap;
  const width = Math.max(640, Math.round(maxRadius * 2 + 220));
  const height = Math.max(420, Math.round(maxRadius * 2 + 180));
  const cx = width / 2;
  const cy = height / 2;

  const positions = new Map<string, { x: number; y: number }>();
  const points: TopicGraphLayoutPoint[] = [];
  for (const [distance, ring] of [...byDistance.entries()].sort(([a], [b]) => a - b)) {
    const radius = distance * ringGap;
    ring.forEach((node, index) => {
      const angle = -Math.PI / 2 + (index * 2 * Math.PI) / ring.length;
      const x = distance === 0 ? cx : cx + Math.cos(angle) * radius;
      const y = distance === 0 ? cy : cy + Math.sin(angle) * radius;
      positions.set(node.id, { x, y });
      points.push({ node, x, y });
    });
  }

  const edges: TopicGraphLayoutEdge[] = [];
  for (const edge of graph.edges) {
    const from = positions.get(edge.sourceTopicId);
    const to = positions.get(edge.targetTopicId);
    if (!from || !to) continue;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy) || 1;
    const offset = GRAPH_NODE_RADIUS + 4;
    edges.push({
      edge,
      x1: from.x + (dx / length) * offset,
      y1: from.y + (dy / length) * offset,
      x2: to.x - (dx / length) * offset,
      y2: to.y - (dy / length) * offset
    });
  }

  return { width, height, nodes: points, edges };
}

export function graphNeighborIds(graph: TopicGraphDto, topicId: string): Set<string> {
  const neighbors = new Set<string>();
  for (const edge of graph.edges) {
    if (edge.sourceTopicId === topicId) neighbors.add(edge.targetTopicId);
    else if (edge.targetTopicId === topicId) neighbors.add(edge.sourceTopicId);
  }
  return neighbors;
}

export function truncateTopicLabel(name: string, maxLength = 20): string {
  return name.length <= maxLength ? name : `${name.slice(0, maxLength - 1)}…`;
}

const TOPIC_ERROR_KEYS: Record<string, string> = {
  TOPIC_NOT_FOUND: "errorNotFound",
  TOPIC_INVALID_NAME: "errorInvalidName",
  TOPIC_NAME_CONFLICT: "errorNameConflict",
  TOPIC_PARENT_NOT_FOUND: "errorParentNotFound",
  TOPIC_SELF_PARENT: "errorSelfParent",
  TOPIC_CYCLE: "errorCycle",
  TOPIC_INVALID_DESCRIPTION: "errorInvalidDescription",
  TOPIC_RELATION_NOT_FOUND: "errorRelationNotFound",
  TOPIC_RELATION_INVALID_TYPE: "errorInvalidRelationType",
  TOPIC_RELATION_SELF: "errorSelfRelation",
  TOPIC_RELATION_EXISTS: "errorRelationExists",
  TOPIC_RELATION_ENDPOINT_NOT_FOUND: "errorEndpointNotFound",
  TOPIC_RELATION_CYCLE: "errorRelationCycle",
  TOPIC_RELATION_DIRECTION_REQUIRED: "errorDirectionRequired",
  TOPIC_RELATION_DIRECTION_MISMATCH: "errorDirectionMismatch",
  PAPER_NOT_FOUND: "errorPaperNotFound",
  PAPER_TOPIC_NOT_FOUND: "errorPaperTopicNotFound",
  PAPER_TOPIC_EXISTS: "errorPaperTopicExists",
  WORKSPACE_ARCHIVED: "errorWorkspaceArchived",
  INVALID_INPUT: "errorValidation"
};

/** Stable service/API code → a translation key in the `topics` namespace. */
export function topicErrorKey(code: string | undefined, status?: number): string {
  if (code && TOPIC_ERROR_KEYS[code]) return TOPIC_ERROR_KEYS[code];
  if (status === 403) return "errorForbidden";
  if (status === 404) return "errorNotFound";
  if (status === 409) return "errorConflict";
  return "errorGeneric";
}

export interface TopicApiFailure {
  message: string;
  code?: string;
  status: number;
}

export async function readTopicApiFailure(
  response: Response,
  fallback: string
): Promise<TopicApiFailure> {
  const payload = (await response.json().catch(() => null)) as
    | { error?: unknown; code?: unknown }
    | null;
  return {
    message: typeof payload?.error === "string" && payload.error.length > 0 ? payload.error : fallback,
    ...(typeof payload?.code === "string" ? { code: payload.code } : {}),
    status: response.status
  };
}
