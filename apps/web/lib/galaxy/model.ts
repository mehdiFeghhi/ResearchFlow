/**
 * Client-safe Galaxy model helpers: deterministic spatial layout, filtering,
 * relationship visual styling and explainability text keys.
 */

import type { GalaxyEdgeDto, GalaxyNeighborhoodDto, GalaxyPaperDto } from "./dto";
import type { GalaxyRelationshipTypeValue } from "./relationships";

export type GalaxyPosition = { readonly x: number; readonly y: number; readonly z: number };

export type GalaxyCameraState = {
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
};

export type GalaxyCameraCommand = {
  readonly tick: number;
  readonly kind: "focus" | "reset" | "restore" | "zoom";
  readonly paperId?: string;
  readonly state?: GalaxyCameraState;
  readonly factor?: number;
};

export type GalaxyNodeFilters = {
  readonly types: ReadonlySet<GalaxyRelationshipTypeValue>;
  readonly minYear: number | null;
  readonly maxYear: number | null;
  readonly author: string;
  readonly venue: string;
  readonly provider: string;
};

export const ALL_RELATIONSHIP_TYPES: readonly GalaxyRelationshipTypeValue[] = [
  "CITES",
  "RELATED",
  "SEMANTIC_SIMILARITY",
  "BIBLIOGRAPHIC_COUPLING",
  "CO_CITATION",
  "SHARED_AUTHOR",
  "SHARED_TOPIC",
  "SHARED_VENUE"
];

export const RELATIONSHIP_STYLE: Record<
  GalaxyRelationshipTypeValue,
  {
    readonly color: string;
    readonly dash: readonly number[];
    readonly labelKey: string;
    readonly glyph: string;
  }
> = {
  CITES: { color: "#60a5fa", dash: [], labelKey: "relationCites", glyph: "→" },
  RELATED: { color: "#7dd3fc", dash: [2, 4], labelKey: "relationRelated", glyph: "≈" },
  SEMANTIC_SIMILARITY: { color: "#c4b5fd", dash: [], labelKey: "relationSemantic", glyph: "◌" },
  BIBLIOGRAPHIC_COUPLING: { color: "#5eead4", dash: [1, 4], labelKey: "relationCoupling", glyph: "⋯" },
  CO_CITATION: { color: "#fcd34d", dash: [6, 4], labelKey: "relationCoCitation", glyph: "::" },
  SHARED_AUTHOR: { color: "#86efac", dash: [10, 5], labelKey: "relationSharedAuthor", glyph: "◎" },
  SHARED_TOPIC: { color: "#f9a8d4", dash: [3, 3], labelKey: "relationSharedTopic", glyph: "◆" },
  SHARED_VENUE: { color: "#94a3b8", dash: [4, 6], labelKey: "relationSharedVenue", glyph: "▭" }
};

const RELATION_SECTOR: Record<GalaxyRelationshipTypeValue, number> = {
  CITES: 0,
  RELATED: Math.PI / 2,
  SEMANTIC_SIMILARITY: Math.PI,
  SHARED_TOPIC: Math.PI * 1.5,
  SHARED_AUTHOR: Math.PI * 0.5,
  SHARED_VENUE: Math.PI * 1.5,
  BIBLIOGRAPHIC_COUPLING: Math.PI * 0.25,
  CO_CITATION: Math.PI * 0.75
};

export function hashStringToUnit(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 100000) / 100000;
}

function edgeTouches(edge: GalaxyEdgeDto, paperId: string): boolean {
  return edge.sourcePaperId === paperId || edge.targetPaperId === paperId;
}

function relationSectorForNode(
  nodeId: string,
  focalId: string,
  edges: readonly GalaxyEdgeDto[]
): number {
  const focalEdges = edges.filter((edge) => edgeTouches(edge, focalId));
  const direct = focalEdges.find((edge) => edgeTouches(edge, nodeId));
  if (direct) {
    if (direct.type === "CITES") {
      // References and citations occupy opposite halves so direction reads spatially.
      return direct.sourcePaperId === focalId ? 0 : Math.PI;
    }
    return RELATION_SECTOR[direct.type] ?? 0;
  }
  // Non-direct nodes inherit the sector of the closest edge path.
  let frontier = new Set<string>([focalId]);
  const visited = new Set<string>([focalId]);
  for (let depth = 0; depth < 4; depth += 1) {
    const next = new Set<string>();
    for (const edge of edges) {
      const source = edge.sourcePaperId;
      const target = edge.targetPaperId;
      if (frontier.has(source) && !visited.has(target)) {
        next.add(target);
        if (target === nodeId) return RELATION_SECTOR[edge.type] ?? 0;
      }
      if (frontier.has(target) && !visited.has(source)) {
        next.add(source);
        if (source === nodeId) return RELATION_SECTOR[edge.type] ?? 0;
      }
    }
    for (const id of next) visited.add(id);
    frontier = next;
    if (frontier.size === 0) break;
  }
  return 0;
}

function computeDepths(
  focalId: string,
  edges: readonly GalaxyEdgeDto[],
  nodeIds: ReadonlySet<string>
): Map<string, number> {
  const depths = new Map<string, number>([[focalId, 0]]);
  let frontier = [focalId];
  for (let depth = 1; depth <= 8 && frontier.length > 0; depth += 1) {
    const next: string[] = [];
    const frontierSet = new Set(frontier);
    for (const edge of edges) {
      for (const [a, b] of [
        [edge.sourcePaperId, edge.targetPaperId],
        [edge.targetPaperId, edge.sourcePaperId]
      ] as const) {
        if (frontierSet.has(a) && nodeIds.has(b) && !depths.has(b)) {
          depths.set(b, depth);
          next.push(b);
        }
      }
    }
    frontier = next;
  }
  return depths;
}

/**
 * Deterministic 2.5D/3D layout. The focal paper sits at the origin; direct
 * neighbors occupy relation-aware sectors on an inner shell; deeper nodes sit
 * on outer shells. Positions depend only on graph ids/data, never on render
 * order, so re-fetches do not cause random camera jumps.
 */
export function computeGalaxyLayout(
  nodes: readonly GalaxyPaperDto[],
  edges: readonly GalaxyEdgeDto[],
  focalId: string
): Map<string, GalaxyPosition> {
  const positions = new Map<string, GalaxyPosition>();
  const nodeIds = new Set(nodes.map((node) => node.id));
  if (!nodeIds.has(focalId) && nodes[0]) {
    // Keep a stable fallback if the focal paper is temporarily absent.
  }
  const depths = computeDepths(focalId, edges, nodeIds);
  for (const node of nodes) {
    if (node.id === focalId) {
      positions.set(node.id, { x: 0, y: 0, z: 0 });
      continue;
    }
    const depth = depths.get(node.id) ?? 1;
    const unitA = hashStringToUnit(`${node.id}:angle`);
    const unitB = hashStringToUnit(`${node.id}:radius`);
    const unitC = hashStringToUnit(`${node.id}:elevation`);
    const sector = relationSectorForNode(node.id, focalId, edges);
    const sectorWidth = depth === 1 ? Math.PI * 0.55 : Math.PI * 0.9;
    const angle = sector + (unitA - 0.5) * sectorWidth;
    const radius = 3.0 + depth * 2.4 + unitB * 1.6;
    const height = (unitC - 0.5) * (depth === 1 ? 2.2 : 3.2);
    positions.set(node.id, {
      x: Math.cos(angle) * radius,
      y: height,
      z: Math.sin(angle) * radius
    });
  }
  return positions;
}

export function nodeRadius(paper: GalaxyPaperDto, isFocal: boolean, degree = 0): number {
  if (isFocal) return 0.72;
  const citationBoost =
    paper.citationCount && paper.citationCount > 0
      ? Math.min(0.34, Math.log10(paper.citationCount + 1) * 0.11)
      : 0;
  const degreeBoost = Math.min(0.14, degree * 0.02);
  return 0.28 + citationBoost + degreeBoost;
}

export function mergeNeighborhood(
  current: { nodes: Map<string, GalaxyPaperDto>; edges: Map<string, GalaxyEdgeDto> },
  incoming: GalaxyNeighborhoodDto
): { nodes: Map<string, GalaxyPaperDto>; edges: Map<string, GalaxyEdgeDto> } {
  const nodes = new Map(current.nodes);
  for (const node of incoming.nodes) {
    nodes.set(node.id, node);
  }
  const edges = new Map(current.edges);
  for (const edge of incoming.edges) {
    edges.set(`${edge.sourcePaperId}:${edge.targetPaperId}:${edge.type}`, edge);
  }
  return { nodes, edges };
}

export function defaultNodeFilters(): GalaxyNodeFilters {
  return {
    types: new Set(ALL_RELATIONSHIP_TYPES),
    minYear: null,
    maxYear: null,
    author: "",
    venue: "",
    provider: ""
  };
}

export function nodeMatchesFilters(
  node: GalaxyPaperDto,
  filters: GalaxyNodeFilters,
  focalId: string
): boolean {
  if (node.id === focalId) return true;
  if (filters.minYear !== null && (node.year === null || node.year < filters.minYear)) return false;
  if (filters.maxYear !== null && (node.year === null || node.year > filters.maxYear)) return false;
  const author = filters.author.trim().toLowerCase();
  if (author && !node.authors.some((name) => name.toLowerCase().includes(author))) return false;
  const venue = filters.venue.trim().toLowerCase();
  if (venue && !(node.venue ?? "").toLowerCase().includes(venue)) return false;
  const provider = filters.provider.trim().toLowerCase();
  if (provider && !node.providers.some((id) => id.toLowerCase() === provider)) return false;
  return true;
}

export function filterGalaxyGraph(
  nodes: readonly GalaxyPaperDto[],
  edges: readonly GalaxyEdgeDto[],
  filters: GalaxyNodeFilters,
  focalId: string
): {
  visibleNodes: GalaxyPaperDto[];
  visibleEdges: GalaxyEdgeDto[];
  hiddenNodeCount: number;
  hiddenEdgeCount: number;
} {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const allowedNodes = new Set<string>([focalId]);
  for (const node of nodes) {
    if (nodeMatchesFilters(node, filters, focalId)) allowedNodes.add(node.id);
  }
  const visibleEdges = edges.filter(
    (edge) =>
      filters.types.has(edge.type) &&
      allowedNodes.has(edge.sourcePaperId) &&
      allowedNodes.has(edge.targetPaperId) &&
      nodeById.has(edge.sourcePaperId) &&
      nodeById.has(edge.targetPaperId)
  );
  const connected = new Set<string>([focalId]);
  for (const edge of visibleEdges) {
    connected.add(edge.sourcePaperId);
    connected.add(edge.targetPaperId);
  }
  const visibleNodes = nodes.filter(
    (node) => node.id === focalId || (allowedNodes.has(node.id) && connected.has(node.id))
  );
  return {
    visibleNodes,
    visibleEdges,
    hiddenNodeCount: nodes.length - visibleNodes.length,
    hiddenEdgeCount: edges.length - visibleEdges.length
  };
}

export type RelationshipExplanation = {
  readonly key: string;
  readonly values: Record<string, string | number>;
};

function evidenceStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function evidenceNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function formatSimilarityScore(score: number | null): string {
  if (score === null || !Number.isFinite(score)) return "—";
  return (Math.round(score * 100) / 100).toFixed(2);
}

/**
 * Convert a relationship into a translated-sentence key + actual evidence
 * values. `contextPaperId` is the paper the explanation is relative to.
 */
export function explainRelationship(
  edge: GalaxyEdgeDto,
  contextPaperId: string
): RelationshipExplanation {
  switch (edge.type) {
    case "CITES": {
      const otherCitesContext = edge.targetPaperId === contextPaperId;
      return {
        key: otherCitesContext ? "relationCitesThisPaper" : "relationCitedByThisPaper",
        values: {}
      };
    }
    case "RELATED": {
      const provider =
        typeof edge.evidence.provider === "string" ? edge.evidence.provider : edge.sourceProvider;
      return { key: "relationRelatedBy", values: { provider } };
    }
    case "BIBLIOGRAPHIC_COUPLING": {
      const count =
        evidenceNumber(edge.evidence.sharedReferences) ?? edge.score ?? 0;
      return { key: "relationSharesReferences", values: { count } };
    }
    case "CO_CITATION": {
      const count = evidenceNumber(edge.evidence.coCitedBy) ?? edge.score ?? 0;
      return { key: "relationCoCited", values: { count } };
    }
    case "SEMANTIC_SIMILARITY": {
      const method = typeof edge.evidence.method === "string" ? edge.evidence.method : "";
      const score = formatSimilarityScore(edge.score);
      if (method === "embedding_cosine") {
        return { key: "relationSemanticEmbedding", values: { score } };
      }
      return { key: "relationSemanticLexical", values: { score } };
    }
    case "SHARED_AUTHOR": {
      const names = evidenceStringArray(edge.evidence.sharedAuthors);
      return { key: "relationSharedAuthors", values: { names: names.join(", ") } };
    }
    case "SHARED_TOPIC": {
      const topics = evidenceStringArray(edge.evidence.sharedTopics);
      return { key: "relationSharedTopics", values: { topics: topics.join(", ") } };
    }
    case "SHARED_VENUE": {
      const venue = typeof edge.evidence.venue === "string" ? edge.evidence.venue : "";
      return { key: "relationSameVenue", values: { venue } };
    }
  }
}

export function edgeTouchingPaper(
  edges: readonly GalaxyEdgeDto[],
  paperId: string
): GalaxyEdgeDto[] {
  return edges
    .filter((edge) => edge.sourcePaperId === paperId || edge.targetPaperId === paperId)
    .sort((a, b) => {
      const countA = edgeTouches(a, paperId) ? 1 : 0;
      const countB = edgeTouches(b, paperId) ? 1 : 0;
      return countB - countA;
    });
}

export function providerSlugFromName(name: string): string {
  return name.trim().toLowerCase().replace(/-/g, "_");
}
